import json
import logging
from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from app.ai.errors import AIError, ERRORS
from app.ai.scheduling import SchedulingService
from app.routers.ai_scheduling import get_scheduling_service
from db_helpers import snapshot_database


ENDPOINT = "/api/schedules/plan"
REQUEST = {
    "goal": "Plan my work week",
    "timezone": "UTC",
    "planning_days": 5,
}


def schedule_item(**changes):
    return {
        "title": "Review project notes",
        "date": datetime.now(ZoneInfo("UTC")).date().isoformat(),
        "start_time": "09:00",
        "end_time": "10:00",
        "category": "Work",
        **changes,
    }


def proposal(*items, warnings=None):
    return {"items": list(items), "warnings": warnings or []}


@pytest.fixture
def scheduling_api(api, fake_provider):
    api.app.dependency_overrides[get_scheduling_service] = lambda: SchedulingService(
        fake_provider
    )
    return api


INVALID_OUTPUTS = [
    "not JSON: PRIVATE_PROVIDER_OUTPUT",
    "{}",
    json.dumps({"items": []}),
    json.dumps(proposal({"title": "Missing schedule fields"})),
    json.dumps(proposal(schedule_item(date="2042-02-30"))),
    json.dumps(proposal(schedule_item(date="2000-01-01"))),
    json.dumps(proposal(*[schedule_item() for _ in range(51)])),
    json.dumps(proposal(schedule_item(title=123))),
    json.dumps(proposal(schedule_item(date=20421230))),
    json.dumps(proposal(schedule_item(start_time="25:00"))),
    json.dumps(proposal(schedule_item(end_time="09:00"))),
    json.dumps(proposal(schedule_item(category=["Work"]))),
]


@pytest.mark.parametrize("raw", INVALID_OUTPUTS)
def test_invalid_provider_scheduling_output_uses_safe_ai_error(
    scheduling_api, auth, fake_provider, raw, caplog
):
    fake_provider.raw = raw
    with caplog.at_level(logging.DEBUG):
        response = scheduling_api.post(ENDPOINT, json=REQUEST, headers=auth)

    assert response.status_code == 502
    assert response.json() == {
        "detail": ERRORS["ai_invalid_output"][1],
        "code": "ai_invalid_output",
    }
    assert raw not in caplog.text
    assert "PRIVATE_PROVIDER_OUTPUT" not in response.text + caplog.text


def test_out_of_window_personal_output_is_not_logged_or_returned(
    scheduling_api, auth, fake_provider, caplog
):
    raw = json.dumps(proposal(schedule_item(
        title="PRIVATE_PERSONAL_SCHEDULE",
        date="2000-01-01",
    )))
    fake_provider.raw = raw

    with caplog.at_level(logging.DEBUG):
        response = scheduling_api.post(ENDPOINT, json=REQUEST, headers=auth)

    assert response.status_code == 502
    assert response.json()["code"] == "ai_invalid_output"
    assert "PRIVATE_PERSONAL_SCHEDULE" not in response.text + caplog.text
    assert raw not in response.text + caplog.text


def test_rejected_scheduling_proposals_do_not_change_database(
    scheduling_api, auth, fake_provider
):
    before = snapshot_database()
    fake_provider.raw = json.dumps(proposal(schedule_item(date="2000-01-01")))

    response = scheduling_api.post(ENDPOINT, json=REQUEST, headers=auth)

    assert response.status_code == 502
    assert snapshot_database() == before


def test_valid_scheduling_proposal_is_returned_without_persistence(
    scheduling_api, auth, fake_provider
):
    expected = proposal(schedule_item(), warnings=["Leave time for breaks."])
    fake_provider.raw = json.dumps(expected)
    before = snapshot_database()

    response = scheduling_api.post(ENDPOINT, json=REQUEST, headers=auth)

    assert response.status_code == 200
    assert response.json() == expected
    assert snapshot_database() == before


@pytest.mark.parametrize(
    ("code", "status"),
    [("ai_unavailable", 503), ("ai_timeout", 504)],
)
def test_provider_availability_errors_keep_existing_contract(
    scheduling_api, auth, fake_provider, code, status
):
    fake_provider.error = AIError(code)

    response = scheduling_api.post(ENDPOINT, json=REQUEST, headers=auth)

    assert response.status_code == status
    assert response.json() == {"detail": ERRORS[code][1], "code": code}
