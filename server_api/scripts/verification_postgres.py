"""Provision and validate private PostgreSQL clusters for backend verification."""

import fcntl
import json
import os
import re
import secrets
import shutil
import signal
import stat
import subprocess
import time
from contextlib import ExitStack, contextmanager, suppress
from dataclasses import dataclass, field
from hashlib import sha256
from pathlib import Path
from threading import current_thread, main_thread
from urllib.parse import quote, urlencode
from uuid import uuid4

import psycopg
from psycopg import sql
from psycopg.rows import dict_row

PORT = 5432
SOCKET_NAME = f".s.PGSQL.{PORT}"
ADMIN = "mih_provisioner"
ROLE = "mih_workload"
MARKER = "mih_verify"
UNBOUND_DATABASE_URL = "postgresql://?mih_verification_target_missing=1"
OVERRIDES = ("TEST_DATABASE_URL", "SMOKE_DATABASE_URL")
RUN_ID = re.compile(r"[a-f0-9]{32}")
DB_NAME = re.compile(r"verify_[a-f0-9]{32}")
PS = "/bin/ps"
# These built-in group roles have implicit access. Unexpected roles may not
# inherit or SET ROLE to them, and may not appear in the target's ACLs.
IMPLICIT_ROLES = (
    "pg_database_owner",
    "pg_read_all_data", "pg_write_all_data", "pg_maintain",
    "pg_read_server_files", "pg_write_server_files", "pg_execute_server_program",
)


class VerificationError(RuntimeError):
    """A diagnostic safe to display without connection or provider details."""


def _private(path: Path, kind, permissions: int):
    info = path.lstat()
    if not kind(info.st_mode) or info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) != permissions:
        raise VerificationError("Verification resource has unexpected ownership or permissions.")
    return info


def _root() -> Path:
    root = Path("/tmp").resolve() / f"mih-pg-{os.getuid()}"
    root.mkdir(mode=0o700, exist_ok=True)
    _private(root, stat.S_ISDIR, 0o700)
    return root


def _write(path: Path, value: str) -> None:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as output:
        output.write(value)


def _persist_record(path: Path, record: dict) -> None:
    """Publish complete lifecycle records before taking the next external action."""
    temporary = path.with_name(f".{path.name}.pending")
    _write(temporary, json.dumps(record))
    with temporary.open("rb") as data:
        os.fsync(data.fileno())
    temporary.replace(path)
    directory = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(directory)
    finally:
        os.close(directory)


@contextmanager
def _defer_termination():
    """Finish a bounded ownership transition before delivering SIGINT/SIGTERM."""
    if current_thread() is not main_thread():
        yield
        return

    pending = []

    def remember(signum, _frame):
        pending.append(signum)

    previous = {sig: signal.signal(sig, remember) for sig in (signal.SIGINT, signal.SIGTERM)}
    try:
        yield
    finally:
        for sig, handler in previous.items():
            signal.signal(sig, handler)
    if pending:
        signal.raise_signal(pending[0])


def _directory_identity(run: Path) -> list[int]:
    info = _private(run, stat.S_ISDIR, 0o700)
    return [info.st_dev, info.st_ino]


def _require_owner(run: Path) -> None:
    if _read(run / "owner.json") != {"run_id": run.name, "directory": _directory_identity(run)}:
        raise VerificationError("Recovery ownership could not be verified.")


def _phase(run: Path) -> str:
    path = run / "phase.json"
    if not os.path.lexists(path):
        return "reserved"
    record = _read(path)
    if record.get("run_id") != run.name or record.get("phase") not in {
        "initializing", "initialized", "launching", "launched",
    }:
        raise VerificationError("Verification lifecycle record is invalid.")
    return record["phase"]


def _set_phase(run: Path, phase: str) -> None:
    _persist_record(run / "phase.json", {"run_id": run.name, "phase": phase})


