"""What Ask Claude hands over: the definitions that match a question, and
nothing that came out of a record."""

import json

import pytest

from app.db import DBSession
from logic import ask as logic
from logic import certification as certification_logic
from logic import quality as quality_logic
from models.quality import RecordEdit
from models.admin import QueryEngine
from models.metastore import DataSchema, DataTable
from models.schema_graph import DataTableRelationship
from tests.dictionary_fixtures import make_dictionary, make_environment

COUNT_SQL = "SELECT count(*) FROM people WHERE cohort IS NOT NULL"
UNSIGNED_SQL = "SELECT avg(weeks) FROM people -- not signed off"
# Things that came out of records or results. None may reach Claude.
SECRETS = ("RESULT-4821", "ROW-Dana-Okafor", "OLD-Lagos", "NEW-Lima", "OWNER-Sam")


@pytest.fixture
def dictionary(db_engine, tmp_path):
    """A dictionary in the same database as the records it describes."""
    url, location, engine, tables = make_dictionary("sqlite", tmp_path)
    engine.execute(
        tables["metric"].insert(),
        name="Enrollment",
        stage="Program",
        owner_person="OWNER-Sam",
        definition="People who joined a cohort.",
        base_population="Everyone who applied.",
        caveats="Counts a person once.",
        mappings=[{"table_name": "people", "column_name": "cohort", "role": "filter"}],
        cuts=[
            {
                "key": "enrolled",
                "label": "Enrolled people",
                "definition": "How many joined.",
                "sql_query": COUNT_SQL,
                "last_result": "RESULT-4821",
                "mappings": [{"table_name": "cohorts", "column_name": "id"}],
            },
            {"key": "weeks", "label": "Weeks enrolled", "sql_query": UNSIGNED_SQL},
            {
                "key": "old",
                "label": "Enrolled, old count",
                "sql_query": "SELECT 'HIDDEN-MEASURE'",
                "hidden": True,
            },
        ],
    )
    engine.execute(
        tables["metric"].insert(),
        name="Employment",
        stage="Jobs",
        definition="People with a job after the program.",
    )
    engine.execute(
        tables["metric"].insert(),
        name="Enrollment, retired",
        stage="Program",
        hidden=True,
        definition="HIDDEN-METRIC",
    )
    engine.execute(
        tables["segment"].insert(),
        name="Enrollment year",
        description="The year someone joined.",
        table_name="people",
        column_name="joined_year",
    )
    engine.execute("create table people (id integer primary key, city text)")
    engine.execute("insert into people values (1, 'ROW-Dana-Okafor')")
    environment_id, engine_id = make_environment(url, location)
    return environment_id, engine_id, engine, tables


def _ask(dictionary, question="How many people are enrolled?"):
    return logic.get_context(dictionary[0], question)


def test_a_question_finds_the_definitions_that_match(dictionary):
    context = _ask(dictionary)

    (metric,) = context["metrics"]
    assert metric["name"] == "Enrollment"
    assert metric["tables"] == [
        {"table_name": "people", "columns": ["cohort (filter)"]},
        {"table_name": "cohorts", "columns": ["id"]},
    ]
    prompt = context["prompt"]
    assert prompt.startswith("How many people are enrolled?\n\n")
    for text in (
        "## Enrollment (Program)",
        "Definition: People who joined a cohort.",
        "Who is counted: Everyone who applied.",
        "Caveats: Counts a person once.",
        "Table people: cohort (filter)",
        "- Enrollment year (people.joined_year): The year someone joined.",
    ):
        assert text in prompt
    assert "Employment" not in prompt


def test_only_sql_that_is_signed_off_is_passed_along(dictionary):
    certification_logic.certify(dictionary[0], 1, "enrolled", COUNT_SQL, "Ana Diaz")

    context = _ask(dictionary)

    measures = {m["key"]: m for m in context["metrics"][0]["measures"]}
    assert (measures["enrolled"]["certified"], measures["enrolled"]["sql_query"]) == (
        True,
        COUNT_SQL,
    )
    assert (measures["weeks"]["certified"], measures["weeks"]["sql_query"]) == (
        False,
        None,
    )
    assert (
        "- Measure Enrolled people (certified): How many joined." in context["prompt"]
    )
    assert f"```sql\n{COUNT_SQL}\n```" in context["prompt"]
    assert "- Measure Weeks enrolled (not certified yet)" in context["prompt"]
    assert UNSIGNED_SQL not in json.dumps(context)


