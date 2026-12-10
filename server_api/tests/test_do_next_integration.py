"""Exercise ranking against task and step mutations in the assembled app."""

from datetime import datetime, timezone

from app.ai.breakdown import BreakdownService
from app.routers.do_next import get_do_next_clock
from app.routers.task_breakdown import get_breakdown_service
from test_tasks import OTHER_AUTH, TASKS, create, patch, read, rows


def test_persisted_task_and_subtask_changes_update_recommendations(api, auth, fake_provider):
    day = datetime(2026, 12, 8, 12, tzinfo=timezone.utc)
    clock_reads = []

    def clock():
        clock_reads.append(day)
        return day

    api.app.dependency_overrides[get_do_next_clock] = lambda: clock
    api.app.dependency_overrides[get_breakdown_service] = lambda: BreakdownService(fake_provider)

    def recommend(*tasks):
        before = rows()
        previous_calls = list(fake_provider.calls)
        previous_clock_reads = len(clock_reads)
        url = f"{TASKS}/do-next?timezone=Africa%2FLagos"
        response = api.get(url, headers=auth)
        assert response.status_code == 200, response.text
        items = response.json()["items"]
        assert len(items) <= 3
        assert [item["task_id"] for item in items] == list(tasks)
        assert api.get(url, headers=auth).json() == response.json()
        assert len(clock_reads) == previous_clock_reads + 2
        assert rows() == before
        assert fake_provider.calls == previous_calls
        return items

    first = create(api, auth, title="Today first", due_date="2026-12-08", priority="high")
    target = create(api, auth, title="Prepare showcase", due_date="2026-12-08", priority="medium")
    third = create(api, auth, title="Tomorrow", due_date="2026-12-09")
    fourth = create(api, auth, title="No deadline")
    foreign = create(api, OTHER_AUTH, title="Foreign overdue", due_date="2026-11-01", priority="high")
    first_id, task_id, third_id, fourth_id = [task["id"] for task in (first, target, third, fourth)]

    response = api.get(TASKS, headers=auth)
    assert response.status_code == 200
    assert {task["id"] for task in response.json()["items"]} == {first_id, task_id, third_id, fourth_id}
    assert read(api, auth, task_id) == target
    assert api.get(f"{TASKS}/{foreign['id']}", headers=auth).status_code == 404
    recommend(first_id, task_id, third_id)

    patch(api, auth, task_id, priority="low")
    patch(api, auth, first_id, priority="medium")
    recommend(first_id, task_id, third_id)
    patch(api, auth, task_id, priority="high")
    recommend(task_id, first_id, third_id)
    patch(api, auth, third_id, due_date="2026-12-07")
    recommend(third_id, task_id, first_id)

    fake_provider.raw = """{"subtasks":[
        {"title":"Draft outline","estimated_minutes":10},
        {"title":"Prepare slides","estimated_minutes":15},
        {"title":"Practice demo","estimated_minutes":null}
    ],"warnings":[]}"""
    suggestions = api.post(f"{TASKS}/breakdown", headers=auth, json={"title": target["title"]})
    assert suggestions.status_code == 200, suggestions.text
    assert len(fake_provider.calls) == 1
    assert recommend(third_id, task_id, first_id)[1]["next_subtask"] is None

    path = f"{TASKS}/{task_id}/subtasks"
    appended = api.post(path, headers=auth, json={"subtasks": suggestions.json()["subtasks"]})
    assert appended.status_code == 201, appended.text
    initial, middle, last = appended.json()["subtasks"]

    def next_subtask(step):
        return {key: step[key] for key in ("id", "title", "estimated_minutes")}

    assert recommend(third_id, task_id, first_id)[1]["next_subtask"] == next_subtask(initial)
    completed = api.patch(f"{path}/{initial['id']}", headers=auth, json={"completed": True})
    assert completed.status_code == 200
    assert recommend(third_id, task_id, first_id)[1]["next_subtask"] == next_subtask(middle)
    deleted = api.delete(f"{path}/{middle['id']}", headers=auth)
    assert deleted.status_code == 200
    assert [step["position"] for step in deleted.json()["subtasks"]] == [0, 2]
    assert recommend(third_id, task_id, first_id)[1]["next_subtask"] == next_subtask(last)

    all_done = api.patch(f"{path}/{last['id']}", headers=auth, json={"completed": True})
    assert all_done.status_code == 200
    assert all_done.json()["status"] == "pending"
    assert all_done.json()["completed_at"] is None
    item = recommend(third_id, task_id, first_id)[1]
    assert item["next_subtask"] is None
    assert item["reason"] == "Due today. High priority. Already started."
    assert read(api, auth, task_id) == all_done.json()

    patch(api, auth, task_id, status="completed")
    recommend(third_id, first_id, fourth_id)
    patch(api, auth, task_id, status="pending")
    assert recommend(third_id, task_id, first_id)[1]["next_subtask"] is None
    assert api.delete(f"{TASKS}/{task_id}", headers=auth).status_code == 204
    assert api.get(f"{TASKS}/{task_id}", headers=auth).status_code == 404
    recommend(third_id, first_id, fourth_id)
    assert len(fake_provider.calls) == 1
