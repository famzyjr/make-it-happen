import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

import pytest

from app.ai.errors import AIError
from app.ai.schemas import ExtractionResponse
from scripts.smoke_ai import SCENARIOS, semantic_failures, verify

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