def test_sql_that_changed_after_its_sign_off_is_left_out(dictionary):
    environment_id, _, engine, tables = dictionary
    certification_logic.certify(environment_id, 1, "enrolled", COUNT_SQL, "Ana Diaz")
    engine.execute(
        tables["metric"]
        .update()
        .where(tables["metric"].c.metric_id == 1)
        .values(
            cuts=[
                {"key": "enrolled", "label": "Enrolled people", "sql_query": "SELECT 2"}
            ]
        )
    )

    context = _ask(dictionary)

    (measure,) = context["metrics"][0]["measures"]
    assert (measure["certified"], measure["sql_query"]) == (False, None)
    assert "SELECT 2" not in context["prompt"] and COUNT_SQL not in context["prompt"]


def test_nothing_from_a_record_or_a_result_is_sent(dictionary):
    environment_id, _, engine, _ = dictionary
    certification_logic.certify(environment_id, 1, "enrolled", COUNT_SQL, "Ana Diaz")
    # A check that has run and flagged a record, and a fix in the log
    check_id = quality_logic.create_check(
        environment_id,
        {
            "name": "Enrollment with no city",
            "metric_name": "Enrollment",
            "severity": "gap",
            "sql_query": "select id, city from people",
        },
    )["id"]
    quality_logic.run_check(environment_id, check_id, "Ana Diaz")
    with DBSession() as session:
        session.add(
            RecordEdit(
                environment_id=environment_id,
                check_name="Enrollment with no city",
                table_name="people",
                key_column="id",
                key_value="1",
                column_name="city",
                old_value="OLD-Lagos",
                new_value="NEW-Lima",
                edited_by="Ana Diaz",
            )
        )
        session.commit()

    sent = json.dumps(_ask(dictionary, "enrollment people city enrolled"))

    assert "Enrollment" in sent
    assert [secret for secret in SECRETS if secret in sent] == []


def test_hidden_metrics_and_measures_are_left_out(dictionary):
    sent = json.dumps(_ask(dictionary, "enrollment retired old count"))

    assert "HIDDEN-METRIC" not in sent and "HIDDEN-MEASURE" not in sent
    assert "retired" not in sent.replace("enrollment retired old count", "")


def test_a_question_that_matches_nothing_says_so(dictionary):
    context = _ask(dictionary, "What is the weather?")

    assert context["metrics"] == []
    assert context["prompt"] == f"What is the weather?\n\n{logic.NOTHING_FOUND}"


def test_the_best_match_comes_first_and_the_list_is_short(dictionary):
    _, _, engine, tables = dictionary
    for number in range(logic.MAX_METRICS + 2):
        engine.execute(
            tables["metric"].insert(),
            name=f"Jobs report {number}",
            stage="Jobs",
            definition="People enrolled in a job programme.",
        )

    context = _ask(dictionary, "enrolled people by job")

    names = [metric["name"] for metric in context["metrics"]]
    # Its name and measures match, which beats a mention in a definition
    assert names[0] == "Enrollment"
    assert len(names) == logic.MAX_METRICS


def test_tables_come_with_how_they_link(dictionary):
    environment_id, engine_id, _, _ = dictionary
    metastore_id = 7300
    with DBSession() as session:
        session.query(QueryEngine).get(engine_id).metastore_id = metastore_id
        schema = DataSchema(name="main", metastore_id=metastore_id)
        session.add(schema)
        session.flush()
        ids = {}
        for name in ("people", "cohorts", "visits"):
            table = DataTable(name=name, schema_id=schema.id)
            session.add(table)
            session.flush()
            ids[name] = table.id
        for source, column in (("people", "cohort_id"), ("visits", "cohort_id")):
            session.add(
                DataTableRelationship(
                    metastore_id=metastore_id,
                    from_table_id=ids[source],
                    from_columns=[column],
                    to_table_id=ids["cohorts"],
                    to_columns=["id"],
                    kind="fk",
                )
            )
        session.commit()

    context = _ask(dictionary)

    # visits isn't a table the metric reads, so its link is left out
    assert context["prompt"].endswith(
        "## How the tables link\n- main.people.cohort_id = main.cohorts.id"
    )
