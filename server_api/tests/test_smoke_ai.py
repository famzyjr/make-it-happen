import asyncio
from datetime import date, datetime, timedelta, timezone
from io import BytesIO
import json
from pathlib import Path
import subprocess
import sys
from types import SimpleNamespace

from PIL import Image
import pytest

from app.ai.errors import AIError
from app.ai.schemas import ExtractionResponse
from scripts import smoke_images
from scripts.smoke_ai import SCENARIOS, has_deadline_warning, semantic_failures, verify

REFERENCE = datetime(2026, 12, 9, 23, 30, tzinfo=timezone.utc)
TOMORROW = "2026-12-11"  # Dec 10 local reference date, not the old frozen Dec 8.


def draft(title, due_date=None, description="", warnings=None):
    return dict(title=title, due_date=due_date, description=description, warnings=warnings or [])


def result(*drafts):
    return ExtractionResponse.model_validate(dict(drafts=list(drafts), warnings=[]))


def valid_results():
    return [
        result(draft("Create a short presentation", description="Plan a five-minute talk.")),
        result(draft("Purchase a replacement charger"), draft("Turn in the homework", TOMORROW)),
        result(draft("Upload the project report", TOMORROW)),
        result(draft("Send the report", warnings=["The deadline 'sometime soon' is vague."])),
        result(),
    ]


class FakeService:
    def __init__(self, responses):
        self.responses = responses
        self.calls = []
        self.provider = SimpleNamespace(generation_attempts=0, last_usage=None)

    async def extract(self, payload):
        index = len(self.calls)
        self.calls.append(payload)
        response = self.responses[index]
        if not isinstance(response, AIError) or response.code != "ai_not_configured":
            self.provider.generation_attempts += 1
        if isinstance(response, AIError):
            raise response
        return response

    async def extract_image(self, image, timezone):
        return await self.extract(SimpleNamespace(image=image, timezone=timezone))


def test_all_scenarios_responses_reference_and_budget():
    service = FakeService(valid_results())
    report = asyncio.run(verify(service, REFERENCE, "synthetic-model"))
    assert report["automatic_pass"]
    assert report["reference_date"] == "2026-12-10"
    assert report["generation_attempts"] == 5
    assert report["remaining_generation_budget"] == 1
    assert [p.text for p in service.calls] == [s[1] for s in SCENARIOS]
    assert all(p.timezone == "Africa/Lagos" for p in service.calls)
    assert all(s["response"] is not None and s["latency_seconds"] >= 0 for s in report["scenarios"])
    assert "Required" in report["manual_semantic_assessment"]


@pytest.mark.parametrize("code", ["ai_upstream_quota", "ai_unavailable", "ai_not_configured", "ai_timeout"])
@pytest.mark.parametrize("index", [0, 2])
def test_fatal_failure_stops_preserves_results_and_skips(code, index):
    responses = valid_results()
    responses[index] = AIError(code)
    service = FakeService(responses)
    report = asyncio.run(verify(service, REFERENCE, "synthetic-model"))
    assert len(service.calls) == index + 1
    assert not report["automatic_pass"]
    assert all(r["status"] == "passed" for r in report["scenarios"][:index])
    assert report["scenarios"][index]["code"] == code
    assert all(r["status"] == "skipped" and r["reason"] == code for r in report["scenarios"][index+1:])
    assert report["generation_attempts"] == index + (code != "ai_not_configured")


@pytest.mark.parametrize("index,bad", [
    (0, result(draft("Buy groceries"))),
    (0, result(draft("Prepare presentation", description="A long presentation."))),
    (0, result(draft("Prepare a five-minute presentation", TOMORROW))),
    (1, result(draft("Submit assignment"), draft("Buy charger", TOMORROW))),
    (1, result(draft("Submit assignment", TOMORROW), draft("Buy charger", TOMORROW))),
    (1, result(draft("Submit assignment and buy charger", TOMORROW), draft("Review notes"))),
    (2, result(draft("Submit the project report", "2026-12-10"))),
    (2, result(draft("Buy groceries", TOMORROW))),
    (3, result(draft("Send report", TOMORROW, warnings=["Deadline unclear."]))),
    (3, result(draft("Send report", warnings=["Have a nice day."]))),
    (4, result(draft("Check weather"))),
])
def test_valid_schema_but_incorrect_semantics_fails_and_continues(index, bad):
    responses = valid_results()
    responses[index] = bad
    service = FakeService(responses)
    report = asyncio.run(verify(service, REFERENCE, "synthetic-model"))
    assert len(service.calls) == 5
    assert not report["automatic_pass"]
    assert report["scenarios"][index]["status"] == "failed"
    assert report["scenarios"][index]["failures"]
    assert report["scenarios"][index]["response"] == bad.model_dump()


def test_scenario_specific_output_failure_can_continue():
    responses = valid_results()
    responses[0] = AIError("ai_invalid_output")
    service = FakeService(responses)
    report = asyncio.run(verify(service, REFERENCE, "synthetic-model"))
    assert len(service.calls) == 5 and not report["automatic_pass"]


def test_smaller_budget_is_respected():
    report = asyncio.run(verify(FakeService(valid_results()), REFERENCE, "synthetic-model", total_budget=2))
    assert report["generation_attempts"] == 2
    assert report["remaining_generation_budget"] == 0
    assert all(s["status"] == "skipped" for s in report["scenarios"][2:])