def _read(path: Path) -> dict:
    _private(path, stat.S_ISREG, 0o600)
    value = json.loads(path.read_text())
    if not isinstance(value, dict):
        raise VerificationError("Verification record has an invalid format.")
    return value


def _socket_identity(run: Path) -> list[int]:
    directory = run / "socket"
    _private(directory, stat.S_ISDIR, 0o700)
    info = (directory / SOCKET_NAME).lstat()
    if not stat.S_ISSOCK(info.st_mode) or info.st_uid != os.getuid():
        raise VerificationError("Verification socket has unexpected provenance.")
    return [info.st_dev, info.st_ino]


def reject_overrides() -> None:
    for key in OVERRIDES:
        if key in os.environ:
            raise VerificationError(f"Unset {key} and use the disposable PostgreSQL runner.")


def require_connection_environment() -> None:
    reject_overrides()
    if any(key.startswith("PG") for key in os.environ):
        raise VerificationError("Ambient PG settings are unsupported. Use the disposable PostgreSQL runner.")


def _connect(conninfo: str, **kwargs):
    require_connection_environment()
    try:
        return psycopg.connect(conninfo, **kwargs)
    except psycopg.Error:
        # libpq errors can include host, user, database, or passfile details.
        raise psycopg.OperationalError("Could not connect to the disposable PostgreSQL target.") from None


def _password_file(path: Path, run: Path, role: str, password: str) -> None:
    host = str(run / "socket").replace("\\", "\\\\").replace(":", "\\:")
    _write(path, f"{host}:{PORT}:*:{role}:{password}\n")


class _ConnectionURI(str):
    def __repr__(self) -> str:
        return "<private PostgreSQL connection>"


def _conninfo(run: Path, database: str, role: str, readonly: bool = False) -> _ConnectionURI:
    passfile = run / f"{role}.pgpass"
    _private(passfile, stat.S_ISREG, 0o600)
    # Pass a URI so the app's existing configuration validator accepts it.
    options = {
        "host": str(run / "socket"),
        "port": PORT,
        "passfile": str(passfile),
        "sslmode": "disable",
        "gssencmode": "disable",
        "connect_timeout": 3,
    }
    if readonly:
        options["options"] = "-c default_transaction_read_only=on -c statement_timeout=3000"
    return _ConnectionURI(
        f"postgresql://{role}@/{quote(database, safe='')}?{urlencode(options, quote_via=quote)}"
    )


def _record_run(run: Path) -> dict:
    _require_owner(run)
    if _phase(run) != "launched":
        raise VerificationError("Verification server launch was not recorded.")
    record = _read(run / "run.json")
    if record.get("run_id") != run.name:
        raise VerificationError("Verification run record does not match its directory.")
    return record


@contextmanager
def _lease(run: Path):
    lock = run / "lease"
    _private(lock, stat.S_ISREG, 0o600)
    with lock.open("rb") as fd:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


def _require_active(run: Path, record: dict) -> None:
    try:
        with _lease(run):
            raise VerificationError("Verification run is inactive. Start a fresh run.")
    except BlockingIOError:
        pass
    if record.get("socket") != _socket_identity(run):
        raise VerificationError("Verification socket does not match the provisioned endpoint.")


@dataclass(frozen=True)
class VerifiedTarget:
    record_path: Path = field(repr=False)
    database_url: _ConnectionURI = field(repr=False)

    def connect(self):
        require_connection_environment()
        run = self.record_path.parent
        try:
            _require_active(run, _record_run(run))
        except (OSError, ValueError):
            raise VerificationError("The private PostgreSQL target is no longer verifiable.") from None
        return _connect(self.database_url, row_factory=dict_row)


