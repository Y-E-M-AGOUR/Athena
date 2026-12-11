import itertools
import json

import pytest

from app.db import DBSession
from logic import dictionary as logic
from models.datadoc import DataCellQueryExecution
from models.dictionary import DictionaryChange
from models.query_execution import QueryExecution

# The sqlite test database lives for the whole session, so each test uses
# its own environment id.
_environment_ids = itertools.count(1000)

DICTIONARY = {
    "metrics": [
        {
            "name": "Employment",
            "area": "Jobs",
            "status": "confirmed",
            "definition": "Whether builders are **working**.",
            "measures": [
                {"label": "Placed", "status": "draft", "sql_query": "SELECT 1"},
                {"label": "Not written yet", "status": "unknown"},
            ],
            "columns": [
                {"table_name": "jobs", "column_name": "user_id", "role": "source"},
                {"table_name": "jobs", "column_name": None, "role": "source"},
            ],
        }
    ],
    "fields": [
        {"table_name": "jobs", "column_name": "user_id", "description": "Who"},
    ],
    "segments": [{"name": "Completers", "status": "ready"}],
}


@pytest.fixture(autouse=True)
def no_search_index(monkeypatch):
    for name in ("update_es_data_doc_by_id", "update_es_queries_by_datadoc_id"):
        monkeypatch.setattr(logic.datadoc_logic, name, lambda *args, **kwargs: None)


@pytest.fixture
def environment_id(db_engine):
    environment_id = next(_environment_ids)
    logic.import_dictionary(environment_id, DICTIONARY)
    return environment_id


def _metric(environment_id, session):
    (summary,) = logic.get_metrics(environment_id, session=session)
    return logic.get_metric_by_id(summary["id"], session=session)


def _measures(metric):
    return [
        {key: getattr(m, key) for key in ("id",) + logic.MEASURE_FIELDS}
        for m in metric.measures
    ]


def _changes(metric, session):
    return {
        (c.field, c.old_value, c.new_value)
        for c in session.query(DictionaryChange).filter_by(metric_id=metric.id)
    }


def test_import_loads_everything_and_skips_existing_entries(environment_id):
    with DBSession() as session:
        metric = _metric(environment_id, session)
        assert [m.label for m in metric.measures] == ["Placed", "Not written yet"]
        # Unknown statuses fall back to draft
        assert [m.status for m in metric.measures] == ["draft", "draft"]
        assert len(metric.columns) == 2
        logic.update_metric(metric.id, 1, {"team": "Jobs"}, session=session)

    counts = logic.import_dictionary(environment_id, DICTIONARY)

    assert counts == {"metrics": 0, "fields": 0, "segments": 0, "skipped": 3}
    with DBSession() as session:
        # A re-import never overwrites an edit made in Athena
        assert _metric(environment_id, session).team == "Jobs"
        assert len(logic.get_segments(environment_id, session=session)) == 1
        assert logic.get_field_tables(environment_id, session=session) == [
            {"table_name": "jobs", "count": 1}
        ]


def test_update_logs_each_changed_value(environment_id):
    with DBSession() as session:
        metric = _metric(environment_id, session)
        logic.update_metric(
            metric.id,
            1,
            {"owner": "Ana", "status": "confirmed", "is_north_star": True},
            session=session,
        )

        assert _changes(metric, session) == {
            ("owner", None, "Ana"),
            ("is_north_star", "False", "True"),
        }
        assert metric.updated_by == 1


def test_update_adds_removes_and_reorders_measures(environment_id):
    with DBSession() as session:
        metric = _metric(environment_id, session)
        placed, unwritten = _measures(metric)
        logic.update_metric(
            metric.id,
            1,
            {},
            measures=[
                {"label": "Retained", "status": "draft", "sql_query": "SELECT 2"},
                {**placed, "label": "Placed (ever)"},
            ],
            session=session,
        )

        assert [(m.label, m.position) for m in metric.measures] == [
            ("Retained", 0),
            ("Placed (ever)", 1),
        ]
        assert _changes(metric, session) == {
            ("measure:Not written yet:removed", None, None),
            ("measure:Retained:added", None, None),
            ("measure:Placed:label", "Placed", "Placed (ever)"),
        }


def test_notebook_is_made_once_and_follows_edits(environment_id):
    with DBSession() as session:
        metric = _metric(environment_id, session)
        doc = logic.get_or_create_notebook(
            metric, 1, engine_id=1, public=True, session=session
        )
        assert (
            logic.get_or_create_notebook(
                metric, 1, engine_id=1, public=True, session=session
            ).id
            == doc.id
        )
        assert [c.cell_type.name for c in doc.cells] == ["text", "query"]
        first_block = json.loads(doc.cells[0].context)["blocks"][0]
        assert first_block["text"] == "Whether builders are working."
        assert first_block["inlineStyleRanges"] == [
            {"offset": 21, "length": 7, "style": "BOLD"}
        ]

        placed, unwritten = _measures(metric)
        logic.update_metric(
            metric.id,
            1,
            {},
            measures=[
                {**placed, "sql_query": "SELECT 3"},
                {**unwritten, "sql_query": "SELECT 4"},
            ],
            session=session,
        )
        session.refresh(doc)

        assert [c.context for c in doc.cells[1:]] == ["SELECT 3", "SELECT 4"]
        assert doc.cells[2].meta == {"title": "Not written yet", "engine": 1}
        assert logic.get_metric_by_data_doc_id(doc.id, session=session) == metric


def test_runs_count_recent_executions_of_each_measure_cell(environment_id):
    with DBSession() as session:
        metric = _metric(environment_id, session)
        logic.get_or_create_notebook(
            metric, 1, engine_id=1, public=True, session=session
        )
        placed = metric.measures[0]
        for _ in range(2):
            execution = QueryExecution(query="SELECT 1", engine_id=1, uid=1)
            session.add(execution)
            session.flush()
            session.add(
                DataCellQueryExecution(
                    query_execution_id=execution.id,
                    data_cell_id=placed.data_cell_id,
                )
            )
        session.commit()

        detail = logic.get_metric_detail(metric, session=session)

        assert [m["runs"] for m in detail["measures"]] == [2, 0]


@pytest.mark.parametrize(
    "values",
    [
        {"environment_id": 1},  # not an editable field
        {"name": "  "},
        {"status": "done"},
        {"measures": [{"label": "Placed", "status": "done"}]},
        {"measures": [{"label": ""}]},
    ],
)
def test_api_rejects_invalid_edits_before_saving(monkeypatch, values):
    from app.datasource import RequestException
    from datasources import dictionary as dictionary_ds

    def fail_if_saved(*args, **kwargs):
        raise AssertionError("invalid edit reached the database")

    monkeypatch.setattr(dictionary_ds, "DBSession", fail_if_saved)

    with pytest.raises(RequestException):
        dictionary_ds.update_metric.__raw__(metric_id=1, **values)


def test_api_lets_valid_edits_through(monkeypatch):
    from datasources import dictionary as dictionary_ds

    def reached_database(*args, **kwargs):
        raise LookupError("reached the database")

    monkeypatch.setattr(dictionary_ds, "DBSession", reached_database)

    with pytest.raises(LookupError):
        dictionary_ds.update_metric.__raw__(
            metric_id=1,
            status="confirmed",
            measures=[{"label": "Placed", "status": "draft"}],
        )
