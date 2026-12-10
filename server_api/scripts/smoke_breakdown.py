"""Opt-in live verification of task breakdown through the authenticated FastAPI route."""

import argparse
import json
import os
import re
import secrets
import sys
from contextlib import nullcontext
from pathlib import Path
from time import monotonic

ENDPOINT = "/api/tasks/breakdown"
SNAPSHOT_TABLES = ("users", "sessions", "tasks", "subtasks")


def snapshot(db) -> dict[str, list[dict]]:
    return {
        table: db.execute(f"SELECT * FROM {table} ORDER BY 1").fetchall()
        for table in SNAPSHOT_TABLES
    }

SCENARIOS = [
    {
        "name": "new_complex_task",
        "payload": {
            "title": "Prepare the Digital Computer Networks assignment",
            "description": (
                "Research the historical evolution of data communication and the internet, "
                "include diagrams, and review the final submission."
            ),
            "due_date": "2026-12-11",
        },
    },
    {
        "name": "existing_hackathon_task",
        "payload": {
            "title": "Prepare the hackathon showcase",
            "description": "Get ready to present the application to the showcase audience.",
            "existing_subtasks": [
                "Create the presentation slides",
                "Record the application demonstration",
            ],
        },
    },
    {
        "name": "one_remaining_slot",
        "payload": {
            "title": "Submit the community grant proposal",
            "description": "Finalize the application for the community grant.",
            "existing_subtasks": [
                "Confirm grant eligibility",
                "Outline the project narrative",
                "Collect organization registration records",
                "Draft the community impact statement",
                "Prepare the proposed budget",
                "Gather letters of support",
                "Proofread the complete application",
            ],
        },
    },
    {
        "name": "simple_charger_purchase",
        "payload": {"title": "Buy a replacement laptop charger"},
    },
]

MANUAL_REVIEW = [
    "Confirm suggested steps are directly relevant, ordered, and contain practical durations.",
    "For the assignment, confirm research, diagrams, and final review are represented without added requirements.",
    "For the existing showcase, confirm the suggestions complement rather than repeat slides or the recorded demo.",
    "For the seven-step task, confirm any single returned suggestion meaningfully completes the proposal workflow.",
    "For the charger, confirm the breakdown stays small and invents no specifications or purchasing commitments.",
    "Lexical checks are guardrails only; no LLM-as-judge request is made.",
]


def _contains_any(text: str, pattern: str) -> bool:
    return re.search(pattern, text, flags=re.IGNORECASE) is not None


def automatic_failures(name: str, response: dict, payload: dict) -> list[str]:
    from app.ai.breakdown import normalized_title_key

    suggestions = response["subtasks"]
    titles = [item["title"] for item in suggestions]
    existing_titles = payload.get("existing_subtasks", [])
    existing = {normalized_title_key(title) for title in existing_titles}
    failures = []
    if not titles and name != "one_remaining_slot":
        failures.append("No useful suggestions were returned for a task with available steps.")
    if len(titles) > 8 - len(existing_titles):
        failures.append("Response exceeds remaining subtask capacity.")
    if any(normalized_title_key(title) in existing for title in titles):
        failures.append("Response repeats an existing subtask title.")
    normalized = [normalized_title_key(title) for title in titles]
    if len(normalized) != len(set(normalized)):
        failures.append("Response contains duplicate suggestions.")
    return failures


def semantic_review_notes(name: str, response: dict) -> list[str]:
    """Flag likely omissions for manual review without requiring specific wording."""
    titles = [item["title"] for item in response["subtasks"]]
    if name == "new_complex_task":
        combined = " ".join(titles)
        return [
            f"Check that the steps include {topic}."
            for topic, pattern in (
                ("historical research", r"research|histor\w*|evolution|early technolog"),
                ("diagrams", r"diagram|sketch|draw|illustrat|visual"),
                ("final review", r"review|proofread|final|edit|submit"),
            )
            if not _contains_any(combined, pattern)
        ]
    if name == "simple_charger_purchase" and len(titles) > 3:
        return ["Check that each step is necessary for a simple charger purchase."]
    return []


