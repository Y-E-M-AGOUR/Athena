from app.datasource import admin_only, api_assert, register
from datasources.dictionary import get_editor_name, in_environment
from logic import certification as logic


@register("/certification/", methods=["GET"])
@in_environment
def get_certifications(environment_id, metric_id=None):
    return logic.get_certifications(environment_id, metric_id=metric_id)


@register("/certification/metric/<int:metric_id>/", methods=["POST"])
@admin_only
@in_environment
def certify_measure(environment_id, metric_id, measure_key, sql_query):
    logic.certify(environment_id, metric_id, measure_key, sql_query, get_editor_name())


@register("/certification/metric/<int:metric_id>/", methods=["DELETE"])
@admin_only
@in_environment
def remove_measure_certification(environment_id, metric_id, measure_key):
    logic.remove_certification(environment_id, metric_id, measure_key)


@register("/certification/claude_data/", methods=["POST"])
@admin_only
@in_environment
def import_claude_queries(environment_id, queries):
    api_assert(isinstance(queries, list), "This isn't a list of certified queries")
    ids = set()
    for query in queries:
        api_assert(
            isinstance(query, dict)
            and all(
                isinstance(query.get(name), str) and query[name].strip()
                for name in ("id", "title", "sql")
            ),
            "Every query needs an id, a title and its SQL",
        )
        api_assert(query["id"] not in ids, f"{query['id']} is listed twice")
        ids.add(query["id"])
    return {"count": logic.import_claude_queries(environment_id, queries)}
