import json

import gevent
import pytest
import sqlalchemy as sa

from app.db import DBSession
from lib import dictionary_store
from lib.dictionary_store import (
    DictionaryConflict,
    DictionaryError,
    DictionaryNotFound,
    DictionaryUnavailable,
    DictionaryViewOnly,
    get_store,
)
from logic import dictionary as logic
from models.datadoc import DataCellQueryExecution, DataDoc
from models.query_execution import QueryExecution
from tests.dictionary_fixtures import POSTGRES_URL, make_dictionary, make_environment

PLACED = {
    "key": "placed",
    "label": "Placed",
    "status": "draft",
    "definition": "Has a job",
    "sql_query": "SELECT 1",
    # Details Athena doesn't show or edit
    "denominator": "Everyone",
    "time_anchors": [{"column": "start_date"}],
    "mappings": [{"table_name": "people", "column_name": "id", "role": "join"}],
}
UNWRITTEN = {"key": "later", "label": "Not written yet", "status": "draft"}


@pytest.fixture(autouse=True)
def no_search_index(monkeypatch):
    monkeypatch.setattr(logic, "_update_search", lambda data_doc_id: None)


@pytest.fixture(
    params=[
        "sqlite",
        pytest.param(
            "postgres",
            marks=pytest.mark.skipif(not POSTGRES_URL, reason="no test Postgres"),
        ),
    ]
)
def dictionary(request, db_engine, tmp_path):
    url, location, engine, tables = make_dictionary(request.param, tmp_path)
    engine.execute(
        tables["metric"].insert(),
        name="Employment",
        stage="Jobs",
        status="confirmed",
        definition="Whether people are **working**.",
        mappings=[{"table_name": "jobs", "column_name": "user_id", "role": "source"}],
        cuts=[PLACED, UNWRITTEN],
    )
    engine.execute(tables["field"].insert(), table_name="jobs", column_name="user_id")
    environment_id, engine_id = make_environment(url, location)

    class Dictionary:
        pass

    d = Dictionary()
    d.url, d.location, d.engine, d.tables = url, location, engine, tables
    d.environment_id, d.engine_id = environment_id, engine_id
    return d


def _detail(d, metric_id=1):
    return logic.get_metric_detail(d.environment_id, metric_id)


def _changes(d):
    return logic.get_metric_changes(d.environment_id, 1)


def _save(d, values=None, measures=None, version=None, actor="Ana"):
    logic.update_entry(
        d.environment_id,
        "metric",
        1,
        version or _detail(d)["version"],
        values or {},
        actor,
        measures=measures,
    )


def _stored_measures(d):
    return d.engine.execute(sa.select([d.tables["metric"].c.cuts])).scalar()


def test_reads_what_the_database_holds_now(dictionary):
    assert _detail(dictionary)["name"] == "Employment"

    dictionary.engine.execute(dictionary.tables["metric"].update().values(name="Jobs"))

    assert _detail(dictionary)["name"] == "Jobs"
    assert logic.get_overview(dictionary.environment_id)["metrics"][0]["name"] == "Jobs"


def test_waiting_for_postgres_does_not_hold_up_other_requests(dictionary):
    store = logic.find_store(dictionary.environment_id)
    if store._read_engine.dialect.name != "postgresql":
        pytest.skip("only Postgres is waited on")
    finished = []

    def slow_read():
        with store._reading() as conn:
            conn.execute(sa.text("select pg_sleep(0.3)"))
        finished.append("slow read")

    read = gevent.spawn(slow_read)
    gevent.sleep(0.05)
    finished.append("other request")
    read.join()

    assert finished == ["other request", "slow read"]


def test_columns_come_from_the_metric_and_its_measures(dictionary):
    assert [
        (c["table_name"], c["column_name"]) for c in _detail(dictionary)["columns"]
    ] == [("jobs", "user_id"), ("people", "id")]
    table = logic.get_table_dictionary(dictionary.environment_id, "people")
    assert [m["name"] for m in table["metrics"]] == ["Employment"]


def test_saving_a_measure_keeps_the_details_athena_does_not_show(dictionary):
    measures = _detail(dictionary)["measures"]
    measures[0]["label"] = "Placed (ever)"

    _save(dictionary, measures=measures)

    assert _stored_measures(dictionary) == [
        {**PLACED, "label": "Placed (ever)"},
        UNWRITTEN,
    ]


