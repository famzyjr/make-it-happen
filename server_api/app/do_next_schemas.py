"""Response models for deterministic Do-Next recommendations."""

from pydantic import BaseModel, ConfigDict, Field


class NextSubtask(BaseModel):
    id: str
    title: str
    estimated_minutes: int | None


class DoNextItem(BaseModel):
    task_id: str
    title: str
    reason: str
    next_subtask: NextSubtask | None


class DoNextResponse(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={
            "examples": [
                {
                    "items": [
                        {
                            "task_id": "server-generated-task-uuid",
                            "title": "Prepare showcase",
                            "reason": "Due today. High priority.",
                            "next_subtask": {
                                "id": "server-generated-subtask-uuid",
                                "title": "Draft the outline",
                                "estimated_minutes": 15,
                            },
                        }
                    ]
                },
                {
                    "items": [
                        {
                            "task_id": "server-generated-task-uuid",
                            "title": "Review assignment",
                            "reason": "No deadline. Medium priority.",
                            "next_subtask": None,
                        }
                    ]
                },
                {"items": []},
            ]
        }
    )

    items: list[DoNextItem] = Field(
        max_length=3, description="Up to three unfinished tasks, ordered by the server's ranking."
    )
