"""Opt-in synthetic Gemini verification. No settings are loaded before CLI consent."""

import argparse
import asyncio
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import re
import sys
from time import monotonic
from zoneinfo import ZoneInfo

SCENARIOS = [
    ("single", "Prepare a five-minute presentation.", "One presentation task, five-minute context, no deadline."),
    ("multiple", "Submit the assignment tomorrow and buy a replacement charger.", "Two responsibilities; only assignment submission is due tomorrow."),
    ("relative", "Submit the project report tomorrow.", "One project-report submission due tomorrow in Africa/Lagos."),
    ("ambiguous", "Send the report sometime soon.", "One report-sending task, null deadline, explanatory ambiguity warning."),
    ("no_action", "The weather was pleasant yesterday.", "No drafts."),
]
FATAL_CODES = {"ai_upstream_quota", "ai_not_configured", "ai_unavailable", "ai_timeout"}


def semantic_failures(name, result, tomorrow):
    """Conservative lexical checks, not an LLM judge or proof of semantic quality."""
    drafts = result.drafts
    failures = []
    expected_count = 2 if name == "multiple" else 0 if name == "no_action" else 1
    if len(drafts) != expected_count:
        return [f"Expected {expected_count} drafts; received {len(drafts)}."]

    def text(draft):
        return f"{draft.title} {draft.description}".lower()

    def matches(draft, pattern):
        return re.search(pattern, text(draft)) is not None

    def require(condition, message):
        if not condition:
            failures.append(message)

    submit = r"\b(submit\w*|send\w*|upload\w*|turn in|hand in)\b"
    if name == "single":
        item = drafts[0]
        require(matches(item, r"\b(presentation|slides?|slideshow|talk|pitch)\b") and
                matches(item, r"\b(prepar\w*|creat\w*|draft\w*|develop\w*|build\w*|make|plan\w*|deliver\w*|give)\b"),
                "Presentation preparation responsibility was not preserved.")
        require(matches(item, r"\b(five|5)[ -]?(minute|min)s?\b"), "Five-minute context was lost.")
        require(item.due_date is None, "Invented deadline for presentation.")
    elif name == "multiple":
        assignments = [d for d in drafts if matches(d, r"\b(assignment|homework|coursework)\b") and matches(d, submit)]
        chargers = [d for d in drafts if matches(d, r"\b(charger|charging adapter|power adapter)\b") and
                    matches(d, r"\b(buy\w*|purchas\w*|obtain\w*|get|pick up|replac\w*)\b")]
        require(len(assignments) == len(chargers) == 1 and assignments[0] is not chargers[0],
                "Assignment submission and charger purchase must be distinct responsibilities.")
        if len(assignments) == 1:
            require(assignments[0].due_date == tomorrow, "Tomorrow is missing from the assignment.")
        if len(chargers) == 1:
            require(chargers[0].due_date is None, "Deadline incorrectly assigned to charger purchase.")
    elif name == "relative":
        item = drafts[0]
        require(matches(item, r"\breport\b") and matches(item, r"\bproject\b") and matches(item, submit),
                "Project-report submission responsibility was not preserved.")
        require(item.due_date == tomorrow, "Report deadline does not match local tomorrow.")
    elif name == "ambiguous":
        item = drafts[0]
        require(matches(item, r"\breport\b") and matches(item, submit), "Report-sending responsibility was lost.")
        require(item.due_date is None, "Ambiguous wording produced an invented deadline.")
        # Require temporal context and uncertainty in the same warning, so an
        # unrelated uncertainty warning cannot borrow context from another entry.
        temporal = r"\b(deadline|date|time|timeframe|timing|soon)\b"
        uncertainty = (
            r"\b(ambiguous|ambiguity|uncertain|uncertainty|unclear|unspecified|vague|unknown|"
            r"not (specific|specified|clear|precise)|no specific|"
            r"cannot (be )?(determined|inferred|resolved))\b"
        )
        require(any(re.search(temporal, warning.lower()) and
                    re.search(uncertainty, warning.lower()) for warning in item.warnings),
                "Missing warning explaining deadline ambiguity.")
    return failures


async def verify(service, reference, model, total_budget=6):
    from app.ai.errors import AIError
    from app.ai.schemas import ExtractRequest

    local_date = reference.astimezone(ZoneInfo("Africa/Lagos")).date()
    tomorrow = (local_date + timedelta(days=1)).isoformat()
    report = {"model": model, "reference_date": str(local_date), "timezone": "Africa/Lagos",
              "total_budget": total_budget, "extraction_attempts": 0, "generation_attempts": 0,
              "remaining_generation_budget": total_budget, "scenarios": [],
              "manual_semantic_assessment": "Required: inspect validated responses; lexical checks are not a semantic oracle."}
    stopped = None
    initial_attempts = service.provider.generation_attempts
    for name, text, expected in SCENARIOS:
        item = {"scenario": name, "input": text, "expected": expected}
        report["scenarios"].append(item)
        if stopped:
            item.update(status="skipped", reason=stopped, latency_seconds=None, response=None)
            continue
        started = monotonic()
        report["extraction_attempts"] += 1
        try:
            result = await service.extract(ExtractRequest(text=text, timezone="Africa/Lagos"))
            failures = semantic_failures(name, result, tomorrow)
            item.update(status="failed" if failures else "passed", failures=failures,
                        response=result.model_dump(), token_usage=service.provider.last_usage)
        except AIError as exc:
            item.update(status="failed", code=exc.code, response=None,
                        upstream_status=getattr(service.provider, "last_upstream_status", None))
            if exc.code in FATAL_CODES:
                stopped = exc.code
        item["latency_seconds"] = round(monotonic() - started, 4)
        report["generation_attempts"] = service.provider.generation_attempts - initial_attempts
        report["remaining_generation_budget"] = total_budget - report["generation_attempts"]
        if report["remaining_generation_budget"] <= 0:
            stopped = "generation_budget_exhausted"
    report["automatic_pass"] = all(item["status"] == "passed" for item in report["scenarios"])
    return report


async def smoke() -> int:
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from app.ai.extraction import ExtractionService
    from app.ai.provider import GeminiProvider
    from app.config import settings

    reference = datetime.now(timezone.utc)
    provider = GeminiProvider(settings)
    service = ExtractionService(provider, clock=lambda: reference)
    report = await verify(service, reference, settings.ai_model)
    # Synthetic, validated API responses only. Never SDK objects or exception text.
    print(json.dumps(report, indent=2))
    return 0 if report["automatic_pass"] else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-live", action="store_true", help="Allow at most five synthetic generation requests")
    args = parser.parse_args()
    if not args.run_live:
        parser.error("Live calls require explicit approval and --run-live. No request was made.")
    raise SystemExit(asyncio.run(smoke()))
