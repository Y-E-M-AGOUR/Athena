import functools

from flask_login import current_user

from app.auth.permission import (
    verify_environment_permission,
    verify_query_engine_environment_permission,
    verify_query_engine_permission,
)
from app.datasource import abort_request, admin_only, api_assert, register
from app.db import DBSession
from lib.dictionary_store import (
    METRIC_STATUSES,
    SEGMENT_STATUSES,
    DictionaryConflict,
    DictionaryError,
    DictionaryNotFound,
    DictionaryUnavailable,
)
from logic import dictionary as logic
from models.environment import Environment
from models.user import User

STATUS_CODES = {
    DictionaryNotFound: 404,
    DictionaryConflict: 409,
    DictionaryUnavailable: 503,
}
STATUSES = {
    "metric": METRIC_STATUSES,
    "segment": SEGMENT_STATUSES,
    "field": METRIC_STATUSES,
}
REQUIRED = {
    "metric": ("name",),
    "segment": ("name",),
    "field": ("table_name", "column_name"),
}


def in_environment(fn):
    """Check access to the environment, and turn dictionary problems into
    messages for the person."""

    @functools.wraps(fn)
    def handler(environment_id, **kwargs):
        verify_environment_permission([environment_id])
        try:
            return fn(environment_id, **kwargs)
        except DictionaryError as error:
            abort_request(STATUS_CODES.get(type(error), 400), str(error))

    return handler


def _is_blank(value):
    return not isinstance(value, str) or not value.strip()


def _verify_values(kind, values, measures=None, is_new=False):
    api_assert(kind in logic.FIELDS, "Unknown kind of entry", status_code=404)
    api_assert(set(values) <= set(logic.FIELDS[kind]), "Unknown field")
    api_assert(measures is None or kind == "metric", "Only metrics have measures")
    for name in REQUIRED[kind]:
        api_assert(
            not _is_blank(values.get(name)) if is_new or name in values else True,
            f"Fill in the {name.replace('_', ' ')}",
        )
    api_assert(
        "status" not in values or values["status"] in STATUSES[kind],
        f"Status must be one of: {', '.join(STATUSES[kind])}",
    )
    for measure in measures or []:
        api_assert(not _is_blank(measure.get("label")), "Every measure needs a name")
        api_assert(
            measure.get("status") in METRIC_STATUSES,
            f"Status must be one of: {', '.join(METRIC_STATUSES)}",
        )


@register("/dictionary/", methods=["GET"])
@in_environment
def get_dictionary(environment_id):
    return logic.get_overview(environment_id)


@register("/dictionary/metric/<int:metric_id>/", methods=["GET"])
@in_environment
def get_metric(environment_id, metric_id):
    return logic.get_metric_detail(environment_id, metric_id)


@register("/dictionary/metric/<int:metric_id>/change/", methods=["GET"])
@in_environment
def get_metric_changes(environment_id, metric_id):
    return logic.get_metric_changes(environment_id, metric_id)


@register("/dictionary/segment/", methods=["GET"])
@in_environment
def get_segments(environment_id):
    return logic.get_segments(environment_id)


@register("/dictionary/field_table/", methods=["GET"])
@in_environment
def get_field_tables(environment_id):
    return logic.get_field_tables(environment_id)


@register("/dictionary/table/", methods=["GET"])
@in_environment
def get_table_dictionary(environment_id, table_name):
    return logic.get_table_dictionary(environment_id, table_name)


@register("/dictionary/<string:kind>/", methods=["POST"])
@admin_only
@in_environment
def create_dictionary_entry(environment_id, kind, values):
    _verify_values(kind, values, is_new=True)
    return {"id": logic.create_entry(environment_id, kind, values, _get_editor_name())}


@register("/dictionary/<string:kind>/<int:entity_id>/", methods=["PUT"])
@admin_only
@in_environment
def update_dictionary_entry(
    environment_id, kind, entity_id, version, values, measures=None
):
    _verify_values(kind, values, measures=measures)
    logic.update_entry(
        environment_id,
        kind,
        entity_id,
        version,
        values,
        _get_editor_name(),
        measures=measures,
    )


@register("/dictionary/<string:kind>/<int:entity_id>/", methods=["DELETE"])
@admin_only
@in_environment
def delete_dictionary_entry(environment_id, kind, entity_id, version):
    _verify_values(kind, {})
    logic.delete_entry(environment_id, kind, entity_id, version, _get_editor_name())


def _get_editor_name():
    with DBSession() as session:
        return User.get(id=current_user.id, session=session).get_name()


@register("/dictionary/metric/<int:metric_id>/notebook/", methods=["POST"])
@in_environment
def get_or_create_metric_notebook(environment_id, metric_id, engine_id):
    with DBSession() as session:
        verify_query_engine_permission(engine_id, session=session)
        verify_query_engine_environment_permission(
            engine_id, environment_id, session=session
        )
        environment = Environment.get(id=environment_id, session=session)
        return {
            "data_doc_id": logic.get_or_create_notebook(
                environment_id,
                metric_id,
                current_user.id,
                engine_id,
                public=environment.shareable,
                session=session,
            )
        }


@register("/dictionary/data_doc/<int:data_doc_id>/metric/", methods=["GET"])
def get_metric_for_data_doc(data_doc_id):
    """The metric a notebook was made from, if any."""
    with DBSession() as session:
        notebook = logic.get_notebook_by_data_doc_id(data_doc_id, session=session)
        if notebook is None:
            return None
        verify_environment_permission([notebook.environment_id])
        return {"id": notebook.metric_id, "name": notebook.metric_name}
