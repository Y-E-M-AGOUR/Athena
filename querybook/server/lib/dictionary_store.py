"""Reads and saves the metrics dictionary in the database that holds it.

The dictionary is a set of tables that share a name prefix, for example
`analytics.dictionary_` for `analytics.dictionary_metrics` and the rest.
Reads use the query engine's normal connection. Saves use its separate write
connection; without one the dictionary is view-only."""

import copy
import datetime
import functools
import json
import uuid
from contextlib import contextmanager
from typing import Optional

import psycopg2.extensions
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.exc import SQLAlchemyError

from lib.logger import get_logger
from lib.query_executor.connection_string.sqlalchemy import (
    _get_sqlalchemy_create_engine_kwargs,
)

LOG = get_logger(__file__)

METRIC_STATUSES = ("draft", "needs_review", "confirmed", "blocked")
SEGMENT_STATUSES = ("ready", "partial", "missing")
CONNECT_TIMEOUT_SECONDS = 5
REPLY_TIMEOUT_SECONDS = 15
HISTORY_LIMIT = 20

Json = sa.JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql")
Timestamp = sa.DateTime(timezone=True)


class DictionaryError(Exception):
    """A problem to show to the person using the dictionary."""


class DictionaryUnavailable(DictionaryError):
    pass


class DictionaryViewOnly(DictionaryError):
    pass


class DictionaryConflict(DictionaryError):
    pass


class DictionaryNotFound(DictionaryError):
    pass


def _utcnow():
    return datetime.datetime.now(datetime.timezone.utc)


def define_tables(location: str):
    """The dictionary's tables. `location` is a prefix, optionally after a
    schema: `dictionary_` or `analytics.dictionary_`."""
    schema, _, prefix = location.rpartition(".")
    metadata = sa.MetaData(schema=schema or None)
    timestamps = lambda: (  # noqa: E731
        sa.Column("created_at", Timestamp, nullable=False, default=_utcnow),
        sa.Column("updated_at", Timestamp, nullable=False, default=_utcnow),
    )
    metrics = sa.Table(
        f"{prefix}metrics",
        metadata,
        sa.Column("metric_id", sa.Integer, primary_key=True),
        sa.Column("name", sa.Text, nullable=False),
        sa.Column("stage", sa.Text, nullable=False, default="Uncategorized"),
        sa.Column("subdomain", sa.Text),
        sa.Column("status", sa.Text, nullable=False, default="draft"),
        sa.Column("is_north_star", sa.Boolean, nullable=False, default=False),
        sa.Column("hidden", sa.Boolean, nullable=False, default=False),
        sa.Column("owner_team", sa.Text),
        sa.Column("owner_person", sa.Text),
        sa.Column("definition", sa.Text),
        sa.Column("base_population", sa.Text),
        sa.Column("caveats", sa.Text),
        # The columns a metric reads, and its measures
        sa.Column("mappings", Json, nullable=False, default=list),
        sa.Column("cuts", Json, nullable=False, default=list),
        sa.Column("sort_order", sa.Integer, nullable=False, default=0),
        *timestamps(),
    )
    segments = sa.Table(
        f"{prefix}segments",
        metadata,
        sa.Column("segment_id", sa.Integer, primary_key=True),
        sa.Column("name", sa.Text, nullable=False, unique=True),
        sa.Column("description", sa.Text),
        sa.Column("table_name", sa.Text),
        sa.Column("column_name", sa.Text),
        sa.Column("status", sa.Text, nullable=False, default="missing"),
        sa.Column("caveats", sa.Text),
        *timestamps(),
    )
    fields = sa.Table(
        f"{prefix}fields",
        metadata,
        sa.Column("field_id", sa.Integer, primary_key=True),
        sa.Column("table_name", sa.Text, nullable=False),
        sa.Column("column_name", sa.Text, nullable=False),
        sa.Column("description", sa.Text),
        sa.Column("source_of_truth", sa.Text),
        sa.Column("owner_team", sa.Text),
        sa.Column("values", Json, nullable=False, default=list),
        sa.Column("has_check", sa.Boolean, nullable=False, default=False),
        sa.Column("status", sa.Text, nullable=False, default="draft"),
        *timestamps(),
        sa.UniqueConstraint("table_name", "column_name"),
    )
    history = sa.Table(
        f"{prefix}change_history",
        metadata,
        sa.Column(
            "id",
            sa.BigInteger().with_variant(sa.Integer, "sqlite"),
            primary_key=True,
        ),
        sa.Column("entity_type", sa.Text, nullable=False),
        sa.Column("entity_id", sa.Text, nullable=False),
        sa.Column("entity_name", sa.Text),
        sa.Column("operation", sa.Text, nullable=False),
        sa.Column(
            "changed_fields",
            sa.JSON().with_variant(sa.ARRAY(sa.Text), "postgresql"),
        ),
        sa.Column("old_value", Json),
        sa.Column("new_value", Json),
        sa.Column("changed_by", sa.Text, nullable=False),
        sa.Column("changed_by_label", sa.Text),
        sa.Column("changed_at", Timestamp, nullable=False, default=_utcnow),
    )
    return metadata, {
        "metric": metrics,
        "segment": segments,
        "field": fields,
        "history": history,
    }


