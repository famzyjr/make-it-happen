"""Run backend tests and breakdown smoke on disposable PostgreSQL."""

import argparse
import os
import signal
import sys
from contextlib import contextmanager
from pathlib import Path
from unittest.mock import patch

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from scripts.verification_postgres import VerificationError, recover, require_connection_environment, runs


class VerificationArgumentParser(argparse.ArgumentParser):
    def error(self, message):
        # argparse's error text can echo a verbatim DSN supplied to an invalid option.
        super().error("Invalid verification arguments. Use --help. No request was made.")


class Interrupted(KeyboardInterrupt):
    def __init__(self, signum: int):
        self.signum = signum


@contextmanager
def handle_termination():
    def interrupt(signum, _frame):
        signal.signal(signum, signal.SIG_IGN)
        raise Interrupted(signum)

    previous = {sig: signal.signal(sig, interrupt) for sig in (signal.SIGTERM, signal.SIGINT)}
    try:
        yield
    finally:
        for sig, old in previous.items():
            signal.signal(sig, old)


def main() -> int:
    parser = VerificationArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("pytest")
    smoke = commands.add_parser("smoke-breakdown")
    mode = smoke.add_mutually_exclusive_group(required=True)
    mode.add_argument("--fake", action="store_true")
    mode.add_argument("--run-live", action="store_true")
    commands.add_parser("runs")
    recovery = commands.add_parser("recover")
    recovery.add_argument("run_id")

    # Keep the remainder of a pytest invocation intact, including pytest's flags.
    if sys.argv[1:2] == ["pytest"] and "--" in sys.argv[2:]:
        split = sys.argv.index("--", 2)
        args = parser.parse_args(sys.argv[1:split])
        pytest_args = sys.argv[split + 1:]
    else:
        args = parser.parse_args()
        pytest_args = []

    try:
        with handle_termination():
            if args.command == "runs":
                for run_id, state in runs():
                    print(f"{run_id} {state}")
                return 0
            if args.command == "recover":
                recover(args.run_id)
                print("Recovered the specified verification run.")
                return 0
            require_connection_environment()
            environment = {key: os.environ[key] for key in ("PATH", "LANG", "LC_ALL") if key in os.environ}
            if args.command == "smoke-breakdown" and args.run_live:
                environment.update({key: os.environ[key] for key in ("GEMINI_API_KEY", "AI_MODEL") if key in os.environ})
            with patch.dict(os.environ, environment, clear=True):
                if args.command == "pytest":
                    import pytest

                    return int(pytest.main(["--disposable-postgres", *pytest_args]))

                from scripts.smoke_breakdown import run_disposable

                return run_disposable(live=args.run_live)
    except Interrupted as error:
        print("Verification interrupted.", file=sys.stderr)
        return 128 + error.signum
    except KeyboardInterrupt:
        print("Verification interrupted.", file=sys.stderr)
        return 130
    except (OSError, VerificationError) as error:
        message = str(error) if isinstance(error, VerificationError) else "Cannot access local verification resources."
        print(message, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
