"""Who may change checks and fix records, through the real routes."""

import json

import pytest
import sqlalchemy as sa

from logic import edit_map as edit_map_logic
from logic import quality as logic
from tests.dictionary_fixtures import make_environment

CHECK = {
    "name": "No city",
    "severity": "gap",
    "sql_query": "select id from people where city is null",
    "fix_table": "people",
    "fix_key": "id",
    "fix_columns": ["city"],
}
FIX = {"key_value": 1, "changes": {"city": "Lima"}}
EDITS = [
    ("post", "/ds/quality/check/", {"values": {**CHECK, "name": "Another"}}),
    ("put", "/ds/quality/check/{check}/", {"values": {"name": "Renamed"}}),
    ("delete", "/ds/quality/check/{check}/", {}),
    ("post", "/ds/quality/import/", {"checks": [{**CHECK, "name": "Another"}]}),
    ("post", "/ds/quality/check/{check}/run/", {}),
    ("post", "/ds/quality/check/{check}/fix/preview/", {"key_value": 1}),
    ("post", "/ds/quality/check/{check}/fix/", FIX),
    ("post", "/ds/quality/edit/{edit}/undo/", {}),
    ("post", "/ds/quality/check/{check}/alert/", {}),
]
READS = ["/ds/quality/", "/ds/quality/check/{check}/", "/ds/quality/edits/"]


@pytest.fixture
def quality(flask_client, tmp_path):
    """An environment with one check, one flagged record and one fix made."""
    url = f"sqlite:///{tmp_path}/records.db"
    engine = sa.create_engine(url)
    engine.execute("create table people (id integer primary key, city text)")
    engine.execute("insert into people values (1, null), (2, null)")
    environment_id = make_environment(url, "d_")[0]
    edit_map_logic.import_map(
        environment_id,
        {
            "teams": [{"name": "Front desk", "members": ["ana@example.org"]}],
            "fields": [
                {
                    "table_name": "people",
                    "column_name": "city",
                    "status": "live",
                    "teams": ["Front desk"],
                }
            ],
        },
    )
    check_id = logic.create_check(environment_id, CHECK)["id"]
    logic.run_check(environment_id, check_id, "Ana Diaz")
    (edit,) = logic.save_fix(
        environment_id,
        check_id,
        2,
        {"city": "Quito"},
        None,
        "Ana Diaz",
        ["ana@example.org"],
    )

    class Quality:
        pass

    q = Quality()
    q.environment_id, q.check_id, q.edit_id = environment_id, check_id, edit["id"]
    q.city = lambda record_id: engine.execute(
        sa.text("select city from people where id = :id"), {"id": record_id}
    ).scalar()
    return q


def _url(url, quality):
    return url.format(check=quality.check_id, edit=quality.edit_id)


def _read(client, url, quality):
    params = json.dumps({"environment_id": quality.environment_id})
    return client.get(_url(url, quality), query_string={"params": params})


def _send(client, method, url, quality, body):
    return getattr(client, method)(
        _url(url, quality), json={"environment_id": quality.environment_id, **body}
    )


@pytest.mark.parametrize("method,url,body", EDITS)
def test_viewers_see_everything_but_change_nothing(
    flask_client, quality, sign_in, method, url, body
):
    sign_in([quality.environment_id], is_admin=False)

    for read in READS:
        assert _read(flask_client, read, quality).status_code == 200
    assert _send(flask_client, method, url, quality, body).status_code == 403
    assert (quality.city(1), quality.city(2)) == (None, "Quito")


@pytest.mark.parametrize("method,url,body", EDITS)
def test_admins_can_do_all_of_it(flask_client, quality, sign_in, method, url, body):
    sign_in([quality.environment_id], is_admin=True)

    assert _send(flask_client, method, url, quality, body).status_code == 200


def test_a_saved_fix_reruns_its_check(flask_client, quality, sign_in):
    sign_in([quality.environment_id], is_admin=True)

    saved = _send(
        flask_client, "post", "/ds/quality/check/{check}/fix/", quality, FIX
    ).get_json()["data"]

    assert quality.city(1) == "Lima"
    assert saved["edits"][0]["edited_by"] == "Ana Diaz"
    assert (saved["run"]["failing_count"], saved["run"]["rows"]) == (0, [])


def test_an_undo_reruns_its_check(flask_client, quality, sign_in):
    sign_in([quality.environment_id], is_admin=True)

    _send(flask_client, "post", "/ds/quality/edit/{edit}/undo/", quality, {})

    assert quality.city(2) is None
    check = logic.get_check(quality.environment_id, quality.check_id, "")
    assert check["run"]["rows"] == [[1], [2]]