def validate_target(record_path: Path) -> VerifiedTarget:
    """Check the provisioner's record and marker before returning a workload URL."""
    require_connection_environment()
    try:
        path = Path(record_path)
        run = path.parent
        if (
            run.parent != _root()
            or not RUN_ID.fullmatch(run.name)
            or path.suffix != ".json"
            or not DB_NAME.fullmatch(path.stem)
        ):
            raise VerificationError("An active provisioner-issued target is required.")
        run_record = _record_run(run)
        _require_active(run, run_record)
        target = _read(path)
        if (
            target.get("run_id") != run.name
            or target.get("database") != path.stem
            or type(target.get("oid")) is not int
            or not isinstance(target.get("marker"), str)
            or not RUN_ID.fullmatch(target["marker"])
        ):
            raise VerificationError("Verification target record is inconsistent.")
        with _connect(
            _conninfo(run, path.stem, ROLE, readonly=True), row_factory=dict_row
        ) as connection:
            identity = connection.execute(
                """
                SELECT current_database() AS database, d.oid, current_user AS role,
                       session_user AS login, d.datdba::regrole::text AS owner,
                       inet_server_addr() IS NULL AS local_socket,
                       current_setting('transaction_read_only') = 'on' AS read_only,
                       current_schemas(false) = ARRAY['public']::name[] AS public_path,
                       r.rolcanlogin AND NOT (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR
                            r.rolreplication OR r.rolbypassrls OR r.rolinherit) AND
                           NOT EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid)
                           AS restricted,
                       (has_schema_privilege('public', 'USAGE') AND
                        has_schema_privilege('public', 'CREATE')) AS usable_public,
                       NOT has_database_privilege(current_database(), 'CREATE, TEMP') AND
                           NOT EXISTS (
                               SELECT 1 FROM aclexplode(COALESCE(d.datacl, acldefault('d', d.datdba)))
                               WHERE grantee NOT IN (
                                   (SELECT oid FROM pg_roles WHERE rolname = %s), r.oid
                               )
                           ) AS database_restricted
                FROM pg_database d JOIN pg_roles r ON r.rolname = current_user
                WHERE d.datname = current_database() AND NOT d.datistemplate AND d.datallowconn
                """, (ADMIN,),
            ).fetchone()
            expected = {
                "database": path.stem, "oid": target["oid"], "role": ROLE,
                "login": ROLE, "owner": ADMIN, "local_socket": True,
                "read_only": True, "public_path": True, "restricted": True,
                "usable_public": True, "database_restricted": True,
            }
            schemas = connection.execute(
                """
                SELECT nspname, nspowner::regrole::text AS owner,
                       has_schema_privilege(oid, 'CREATE') AS can_create,
                       EXISTS (
                           SELECT 1 FROM aclexplode(COALESCE(nspacl, acldefault('n', nspowner)))
                           WHERE grantee NOT IN (SELECT oid FROM pg_roles WHERE rolname IN (%s, %s))
                       ) AS shared
                FROM pg_namespace
                WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'
                ORDER BY nspname
                """, (ADMIN, ROLE),
            ).fetchall()
            if identity != expected or schemas != [
                {"nspname": MARKER, "owner": ADMIN, "can_create": False, "shared": False},
                {"nspname": "public", "owner": ADMIN, "can_create": True, "shared": False},
            ]:
                raise VerificationError("Verification database identity, schema, or role is unexpected.")
            _require_exclusive_roles(connection)
            marker = connection.execute(
                """
                SELECT m.run_id, m.marker,
                       c.relowner::regrole::text AS owner,
                       has_table_privilege(c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE, TRIGGER')
                           AS can_write
                FROM mih_verify.ownership m
                JOIN pg_class c ON c.oid = 'mih_verify.ownership'::regclass
                """
            ).fetchall()
            if marker != [{
                "run_id": run.name, "marker": target["marker"], "owner": ADMIN, "can_write": False,
            }]:
                raise VerificationError("Verification database marker is missing or inconsistent.")
        return VerifiedTarget(path, _conninfo(run, path.stem, ROLE))
    except (OSError, ValueError, psycopg.Error):
        raise VerificationError("Cannot verify the private socket or database marker. Start a fresh run.") from None


