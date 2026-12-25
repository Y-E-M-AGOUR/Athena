"""Schema Explorer API: a metastore's tables and relationships, the tables
dictionary metrics use, an admin refresh, and join planning."""

from app.auth.permission import (
    verify_environment_permission,
    verify_metastore_permission,
)
from app.datasource import abort_request, admin_only, api_assert, register
from app.db import DBSession
from lib.dictionary_store import DictionaryError
from lib.metastore import get_metastore_loader_class_by_name
from logic import schema_graph as logic
from logic.admin import get_query_metastore_by_id
from models.schema_graph import DataTableRelationship


def _reads_relationships(metastore_id, session) -> bool:
    metastore = get_query_metastore_by_id(id=metastore_id, session=session)
    api_assert(metastore is not None, "Metastore not found", status_code=404)
    loader = get_metastore_loader_class_by_name(metastore.loader)
    return hasattr(loader, "load_schema_graph")


@register("/metastore/<int:metastore_id>/graph/", methods=["GET"])
def get_schema_graph(metastore_id):
    with DBSession() as session:
        verify_metastore_permission(metastore_id, session=session)
        graph = logic.get_schema_graph(metastore_id, session=session)
        graph["reads_relationships"] = _reads_relationships(metastore_id, session)
        return graph


@register("/metastore/<int:metastore_id>/graph/core/", methods=["GET"])
def get_core_tables(metastore_id, environment_id):
    verify_environment_permission([environment_id])
    with DBSession() as session:
        verify_metastore_permission(metastore_id, session=session)
        try:
            return logic.get_core_tables(metastore_id, environment_id, session=session)
        except DictionaryError as error:
            abort_request(503, str(error))


@register("/metastore/<int:metastore_id>/graph/refresh/", methods=["POST"])
@admin_only
def refresh_schema_graph(metastore_id):
    from tasks_plugin.schema_graph import refresh_schema_graph as task

    with DBSession() as session:
        verify_metastore_permission(metastore_id, session=session)
        api_assert(
            _reads_relationships(metastore_id, session),
            "This metastore's loader does not read relationships. "
            "Switch it to AthenaSqlAlchemyMetastoreLoader first.",
        )
    task.delay(metastore_id)


@register("/metastore/<int:metastore_id>/graph/join_plan/", methods=["POST"])
def plan_joins(metastore_id, table_ids):
    api_assert(table_ids, "Pick at least one table")
    with DBSession() as session:
        verify_metastore_permission(metastore_id, session=session)
        relationships = [
            r.to_dict()
            for r in session.query(DataTableRelationship).filter_by(
                metastore_id=metastore_id
            )
        ]
    plan = logic.plan_joins(table_ids, relationships)
    api_assert(plan is not None, "These tables are not connected by any relationship")
    return plan