def test_an_undo_still_works_once_its_check_is_gone(flask_client, quality, sign_in):
    sign_in([quality.environment_id], is_admin=True)
    logic.delete_check(quality.environment_id, quality.check_id)

    response = _send(flask_client, "post", "/ds/quality/edit/{edit}/undo/", quality, {})

    assert response.status_code == 200
    assert quality.city(2) is None


def test_admins_are_held_to_the_edit_rules(flask_client, quality, sign_in):
    sign_in([quality.environment_id], is_admin=True)
    (team,) = edit_map_logic.get_map(quality.environment_id)["teams"]
    edit_map_logic.update_entry(
        quality.environment_id, "team", team["id"], {"members": []}
    )

    for url, body in (
        ("/ds/quality/check/{check}/fix/", FIX),
        ("/ds/quality/edit/{edit}/undo/", {}),
    ):
        response = _send(flask_client, "post", url, quality, body)
        assert response.status_code == 400
        assert "aren't on a team" in response.get_json()["error"]
    assert (quality.city(1), quality.city(2)) == (None, "Quito")


@pytest.mark.parametrize("method,url,body", EDITS)
def test_people_outside_the_environment_get_nothing(
    flask_client, quality, sign_in, method, url, body
):
    sign_in([quality.environment_id + 1], is_admin=True)

    for read in READS:
        assert _read(flask_client, read, quality).status_code == 403
    assert _send(flask_client, method, url, quality, body).status_code == 403
    assert (quality.city(1), quality.city(2)) == (None, "Quito")


@pytest.mark.parametrize(
    "url,body",
    [
        ("/ds/quality/check/", {"values": {**CHECK, "severity": "bad"}}),
        ("/ds/quality/check/", {"values": {**CHECK, "sql_query": " "}}),
        ("/ds/quality/check/", {"values": {**CHECK, "environment_id": 1}}),
        ("/ds/quality/check/", {"values": {**CHECK, "fix_columns": "city"}}),
        ("/ds/quality/check/", {"values": {**CHECK, "fix_table": ["people"]}}),
        ("/ds/quality/check/", {"values": [CHECK]}),
        ("/ds/quality/import/", {"checks": {"name": "x"}}),
        ("/ds/quality/import/", {"checks": [{"name": "x"}]}),
        ("/ds/quality/check/{check}/fix/", {"key_value": 1, "changes": ["city"]}),
        ("/ds/quality/check/{check}/fix/", {"key_value": [1], "changes": {}}),
        ("/ds/quality/check/{check}/fix/", {**FIX, "changes": {"city": {"a": 1}}}),
        ("/ds/quality/check/{check}/fix/", {**FIX, "reason": ["because"]}),
    ],
)
def test_invalid_requests_are_refused(flask_client, quality, sign_in, url, body):
    sign_in([quality.environment_id], is_admin=True)

    response = _send(flask_client, "post", url, quality, body)

    assert response.status_code == 422
    assert len(logic.get_checks(quality.environment_id)["checks"]) == 1
    assert quality.city(1) is None


def test_only_admins_save_suggested_fixes(flask_client, quality, sign_in):
    logic.update_check(
        quality.environment_id,
        quality.check_id,
        {
            "sql_query": "select id, 'Lima' as suggested_city from people "
            "where city is null"
        },
    )
    logic.run_check(quality.environment_id, quality.check_id, "Ana Diaz")
    url = "/ds/quality/check/{check}/fix/suggested/"

    sign_in([quality.environment_id], is_admin=False)
    assert _send(flask_client, "post", url, quality, {}).status_code == 403
    assert quality.city(1) is None

    sign_in([quality.environment_id], is_admin=True)
    saved = _send(flask_client, "post", url, quality, {}).get_json()["data"]

    assert saved == {"saved": 1, "refused": []}
    assert quality.city(1) == "Lima"
    check = logic.get_check(quality.environment_id, quality.check_id, "")
    assert check["run"]["failing_count"] == 0


def test_the_message_links_to_the_check_in_its_environment(
    flask_client, quality, sign_in
):
    sign_in([quality.environment_id], is_admin=False)

    check = _read(flask_client, "/ds/quality/check/{check}/", quality).get_json()

    assert f"/dictionary/quality/?check={quality.check_id}" in check["data"]["message"]
