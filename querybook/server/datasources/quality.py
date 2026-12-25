import flask

from app.datasource import admin_only, api_assert, register
from const.db import description_length, name_length
from datasources.dictionary import get_editor_name, in_environment
from datasources.edit_map import get_person
from env import QuerybookSettings
from logic import environment as environment_logic
from logic import quality as logic

TEXT_VALUES = tuple(name for name in logic.VALUES if name != "fix_columns")


def _is_text(value):
    return value is None or isinstance(value, str)


def _verify_values(values, is_new=False):
    api_assert(
        isinstance(values, dict) and set(values) <= set(logic.VALUES),
        "Unknown field",
    )
    api_assert(
        all(_is_text(values.get(name)) for name in TEXT_VALUES), "Values must be text"
    )
    columns = values.get("fix_columns") or []
    api_assert(
        isinstance(columns, list) and all(isinstance(c, str) for c in columns),
        "The columns to change must be a list of names",
    )

    def verify(name, is_valid, message):
        if is_new or name in values:
            api_assert(is_valid(values.get(name)), message)

    def required(value):
        return isinstance(value, str) and bool(value.strip())

    verify("name", required, "Give the check a name")
    verify("sql_query", required, "Write the query that finds the records")
    verify(
        "severity",
        lambda severity: severity in logic.SEVERITIES,
        f"Severity must be one of: {', '.join(logic.SEVERITIES)}",
    )


def _verify_reason(reason):
    api_assert(_is_text(reason), "The reason must be text")
    api_assert(len(reason or "") <= description_length, "The reason is too long")


def _verify_fix(key_value, changes, reason):
    _verify_reason(reason)
    api_assert(
        isinstance(key_value, (str, int))
        and not isinstance(key_value, bool)
        and len(str(key_value)) <= name_length,
        "Say which record to fix",
    )
    api_assert(
        isinstance(changes, dict)
        and all(
            value is None or isinstance(value, (str, int, float))
            for value in changes.values()
        ),
        "The new values must be text",
    )


def _link(environment_id, check_id):
    """Where a check opens in Athena, for the message to its team."""
    base = QuerybookSettings.PUBLIC_URL or flask.request.host_url
    name = environment_logic.get_environment_by_id(environment_id).name
    return f"{base.rstrip('/')}/{name}/dictionary/quality/?check={check_id}"


@register("/quality/", methods=["GET"])
@in_environment
def get_quality_checks(environment_id):
    return logic.get_checks(environment_id)


@register("/quality/check/<int:check_id>/", methods=["GET"])
@in_environment
def get_quality_check(environment_id, check_id):
    return logic.get_check(environment_id, check_id, _link(environment_id, check_id))


@register("/quality/check/", methods=["POST"])
@admin_only
@in_environment
def create_quality_check(environment_id, values):
    _verify_values(values, is_new=True)
    return logic.create_check(environment_id, values)


@register("/quality/check/<int:check_id>/", methods=["PUT"])
@admin_only
@in_environment
def update_quality_check(environment_id, check_id, values):
    _verify_values(values)
    return logic.update_check(environment_id, check_id, values)


@register("/quality/check/<int:check_id>/", methods=["DELETE"])
@admin_only
@in_environment
def delete_quality_check(environment_id, check_id):
    logic.delete_check(environment_id, check_id)


@register("/quality/import/", methods=["POST"])
@admin_only
@in_environment
def import_quality_checks(environment_id, checks):
    api_assert(isinstance(checks, list), "This isn't a list of checks")
    for check in checks:
        _verify_values(check, is_new=True)
    return logic.import_checks(environment_id, checks)


@register("/quality/check/<int:check_id>/run/", methods=["POST"])
@admin_only
@in_environment
def run_quality_check(environment_id, check_id):
    return logic.run_check(environment_id, check_id, get_editor_name())


@register("/quality/check/<int:check_id>/fix/preview/", methods=["POST"])
@admin_only
@in_environment
def preview_record_fix(environment_id, check_id, key_value, changes=None, reason=None):
    changes = {} if changes is None else changes
    _verify_fix(key_value, changes, reason)
    return logic.preview_fix(
        environment_id, check_id, key_value, changes, reason, get_person()
    )


@register("/quality/check/<int:check_id>/fix/", methods=["POST"])
@admin_only
@in_environment
def save_record_fix(
    environment_id, check_id, key_value, changes, reason=None, seen=None
):
    _verify_fix(key_value, changes, reason)
    api_assert(
        seen is None
        or (isinstance(seen, dict) and all(_is_text(value) for value in seen.values())),
        "The values you saw must be text",
    )
    edits = logic.save_fix(
        environment_id,
        check_id,
        key_value,
        changes,
        reason,
        get_editor_name(),
        get_person(),
        seen=seen,
    )
    # The record should now pass, so look again
    return {
        "edits": edits,
        "run": logic.rerun_check(environment_id, check_id, get_editor_name()),
    }


@register("/quality/check/<int:check_id>/fix/suggested/", methods=["POST"])
@admin_only
@in_environment
def save_suggested_fixes(environment_id, check_id, reason=None):
    _verify_reason(reason)
    result = logic.save_suggested_fixes(
        environment_id, check_id, reason, get_editor_name(), get_person()
    )
    if result["saved"]:
        logic.rerun_check(environment_id, check_id, get_editor_name())
    return result


@register("/quality/check/<int:check_id>/alert/", methods=["POST"])
@admin_only
@in_environment
def alert_check_team(environment_id, check_id, send=False):
    api_assert(isinstance(send, bool), "send must be true or false")
    return logic.alert_team(
        environment_id,
        check_id,
        _link(environment_id, check_id),
        get_editor_name(),
        send,
    )


@register("/quality/edits/", methods=["GET"])
@in_environment
def get_record_edits(environment_id):
    return logic.get_edits(environment_id)


@register("/quality/edit/<int:edit_id>/undo/", methods=["POST"])
@admin_only
@in_environment
def undo_record_edit(environment_id, edit_id, reason=None):
    _verify_reason(reason)
    edit = logic.undo_edit(
        environment_id, edit_id, reason, get_editor_name(), get_person()
    )
    logic.rerun_check(environment_id, edit["check_id"], get_editor_name())
    return edit