@pytest.mark.parametrize("warning", [
    "Deadline is uncertain or missing.",
    "There is uncertainty about the due date.",
    "The deadline is ambiguous.",
    "The due date is unclear.",
    "The deadline is unspecified.",
    "The timeframe is vague.",
    "No specific deadline was provided.",
    "The due date is not precise.",
    "The deadline cannot be determined from the source.",
    "The date cannot be inferred from 'sometime soon'.",
])
def test_reasonable_deadline_uncertainty_warnings(warning):
    response = result(draft("Send the report", warnings=[warning]))
    assert semantic_failures("ambiguous", response, TOMORROW) == []


@pytest.mark.parametrize("warnings", [
    [],
    ["Have a nice day."],
    ["The report contents are uncertain."],
    ["The sender is unknown."],
    ["Deadline is tomorrow."],
    ["Deadline is tomorrow.", "The report contents are uncertain."],
])
def test_missing_or_unrelated_ambiguity_warnings_fail(warnings):
    response = result(draft("Send the report", warnings=warnings))
    assert "Missing warning explaining deadline ambiguity." in semantic_failures(
        "ambiguous", response, TOMORROW
    )


@pytest.mark.parametrize("response", [
    result(draft("Send the report", TOMORROW, warnings=["Deadline is uncertain or missing."])),
    result(draft("Buy groceries", warnings=["Deadline is uncertain or missing."])),
])
def test_valid_uncertainty_warning_does_not_hide_incorrect_task_or_date(response):
    assert semantic_failures("ambiguous", response, TOMORROW)


def test_offline_replay_of_five_actual_live_responses():
    # Recorded responses from the previous authorized five-call run; no generation.
    recording = json.loads((Path(__file__).parent / "fixtures/live_smoke_2026_12_09.json").read_text())
    local_date = date.fromisoformat(recording["reference_date"])
    assert str(local_date) == "2026-12-09"
    assert recording["timezone"] == "Africa/Lagos"
    tomorrow = (local_date + timedelta(days=1)).isoformat()
    assert tomorrow == recording["expected_tomorrow"] == "2026-12-10"
    for (name, text, _), observed in zip(SCENARIOS, recording["scenarios"], strict=True):
        assert observed["scenario"] == name
        assert observed["input"] == text
        response = ExtractionResponse.model_validate(observed["response"])
        assert semantic_failures(name, response, tomorrow) == []


def test_image_smoke_fixtures_expected_dates_and_counts():
    service = FakeService([
        result(draft("Turn in the Digital Computer Networks assignment", "2026-12-10", "Add relevant diagrams.")),
        result(draft("Purchase a new charger"), draft("Submit the report", TOMORROW)),
        result(draft("Send the revised presentation", warnings=["No precise date was stated."])),
        result(),
    ])
    report = asyncio.run(verify(service, REFERENCE, "synthetic-model", total_budget=4, images=True))
    expected = smoke_images.scenarios(TOMORROW)
    assert report["automatic_pass"]
    assert report["extraction_attempts"] == report["generation_attempts"] == 4
    assert report["remaining_generation_budget"] == 0
    assert [case["fixture"] for case in report["scenarios"]] == [scenario.filename for scenario in expected]
    assert [case["input"] for case in report["scenarios"]] == [scenario.text for scenario in expected]
    assert all(case["latency_seconds"] >= 0 for case in report["scenarios"])
    assert "deadline associations" in report["manual_semantic_assessment"]
    for call, scenario in zip(service.calls, expected, strict=True):
        assert call.timezone == "Africa/Lagos"
        with Image.open(BytesIO(call.image.data)) as image:
            assert image.format == scenario.image_format
            assert image.size == (1200, 420)


def test_image_smoke_checked_results_and_early_fatal_stop():
    service = FakeService([result(draft("Assignment without date")), AIError("ai_upstream_quota")])
    report = asyncio.run(verify(service, REFERENCE, "synthetic-model", total_budget=4, images=True))
    assert len(service.calls) == 2
    assert [case["status"] for case in report["scenarios"]] == ["failed", "failed", "skipped", "skipped"]
    assert report["scenarios"][0]["failures"] == ["Extracted deadlines do not match the expected dates."]
    assert report["scenarios"][1]["code"] == report["scenarios"][2]["reason"] == "ai_upstream_quota"
    assert report["generation_attempts"] == 2
    assert report["remaining_generation_budget"] == 2
    assert not report["automatic_pass"]


def test_image_smoke_writes_fixtures_offline_and_requires_live_flag(tmp_path):
    script = Path(__file__).resolve().parents[1] / "scripts" / "smoke_ai.py"
    command = [sys.executable, str(script)]
    result = subprocess.run(command + ["--images"], text=True, capture_output=True, timeout=10)
    assert result.returncode == 2
    assert "No request was made" in result.stderr
    result = subprocess.run(command + ["--write-image-fixtures", str(tmp_path)],
                            text=True, capture_output=True, timeout=10)
    assert result.returncode == 0, result.stderr
    assert sorted(file.name for file in tmp_path.iterdir()) == [
        "ambiguous.png", "explicit.jpg", "multiple.png", "no_action.png",
    ]


@pytest.mark.parametrize("warning,expected", [
    ("No precise date was stated.", True),
    ("The due date cannot be determined.", True),
    ("The relevant diagrams were unclear.", False),
    ("The deadline is December 10.", False),
])
def test_image_smoke_requires_deadline_uncertainty(warning, expected):
    assert has_deadline_warning([warning]) is expected
