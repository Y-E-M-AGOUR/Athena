import itertools

import pytest

from app.db import DBSession
from logic import schema_graph as logic
from logic.schema_graph import ForeignKey, SchemaGraphMetadata
from models.dictionary import DictionaryMetric, DictionaryMetricColumn
from models.metastore import DataSchema, DataTable, DataTableColumn

# The sqlite test database lives for the whole session, so each test uses
# its own metastore and environment ids.
_ids = itertools.count(2000)

# schema -> table -> columns. "hidden" stands for a table the metastore's
# allow/deny list kept out of Athena, so it is never synced.
SYNCED = {
    "public": {
        "users": ["id", "email"],
        "cohorts": ["id", "name"],
        "enrollments": ["id", "user_id", "cohort_id", "created_by_id"],
        "companies": ["id", "name"],
        "jobs": ["id", "company_id", "hidden_id"],
    },
    "ops": {"users": ["id", "user_id"], "notes": ["id", "user_id"]},
}


def _metadata(**overrides):
    metadata = SchemaGraphMetadata(
        primary_keys={
            ("public", "users"): ["id"],
            ("public", "cohorts"): ["id"],
            ("public", "enrollments"): ["id"],
            ("public", "companies"): ["id"],
            ("public", "jobs"): ["id"],
            ("ops", "users"): ["id"],
            ("ops", "notes"): ["id"],
        },
        foreign_keys=[
            ForeignKey(
                ("public", "enrollments"),
                ("cohort_id",),
                ("public", "cohorts"),
                ("id",),
            ),
            ForeignKey(
                ("public", "jobs"), ("hidden_id",), ("public", "hidden"), ("id",)
            ),
        ],
        row_estimates={("public", "users"): 42},
        size_bytes={("public", "users"): 8192},
    )
    for key, value in overrides.items():
        setattr(metadata, key, value)
    return metadata


@pytest.fixture
def metastore_id(db_engine):
    metastore_id = next(_ids)
    with DBSession() as session:
        for schema_name, tables in SYNCED.items():
            schema = DataSchema(name=schema_name, metastore_id=metastore_id)
            session.add(schema)
            session.flush()
            for table_name, columns in tables.items():
                table = DataTable(name=table_name, schema_id=schema.id)
                session.add(table)
                session.flush()
                for column in columns:
                    session.add(DataTableColumn(name=column, table_id=table.id))
        session.commit()
    return metastore_id


def _graph(metastore_id):
    graph = logic.get_schema_graph(metastore_id)
    names = {t["id"]: f"{t['schema']}.{t['name']}" for t in graph["tables"]}
    links = {
        (
            names[r["from_table_id"]],
            tuple(r["from_columns"]),
            names[r["to_table_id"]],
            r["kind"],
        )
        for r in graph["relationships"]
    }
    return graph, names, links


def test_save_keeps_declared_keys_and_infers_undeclared_links(metastore_id):
    logic.save_schema_graph(metastore_id, _metadata())
    graph, _, links = _graph(metastore_id)

    assert links == {
        ("public.enrollments", ("cohort_id",), "public.cohorts", "fk"),
        ("public.enrollments", ("user_id",), "public.users", "inferred"),
        ("public.jobs", ("company_id",), "public.companies", "inferred"),
        # A target in the same schema wins over the default schema
        ("ops.notes", ("user_id",), "ops.users", "inferred"),
        # A table never points at itself by name
        ("ops.users", ("user_id",), "public.users", "inferred"),
    }
    public_users = next(
        t for t in graph["tables"] if (t["schema"], t["name"]) == ("public", "users")
    )
    assert public_users["primary_key"] == ["id"]
    assert (public_users["row_estimate"], public_users["size_bytes"]) == (42, 8192)
    assert [c["name"] for c in public_users["columns"]] == ["id", "email"]
    assert graph["synced_at"] is not None


def test_save_replaces_the_previous_graph(metastore_id):
    logic.save_schema_graph(metastore_id, _metadata())
    logic.save_schema_graph(metastore_id, _metadata(foreign_keys=[]))
    _, _, links = _graph(metastore_id)

    assert ("public.enrollments", ("cohort_id",), "public.cohorts", "fk") not in links
    # cohort_id is no longer declared, so it is now inferred
    assert ("public.enrollments", ("cohort_id",), "public.cohorts", "inferred") in links
    assert len(links) == 5


def test_unsynced_metastore_has_an_empty_graph(db_engine):
    graph = logic.get_schema_graph(next(_ids))
    assert graph == {"synced_at": None, "tables": [], "relationships": []}


