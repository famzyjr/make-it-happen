"""Safe application errors. Never include provider exception messages."""

PASTE_FALLBACK = " You can paste the text into capture."

PDF_ERRORS = {
    "capture_pdf_page_limit": (413, "Choose a PDF with at most 10 pages."),
    "capture_pdf_text_limit": (413, "Choose a PDF with at most 10,000 extracted characters."),
    "capture_pdf_encrypted": (415, "Choose an unencrypted PDF."),
    "capture_pdf_no_text": (415, "No readable text layer was found. Scanned PDFs require OCR."),
    "capture_pdf_unsupported": (415, "This PDF version or feature is unsupported."),
    "capture_pdf_invalid": (422, "The PDF is corrupt or incomplete. Choose another copy."),
    "capture_pdf_resource_limit": (422, "The PDF is too complex to process. Choose a simpler copy."),
    "capture_pdf_unavailable": (503, "PDF extraction is temporarily unavailable."),
    "capture_pdf_timeout": (504, "PDF extraction took too long. Choose a simpler copy."),
}

ERRORS = {
    "invalid_session": (401, "Invalid or expired session"),
    "capture_file_too_large": (413, "Choose a file that is 5 MB or smaller." + PASTE_FALLBACK),
    "capture_image_too_large": (413, "Choose an image with at most 16 megapixels."),
    "capture_unsupported_image": (
        415, "Choose a single-frame JPEG or PNG image or a text-layer PDF." + PASTE_FALLBACK,
    ),
    "capture_invalid_multipart": (422, "Send one file and one timezone in a multipart form."),
    "capture_invalid_timezone": (422, "Use a valid IANA timezone, such as Africa/Lagos."),
    "capture_invalid_image": (422, "The image is empty, corrupt or incomplete. Choose another image."),
    "ai_usage_limit": (429, "Suggestion limit reached. Wait before trying again."),
    "ai_invalid_output": (502, "Suggestions could not be read. Try again or enter tasks manually."),
    "ai_refused": (502, "No usable suggestions were generated. Rephrase or enter tasks manually."),
    "ai_not_configured": (503, "Suggestions are not configured. You can enter tasks manually."),
    "ai_unavailable": (503, "Suggestions are temporarily unavailable. Try again later."),
    "ai_upstream_quota": (503, "Suggestion provider is busy. Try again later."),
    "ai_timeout": (504, "Suggestions took too long. Your input is still available."),
    **{code: (status, detail + PASTE_FALLBACK) for code, (status, detail) in PDF_ERRORS.items()},
}


class AIError(Exception):
    def __init__(self, code: str, *, retry_after: int | None = None):
        self.code = code
        self.status_code, self.detail = ERRORS[code]
        self.retry_after = retry_after
        super().__init__(code)