class _DictionaryConnection(psycopg2.extensions.connection):
    """Marks the dictionary's own connections, which get a reply time limit."""

    # Seconds a reply may take, when a query needs longer than the usual
    reply_timeout = None


@contextmanager
def reply_within(conn, seconds):
    """Give one SQLAlchemy connection longer to answer, for a slow query."""
    raw = conn.connection.dbapi_connection
    if not isinstance(raw, _DictionaryConnection):
        yield
        return
    raw.reply_timeout = seconds
    try:
        yield
    finally:
        raw.reply_timeout = None


def _wait_without_blocking():
    """Let the web server answer other requests while Postgres works.

    The server runs on gevent, but psycopg2 waits in C, which would hold up
    every request. This applies to every psycopg2 connection in the process,
    so only the dictionary's own have a limit on how long a reply may take.
    Processes that don't use gevent keep the normal wait."""
    from gevent import monkey, socket

    if not monkey.is_module_patched("socket"):
        return
    extensions = psycopg2.extensions

    def wait(conn):
        if conn.status == extensions.STATUS_SETUP:
            seconds = CONNECT_TIMEOUT_SECONDS
        elif isinstance(conn, _DictionaryConnection):
            seconds = conn.reply_timeout or REPLY_TIMEOUT_SECONDS
        else:
            seconds = None
        timeout = {
            "timeout": seconds,
            "timeout_exc": psycopg2.OperationalError("The database didn't answer."),
        }
        while True:
            state = conn.poll()
            if state == extensions.POLL_OK:
                return
            if state == extensions.POLL_READ:
                socket.wait_read(conn.fileno(), **timeout)
            else:
                socket.wait_write(conn.fileno(), **timeout)

    extensions.set_wait_callback(wait)


@functools.lru_cache(maxsize=8)
def get_engine(connection_string: str, connect_args_json: str):
    url, connect_args = _get_sqlalchemy_create_engine_kwargs(
        {
            "connection_string": connection_string,
            "connect_args": json.loads(connect_args_json),
        }
    )
    if sa.engine.make_url(url).get_backend_name() == "postgresql":
        # A database that goes away should fail fast, not hold the web server
        connect_args = {
            "connect_timeout": CONNECT_TIMEOUT_SECONDS,
            **connect_args,
            "connection_factory": _DictionaryConnection,
        }
        _wait_without_blocking()
    # Errors are logged, and their parameters can be record values
    return sa.create_engine(
        url, connect_args=connect_args, pool_pre_ping=True, hide_parameters=True
    )


def get_store(params: dict) -> Optional["DictionaryStore"]:
    """The dictionary described by a query engine's connection settings, or
    None if that engine doesn't hold one."""
    location = (params.get("dictionary_location") or "").strip()
    if not location:
        return None
    connect_args = json.dumps(params.get("connect_args") or [])
    write_url = (params.get("write_connection_string") or "").strip()
    return DictionaryStore(
        location,
        get_engine(params["connection_string"], connect_args),
        get_engine(write_url, connect_args) if write_url else None,
    )


def as_version(row) -> str:
    """Identifies the saved state of a row, to spot edits made meanwhile."""
    updated_at = row["updated_at"]
    if updated_at.tzinfo is not None:
        updated_at = updated_at.astimezone(datetime.timezone.utc)
    return updated_at.replace(tzinfo=None).isoformat()


