"""Safe application errors. Never include provider exception messages."""

ERRORS = {
    "invalid_session": (401, "Invalid or expired session"),
    "capture_file_too_large": (413, "Choose an image that is 5 MB or smaller."),
    "capture_image_too_large": (413, "Choose an image with at most 16 megapixels."),
    "capture_unsupported_image": (415, "Choose a single-frame JPEG or PNG image."),
    "capture_invalid_multipart": (422, "Send one image file and one timezone in a multipart form."),
    "capture_invalid_timezone": (422, "Use a valid IANA timezone, such as Africa/Lagos."),
    "capture_invalid_image": (422, "The image is empty, corrupt or incomplete. Choose another image."),
    "ai_usage_limit": (429, "Suggestion limit reached. Wait before trying again."),
    "ai_invalid_output": (502, "Suggestions could not be read. Try again or enter tasks manually."),
    "ai_refused": (502, "No usable suggestions were generated. Rephrase or enter tasks manually."),
    "ai_not_configured": (503, "Suggestions are not configured. You can enter tasks manually."),
    "ai_unavailable": (503, "Suggestions are temporarily unavailable. Try again later."),
    "ai_upstream_quota": (503, "Suggestion provider is busy. Try again later."),
    "ai_timeout": (504, "Suggestions took too long. Your input is still available."),
}


class AIError(Exception):
    def __init__(self, code: str, *, retry_after: int | None = None):
        self.code = code
        self.status_code, self.detail = ERRORS[code]
        self.retry_after = retry_after
        super().__init__(code)
