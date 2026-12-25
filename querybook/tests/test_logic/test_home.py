import pytest
import sqlalchemy as sa

from logic import certification as certification_logic
from logic import dictionary as dictionary_logic
from logic import home as logic
from app.db import DBSession
from logic import quality as quality_logic
from models.quality import RecordEdit
from tests.dictionary_fixtures import make_dictionary, make_environment

MEASURES = [
    {"key": "placed", "label": "Placed", "sql_query": "SELECT 1"},
    {"key": "rate", "label": "Rate", "sql_query": "SELECT 2"},
    {"key": "later", "label": "Not written yet"},
    {"key": "old", "label": "Old", "sql_query": "SELECT 0", "hidden": True},
]


@pytest.fixture(autouse=True)
def no_search_index(monkeypatch):
    monkeypatch.setattr(dictionary_logic, "_update_search", lambda data_doc_id: None)


@pytest.fixture
def home(db_engine, tmp_path):
    url, location, engine, tables = make_dictionary("sqlite", tmp_path)
    engine.execute(
        tables["metric"].insert(), name="Employment", stage="Jobs", cuts=MEASURES
    )
    engine.execute(tables["metric"].insert(), name="Retired", hidden=True)
    engine.execute("create table people (id integer primary key, city text)")
    engine.execute("insert into people values (1, null), (2, null), (3, 'Lima')")
    return make_environment(url, location)[0], engine, tables


def _check(environment_id, name, sql_query):
    check_id = quality_logic.create_check(
        environment_id, {"name": name, "severity": "gap", "sql_query": sql_query}
    )["id"]
    return quality_logic.run_check(environment_id, check_id, "Ana Diaz")


def test_the_summary_counts_what_is_certified_and_what_needs_a_fix(home):
    environment_id, engine, tables = home
    certification_logic.certify(environment_id, 1, "placed", "SELECT 1", "Ana Diaz")
    certification_logic.certify(environment_id, 1, "rate", "SELECT 2", "Ana Diaz")
    changed = [
        {**m, "sql_query": "SELECT 3"} if m["key"] == "rate" else m for m in MEASURES
    ]
    engine.execute(tables["metric"].update().values(cuts=changed))
    _check(environment_id, "No city", "select id from people where city is null")
    _check(environment_id, "Has a city", "select id from people where id > 99")
    _check(environment_id, "Broken", "select nothing from nowhere")
    quality_logic.create_check(
        environment_id,
        {"name": "Never run", "severity": "gap", "sql_query": "select 1"},
    )

    summary = logic.get_summary(environment_id)

    assert summary["dictionary"] == {
        "metrics": 1,
        "measures": 3,
        "certified": 1,
        "needs_review": 1,
    }
    quality = summary["quality"]
    (top,) = quality.pop("top")
    assert quality == {
        "checks": 4,
        "failing_checks": 1,
        "flagged": 2,
        "fixed_this_month": 0,
    }
    assert (top["name"], top["owner_team"], top["flagged"]) == ("No city", None, 2)
    assert summary["access"] == {"teams": 0, "fields": 0}


def test_recent_changes_list_edits_sign_offs_and_fixes_newest_first(home):
    environment_id, _, _ = home
    # Two saves of the same metric by the same person read as one change
    for definition in ("People with a job.", "People with a job now."):
        metric = dictionary_logic.get_metric_detail(environment_id, 1)
        dictionary_logic.update_entry(
            environment_id,
            "metric",
            1,
            metric["version"],
            {"definition": definition},
            "Ana Diaz",
        )
    certification_logic.certify(environment_id, 1, "placed", "SELECT 1", "Ben Ito")
    with DBSession() as session:
        session.add(
            RecordEdit(
                environment_id=environment_id,
                check_name="No city",
                table_name="people",
                key_column="id",
                key_value="1",
                column_name="city",
                old_value="OLD-Lagos",
                new_value="NEW-Lima",
                edited_by="Cy Roe",
            )
        )
        session.commit()

    changes = logic.get_summary(environment_id)["changes"]

    assert [(c["kind"], c["by"], c["what"], c["name"]) for c in changes] == [
        ("fix", "Cy Roe", "fixed", "people.city"),
        ("certification", "Ben Ito", "signed off on a measure of", "Employment"),
        ("dictionary", "Ana Diaz", "changed", "Employment"),
    ]
    assert [c["metric_id"] for c in changes] == [None, 1, 1]
    # A fix is named by its field. The record's values stay in the fix log
    assert "Lagos" not in str(changes) and "Lima" not in str(changes)


def test_the_page_still_loads_when_the_dictionary_cannot_be_read(db_engine, tmp_path):
    url = f"sqlite:///{tmp_path}/empty.db"
    sa.create_engine(url).execute("create table people (id integer primary key)")
    environment_id = make_environment(url, "missing_")[0]
    _check(environment_id, "Everyone", "select id from people")

    summary = logic.get_summary(environment_id)

    assert summary == {
        "dictionary": None,
        "quality": {
            "checks": 1,
            "failing_checks": 0,
            "flagged": 0,
            "fixed_this_month": 0,
            "top": [],
        },
        "access": {"teams": 0, "fields": 0},
        "changes": [],
    }


def test_an_environment_with_no_dictionary_has_only_its_checks(db_engine, tmp_path):
    environment_id = make_environment(f"sqlite:///{tmp_path}/none.db", "")[0]

    assert logic.get_summary(environment_id) == {
        "dictionary": None,
        "quality": {
            "checks": 0,
            "failing_checks": 0,
            "flagged": 0,
            "fixed_this_month": 0,
            "top": [],
        },
        "access": {"teams": 0, "fields": 0},
        "changes": [],
    }