@pytest.mark.parametrize(
    "column, target_names, expected",
    [
        ("user_id", [("public", "users")], ("public", "users")),
        ("company_id", [("public", "companies")], ("public", "companies")),
        ("box_id", [("public", "boxes")], ("public", "boxes")),
        ("cohort_id", [("public", "cohort")], ("public", "cohort")),
        # No table called "created_by"
        ("created_by_id", [("public", "users")], None),
        # Only the default schema breaks a tie between other schemas
        ("user_id", [("a", "users"), ("b", "users")], None),
        ("user_id", [("a", "users"), ("public", "users")], ("public", "users")),
    ],
)
def test_infer_relationships_matches_names(column, target_names, expected):
    table_names = {1: ("src", "source")}
    primary_keys = {1: ["id"]}
    for i, name in enumerate(target_names, start=10):
        table_names[i] = name
        primary_keys[i] = ["id"]

    links = logic.infer_relationships(
        table_names, {1: [column]}, primary_keys, declared=[]
    )

    if expected is None:
        assert links == []
    else:
        ((_, _, target, pk_column),) = links
        assert (table_names[target], pk_column) == (expected, "id")


def test_infer_relationships_skips_declared_composite_and_own_key():
    table_names = {1: ("public", "users"), 2: ("public", "teams"), 3: ("public", "x")}
    columns = {1: ["user_id", "team_id"], 3: ["team_id", "user_id"]}
    primary_keys = {1: ["user_id"], 2: ["org_id", "team_id"]}

    links = logic.infer_relationships(
        table_names, columns, primary_keys, declared=[(3, "user_id")]
    )

    # users.user_id would point at its own table; teams has a composite key;
    # x.user_id is already a declared FK
    assert links == []


def test_core_tables_resolve_plain_and_qualified_names(metastore_id):
    environment_id = next(_ids)
    with DBSession() as session:
        for name, area, tables in [
            ("Enrolled", "Program", ["enrollments", "users"]),
            ("Placed", "Jobs", ["ops.notes", "jobs", "users", "missing"]),
        ]:
            metric = DictionaryMetric(
                environment_id=environment_id, name=name, area=area
            )
            session.add(metric)
            session.flush()
            for table_name in tables:
                session.add(
                    DictionaryMetricColumn(metric_id=metric.id, table_name=table_name)
                )
        session.commit()

    _, names, _ = _graph(metastore_id)
    core = logic.get_core_tables(metastore_id, environment_id)
    metrics_by_table = {
        names[t["table_id"]]: [(m["name"], m["area"]) for m in t["metrics"]]
        for t in core["tables"]
    }

    assert metrics_by_table == {
        "public.enrollments": [("Enrolled", "Program")],
        # Plain "users" means public.users even though ops.users exists
        "public.users": [("Enrolled", "Program"), ("Placed", "Jobs")],
        "public.jobs": [("Placed", "Jobs")],
        "ops.notes": [("Placed", "Jobs")],
    }
    assert core["unmatched"] == ["missing"]


def _rel(a, b, kind="fk"):
    return {
        "from_table_id": a,
        "from_columns": ["x"],
        "to_table_id": b,
        "to_columns": ["id"],
        "kind": kind,
    }


def test_plan_joins_adds_tables_in_between():
    plan = logic.plan_joins([1, 3], [_rel(1, 2), _rel(3, 2), _rel(4, 1)])
    assert plan["from_table_id"] == 1
    assert [j["table_id"] for j in plan["joins"]] == [2, 3]


def test_plan_joins_prefers_declared_links_over_a_shorter_inferred_path():
    relationships = [_rel(1, 2), _rel(2, 3), _rel(1, 3, kind="inferred")]
    plan = logic.plan_joins([1, 3], relationships)
    assert [j["relationship"]["kind"] for j in plan["joins"]] == ["fk", "fk"]


def test_plan_joins_uses_inferred_links_when_needed():
    plan = logic.plan_joins([1, 3], [_rel(1, 2), _rel(3, 2, kind="inferred")])
    assert [j["table_id"] for j in plan["joins"]] == [2, 3]


def test_plan_joins_reports_disconnected_tables():
    assert logic.plan_joins([1, 5], [_rel(1, 2)]) is None


def test_unreadable_columns_round_trip(metastore_id):
    logic.save_schema_graph(
        metastore_id, _metadata(unreadable_columns={("public", "users"): ["email"]})
    )

    tables = {
        (t["schema"], t["name"]): t
        for t in logic.get_schema_graph(metastore_id)["tables"]
    }
    assert tables[("public", "users")]["unreadable_columns"] == ["email"]
    assert tables[("ops", "users")]["unreadable_columns"] == []
    assert logic.get_unreadable_columns(tables[("public", "users")]["id"]) == ["email"]
    assert logic.get_unreadable_columns(-1) == []
