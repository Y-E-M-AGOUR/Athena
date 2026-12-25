"""Who may certify, through the real routes."""

import json

import pytest

from logic import certification as logic
from tests.dictionary_fixtures import make_dictionary, make_environment

MEASURE = {"measure_key": "placed", "sql_query": "SELECT 1"}
QUERY = {
    "id": "placed",
    "title": "Placed",
    "sql": "SELECT 1",
    "metric": "Employment",
    "measure": "Placed",
}
EDITS = [
    ("post", "/ds/certification/metric/1/", MEASURE),
    ("delete", "/ds/certification/metric/1/", {"measure_key": "placed"}),
    ("post", "/ds/certification/claude_data/", {"queries": [QUERY]}),
]


@pytest.fixture
def environment_id(flask_client, tmp_path):
    url, location, engine, tables = make_dictionary("sqlite", tmp_path)
    engine.execute(
        tables["metric"].insert(),
        name="Employment",
        cuts=[{"key": "placed", "label": "Placed", "sql_query": "SELECT 1"}],
    )
    return make_environment(url, location)[0]


def _get(client, environment_id):
    params = json.dumps({"environment_id": environment_id})
    return client.get("/ds/certification/", query_string={"params": params})


def _send(client, method, url, environment_id, body):
    return getattr(client, method)(url, json={"environment_id": environment_id, **body})


@pytest.mark.parametrize("method,url,body", EDITS)
def test_viewers_can_read_but_not_certify(
    flask_client, environment_id, sign_in, method, url, body
):
    sign_in([environment_id], is_admin=False)

    assert _get(flask_client, environment_id).status_code == 200
    assert _send(flask_client, method, url, environment_id, body).status_code == 403


@pytest.mark.parametrize("method,url,body", EDITS)
def test_people_outside_the_environment_get_nothing(
    flask_client, environment_id, sign_in, method, url, body
):
    sign_in([environment_id + 1], is_admin=True)

    assert _get(flask_client, environment_id).status_code == 403
    assert _send(flask_client, method, url, environment_id, body).status_code == 403


def test_an_admin_signs_off_under_their_own_name(flask_client, environment_id, sign_in):
    sign_in([environment_id], is_admin=True)

    for method, url, body in (EDITS[0], EDITS[2]):
        assert _send(flask_client, method, url, environment_id, body).status_code == 200

    measure = _get(flask_client, environment_id).get_json()["data"]["metrics"][0][
        "measures"
    ][0]
    assert (measure["certified_by"], measure["match"]) == ("Ana Diaz", "both")


@pytest.mark.parametrize(
    "url,body",
    [
        ("/ds/certification/metric/1/", {**MEASURE, "sql_query": "SELECT 2"}),
        ("/ds/certification/metric/9/", MEASURE),
        ("/ds/certification/claude_data/", {"queries": [{**QUERY, "sql": " "}]}),
        ("/ds/certification/claude_data/", {"queries": [QUERY, QUERY]}),
        ("/ds/certification/claude_data/", {"queries": {"placed": QUERY}}),
    ],
)
def test_invalid_requests_are_refused(flask_client, environment_id, sign_in, url, body):
    sign_in([environment_id], is_admin=True)
    before = logic.get_certifications(environment_id)

    response = _send(flask_client, "post", url, environment_id, body)

    assert 400 <= response.status_code < 500
    assert logic.get_certifications(environment_id) == before