def _require_exclusive_roles(connection) -> None:
    # MEMBER deliberately includes SET ROLE routes, even if a NOINHERIT role
    # would have no effective privilege before switching roles.
    result = connection.execute(
        """
        WITH roles AS (
            SELECT oid, rolname, rolsuper, rolcanlogin, rolcreaterole, rolreplication
            FROM pg_roles
        ), accessible AS (
            SELECT oid, rolname FROM roles
            WHERE rolname = ANY(%s)
               OR has_database_privilege(oid, current_database(), 'CONNECT, CREATE, TEMP')
               OR has_schema_privilege(oid, 'public', 'USAGE, CREATE')
               OR has_schema_privilege(oid, 'mih_verify', 'USAGE, CREATE')
        )
        SELECT EXISTS (
            SELECT 1 FROM roles WHERE rolname = %s AND rolsuper AND rolcanlogin
        ) AS trusted_provisioner,
        EXISTS (
            SELECT 1 FROM roles candidate
            WHERE NOT candidate.rolname = ANY(%s)
              AND (candidate.rolsuper OR candidate.rolcreaterole OR candidate.rolreplication OR EXISTS (
                  SELECT 1 FROM accessible grant_role
                  WHERE pg_has_role(candidate.oid, grant_role.oid, 'MEMBER')
              ))
        ) AS shared
        """,
        ([ADMIN, ROLE, *IMPLICIT_ROLES], ADMIN, [ADMIN, ROLE, *IMPLICIT_ROLES]),
    ).fetchone()
    if result != {"trusted_provisioner": True, "shared": False}:
        raise VerificationError("Verification database or schema is shared with an unexpected role.")


def _process_identity(pid: int, run: Path) -> str | None:
    result = subprocess.run(
        [PS, "-ww", "-p", str(pid), "-o", "lstart=", "-o", "command="],
        capture_output=True, text=True, timeout=3, env={"LC_ALL": "C"},
    )
    value = result.stdout.strip()
    if result.returncode == 0 and f" -D {run / 'data'} " in value:
        return sha256(value.encode()).hexdigest()
    return None


def _postgres_binaries() -> Path:
    pg_config = shutil.which("pg_config")
    if not pg_config:
        raise VerificationError("PostgreSQL server tools are missing. Put their bin directory first on PATH.")
    try:
        environment = {"LC_ALL": "C", "PATH": os.defpath}
        output = subprocess.check_output(
            [pg_config, "--bindir"], text=True, timeout=5,
            stderr=subprocess.DEVNULL, env=environment,
        )
        path = Path(output.strip()).resolve(strict=True)
        if not all(os.access(path / name, os.X_OK) for name in ("initdb", "postgres")):
            raise OSError
        version = subprocess.check_output(
            [str(path / "postgres"), "--version"], text=True, timeout=5,
            stderr=subprocess.DEVNULL, env=environment,
        )
        major = re.search(r"\b(\d+)\.", version)
        if not major or int(major[1]) < 14:
            raise VerificationError("Disposable verification requires PostgreSQL 14 or newer.")
        return path
    except (OSError, subprocess.SubprocessError):
        raise VerificationError("Cannot locate usable PostgreSQL server binaries.") from None