def test_saves_measures_added_removed_and_reordered(dictionary):
    placed, _ = _detail(dictionary)["measures"]

    _save(dictionary, measures=[{"label": "Retained", "status": "draft"}, placed])

    measures = _detail(dictionary)["measures"]
    assert [m["label"] for m in measures] == ["Retained", "Placed"]
    assert _changes(dictionary)[0]["changes"] == [
        "measure:Not written yet:removed",
        "measure:Retained:added",
    ]


def test_each_save_is_logged_once_with_the_editor(dictionary):
    _save(dictionary, {"owner": "Sam", "status": "needs_review"}, actor="Ana Diaz")

    (change,) = [c for c in _changes(dictionary) if c["changes"] != ["added"]]
    assert change["changed_by"] == "Ana Diaz"
    assert sorted(change["changes"]) == ["owner", "status"]
    assert change["status"] == "needs_review"


def test_saving_without_edits_changes_nothing(dictionary):
    before, changes = _detail(dictionary), _changes(dictionary)

    _save(dictionary, {"owner": ""}, measures=before["measures"])

    assert _detail(dictionary)["version"] == before["version"]
    assert _changes(dictionary) == changes
    assert _stored_measures(dictionary) == [PLACED, UNWRITTEN]


def test_refuses_to_overwrite_someone_elses_edit(dictionary):
    opened = _detail(dictionary)["version"]
    _save(dictionary, {"owner": "Sam"})

    with pytest.raises(DictionaryConflict):
        _save(dictionary, {"owner": "Ana"}, version=opened)

    assert _detail(dictionary)["owner"] == "Sam"


def test_view_only_dictionary_saves_nothing(dictionary):
    environment_id, _ = make_environment(
        dictionary.url, dictionary.location, can_save=False
    )
    detail = logic.get_metric_detail(environment_id, 1)
    assert detail["can_save"] is False

    with pytest.raises(DictionaryViewOnly, match="Nothing was saved"):
        logic.update_entry(
            environment_id, "metric", 1, detail["version"], {"owner": "Ana"}, "Ana"
        )

    assert _detail(dictionary)["owner"] is None


def test_unreachable_dictionary_is_an_error_not_an_empty_list(db_engine):
    environment_id, _ = make_environment("sqlite:////no/such/folder/x.db", "d_")

    with pytest.raises(DictionaryUnavailable):
        logic.get_overview(environment_id)


@pytest.mark.parametrize(
    "kind,values,edit",
    [
        ("metric", {"name": "Retention"}, {"hidden": True}),
        ("segment", {"name": "Completers"}, {"status": "ready"}),
        (
            "field",
            {"table_name": "jobs", "column_name": "title"},
            {"description": "Job title"},
        ),
    ],
)
def test_entries_can_be_added_edited_and_removed(dictionary, kind, values, edit):
    environment_id = dictionary.environment_id
    entry_id = logic.create_entry(environment_id, kind, values, "Ana")
    store = logic.find_store(environment_id)
    version = logic._entry(kind, store.get(kind, entry_id))["version"]

    logic.update_entry(environment_id, kind, entry_id, version, edit, "Ana")

    entry = logic._entry(kind, store.get(kind, entry_id))
    assert {**values, **edit}.items() <= entry.items()
    logic.delete_entry(environment_id, kind, entry_id, entry["version"], "Ana")
    with pytest.raises(DictionaryNotFound):
        store.get(kind, entry_id)
    history = store.get_history(kind, entry_id)
    assert [row["operation"] for row in history] == ["DELETE", "UPDATE", "INSERT"]
    assert {row["changed_by_label"] for row in history} == {"Ana"}


def test_duplicate_names_are_refused(dictionary):
    logic.create_entry(dictionary.environment_id, "segment", {"name": "A"}, "Ana")
    with pytest.raises(DictionaryError, match="already has"):
        logic.create_entry(dictionary.environment_id, "segment", {"name": "A"}, "Ana")


def _open_notebook(d, session):
    doc_id = logic.get_or_create_notebook(
        d.environment_id, 1, 1, d.engine_id, public=True, session=session
    )
    return DataDoc.get(id=doc_id, session=session)


