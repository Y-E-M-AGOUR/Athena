from flask_login import current_user

from app.auth.permission import (
    verify_environment_permission,
    verify_query_engine_permission,
)
from app.datasource import api_assert, register
from app.db import DBSession
from logic import admin as admin_logic
from logic import dictionary as logic
from models.environment import Environment


def _get_metric(metric_id, session):
    metric = logic.get_metric_by_id(metric_id, session=session)
    api_assert(metric is not None, "Metric not found", status_code=404)
    verify_environment_permission([metric.environment_id])
    return metric


@register("/dictionary/metric/", methods=["GET"])
def get_metrics(environment_id):
    verify_environment_permission([environment_id])
    return logic.get_metrics(environment_id)


@register("/dictionary/metric/<int:metric_id>/", methods=["GET"])
def get_metric(metric_id):
    with DBSession() as session:
        metric = _get_metric(metric_id, session)
        return logic.get_metric_detail(metric, session=session)


@register("/dictionary/metric/<int:metric_id>/", methods=["PUT"])
def update_metric(metric_id, measures=None, **fields):
    api_assert(set(fields) <= set(logic.METRIC_FIELDS), "Unknown metric field")
    api_assert(
        "name" not in fields or (fields["name"] or "").strip(),
        "A metric needs a name",
    )
    for status in [fields.get("status")] + [m.get("status") for m in measures or []]:
        api_assert(
            status is None or status in logic.STATUSES,
            "Status must be draft, confirmed or blocked",
        )
    api_assert(
        all((m.get("label") or "").strip() for m in measures or []),
        "Every measure needs a name",
    )

    with DBSession() as session:
        _get_metric(metric_id, session)
        metric = logic.update_metric(
            metric_id, current_user.id, fields, measures=measures, session=session
        )
        return logic.get_metric_detail(metric, session=session)


@register("/dictionary/metric/<int:metric_id>/notebook/", methods=["POST"])
def get_or_create_metric_notebook(metric_id, engine_id):
    with DBSession() as session:
        metric = _get_metric(metric_id, session)
        verify_query_engine_permission(engine_id, session=session)
        api_assert(
            engine_id
            in [
                engine.id
                for engine in admin_logic.get_query_engines_by_environment(
                    metric.environment_id, session=session
                )
            ],
            "The query engine is not in this metric's environment",
        )
        environment = Environment.get(id=metric.environment_id, session=session)
        doc = logic.get_or_create_notebook(
            metric,
            current_user.id,
            engine_id,
            public=environment.shareable,
            session=session,
        )
        return {"data_doc_id": doc.id}


@register("/dictionary/data_doc/<int:data_doc_id>/metric/", methods=["GET"])
def get_metric_for_data_doc(data_doc_id):
    """The metric a notebook was made from, if any."""
    with DBSession() as session:
        metric = logic.get_metric_by_data_doc_id(data_doc_id, session=session)
        if metric is None:
            return None
        verify_environment_permission([metric.environment_id])
        return {"id": metric.id, "name": metric.name}


@register("/dictionary/segment/", methods=["GET"])
def get_segments(environment_id):
    verify_environment_permission([environment_id])
    return logic.get_segments(environment_id)


@register("/dictionary/field_table/", methods=["GET"])
def get_field_tables(environment_id):
    verify_environment_permission([environment_id])
    return logic.get_field_tables(environment_id)


@register("/dictionary/table/", methods=["GET"])
def get_table_dictionary(environment_id, table_name):
    verify_environment_permission([environment_id])
    return logic.get_table_dictionary(environment_id, table_name)
