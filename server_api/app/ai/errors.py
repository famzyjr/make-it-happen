"""Safe application errors. Never include provider exception messages."""

ERRORS = {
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
