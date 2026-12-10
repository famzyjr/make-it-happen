"""Bounds and framing shared by the API process and Gemini worker."""

import json
from dataclasses import dataclass
from typing import BinaryIO

MAX_WORKER_HEADER_BYTES = 262144
# Leave room for the SDK's base64 expansion, schema and instructions in a 20 MB request.
MAX_INLINE_IMAGE_BYTES = 14_000_000
IMAGE_MIME_TYPES = frozenset({"image/jpeg", "image/png"})


@dataclass(frozen=True, repr=False)
class ImagePart:
    data: bytes
    mime_type: str


def read_worker_input(stream: BinaryIO) -> tuple[dict, ImagePart | None]:
    header = stream.readline(MAX_WORKER_HEADER_BYTES + 1)
    if len(header) > MAX_WORKER_HEADER_BYTES or not header.endswith(b"\n"):
        raise ValueError("Invalid worker header")
    payload = json.loads(header)
    image_info = payload.pop("image", None)
    if image_info is None:
        if stream.read(1):
            raise ValueError("Unexpected worker payload")
        return payload, None

    size = image_info["size"]
    mime_type = image_info["mime_type"]
    if type(size) is not int or not 0 < size <= MAX_INLINE_IMAGE_BYTES or mime_type not in IMAGE_MIME_TYPES:
        raise ValueError("Invalid worker image header")
    data = stream.read(size + 1)
    if len(data) != size:
        raise ValueError("Invalid worker image length")
    return payload, ImagePart(data, mime_type)