def run_live() -> int:
    import httpx
    from fastapi.testclient import TestClient
    from pydantic import ValidationError

    from app import database
    from app.ai.breakdown import BreakdownService
    from app.ai.breakdown_schemas import BreakdownResponse
    from app.ai.provider import GeminiProvider
    from app.config import settings
    from app.main import app
    from app.routers.task_breakdown import get_breakdown_service
    from app.security import hash_session_token

    report = {
        "endpoint": ENDPOINT,
        "database": "configured PostgreSQL database with a synthetic user, session, task and two steps",
        "model": settings.ai_model,
        "attempt_budget": len(SCENARIOS),
        "generation_attempts": 0,
        "manual_semantic_review_required": MANUAL_REVIEW,
        "scenarios": [],
    }
    with nullcontext():
        previous_database_url = settings.database_url
        smoke_url = os.environ.get("SMOKE_DATABASE_URL")
        if smoke_url:
            settings.database_url = smoke_url
        database.init_db()
        provider = GeminiProvider(settings)
        app.dependency_overrides[get_breakdown_service] = lambda: BreakdownService(provider)
        token = secrets.token_urlsafe(32)
        try:
            with TestClient(app, raise_server_exceptions=False) as client:
                timestamp = "2026-12-10T00:00:00+00:00"
                task_id = "00000000-0000-4000-8000-000000000001"
                showcase = SCENARIOS[1]["payload"]
                with database.db_session() as db:
                    db.execute(
                        "DELETE FROM tasks WHERE user_id IN "
                        "(SELECT id FROM users WHERE email = %s)",
                        ("breakdown-smoke@example.test",),
                    )
                    db.execute(
                        "DELETE FROM users WHERE email = %s",
                        ("breakdown-smoke@example.test",),
                    )
                    db.execute(
                        "INSERT INTO users (name,email,password_hash,created_at) VALUES (%s,%s,%s,%s)",
                        ("Synthetic Smoke User", "breakdown-smoke@example.test", "unused", timestamp),
                    )
                    user_id = db.execute(
                        "SELECT id FROM users WHERE email = %s",
                        ("breakdown-smoke@example.test",),
                    ).fetchone()["id"]
                    db.execute(
                        "INSERT INTO sessions (token_hash,user_id,created_at,expires_at) VALUES (%s,%s,%s,%s)",
                        (hash_session_token(token), user_id, timestamp, "2099-01-01T00:00:00+00:00"),
                    )
                    db.execute(
                        "INSERT INTO tasks (id,user_id,title,description,status,created_at,updated_at) "
                        "VALUES (%s,%s,%s,%s,%s,%s,%s)",
                        (task_id, user_id, showcase["title"], showcase["description"],
                         "in_progress", timestamp, timestamp),
                    )
                    with db.cursor() as cursor:
                        cursor.executemany(
                            "INSERT INTO subtasks (id,task_id,title,estimated_minutes,position,completed_at) "
                            "VALUES (%s,%s,%s,%s,%s,%s)",
                            [(f"00000000-0000-4000-8000-{position + 2:012d}", task_id, title, 20, position,
                              timestamp if position == 0 else None)
                             for position, title in enumerate(showcase["existing_subtasks"])],
                        )

                with database.db_session() as db:
                    before = snapshot(db)
                headers = {"Authorization": f"Bearer {token}"}
                full_capacity = SCENARIOS[2]["payload"]
                started = monotonic()
                full = client.post(ENDPOINT, headers=headers, json={
                    **full_capacity,
                    "existing_subtasks": [*full_capacity["existing_subtasks"], "File the application"],
                })
                expected_empty = {"subtasks": [], "warnings": []}
                try:
                    full_passed = (
                        full.status_code == 200 and full.json() == expected_empty
                        and provider.generation_attempts == 0
                    )
                except ValueError:
                    full_passed = False
                report["full_capacity"] = {
                    "passed": full_passed,
                    "http_status": full.status_code,
                    "latency_ms": round((monotonic() - started) * 1000, 2),
                    "generation_attempts": provider.generation_attempts,
                }
                report["generation_attempts"] = provider.generation_attempts
                for scenario in SCENARIOS if full_passed else ():
                    item = {"scenario": scenario["name"], "request": scenario["payload"]}
                    attempts_before = provider.generation_attempts
                    provider.last_usage = None
                    provider.last_upstream_status = None
                    started = monotonic()
                    try:
                        response = client.post(ENDPOINT, json=scenario["payload"], headers=headers)
                        item["http_status"] = response.status_code
                        if response.status_code == 200:
                            validated = BreakdownResponse.model_validate(response.json())
                            result = validated.model_dump(mode="json")
                            failures = automatic_failures(scenario["name"], result, scenario["payload"])
                            item.update(
                                status="failed" if failures else "passed",
                                response=result,
                                automatic_checks=failures,
                                manual_review_notes=semantic_review_notes(scenario["name"], result),
                            )
                        else:
                            body = response.json() if response.headers.get("content-type") == "application/json" else {}
                            code = body.get("code") if isinstance(body, dict) else None
                            item.update(status="failed", error_code=code, upstream_status=provider.last_upstream_status)
                    except (httpx.HTTPError, ValidationError, ValueError, TypeError, RuntimeError, KeyError):
                        # Do not emit exception text; it could contain prompt or SDK details.
                        item.update(status="failed", error_code="smoke_runner_error")
                    item["latency_ms"] = round((monotonic() - started) * 1000, 2)
                    item["generation_attempts"] = provider.generation_attempts - attempts_before
                    item["token_usage"] = provider.last_usage
                    if item["status"] == "passed" and item["generation_attempts"] != 1:
                        item.update(status="failed", error_code="unexpected_generation_count")
                    report["generation_attempts"] = provider.generation_attempts
                    report["scenarios"].append(item)
                    if item["status"] == "failed":
                        break

                with database.db_session() as db:
                    report["persistence_check"] = {
                        "unchanged": snapshot(db) == before,
                        "tables": list(SNAPSHOT_TABLES),
                    }
        finally:
            app.dependency_overrides.pop(get_breakdown_service, None)
            settings.database_url = previous_database_url

    report["stopped_early"] = len(report["scenarios"]) < len(SCENARIOS)
    print(json.dumps(report, indent=2))
    passed = (
        full_passed and not report["stopped_early"]
        and all(item["status"] == "passed" for item in report["scenarios"])
        and report["persistence_check"]["unchanged"]
    )
    return 0 if passed else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--run-live", action="store_true", help="Authorize up to four synthetic Gemini requests")
    arguments = parser.parse_args()
    if not arguments.run_live:
        parser.error("Live calls require explicit approval and --run-live. No request was made.")
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    raise SystemExit(run_live())
