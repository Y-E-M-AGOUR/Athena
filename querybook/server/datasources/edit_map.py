from flask_login import current_user

from app.datasource import admin_only, api_assert, register
from app.db import DBSession
from datasources.dictionary import in_environment
from logic import edit_map as logic
from models.user import User


def get_person():
    """The names the signed-in person may be listed under on a team."""
    with DBSession() as session:
        user = User.get(id=current_user.id, session=session)
        return [user.email, user.username]


def _is_text(value, required=False):
    if value is None or value == "":
        return not required
    return isinstance(value, str) and bool(value.strip())


def _is_text_list(value):
    return value is None or (
        isinstance(value, list) and all(isinstance(item, str) for item in value)
    )


def _verify_values(kind, values, is_new=False):
    api_assert(kind in logic.MODELS, "Unknown kind of entry", status_code=404)
    api_assert(
        isinstance(values, dict) and set(values) <= set(logic.VALUES[kind]),
        "Unknown field",
    )

    def verify(name, is_valid, message):
        if is_new or name in values:
            api_assert(is_valid(values.get(name)), message)

    def required(value):
        return _is_text(value, required=True)

    if kind == "team":
        verify("name", required, "Give the team a name")
        api_assert(_is_text_list(values.get("members")), "Members must be a list")
        api_assert(
            isinstance(values.get("everyone", False), bool),
            "Everyone must be yes or no",
        )
    elif kind == "field":
        verify("table_name", required, "Fill in the table")
        verify("column_name", required, "Fill in the column")
        verify(
            "status",
            lambda status: status in logic.STATUSES,
            f"Status must be one of: {', '.join(logic.STATUSES)}",
        )
        api_assert(
            isinstance(values.get("team_ids", []), list)
            and all(isinstance(team_id, int) for team_id in values.get("team_ids", [])),
            "Teams must be a list of team ids",
        )
    else:
        verify(
            "kind",
            lambda rule_kind: rule_kind in logic.RULE_KINDS,
            f"Kind must be one of: {', '.join(logic.RULE_KINDS)}",
        )
        verify("rule", required, "Write the rule")
        for name in ("allowed_values", "reason_values"):
            api_assert(_is_text_list(values.get(name)), "Values must be a list")


@register("/edit_map/", methods=["GET"])
@in_environment
def get_edit_map(environment_id, table_name=None):
    return logic.get_map(environment_id, table_name=table_name)


@register("/edit_map/check/", methods=["POST"])
@in_environment
def check_edit(
    environment_id, table_name, column_name, value=None, reason=None, is_delete=False
):
    return logic.check_edit(
        environment_id,
        table_name,
        column_name,
        value=value,
        reason=reason,
        is_delete=is_delete,
        person=get_person(),
    )


@register("/edit_map/import/", methods=["POST"])
@admin_only
@in_environment
def import_edit_map(environment_id, content):
    api_assert(isinstance(content, dict), "This isn't an exported map")
    for kind, name in (("team", "teams"), ("field", "fields"), ("rule", "rules")):
        entries = content.get(name) or []
        api_assert(isinstance(entries, list), "This isn't an exported map")
        for entry in entries:
            api_assert(isinstance(entry, dict), "This isn't an exported map")
            teams = entry.get("teams") if kind == "field" else None
            api_assert(_is_text_list(teams), "A field's teams must be team names")
            _verify_values(
                kind,
                (
                    {key: value for key, value in entry.items() if key != "teams"}
                    if kind == "field"
                    else entry
                ),
                is_new=True,
            )
    return logic.import_map(environment_id, content)


@register("/edit_map/<string:kind>/", methods=["POST"])
@admin_only
@in_environment
def create_edit_map_entry(environment_id, kind, values):
    _verify_values(kind, values, is_new=True)
    return logic.create_entry(environment_id, kind, values)


@register("/edit_map/<string:kind>/<int:entry_id>/", methods=["PUT"])
@admin_only
@in_environment
def update_edit_map_entry(environment_id, kind, entry_id, values):
    _verify_values(kind, values)
    return logic.update_entry(environment_id, kind, entry_id, values)


@register("/edit_map/<string:kind>/<int:entry_id>/", methods=["DELETE"])
@admin_only
@in_environment
def delete_edit_map_entry(environment_id, kind, entry_id):
    _verify_values(kind, {})
    logic.delete_entry(environment_id, kind, entry_id)
