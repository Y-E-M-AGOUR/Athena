"""Who may change the list of editable fields, through the real routes."""

import json

import pytest

from logic import edit_map as logic
from tests.dictionary_fixtures import make_environment

FIELD = {"table_name": "people", "column_name": "nickname", "status": "proposed"}
EDITS = [
    ("post", "/ds/edit_map/field/", {"values": {**FIELD, "column_name": "city"}}),
    ("put", "/ds/edit_map/field/{id}/", {"values": {"status": "approved"}}),
    ("delete", "/ds/edit_map/field/{id}/", {}),
    ("post", "/ds/edit_map/team/", {"values": {"name": "Coaches"}}),
    ("post", "/ds/edit_map/import/", {"content": {"teams": [{"name": "Coaches"}]}}),
]


@pytest.fixture
def environment_id(flask_client):
    return make_environment("sqlite://", "d_")[0]


@pytest.fixture
def field_id(environment_id):
    return logic.create_entry(environment_id, "field", FIELD)["id"]


def _get_map(client, environment_id):
    params = json.dumps({"environment_id": environment_id})
    return client.get("/ds/edit_map/", query_string={"params": params})


def _send(client, method, url, environment_id, body, field_id=None):
    return getattr(client, method)(
        url.format(id=field_id), json={"environment_id": environment_id, **body}
    )


@pytest.mark.parametrize("method,url,body", EDITS)
def test_viewers_can_read_and_check_but_not_edit(
    flask_client, environment_id, field_id, sign_in, method, url, body
):
    sign_in([environment_id], is_admin=False)
    check = {"table_name": "people", "column_name": "nickname", "value": "Al"}

    assert _get_map(flask_client, environment_id).status_code == 200
    checked = _send(flask_client, "post", "/ds/edit_map/check/", environment_id, check)
    assert checked.get_json()["data"]["allowed"] is False
    assert (
        _send(flask_client, method, url, environment_id, body, field_id).status_code
        == 403
    )


@pytest.mark.parametrize("method,url,body", EDITS)
def test_admins_can_edit(
    flask_client, environment_id, field_id, sign_in, method, url, body
):
    sign_in([environment_id], is_admin=True)

    assert (
        _send(flask_client, method, url, environment_id, body, field_id).status_code
        == 200
    )


@pytest.mark.parametrize(
    "check",
    [
        {"column_name": "nickname", "value": "Al"},
        {"column_name": "id", "is_delete": True},
    ],
)
def test_admins_are_held_to_the_rules_too(
    flask_client, environment_id, field_id, sign_in, check
):
    sign_in([environment_id], is_admin=True)
    logic.update_entry(environment_id, "field", field_id, {"status": "locked"})

    checked = _send(
        flask_client,
        "post",
        "/ds/edit_map/check/",
        environment_id,
        {"table_name": "people", **check},
    )

    assert checked.get_json()["data"]["allowed"] is False


def test_an_admin_off_the_team_is_refused_until_added(
    flask_client, environment_id, field_id, sign_in
):
    sign_in([environment_id], is_admin=True)
    team = logic.create_entry(environment_id, "team", {"name": "Coaches"})
    logic.update_entry(
        environment_id,
        "field",
        field_id,
        {"status": "approved", "team_ids": [team["id"]]},
    )
    check = {"table_name": "people", "column_name": "nickname", "value": "Al"}

    def checked():
        response = _send(
            flask_client, "post", "/ds/edit_map/check/", environment_id, check
        )
        return response.get_json()["data"]

    assert checked()["problems"] == [
        "You aren't on a team that may edit people.nickname: Coaches."
    ]

    added = _send(
        flask_client,
        "put",
        f"/ds/edit_map/team/{team['id']}/",
        environment_id,
        {"values": {"members": ["Ana@example.org"]}},
    )

    assert added.status_code == 200
    assert checked()["allowed"] is True


@pytest.mark.parametrize("method,url,body", EDITS)
def test_people_outside_the_environment_get_nothing(
    flask_client, environment_id, field_id, sign_in, method, url, body
):
    sign_in([environment_id + 1], is_admin=True)

    assert _get_map(flask_client, environment_id).status_code == 403
    assert (
        _send(flask_client, method, url, environment_id, body, field_id).status_code
        == 403
    )


@pytest.mark.parametrize(
    "url,body",
    [
        ("/ds/edit_map/field/", {"values": {**FIELD, "status": "open"}}),
        ("/ds/edit_map/field/", {"values": {**FIELD, "column_name": " "}}),
        ("/ds/edit_map/field/", {"values": {**FIELD, "environment_id": 1}}),
        ("/ds/edit_map/field/", {"values": FIELD}),
        ("/ds/edit_map/rule/", {"values": {"kind": "allowed", "rule": "A or B"}}),
        ("/ds/edit_map/rule/", {"values": {"kind": "sometimes", "rule": "x"}}),
        ("/ds/edit_map/import/", {"content": {"fields": [{"table_name": "t"}]}}),
        ("/ds/edit_map/field/", {"values": ["status"]}),
        ("/ds/edit_map/team/", {"values": {"name": "Desk", "everyone": "yes"}}),
        ("/ds/edit_map/import/", {"content": []}),
    ],
)
def test_invalid_entries_are_refused(
    flask_client, environment_id, field_id, sign_in, url, body
):
    sign_in([environment_id], is_admin=True)
    before = logic.get_map(environment_id)

    response = _send(flask_client, "post", url, environment_id, body)

    assert 400 <= response.status_code < 500
    assert logic.get_map(environment_id) == before