class DictionaryStore:
    def __init__(self, location, read_engine, write_engine=None):
        _, self.tables = define_tables(location)
        self._read_engine = read_engine
        self._write_engine = write_engine

    @property
    def can_save(self) -> bool:
        return self._write_engine is not None

    # ---------- reading ----------

    @contextmanager
    def _reading(self):
        try:
            with self._read_engine.connect() as conn:
                yield conn
        except SQLAlchemyError as error:
            LOG.error(error, exc_info=True)
            raise DictionaryUnavailable(
                "Athena can't read the dictionary's database right now."
            ) from error

    def _key(self, kind):
        return list(self.tables[kind].primary_key.columns)[0]

    def list(self, kind, columns=None, where=None, order_by=()):
        table = self.tables[kind]
        query = sa.select([table.c[c] for c in columns] if columns else [table])
        if where is not None:
            query = query.where(where)
        with self._reading() as conn:
            rows = conn.execute(query.order_by(*order_by)).mappings().all()
        return [_with_measure_keys(row) for row in rows]

    def get(self, kind, entity_id):
        rows = self.list(kind, where=self._key(kind) == entity_id)
        if not rows:
            raise DictionaryNotFound("This isn't in the dictionary any more.")
        return rows[0]

    def list_visible_metrics(self, columns):
        """The visible metrics by name, with the columns they read. `cuts`
        holds only each measure's mappings where the database can pick them
        out, as the SQL beside them is a large download."""
        metrics = self.tables["metric"].c
        cuts = metrics.cuts
        if self._read_engine.dialect.name == "postgresql":
            mappings = sa.literal_column(
                "'$[*].mappings[*] ? (@.table_name != null)'::jsonpath"
            )
            cuts = sa.func.jsonb_build_array(
                sa.func.jsonb_build_object(
                    "mappings", sa.func.jsonb_path_query_array(cuts, mappings)
                )
            )
        query = (
            sa.select(
                [*(metrics[c] for c in columns), metrics.mappings, cuts.label("cuts")]
            )
            .where(metrics.hidden.is_(False))
            .order_by(metrics.name)
        )
        with self._reading() as conn:
            return [dict(row) for row in conn.execute(query).mappings()]

    def get_history(self, kind, entity_id):
        """Latest changes first, or None if this login may not read the log."""
        history = self.tables["history"]
        query = (
            sa.select([history])
            .where(history.c.entity_type == kind)
            .where(history.c.entity_id == str(entity_id))
            .order_by(history.c.changed_at.desc(), history.c.id.desc())
            .limit(HISTORY_LIMIT)
        )
        return self._read_history(query)

    def get_recent_history(self, limit):
        """The latest changes to anything in the dictionary, without the
        values, or None if this login may not read the log."""
        history = self.tables["history"].c
        query = (
            sa.select(
                [
                    history.entity_type,
                    history.entity_id,
                    history.entity_name,
                    history.operation,
                    history.changed_by,
                    history.changed_by_label,
                    history.changed_at,
                ]
            )
            .order_by(history.changed_at.desc(), history.id.desc())
            .limit(limit)
        )
        return self._read_history(query)

    def _read_history(self, query):
        try:
            with self._read_engine.connect() as conn:
                return [dict(row) for row in conn.execute(query).mappings()]
        except SQLAlchemyError as error:
            LOG.warning("Dictionary change log is not readable: %s", error)
            return None

    # ---------- saving ----------

    @contextmanager
    def _saving(self, actor):
        if self._write_engine is None:
            raise DictionaryViewOnly(
                "Nothing was saved. Athena has view-only access to the "
                "dictionary's database. An admin can add a write connection "
                "to its query engine."
            )
        try:
            with self._write_engine.begin() as conn:
                if conn.dialect.name == "postgresql":
                    # History triggers read the editor's name from here
                    conn.execute(
                        sa.text("select set_config('app.actor', :actor, true)"),
                        {"actor": actor},
                    )
                yield conn
        except sa.exc.IntegrityError as error:
            raise DictionaryError(
                "Nothing was saved. The dictionary already has an entry with "
                "this name, or a value it doesn't allow."
            ) from error
        except SQLAlchemyError as error:
            LOG.error(error, exc_info=True)
            raise DictionaryError(
                "Nothing was saved. The dictionary's database refused the change."
            ) from error

    def _lock(self, conn, kind, entity_id, version):
        row = (
            conn.execute(
                sa.select([self.tables[kind]])
                .where(self._key(kind) == entity_id)
                .with_for_update()
            )
            .mappings()
            .first()
        )
        if row is None:
            raise DictionaryNotFound(
                "Nothing was saved. This was removed from the dictionary."
            )
        if as_version(row) != version:
            raise DictionaryConflict(
                "Nothing was saved. Someone else changed this after you opened "
                "it. Copy your edits, reload the page and try again."
            )
        return _with_measure_keys(row)

    def _last_change_id(self, conn):
        return conn.execute(
            sa.select([sa.func.coalesce(sa.func.max(self.tables["history"].c.id), 0)])
        ).scalar()

    def _log(self, conn, kind, entity_id, operation, old, new, actor, since_id):
        """Record a change, unless the database logged it itself after `since_id`."""
        history = self.tables["history"]
        if conn.execute(
            sa.select([history.c.id])
            .where(history.c.id > since_id)
            .where(history.c.entity_type == kind)
            .where(history.c.entity_id == str(entity_id))
        ).first():
            return
        changed = (
            sorted(k for k in new if k != "updated_at" and old.get(k) != new[k])
            if old and new
            else None
        )
        row = new or old
        conn.execute(
            history.insert().values(
                entity_type=kind,
                entity_id=str(entity_id),
                entity_name=row.get("name")
                or f"{row['table_name']}.{row['column_name']}",
                operation=operation,
                changed_fields=changed,
                old_value=_as_json(old),
                new_value=_as_json(new),
                changed_by="athena",
                changed_by_label=actor,
                changed_at=_utcnow(),
            )
        )

    def _read_back(self, conn, kind, entity_id):
        return dict(
            conn.execute(
                sa.select([self.tables[kind]]).where(self._key(kind) == entity_id)
            )
            .mappings()
            .one()
        )

    def create(self, kind, values, actor):
        with self._saving(actor) as conn:
            last_id = self._last_change_id(conn)
            result = conn.execute(self.tables[kind].insert().values(**values))
            entity_id = result.inserted_primary_key[0]
            new = self._read_back(conn, kind, entity_id)
            self._log(conn, kind, entity_id, "INSERT", None, new, actor, last_id)
        return entity_id

    def update(self, kind, entity_id, version, get_values, actor):
        """Save `get_values(current row)`. Columns it leaves out, and columns
        Athena doesn't know, keep their value."""
        with self._saving(actor) as conn:
            old = self._lock(conn, kind, entity_id, version)
            values = {
                key: value
                for key, value in get_values(copy.deepcopy(old)).items()
                if old[key] != value
            }
            if not values:
                return
            last_id = self._last_change_id(conn)
            conn.execute(
                self.tables[kind]
                .update()
                .where(self._key(kind) == entity_id)
                .values(**values, updated_at=_utcnow())
            )
            new = self._read_back(conn, kind, entity_id)
            self._log(conn, kind, entity_id, "UPDATE", old, new, actor, last_id)

    def delete(self, kind, entity_id, version, actor):
        with self._saving(actor) as conn:
            old = self._lock(conn, kind, entity_id, version)
            last_id = self._last_change_id(conn)
            conn.execute(self.tables[kind].delete().where(self._key(kind) == entity_id))
            self._log(conn, kind, entity_id, "DELETE", old, None, actor, last_id)


