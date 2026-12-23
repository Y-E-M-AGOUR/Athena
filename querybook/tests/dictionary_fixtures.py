"""A dictionary database for tests: a fresh SQLite file, or a schema in the
Postgres at DICTIONARY_TEST_POSTGRES with a trigger that logs changes itself."""

import itertools
import os
import uuid

import sqlalchemy as sa

from app.db import DBSession
from lib.dictionary_store import define_tables
from models.admin import QueryEngine, QueryEngineEnvironment
from models.environment import Environment

POSTGRES_URL = os.environ.get("DICTIONARY_TEST_POSTGRES")
_numbers = itertools.count(1)

# Logs metric edits with the name in app.actor, as a dictionary database may
LOG_TRIGGER = """
create function {schema}.log_metric() returns trigger language plpgsql as $$
begin
  insert into {schema}.dictionary_change_history
    (entity_type, entity_id, entity_name, operation, changed_fields,
     old_value, new_value, changed_by, changed_by_label, changed_at)
  values ('metric', new.metric_id::text, new.name, tg_op,
    (select array_agg(n.key order by n.key) from jsonb_each(to_jsonb(new)) n
      where n.key <> 'updated_at' and tg_op = 'UPDATE'
        and to_jsonb(old) -> n.key is distinct from n.value),
    case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new),
    'trigger', current_setting('app.actor', true), now());
  return new;
end $$;
create trigger log_metric after insert or update on {schema}.dictionary_metrics
  for each row execute function {schema}.log_metric();
"""


def make_dictionary(kind, tmp_path):
    """Create empty dictionary tables. Returns (url, location, engine, tables)."""
    if kind == "postgres":
        schema = f"dictionary_test_{uuid.uuid4().hex[:12]}"
        engine = sa.create_engine(POSTGRES_URL)
        engine.execute(sa.text(f"create schema {schema}"))
        url, location = POSTGRES_URL, f"{schema}.dictionary_"
    else:
        url, location = f"sqlite:///{tmp_path}/dictionary.db", "dictionary_"
        engine = sa.create_engine(url)
    metadata, tables = define_tables(location)
    metadata.create_all(engine)
    if kind == "postgres":
        engine.execute(sa.text(LOG_TRIGGER.format(schema=schema)))
    return url, location, engine, tables


def make_environment(url, location, can_save=True):
    """An Athena environment whose query engine holds the dictionary."""
    number = next(_numbers)
    with DBSession() as session:
        environment = Environment(name=f"dictionary-{number}")
        engine = QueryEngine(
            name=f"dictionary-{number}",
            language="sqlite",
            executor="sqlalchemy",
            executor_params={
                "connection_string": url,
                "dictionary_location": location,
                "write_connection_string": url if can_save else None,
            },
        )
        session.add_all([environment, engine])
        session.flush()
        session.add(
            QueryEngineEnvironment(
                query_engine_id=engine.id, environment_id=environment.id, engine_order=0
            )
        )
        session.commit()
        return environment.id, engine.id
