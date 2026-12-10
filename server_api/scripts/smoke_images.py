"""Synthetic screenshots and human review expectations for the image smoke test."""

from io import BytesIO
from pathlib import Path
from typing import NamedTuple

from PIL import Image, ImageDraw, ImageFont


class Screenshot(NamedTuple):
    name: str
    image_format: str
    text: str
    expected: str
    deadlines: tuple[str | None, ...]

    @property
    def filename(self):
        extension = "jpg" if self.image_format == "JPEG" else "png"
        return f"{self.name}.{extension}"


def scenarios(tomorrow: str) -> list[Screenshot]:
    return [
        Screenshot(
            "explicit", "JPEG",
            "Submit the Digital Computer Networks assignment\nby December 10, 2026. Include relevant diagrams.",
            "One Digital Computer Networks assignment submission, due 2026-12-10, with the diagrams.",
            ("2026-12-10",),
        ),
        Screenshot(
            "multiple", "PNG",
            "Submit the project report tomorrow.\nBuy a replacement charger.",
            f"Report submission due {tomorrow}. A separate charger purchase has no deadline.",
            (tomorrow, None),
        ),
        Screenshot(
            "ambiguous", "PNG",
            "Send the revised presentation sometime soon.",
            "One task to send the revised presentation, with a null deadline and a warning about the date.",
            (None,),
        ),
        Screenshot(
            "no_action", "PNG",
            "The weather was pleasant yesterday.",
            "An empty drafts list.",
            (),
        ),
    ]


def render(screenshot: Screenshot) -> bytes:
    with Image.new("RGB", (1200, 420), "#f3f5f8") as image, BytesIO() as output:
        draw = ImageDraw.Draw(image)
        draw.rounded_rectangle((45, 45, 1155, 375), radius=20, fill="white", outline="#dbe2ea", width=2)
        draw.text((90, 88), "Team message", font=ImageFont.load_default(size=26), fill="#3d4a5f")
        draw.line((90, 133, 1110, 133), fill="#dbe2ea", width=2)
        draw.multiline_text((90, 172), screenshot.text, font=ImageFont.load_default(size=37),
                            fill="#101827", spacing=18)
        options = {"quality": 94} if screenshot.image_format == "JPEG" else {}
        image.save(output, screenshot.image_format, **options)
        return output.getvalue()


def write_fixtures(destination: Path) -> None:
    destination.mkdir(parents=True, exist_ok=True)
    for screenshot in scenarios("the local date for tomorrow"):
        path = destination / screenshot.filename
        with path.open("xb") as file:
            file.write(render(screenshot))
        print(path)


def semantic_failures(screenshot: Screenshot, result) -> list[str]:
    # Check date semantics by count and value. Human review checks responsibility,
    # deadline association, supporting context, and the wording of any warning.
    actual_dates = [draft.due_date for draft in result.drafts]
    if len(actual_dates) != len(screenshot.deadlines):
        return [f"Expected {len(screenshot.deadlines)} drafts; received {len(actual_dates)}."]
    if sorted(actual_dates, key=str) != sorted(screenshot.deadlines, key=str):
        return ["Extracted deadlines do not match the expected dates."]
    return []