def _with_measure_keys(row):
    """The row as a dict. Another tool may have saved a measure without a key,
    so it gets one from its position until the metric is next saved."""
    row = dict(row)
    if row.get("cuts"):
        row["cuts"] = [
            measure if measure.get("key") else {**measure, "key": f"unkeyed_{index}"}
            for index, measure in enumerate(row["cuts"])
        ]
    return row


def _as_json(row):
    if row is None:
        return None
    return {
        key: value.isoformat() if isinstance(value, datetime.datetime) else value
        for key, value in row.items()
    }


def merge_measures(current, edited):
    """The measures to save: `edited` in its order, each keeping the details
    Athena doesn't show. Measures left out of `edited` are removed."""
    by_key = {measure["key"]: measure for measure in current}
    merged = []
    for values in edited:
        known = by_key.get(values.get("key"))
        changes = {k: v for k, v in values.items() if k != "key"}
        if known is None:
            merged.append({"key": f"measure_{uuid.uuid4().hex[:12]}", **changes})
            continue
        # A key that is missing and an empty value mean the same thing, so
        # opening and saving a measure doesn't count as an edit.
        changes = {
            k: v
            for k, v in changes.items()
            if known.get(k) != v and (known.get(k) or v)
        }
        merged.append({**known, **changes})
    return merged
