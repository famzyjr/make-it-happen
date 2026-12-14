"""Validate and normalize transient JPEG/PNG capture data."""

from io import BytesIO
from struct import error as StructError

from PIL import Image, ImageOps, UnidentifiedImageError

from .capture_limits import MAX_UPLOAD_BYTES
from .errors import AIError
from .worker_input import MAX_INLINE_IMAGE_BYTES, ImagePart

MAX_IMAGE_PIXELS = 16_000_000
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
PNG_END = bytes.fromhex("00000000 49454e44 ae426082")
JPEG_SIGNATURE = b"\xff\xd8"


class InlineImageTooLarge(Exception):
    pass


class CappedImageBuffer(BytesIO):
    def write(self, data: bytes) -> int:
        if self.tell() + len(data) > MAX_INLINE_IMAGE_BYTES:
            raise InlineImageTooLarge
        return super().write(data)


def encode_image(image: Image.Image, image_format: str) -> ImagePart:
    options = {"quality": 92, "subsampling": 0} if image_format == "JPEG" else {}
    image.info.clear()
    while True:
        with CappedImageBuffer() as output:
            try:
                image.save(output, format=image_format, **options)
                return ImagePart(output.getvalue(), f"image/{image_format.lower()}")
            except InlineImageTooLarge:
                # Keep full resolution whenever possible. Reduce size only if
                # re-encoding would exceed the inline transport budget.
                if image.size == (1, 1):
                    raise AIError("capture_image_too_large") from None
                image.thumbnail(
                    (max(1, image.width // 2), max(1, image.height // 2)),
                    Image.Resampling.LANCZOS,
                )


def normalize_image(data: bytes) -> ImagePart:
    if not data:
        raise AIError("capture_invalid_image")
    if len(data) > MAX_UPLOAD_BYTES:
        raise AIError("capture_file_too_large")

    try:
        with BytesIO(data) as source:
            with Image.open(source, formats=["JPEG", "PNG"]) as probe:
                image_format = probe.format
                if probe.width * probe.height > MAX_IMAGE_PIXELS:
                    raise AIError("capture_image_too_large")
                if (
                    image_format not in ("JPEG", "PNG")
                    or getattr(probe, "is_animated", False)
                    or probe.get_format_mimetype() == "image/apng"
                ):
                    raise AIError("capture_unsupported_image")
                if image_format == "PNG" and not data.endswith(PNG_END):
                    raise AIError("capture_invalid_image")
                probe.verify()

            source.seek(0)
            with Image.open(source, formats=[image_format]) as image:
                # Loading again after verify catches incomplete pixel data.
                ImageOps.exif_transpose(image, in_place=True)
                if image.get_format_mimetype() == "image/apng":
                    raise AIError("capture_unsupported_image")
                if image_format == "JPEG" and image.mode != "RGB":
                    with image.convert("RGB") as rgb:
                        return encode_image(rgb, image_format)
                if image_format == "PNG" and "transparency" in image.info:
                    with image.convert("RGBA") as rgba:
                        return encode_image(rgba, image_format)
                return encode_image(image, image_format)
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise AIError("capture_image_too_large") from None
    except UnidentifiedImageError:
        if any(data.startswith(sig) or sig.startswith(data) for sig in (JPEG_SIGNATURE, PNG_SIGNATURE)):
            raise AIError("capture_invalid_image") from None
        raise AIError("capture_unsupported_image") from None
    except (OSError, SyntaxError, ValueError, EOFError, StructError, OverflowError, TypeError, IndexError):
        raise AIError("capture_invalid_image") from None
