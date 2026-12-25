"""Who may open the home summary and Ask Claude, through the real routes."""

import json

import pytest

from tests.dictionary_fixtures import make_dictionary, make_environment


@pytest.fixture
def environment_id(flask_client, tmp_path):
    url, location, engine, tables = make_dictionary("sqlite", tmp_path)
    engine.execute(
        tables["metric"].insert(),
        name="Enrollment",
        stage="Program",
        definition="People who joined a cohort.",
    )
    return make_environment(url, location)[0]


def _get(flask_client, path, **params):
    return flask_client.get(path, query_string={"params": json.dumps(params)})


def test_anyone_in_the_environment_can_read_both(flask_client, environment_id, sign_in):
    sign_in([environment_id], is_admin=False)

    home = _get(flask_client, "/ds/home/", environment_id=environment_id)
    asked = _get(
        flask_client,
        "/ds/ask/",
        environment_id=environment_id,
        question="  Who is enrolled?  ",
    )

    assert home.status_code == 200
    assert home.json["data"]["dictionary"]["metrics"] == 1
    assert asked.status_code == 200
    assert asked.json["data"]["prompt"].startswith("Who is enrolled?\n\n")


def test_someone_outside_the_environment_gets_nothing(
    flask_client, environment_id, sign_in
):
    sign_in([], is_admin=False)

    for path, params in (("/ds/home/", {}), ("/ds/ask/", {"question": "enrolled"})):
        response = _get(flask_client, path, environment_id=environment_id, **params)
        assert response.status_code == 403
        assert "Enrollment" not in response.get_data(as_text=True)


@pytest.mark.parametrize("question", ["", "   ", "x" * 501, 7, None])
def test_a_question_has_to_be_some_text_of_a_sensible_length(
    flask_client, environment_id, sign_in, question
):
    sign_in([environment_id], is_admin=True)

    response = _get(
        flask_client, "/ds/ask/", environment_id=environment_id, question=question
    )

    assert response.status_code == 422
