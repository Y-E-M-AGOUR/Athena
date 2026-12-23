import flask_login
import pytest


@pytest.fixture
def sign_in(monkeypatch, fake_user):
    from datasources import certification, dictionary, edit_map

    monkeypatch.setattr(flask_login.utils, "_get_user", lambda: fake_user)
    for datasource in (dictionary, certification):
        monkeypatch.setattr(datasource, "get_editor_name", lambda: "Ana Diaz")
    monkeypatch.setattr(edit_map, "get_person", lambda: ["ana@example.org", "ana"])

    def as_user(environment_ids, is_admin):
        fake_user.is_authenticated = True
        fake_user.is_admin = is_admin
        fake_user.environment_ids = environment_ids

    return as_user
