"""Who may edit the dictionary, through the real routes."""

import json

import flask_login
import pytest

from datasources import dictionary as dictionary_ds
from tests.dictionary_fixtures import make_dictionary, make_environment

EDITS = [
    ("post", "/ds/dictionary/segment/", {"values": {"name": "Completers"}}),
    ("put", "/ds/dictionary/metric/1/", {"version": None, "values": {"owner": "Ana"}}),
    ("delete", "/ds/dictionary/metric/1/", {"version": None}),
]


@pytest.fixture
def environment_id(flask_client, tmp_path):
    url, location, engine, tables = make_dictionary("sqlite", tmp_path)
    engine.execute(tables["metric"].insert(), name="Employment")
    return make_environment(url, location)[0]


@pytest.fixture
def sign_in(monkeypatch, fake_user):
    monkeypatch.setattr(flask_login.utils, "_get_user", lambda: fake_user)
    monkeypatch.setattr(dictionary_ds, "_get_editor_name", lambda: "Ana Diaz")

    def as_user(environment_ids, is_admin):
        fake_user.is_authenticated = True
        fake_user.is_admin = is_admin
        fake_user.environment_ids = environment_ids

    return as_user


def _get_metric(client, environment_id):
    params = json.dumps({"environment_id": environment_id})
    return client.get("/ds/dictionary/metric/1/", query_string={"params": params})


def _edit(client, method, url, environment_id, body):
    if "version" in body:
        version = _get_metric(client, environment_id).get_json()
        body = {**body, "version": (version.get("data") or {}).get("version")}
    return getattr(client, method)(url, json={"environment_id": environment_id, **body})


@pytest.mark.parametrize("method,url,body", EDITS)
def test_viewers_can_read_but_not_edit(
    flask_client, environment_id, sign_in, method, url, body
):
    sign_in([environment_id], is_admin=False)

    assert _get_metric(flask_client, environment_id).status_code == 200
    assert _edit(flask_client, method, url, environment_id, body).status_code == 403


@pytest.mark.parametrize("method,url,body", EDITS)
def test_admins_can_edit(flask_client, environment_id, sign_in, method, url, body):
    sign_in([environment_id], is_admin=True)

    assert _edit(flask_client, method, url, environment_id, body).status_code == 200


@pytest.mark.parametrize("method,url,body", EDITS)
def test_people_outside_the_environment_get_nothing(
    flask_client, environment_id, sign_in, method, url, body
):
    sign_in([environment_id + 1], is_admin=True)

    assert _get_metric(flask_client, environment_id).status_code == 403
    assert _edit(flask_client, method, url, environment_id, body).status_code == 403


@pytest.mark.parametrize(
    "body",
    [
        {"values": {"environment_id": 1}},
        {"values": {"name": "  "}},
        {"values": {"status": "done"}},
        {"values": {}, "measures": [{"label": "Placed", "status": "done"}]},
        {"values": {}, "measures": [{"label": "", "status": "draft"}]},
    ],
)
def test_invalid_edits_are_refused(flask_client, environment_id, sign_in, body):
    sign_in([environment_id], is_admin=True)
    before = _get_metric(flask_client, environment_id).get_json()["data"]

    response = _edit(
        flask_client,
        "put",
        "/ds/dictionary/metric/1/",
        environment_id,
        {"version": None, **body},
    )

    assert response.status_code >= 400
    assert _get_metric(flask_client, environment_id).get_json()["data"] == before
