"""Parse one PDF over stdio in an isolated Linux process."""

import codecs
import ctypes
import errno
from importlib import import_module
from io import BytesIO
import json
import logging
from math import ceil
import re
import resource
import sys
from time import process_time
from typing import NoReturn

from pypdf import PdfReader, apply_configuration
from pypdf.errors import DependencyError, LimitReachedError, PyPdfError

from .capture_limits import MAX_PDF_PAGES, MAX_SOURCE_CHARACTERS, MAX_UPLOAD_BYTES
from .errors import AIError

MEMORY_BYTES = 192 * 1024 * 1024
CPU_SECONDS = 2
DECODED_STREAM_BYTES = 8_000_000
PAGE_SEPARATOR = "\n\n"
PDF_HEADER = re.compile(rb"%PDF-(1\.[0-7]|2\.0)[\r\n]")


def confine_worker() -> None:
    """Allow only syscalls needed for in-memory parsing and the inherited pipes."""
    resource.setrlimit(resource.RLIMIT_AS, (MEMORY_BYTES, MEMORY_BYTES))
    # RLIMIT_CPU counts trusted interpreter and parser imports from process start.
    # Give parsing a fresh budget at the kernel's whole-second granularity.
    cpu_limit = ceil(process_time()) + CPU_SECONDS
    resource.setrlimit(resource.RLIMIT_CPU, (cpu_limit, cpu_limit + 1))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    libc = ctypes.CDLL(None)
    if libc.prctl(4, 0, 0, 0, 0) != 0:  # PR_SET_DUMPABLE
        raise OSError("Could not disable PDF worker dumps")

    seccomp = ctypes.CDLL("libseccomp.so.2")
    seccomp.seccomp_init.argtypes = [ctypes.c_uint32]
    seccomp.seccomp_init.restype = ctypes.c_void_p
    seccomp.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
    seccomp.seccomp_rule_add.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint]
    seccomp.seccomp_load.argtypes = [ctypes.c_void_p]
    seccomp.seccomp_release.argtypes = [ctypes.c_void_p]
    seccomp.seccomp_release.restype = None

    deny = 0x00050000 | errno.EPERM  # SCMP_ACT_ERRNO(EPERM)
    allow = 0x7FFF0000  # SCMP_ACT_ALLOW
    context = seccomp.seccomp_init(deny)
    if not context:
        raise OSError("Could not initialize PDF worker sandbox")
    try:
        for name in (
            b"read", b"write", b"close", b"exit", b"exit_group",
            b"brk", b"mmap", b"munmap", b"mremap", b"mprotect", b"madvise",
            b"futex", b"clock_gettime", b"getrandom", b"getpid", b"gettid",
            b"rt_sigaction", b"rt_sigprocmask", b"rt_sigreturn", b"sigaltstack",
        ):
            syscall = seccomp.seccomp_syscall_resolve_name(name)
            if syscall < 0 or seccomp.seccomp_rule_add(context, allow, syscall, 0) != 0:
                raise OSError("Could not configure PDF worker sandbox")
        if seccomp.seccomp_load(context) != 0:
            raise OSError("Could not activate PDF worker sandbox")
    finally:
        seccomp.seccomp_release(context)


class ParseWarnings(logging.Handler):
    """Reject partial parses when pypdf logs a recovered error."""

    code = None

    def emit(self, record: logging.LogRecord) -> None:
        error = record.args.get("exception") if isinstance(record.args, dict) else None
        if isinstance(error, (MemoryError, LimitReachedError, RecursionError)):
            self.code = "capture_pdf_resource_limit"
        elif self.code is None:
            self.code = "capture_pdf_invalid"


class UnencryptedPdfReader(PdfReader):
    def _handle_encryption(self, password: str | bytes | None) -> NoReturn:
        # pypdf's reader otherwise attempts to open encrypted files with an empty password.
        raise AIError("capture_pdf_encrypted")


def extract_text(data: bytes, warnings: ParseWarnings) -> str:
    if not 0 < len(data) <= MAX_UPLOAD_BYTES:
        raise AIError("capture_file_too_large")
    if not PDF_HEADER.match(data):
        if re.match(rb"%PDF-\d+\.\d+[\r\n]", data):
            raise AIError("capture_pdf_unsupported")
        raise AIError("capture_pdf_invalid")

    with apply_configuration(
        maximum_declared_stream_length=MAX_UPLOAD_BYTES,
        array_based_stream_maximum_output_length=DECODED_STREAM_BYTES,
        zlib_maximum_output_length=DECODED_STREAM_BYTES,
        run_length_maximum_output_length=DECODED_STREAM_BYTES,
        lzw_maximum_output_length=DECODED_STREAM_BYTES,
        brotli_maximum_output_length=DECODED_STREAM_BYTES,
        jbig2_maximum_output_length=DECODED_STREAM_BYTES,
        image_maximum_buffer_size=DECODED_STREAM_BYTES,
        stream_decoding_work_maximum_length=2 * DECODED_STREAM_BYTES,
        stream_filters_maximum_length=4,
        page_tree_maximum_entries=1_000,
        jbig2dec_binary=None,
        disable_legacy_handling=True,
    ):
        with UnencryptedPdfReader(BytesIO(data), strict=True, xref_stream_maximum_entries=100_000) as reader:
            if reader.is_encrypted:
                raise AIError("capture_pdf_encrypted")
            if len(reader.pages) > MAX_PDF_PAGES:
                raise AIError("capture_pdf_page_limit")

            pages = []
            length = 0
            for page in reader.pages:
                text = page.extract_text().strip()
                if warnings.code:
                    raise AIError(warnings.code)
                length += len(text) + (len(PAGE_SEPARATOR) if pages else 0)
                if length > MAX_SOURCE_CHARACTERS:
                    raise AIError("capture_pdf_text_limit")
                text.encode("utf-8")
                pages.append(text)

    if warnings.code:
        raise AIError(warnings.code)
    if not any(pages):
        raise AIError("capture_pdf_no_text")
    return PAGE_SEPARATOR.join(pages)


def main() -> None:
    # The pinned parser loads these modules lazily during text and stream parsing.
    for module in (
        "pypdf.filters",
        "pypdf._codecs.core_font_metrics",
        "pypdf._text_extraction",
        "pypdf.generic._image_inline",
    ):
        import_module(module)

    # Load codecs and initialize stdio before filesystem access is disabled.
    for encoding in (
        "charmap", "cp1252", "cp932", "cp950", "gb18030", "gb2312", "gbk",
        "latin-1", "utf-16", "utf-16-be", "utf-16-le",
    ):
        codecs.lookup(encoding)
    source, output = sys.stdin.buffer, sys.stdout.buffer
    warnings = ParseWarnings(level=logging.WARNING)
    pdf_logger = logging.getLogger("pypdf")
    pdf_logger.addHandler(warnings)
    pdf_logger.propagate = False

    confine_worker()
    try:
        data = source.read(MAX_UPLOAD_BYTES + 1)
        message = {"text": extract_text(data, warnings)}
    except AIError as error:
        message = {"code": error.code}
    except (DependencyError, NotImplementedError):
        message = {"code": "capture_pdf_unsupported"}
    except (LimitReachedError, MemoryError, RecursionError):
        message = {"code": "capture_pdf_resource_limit"}
    except (PyPdfError, ValueError, TypeError, LookupError, ArithmeticError, AttributeError, EOFError):
        message = {"code": "capture_pdf_invalid"}
    output.write(json.dumps(message).encode("ascii") + b"\n")


if __name__ == "__main__":
    main()
