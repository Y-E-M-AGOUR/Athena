import itertools
import json

import pytest

from api_plugin import schema_graph as api
from app.db import DBSession
from logic import schema_graph as logic
from logic.schema_graph import ForeignKey, SchemaGraphMetadata
from models.admin import QueryMetastore
from models.metastore import DataSchema, DataTable

_ids = itertools.count(3000)


@pytest.fixture
def checked(monkeypatch, fake_user):
    """The metastore ids the API checked access to; access is always granted."""
    checked = []
    monkeypatch.setattr(
        api,
        "verify_metastore_permission",
        lambda metastore_id, session=None: checked.append(metastore_id),
    )
    return checked


def _metastore(loader):
    """A metastore with tables a -> b, and c on its own."""
    n = next(_ids)
    with DBSession() as session:
        metastore = QueryMetastore(name=f"graph-{n}", loader=loader, acl_control={})
        session.add(metastore)
        session.flush()
        schema = DataSchema(name="public", metastore_id=metastore.id)
        session.add(schema)
        session.flush()
        for name in "abc":
            session.add(DataTable(name=name, schema_id=schema.id))
        session.commit()
        metastore_id = metastore.id
    logic.save_schema_graph(
        metastore_id,
        SchemaGraphMetadata(
            primary_keys={("public", "b"): ["id"]},
            foreign_keys=[
                ForeignKey(("public", "a"), ("b_ref",), ("public", "b"), ("id",))
            ],
        ),
    )
    ids = {t["name"]: t["id"] for t in logic.get_schema_graph(metastore_id)["tables"]}
    return metastore_id, ids


def test_read_endpoints_check_access_to_the_metastore(
    flask_client, checked, monkeypatch
):
    environments = []
    monkeypatch.setattr(api, "verify_environment_permission", environments.extend)
    metastore_id, ids = _metastore("AthenaSqlAlchemyMetastoreLoader")
    base = f"/ds/metastore/{metastore_id}/graph/"

    response = flask_client.get(base)
    assert response.status_code == 200
    graph = response.get_json()["data"]
    assert [t["name"] for t in graph["tables"]] == ["a", "b", "c"]
    assert len(graph["relationships"]) == 1
    assert graph["reads_relationships"] is True

    # No test makes this many environments, so it has no dictionary
    response = flask_client.get(
        base + "core/", query_string={"params": json.dumps({"environment_id": 99999})}
    )
    assert response.get_json()["data"] == {"tables": [], "unmatched": []}
    flask_client.post(base + "join_plan/", json={"table_ids": [ids["a"], ids["b"]]})

    assert checked == [metastore_id] * 3
    assert environments == [99999]


def test_join_plan_returns_joins_or_explains_why_not(flask_client, checked):
    metastore_id, ids = _metastore("AthenaSqlAlchemyMetastoreLoader")
    url = f"/ds/metastore/{metastore_id}/graph/join_plan/"

    response = flask_client.post(url, json={"table_ids": [ids["a"], ids["b"]]})
    assert response.status_code == 200
    assert [j["table_id"] for j in response.get_json()["data"]["joins"]] == [ids["b"]]

    response = flask_client.post(url, json={"table_ids": [ids["a"], ids["c"]]})
    assert response.status_code == 422
    assert "not connected" in response.get_json()["error"]


def test_refresh_needs_an_admin_and_a_loader_that_reads_relationships(
    flask_client, fake_user, checked, monkeypatch
):
    from tasks_plugin import schema_graph as tasks

    queued = []
    monkeypatch.setattr(tasks.refresh_schema_graph, "delay", queued.append)
    athena_id, _ = _metastore("AthenaSqlAlchemyMetastoreLoader")
    plain_id, _ = _metastore("SqlAlchemyMetastoreLoader")
    refresh = "/ds/metastore/{}/graph/refresh/"

    fake_user.return_value.is_admin = False
    assert flask_client.post(refresh.format(athena_id)).status_code == 403

    fake_user.return_value.is_admin = True
    assert flask_client.post(refresh.format(plain_id)).status_code == 422
    assert flask_client.post(refresh.format(athena_id)).status_code == 200
    assert queued == [athena_id]
    assert checked == [plain_id, athena_id]
