import pytest

from logic import certification as logic
from logic import dictionary as dictionary_logic
from tests.dictionary_fixtures import make_dictionary, make_environment

RATE_SQL = "SELECT count(*) FILTER (WHERE placed) * 1.0 / count(*)\nFROM people"
MEASURES = [
    {
        "key": "placed",
        "label": "Placed",
        "status": "confirmed",
        "sql_query": "SELECT 1",
    },
    {
        "key": "rate",
        "label": "Placement rate",
        "status": "draft",
        "sql_query": RATE_SQL,
    },
    {"key": "later", "label": "Not written yet", "status": "draft"},
    {
        "key": "old",
        "label": "Old",
        "status": "draft",
        "sql_query": "SELECT 0",
        "hidden": True,
    },
]


def _claude_query(measure, sql, query_id=None, metric="Employment"):
    return {
        "id": query_id or measure.lower().replace(" ", "-"),
        "title": measure,
        "sql": sql,
        "metric": metric,
        "measure": measure,
    }


@pytest.fixture(autouse=True)
def no_search_index(monkeypatch):
    monkeypatch.setattr(dictionary_logic, "_update_search", lambda data_doc_id: None)


@pytest.fixture
def environment_id(db_engine, tmp_path):
    url, location, engine, tables = make_dictionary("sqlite", tmp_path)
    engine.execute(
        tables["metric"].insert(), name="Employment", stage="Jobs", cuts=MEASURES
    )
    engine.execute(
        tables["metric"].insert(),
        name="Retired",
        hidden=True,
        cuts=[{"key": "x", "label": "X", "sql_query": "SELECT 1"}],
    )
    return make_environment(url, location)[0]


def _measures(environment_id):
    metrics = logic.get_certifications(environment_id)["metrics"]
    assert [metric["name"] for metric in metrics] == ["Employment"]
    return {measure["key"]: measure for measure in metrics[0]["measures"]}


def _certify(environment_id, key, sql_query, actor="Ana Diaz"):
    logic.certify(environment_id, 1, key, sql_query, actor)


def _edit_sql(environment_id, key, sql_query):
    metric = dictionary_logic.get_metric_detail(environment_id, 1)
    measures = [
        {
            **measure,
            "sql_query": sql_query if measure["key"] == key else measure["sql_query"],
        }
        for measure in metric["measures"]
    ]
    dictionary_logic.update_entry(
        environment_id, "metric", 1, metric["version"], {}, "Ben", measures=measures
    )


def test_nothing_is_certified_to_begin_with(environment_id):
    measures = _measures(environment_id)

    assert set(measures) == {"placed", "rate", "later"}
    assert {m["state"] for m in measures.values()} == {"none"}
    assert {m["match"] for m in measures.values()} == {"none"}
    assert measures["later"]["has_sql"] is False


def test_a_sign_off_records_who_when_and_which_sql(environment_id):
    _certify(environment_id, "placed", "SELECT 1")

    placed = _measures(environment_id)["placed"]
    assert placed["state"] == "certified"
    assert placed["certified_by"] == "Ana Diaz"
    assert placed["certified_at"] is not None
    assert placed["match"] == "athena_only"


def test_editing_the_sql_after_a_sign_off_asks_for_a_review(environment_id):
    _certify(environment_id, "placed", "SELECT 1")

    _edit_sql(environment_id, "placed", "SELECT 2")

    placed = _measures(environment_id)["placed"]
    assert placed["state"] == "needs_review"
    assert placed["certified_sql"] == "SELECT 1"
    assert placed["match"] == "none"

    _certify(environment_id, "placed", "SELECT 2", actor="Ben")
    placed = _measures(environment_id)["placed"]
    assert (placed["state"], placed["certified_by"]) == ("certified", "Ben")


def test_a_change_in_spacing_alone_keeps_the_sign_off(environment_id):
    _certify(environment_id, "rate", RATE_SQL)

    _edit_sql(environment_id, "rate", "  " + RATE_SQL.replace("\n", "  \n ") + ";\n")

    assert _measures(environment_id)["rate"]["state"] == "certified"


@pytest.mark.parametrize(
    "signed,now",
    [
        # Joining the lines turns the filter into part of the comment
        (
            "select count(*) from people -- everyone\nwhere active",
            "select count(*) from people -- everyone where active",
        ),
        ("select 'New  York'", "select 'New York'"),
        ("select 1 /* a  note */", "select 1 /* a note */"),
    ],
)
def test_a_change_inside_a_comment_or_quotes_asks_for_a_review(
    environment_id, signed, now
):
    _edit_sql(environment_id, "placed", signed)
    _certify(environment_id, "placed", signed)

    _edit_sql(environment_id, "placed", now)

    assert _measures(environment_id)["placed"]["state"] == "needs_review"