class Cluster:
    """Own one private PostgreSQL server and at most one active workload database."""

    def __init__(self):
        self.run = None
        self.process = None
        self.failed_cleanup = False
        self.database_active = False
        self.directory_identity = None

    @contextmanager
    def running(self):
        require_connection_environment()
        binaries = _postgres_binaries()
        root = _root()
        run = root / uuid4().hex
        if self.run is not None:
            raise VerificationError("A verification cluster instance can only run once.")
        with ExitStack() as lease:
            try:
                with _defer_termination():
                    run.mkdir(mode=0o700)
                    self.directory_identity = _directory_identity(run)
                    self.run = run
                    _write(run / "lease", "")
                    lease.enter_context(_lease(run))
                    _persist_record(run / "owner.json", {
                        "run_id": run.name, "directory": self.directory_identity,
                    })
                self._start(binaries)
                yield self
            finally:
                if self.run is not None:
                    self._stop()

    def _start(self, binaries: Path) -> None:
        require_connection_environment()
        run = self.run
        password = secrets.token_hex(32)
        workload_password = secrets.token_hex(32)
        (run / "socket").mkdir(mode=0o700)
        _password_file(run / f"{ADMIN}.pgpass", run, ADMIN, password)
        _password_file(run / f"{ROLE}.pgpass", run, ROLE, workload_password)
        bootstrap = run / "bootstrap-password"
        _write(bootstrap, password + "\n")
        environment = {"PATH": os.defpath, "HOME": str(run), "LC_ALL": "C"}
        try:
            with (run / "postgres.log").open("xb") as log:
                with _defer_termination():
                    _set_phase(run, "initializing")
                    subprocess.run(
                        [str(binaries / "initdb"), "-D", str(run / "data"), "-U", ADMIN,
                         "--auth-local=scram-sha-256", "--auth-host=scram-sha-256", "--encoding=UTF8",
                         "--no-locale", f"--pwfile={bootstrap}"],
                        check=True, timeout=60, env=environment, stdout=log, stderr=log,
                    )
                    bootstrap.unlink()
                    _set_phase(run, "initialized")

                with _defer_termination():
                    _set_phase(run, "launching")
                    self.process = subprocess.Popen(
                        [str(binaries / "postgres"), "-D", str(run / "data"),
                         "-c", "listen_addresses=", "-c", f"port={PORT}",
                         "-c", f"unix_socket_directories={run / 'socket'}",
                         "-c", "unix_socket_permissions=0700", "-c", "log_min_error_statement=panic",
                         "-c", "log_statement=none"],
                        start_new_session=True, env=environment, stdout=log, stderr=log,
                    )
                    identity = _process_identity(self.process.pid, run)
                    if not identity:
                        raise VerificationError("Cannot identify the private PostgreSQL process.")
                    _persist_record(run / "process.json", {
                        "run_id": run.name, "pid": self.process.pid, "identity": identity,
                    })
                    _set_phase(run, "launched")
            socket = self._wait_ready()
            _persist_record(run / "run.json", {"run_id": run.name, "socket": socket})
            with self._admin("postgres") as connection:
                for database in ("postgres", "template0", "template1"):
                    connection.execute(sql.SQL("REVOKE CONNECT ON DATABASE {} FROM PUBLIC").format(
                        sql.Identifier(database)
                    ))
                connection.execute(sql.SQL(
                    "CREATE ROLE {} LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE "
                    "NOREPLICATION NOBYPASSRLS PASSWORD {}"
                ).format(sql.Identifier(ROLE), sql.Literal(workload_password)))
                connection.execute(sql.SQL("ALTER ROLE {} SET search_path TO public").format(
                    sql.Identifier(ROLE)
                ))
        except (OSError, subprocess.SubprocessError, psycopg.Error):
            raise VerificationError(f"Could not provision PostgreSQL for run {run.name}.") from None

    def _wait_ready(self) -> list[int]:
        deadline = time.monotonic() + 15
        while self.process.poll() is None and time.monotonic() < deadline:
            try:
                socket = _socket_identity(self.run)
                with _connect(_conninfo(self.run, "postgres", ADMIN)):
                    return socket
            except (FileNotFoundError, psycopg.OperationalError):
                time.sleep(0.05)
        raise VerificationError(f"Private PostgreSQL did not become ready for run {self.run.name}.")

    def _admin(self, database: str):
        require_connection_environment()
        record = _record_run(self.run)
        _require_active(self.run, record)
        return _connect(_conninfo(self.run, database, ADMIN), autocommit=True, row_factory=dict_row)

    @contextmanager
    def database(self):
        if not self.run or self.database_active or self.failed_cleanup:
            raise VerificationError("No clean private PostgreSQL cluster is available for a new case.")
        self.database_active = True
        name = f"verify_{uuid4().hex}"
        record_path = self.run / f"{name}.json"
        oid = None
        try:
            try:
                oid = self._create_database(name)
                marker = uuid4().hex
                self._configure_database(name, marker)
                _write(record_path, json.dumps({
                    "run_id": self.run.name, "database": name, "oid": oid, "marker": marker,
                }))
                target = validate_target(record_path)
            except (OSError, psycopg.Error):
                self.failed_cleanup = True
                raise VerificationError(f"Database setup failed for verification run {self.run.name}.") from None
            yield target
        finally:
            try:
                if oid is not None:
                    self._drop_database(name, oid)
                record_path.unlink(missing_ok=True)
            except (OSError, ValueError, psycopg.Error, VerificationError):
                self.failed_cleanup = True
                raise VerificationError(f"Database cleanup failed for verification run {self.run.name}.") from None
            finally:
                self.database_active = False

    def _create_database(self, name: str) -> int:
        with self._admin("postgres") as connection:
            database = sql.Identifier(name)
            connection.execute(sql.SQL("CREATE DATABASE {} TEMPLATE template0 ALLOW_CONNECTIONS false").format(
                database
            ))
            connection.execute(sql.SQL("REVOKE ALL ON DATABASE {} FROM PUBLIC").format(database))
            connection.execute(sql.SQL("ALTER DATABASE {} ALLOW_CONNECTIONS true").format(database))
            row = connection.execute(
                "SELECT oid FROM pg_database WHERE datname = %s AND datdba = current_user::regrole",
                (name,),
            ).fetchone()
            if row is None:
                raise VerificationError("Could not establish ownership of the new verification database.")
            return row["oid"]

    def _configure_database(self, name: str, marker: str) -> None:
        with self._admin(name) as connection, connection.transaction():
            connection.execute(sql.SQL("ALTER SCHEMA public OWNER TO {}").format(sql.Identifier(ADMIN)))
            connection.execute("REVOKE ALL ON SCHEMA public FROM PUBLIC")
            connection.execute(sql.SQL("GRANT USAGE, CREATE ON SCHEMA public TO {}").format(
                sql.Identifier(ROLE)
            ))
            connection.execute("CREATE SCHEMA mih_verify")
            connection.execute("CREATE TABLE mih_verify.ownership (run_id text, marker text)")
            connection.execute("INSERT INTO mih_verify.ownership VALUES (%s, %s)", (self.run.name, marker))
            connection.execute(sql.SQL("GRANT USAGE ON SCHEMA mih_verify TO {}").format(sql.Identifier(ROLE)))
            connection.execute(sql.SQL("GRANT SELECT ON mih_verify.ownership TO {}").format(sql.Identifier(ROLE)))
            connection.execute(sql.SQL("GRANT CONNECT ON DATABASE {} TO {}").format(
                sql.Identifier(name), sql.Identifier(ROLE)
            ))

    def _drop_database(self, name: str, oid: int) -> None:
        with self._admin("postgres") as connection:
            row = connection.execute(
                "SELECT oid FROM pg_database WHERE datname = %s AND datdba = current_user::regrole",
                (name,),
            ).fetchone()
            if row != {"oid": oid}:
                raise VerificationError("Database cleanup ownership could not be verified.")
            connection.execute(sql.SQL("DROP DATABASE {}").format(sql.Identifier(name)))

    def _stop(self) -> None:
        with _defer_termination():
            try:
                if _directory_identity(self.run) != self.directory_identity:
                    raise VerificationError("Verification directory identity changed during cleanup.")
                if self.process is not None:
                    if self.process.poll() is None:
                        with suppress(ProcessLookupError):
                            self.process.send_signal(signal.SIGINT)
                        self.process.wait(timeout=15)
                elif _phase(self.run) in {"initializing", "launching", "launched"}:
                    raise VerificationError(
                        f"Server ownership is uncertain. Inspect verification run {self.run.name}."
                    )
                if _has_server_artifacts(self.run):
                    raise VerificationError(
                        f"Server shutdown is uncertain. Inspect verification run {self.run.name}."
                    )
                shutil.rmtree(self.run)
            except (OSError, ValueError, subprocess.SubprocessError):
                raise VerificationError(
                    f"Cluster cleanup failed. Use the recovery command for run {self.run.name}."
                ) from None