def test_notebook_is_made_once_and_follows_edits_made_anywhere(dictionary):
    with DBSession() as session:
        doc = _open_notebook(dictionary, session)
        assert [c.cell_type.name for c in doc.cells] == ["text", "query"]
        first_block = json.loads(doc.cells[0].context)["blocks"][0]
        assert first_block["text"] == "Whether people are working."
        assert first_block["inlineStyleRanges"] == [
            {"offset": 19, "length": 7, "style": "BOLD"}
        ]

        # An edit outside Athena
        dictionary.engine.execute(
            dictionary.tables["metric"]
            .update()
            .values(
                cuts=[
                    {**PLACED, "sql_query": "SELECT 3"},
                    {**UNWRITTEN, "sql_query": "SELECT 4"},
                ],
                updated_at=(
                    sa.func.now()
                    if dictionary.engine.dialect.name == "postgresql"
                    else sa.text("'2030-01-01 00:00:00.000000'")
                ),
            )
        )
        assert _open_notebook(dictionary, session).id == doc.id
        session.refresh(doc)
        assert [c.context for c in doc.cells[1:]] == ["SELECT 3", "SELECT 4"]
        assert logic.get_notebook_by_data_doc_id(doc.id, session=session).metric_id == 1


def test_a_notebook_problem_does_not_make_a_saved_edit_fail(dictionary, monkeypatch):
    with DBSession() as session:
        _open_notebook(dictionary, session)

    def fail(data_doc_id):
        raise ConnectionError("search is down")

    monkeypatch.setattr(logic, "_update_search", fail)

    _save(dictionary, {"owner": "Sam"})

    assert _detail(dictionary)["owner"] == "Sam"


def test_an_unreachable_postgres_fails_quickly(monkeypatch):
    monkeypatch.setattr(dictionary_store, "CONNECT_TIMEOUT_SECONDS", 1)
    # 10.255.255.1 never answers
    store = get_store(
        {
            "connection_string": "postgresql://10.255.255.1/c",
            "dictionary_location": "d_",
        }
    )
    with gevent.Timeout(4):
        with pytest.raises(DictionaryUnavailable):
            store.list("metric")


def test_a_notebook_problem_does_not_make_a_removal_fail(dictionary, monkeypatch):
    def fail(*args, **kwargs):
        raise ConnectionError("Athena's database is down")

    version = _detail(dictionary)["version"]
    monkeypatch.setattr(logic, "get_notebook", fail)

    logic.delete_entry(dictionary.environment_id, "metric", 1, version, "Ana")

    with pytest.raises(DictionaryNotFound):
        logic.find_store(dictionary.environment_id).get("metric", 1)


def test_a_measure_saved_elsewhere_without_a_key_can_be_opened_and_edited(dictionary):
    dictionary.engine.execute(
        dictionary.tables["metric"]
        .update()
        .values(cuts=[PLACED, {"label": "Hired", "status": "draft", "extra": 1}])
    )
    measures = _detail(dictionary)["measures"]
    assert [m["label"] for m in measures] == [PLACED["label"], "Hired"]

    measures[1]["label"] = "Hired full time"
    _save(dictionary, {}, measures=measures)

    placed, hired = _stored_measures(dictionary)
    assert placed == PLACED
    assert hired["label"] == "Hired full time"
    assert hired["extra"] == 1


@pytest.mark.skipif(not POSTGRES_URL, reason="needs DICTIONARY_TEST_POSTGRES")
def test_only_the_dictionary_gives_up_on_a_silent_postgres(monkeypatch):
    monkeypatch.setattr(dictionary_store, "REPLY_TIMEOUT_SECONDS", 0.3)
    store = get_store({"connection_string": POSTGRES_URL, "dictionary_location": "d_"})
    sleep = sa.text("select 1 from pg_sleep(1)")

    with pytest.raises(sa.exc.OperationalError, match="didn't answer"):
        store._read_engine.execute(sleep)

    assert sa.create_engine(POSTGRES_URL).execute(sleep).scalar() == 1


def test_reopening_a_notebook_keeps_a_persons_own_changes(dictionary):
    with DBSession() as session:
        doc = _open_notebook(dictionary, session)
        logic.datadoc_logic.update_data_cell(
            doc.cells[1].id, context="SELECT 99", commit=False, session=session
        )
        session.commit()

        _open_notebook(dictionary, session)

        session.refresh(doc)
        assert doc.cells[1].context == "SELECT 99"


def test_runs_count_recent_executions_of_each_measure_cell(dictionary):
    with DBSession() as session:
        doc = _open_notebook(dictionary, session)
        for _ in range(2):
            execution = QueryExecution(
                query="SELECT 1", engine_id=dictionary.engine_id, uid=1
            )
            session.add(execution)
            session.flush()
            session.add(
                DataCellQueryExecution(
                    query_execution_id=execution.id, data_cell_id=doc.cells[1].id
                )
            )
        session.commit()

    assert [m["runs"] for m in _detail(dictionary)["measures"]] == [2, 0]