@pytest.mark.parametrize(
    "key,sql_query,problem",
    [
        ("placed", "SELECT 2", "has changed"),
        ("later", "", "Add SQL"),
        ("gone", "SELECT 1", "no longer there"),
    ],
)
def test_a_sign_off_needs_the_sql_the_admin_read(
    environment_id, key, sql_query, problem
):
    with pytest.raises(logic.CertificationError, match=problem):
        _certify(environment_id, key, sql_query)

    assert {m["state"] for m in _measures(environment_id).values()} == {"none"}


def test_each_measure_is_compared_with_claude_data(environment_id):
    _certify(environment_id, "placed", "SELECT 1")
    _certify(environment_id, "rate", RATE_SQL)
    logic.import_claude_queries(
        environment_id,
        [
            _claude_query("Placed", "select 1"),
            # Matched by the measure's key, and the same but for spacing
            _claude_query("rate", "  " + RATE_SQL.replace("\n", " ") + ";"),
            _claude_query("Not written yet", "SELECT 3"),
            _claude_query("Placed", "SELECT 1", query_id="other", metric="Housing"),
        ],
    )

    certifications = logic.get_certifications(environment_id)
    measures = {m["key"]: m for m in certifications["metrics"][0]["measures"]}

    assert measures["placed"]["match"] == "different"
    assert measures["placed"]["claude_query"]["sql_query"] == "select 1"
    assert measures["rate"]["match"] == "both"
    assert measures["rate"]["claude_query"] == {
        "query_id": "rate",
        "title": "rate",
        "sql_query": None,
        "filters": {},
    }
    assert measures["later"]["match"] == "claude_only"
    assert [q["query_id"] for q in certifications["unmatched_queries"]] == ["other"]
    assert certifications["imported_at"] is not None


FILTERED_SQL = (
    "SELECT count(*) FROM people\n"
    "WHERE ('{{city}}' = '' OR city = '{{city}}') AND year >= {{ since }}"
)


@pytest.mark.parametrize(
    "measure_sql,match,filters",
    [
        # The same query with its filters filled in, or left blank
        (
            "SELECT count(*) FROM people "
            "WHERE ('' = '' OR city = '') AND year >= 2020",
            "both",
            {"city": "", "since": "2020"},
        ),
        (
            "SELECT count(*) FROM people "
            "WHERE ('new-york' = '' OR city = 'new-york') AND year >= 2020",
            "both",
            {"city": "new-york", "since": "2020"},
        ),
        # One filter filled in two ways
        (
            "SELECT count(*) FROM people "
            "WHERE ('' = '' OR city = 'boston') AND year >= 2020",
            "different",
            None,
        ),
        # More SQL where a filter's value should be
        (
            "SELECT count(*) FROM people "
            "WHERE ('' = '' OR city = '') AND year >= 2020 OR placed",
            "different",
            None,
        ),
        ("SELECT count(*) FROM people WHERE year >= 2020", "different", None),
    ],
)
def test_claude_data_filters_can_be_filled_in(
    environment_id, measure_sql, match, filters
):
    _edit_sql(environment_id, "placed", measure_sql)
    _certify(environment_id, "placed", measure_sql)
    logic.import_claude_queries(environment_id, [_claude_query("Placed", FILTERED_SQL)])

    placed = _measures(environment_id)["placed"]

    assert placed["match"] == match
    assert placed["claude_query"]["filters"] == filters


def test_a_measure_awaiting_review_counts_as_only_in_claude_data(environment_id):
    _certify(environment_id, "placed", "SELECT 1")
    _edit_sql(environment_id, "placed", "SELECT 2")
    logic.import_claude_queries(environment_id, [_claude_query("Placed", "SELECT 2")])

    assert _measures(environment_id)["placed"]["match"] == "claude_only"


def test_an_import_replaces_the_last_one(environment_id):
    logic.import_claude_queries(environment_id, [_claude_query("Placed", "SELECT 1")])

    logic.import_claude_queries(environment_id, [_claude_query("rate", RATE_SQL)])

    measures = _measures(environment_id)
    assert measures["placed"]["claude_query"] is None
    assert measures["rate"]["match"] == "claude_only"


def test_a_sign_off_can_be_removed(environment_id):
    _certify(environment_id, "placed", "SELECT 1")

    logic.remove_certification(environment_id, 1, "placed")

    assert _measures(environment_id)["placed"]["state"] == "none"


def test_one_metric_can_be_read_alone(environment_id):
    _certify(environment_id, "placed", "SELECT 1")

    metrics = logic.get_certifications(environment_id, metric_id=1)["metrics"]

    assert [m["state"] for m in metrics[0]["measures"]] == ["certified", "none", "none"]
    assert logic.get_certifications(environment_id, metric_id=99)["metrics"] == []