def _has_server_artifacts(run: Path) -> bool:
    return any(os.path.lexists(path) for path in (
        run / "data" / "postmaster.pid", run / "socket" / SOCKET_NAME,
    ))


def _pid_exists(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def _process_record(run: Path) -> tuple[int, str] | None:
    path = run / "process.json"
    if not os.path.lexists(path):
        return None
    record = _read(path)
    pid, identity = record.get("pid"), record.get("identity")
    if (
        record.get("run_id") != run.name or type(pid) is not int or pid <= 1
        or not isinstance(identity, str) or not re.fullmatch(r"[a-f0-9]{64}", identity)
    ):
        raise VerificationError("Recovery process record is invalid.")
    return pid, identity


def runs() -> list[tuple[str, str]]:
    root = _root()
    result = []
    for run in sorted(root.iterdir()):
        if not RUN_ID.fullmatch(run.name):
            continue
        try:
            _private(run, stat.S_ISDIR, 0o700)
            with _lease(run):
                _require_owner(run)
                phase = _phase(run)
                process = _process_record(run)
                if (phase in {"initializing", "launching", "launched"} or _has_server_artifacts(run)) and not process:
                    raise VerificationError("Verification run has incomplete process evidence.")
                result.append((run.name, "inactive"))
        except BlockingIOError:
            result.append((run.name, "active"))
        except (OSError, ValueError, VerificationError):
            result.append((run.name, "unverified"))
    return result


def recover(run_id: str) -> None:
    if not RUN_ID.fullmatch(run_id):
        raise VerificationError("Supply the exact run ID shown by the runs command.")
    run = _root() / run_id
    try:
        _private(run, stat.S_ISDIR, 0o700)
        with _lease(run):
            _require_owner(run)
            phase = _phase(run)
            process = _process_record(run)
            if process:
                if phase not in {"launching", "launched"}:
                    raise VerificationError("Recovery process evidence conflicts with the lifecycle record.")
                pid, identity = process
                current = _process_identity(pid, run)
                if current == identity:
                    pid_file = run / "data" / "postmaster.pid"
                    if os.path.lexists(pid_file):
                        _private(run / "data", stat.S_ISDIR, 0o700)
                        _private(pid_file, stat.S_ISREG, 0o600)
                        if pid_file.read_text().splitlines()[:2] != [str(pid), str(run / "data")]:
                            raise VerificationError("Recovery found unexpected PostgreSQL process evidence.")
                    os.kill(pid, signal.SIGINT)
                    deadline = time.monotonic() + 15
                    while _process_identity(pid, run) == identity and time.monotonic() < deadline:
                        time.sleep(0.1)
                    if _process_identity(pid, run) == identity or _has_server_artifacts(run):
                        raise VerificationError("The recovered PostgreSQL server did not verifiably stop.")
                elif current or _pid_exists(pid) or _has_server_artifacts(run):
                    raise VerificationError("Recovery could not establish the server's process identity.")
            elif phase in {"initializing", "launching", "launched"} or _has_server_artifacts(run):
                raise VerificationError("Recovery found incomplete initialization or process evidence.")
            shutil.rmtree(run)
    except BlockingIOError:
        raise VerificationError("The verification run is still active.") from None
    except (OSError, ValueError, subprocess.SubprocessError):
        raise VerificationError("Recovery could not verify or remove this run. Inspect its private directory.") from None
