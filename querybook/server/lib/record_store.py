"""Reads and changes records in the database behind a query engine: the rows
a quality check flags, and the fields an admin fixes.

Reads use the engine's normal connection, inside a transaction that is
never committed. Changes use its separate write connection; without one the
records are view-only."""

import datetime
import json
import math
import re
from typing import Optional

import sqlalchemy as sa
from sqlalchemy.exc import SQLAlchemyError

from lib.dictionary_store import (
    DictionaryError,
    DictionaryUnavailable,
    DictionaryViewOnly,
    get_engine,
    reply_within,
)
from lib.logger import get_logger
from lib.query_analysis.statements import get_statement_ranges

LOG = get_logger(__file__)

QUERY_TIMEOUT_SECONDS = 120
# A colon that SQLAlchemy would read as the start of a parameter
_PARAMETER = re.compile(r"(?<![:\w\\]):(\w+)(?!:)")


class RecordConflict(DictionaryError):
    pass


def get_record_store(params: dict) -> Optional["RecordStore"]:
    """The records behind a query engine's connection settings, or None if
    the engine isn't reached with a connection string."""
    url = (params.get("connection_string") or "").strip()
    if not url:
        return None
    connect_args = json.dumps(params.get("connect_args") or [])
    write_url = (params.get("write_connection_string") or "").strip()
    return RecordStore(
        get_engine(url, connect_args),
        get_engine(write_url, connect_args) if write_url else None,
    )


def as_text(value):
    """A value as it is logged and compared: text, or None when empty."""
    if value is None:
        return None
    if isinstance(value, (datetime.datetime, datetime.date)):
        return value.isoformat()
    return str(value)


def _as_json(value):
    if isinstance(value, float) and not math.isfinite(value):
        # JSON has no NaN or Infinity
        return str(value)
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    return as_text(value)


def as_one_select(sql_query):
    """A check's query, if it is one statement that reads. More than one
    could end the read-only transaction and change records."""
    sql_query = sql_query or ""
    ranges = get_statement_ranges(sql_query)
    if len(ranges) != 1:
        raise DictionaryError("A check's query must be one statement.")
    statement = sql_query[slice(*ranges[0])].strip()
    if not re.match(r"(select|with)\b", statement, re.IGNORECASE):
        raise DictionaryError("A check's query must start with SELECT or WITH.")
    return statement


def _kind(error):
    """An error's type and database code. Its text can quote record values,
    so it stays out of the log."""
    cause = getattr(error, "orig", None) or error
    return f"{type(cause).__name__} {getattr(cause, 'pgcode', None) or ''}".strip()


def _table(table_name, column_names):
    """`table_name` may start with a schema. Names are quoted where needed."""
    schema, _, name = table_name.rpartition(".")
    return sa.table(
        name, *(sa.column(column) for column in column_names), schema=schema or None
    )


class RecordStore:
    def __init__(self, read_engine, write_engine=None):
        # SQLAlchemy 1.4 keeps compiled statements without the schema of a
        # table(), so with its cache a change could reach a table of the
        # same name in another schema
        uncached = {"compiled_cache": None}
        self._read_engine = read_engine.execution_options(**uncached)
        self._write_engine = write_engine and write_engine.execution_options(**uncached)

    @property
    def can_save(self) -> bool:
        return self._write_engine is not None

    def select(self, sql_query, limit):
        """Run a query that only reads. Returns its column names, up to
        `limit` rows, and how many rows it has in all."""
        sql_query = _PARAMETER.sub(r"\\:\1", as_one_select(sql_query))
        try:
            with self._read_engine.connect() as conn, reply_within(
                conn, QUERY_TIMEOUT_SECONDS + 5
            ):
                transaction = conn.begin()
                try:
                    if conn.dialect.name == "postgresql":
                        conn.execute(sa.text("set transaction read only"))
                        conn.execute(
                            sa.text(
                                "set local statement_timeout = "
                                f"'{QUERY_TIMEOUT_SECONDS}s'"
                            )
                        )
                    result = conn.execute(sa.text(sql_query))
                    columns = list(result.keys())
                    rows = result.fetchmany(limit + 1)
                    count = len(rows)
                    if count > limit:
                        # The new line ends a comment on the query's last line
                        count = conn.execute(
                            sa.text(f"select count(*) from ({sql_query}\n) as flagged")
                        ).scalar()
                finally:
                    transaction.rollback()
        except SQLAlchemyError as error:
            LOG.warning("A query on the records failed: %s", _kind(error))
            reason = str(getattr(error, "orig", None) or error).strip()
            raise DictionaryUnavailable(
                f"The database refused the query: {reason.splitlines()[0]}"
            ) from error
        return {
            "columns": columns,
            "rows": [[_as_json(value) for value in row] for row in rows[:limit]],
            "count": count,
        }

    def get_values(self, table_name, key_column, key_value, column_names):
        """One record's values in these columns, as text."""
        table = _table(table_name, [key_column, *column_names])
        query = sa.select([table.c[name] for name in column_names]).where(
            table.c[key_column] == key_value
        )
        try:
            with self._read_engine.connect() as conn:
                rows = conn.execute(query).mappings().all()
        except SQLAlchemyError as error:
            LOG.error("Reading a record failed: %s", _kind(error))
            raise DictionaryUnavailable(
                "Athena can't read this record right now."
            ) from error
        return _only_record(rows, table_name, key_column, key_value)

    def set_values(self, table_name, key_column, key_value, changes, expected, actor):
        """Change one record. `expected` is what each column should hold
        now, as text: if a value has changed meanwhile, nothing is saved.
        Returns the changed columns as the database now holds them."""
        if self._write_engine is None:
            raise DictionaryViewOnly(
                "Nothing was saved. Athena has view-only access to this "
                "database. An admin can add a write connection to its query "
                "engine."
            )
        table = _table(table_name, [key_column, *changes])
        is_record = table.c[key_column] == key_value
        read = sa.select([table.c[name] for name in changes]).where(is_record)
        try:
            with self._write_engine.begin() as conn:
                if conn.dialect.name == "postgresql":
                    # History triggers read the editor's name from here
                    conn.execute(
                        sa.text("select set_config('app.actor', :actor, true)"),
                        {"actor": actor},
                    )
                rows = conn.execute(read.with_for_update()).mappings().all()
                current = _only_record(rows, table_name, key_column, key_value)
                changed = [
                    name for name in changes if current[name] != expected.get(name)
                ]
                if changed:
                    raise RecordConflict(
                        f"Nothing was saved. {', '.join(changed)} changed after "
                        "you opened this record. Open it again."
                    )
                conn.execute(table.update().where(is_record).values(**changes))
                saved = conn.execute(read).mappings().all()
                return _only_record(saved, table_name, key_column, key_value)
        except SQLAlchemyError as error:
            LOG.error("Changing a record failed: %s", _kind(error))
            reason = str(getattr(error, "orig", None) or error).strip()
            raise DictionaryError(
                "Nothing was saved. The database refused the change: "
                f"{reason.splitlines()[0]}"
            ) from error


def _only_record(rows, table_name, key_column, key_value):
    if len(rows) != 1:
        raise DictionaryError(
            f"{table_name} has {len(rows)} records where {key_column} is "
            f"{key_value}, so there is nothing to change."
        )
    return {name: as_text(value) for name, value in rows[0].items()}
