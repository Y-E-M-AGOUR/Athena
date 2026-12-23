"""Who can edit: the fields open to editing outside the apps that own them,
the teams that may edit each, and the rules an edit must follow. The teams
and the rules hold for everyone, admins included."""

from app.db import with_session
from lib.dictionary_store import DictionaryError
from models.edit_map import EditField, EditRule, EditTeam

# Live: already editable through a tool. Approved: may be built. Proposed:
# waiting for an admin's decision. Locked: never edited outside its app.
STATUSES = ("live", "approved", "proposed", "locked")
EDITABLE_STATUSES = ("live", "approved")
RULE_KINDS = (
    "required",
    "allowed",
    "also",
    "history",
    "lock",
    "check",
    "who",
    "general",
    "app_only",
)
# Rules about every edit, not one table
GENERAL_KINDS = ("general", "app_only")
# What an edit also changes, shown before it's saved
LINKED_KINDS = ("also", "history")
MODELS = {"team": EditTeam, "field": EditField, "rule": EditRule}
VALUES = {
    "team": ("name", "description", "members_source", "members", "everyone"),
    "field": ("table_name", "column_name", "status", "reach", "note", "team_ids"),
    "rule": (
        "table_name",
        "column_names",
        "kind",
        "title",
        "rule",
        "source",
        "allowed_values",
        "reason_values",
    ),
}


class EditMapError(DictionaryError):
    pass


def _clean(value):
    return (value.strip() or None) if isinstance(value, str) else value


def _query(model, environment_id, session):
    return session.query(model).filter_by(environment_id=environment_id)


@with_session
def get_map(environment_id, table_name=None, session=None):
    """Everything on the page, or only what concerns one table."""
    fields = _query(EditField, environment_id, session)
    rules = _query(EditRule, environment_id, session)
    if table_name is not None:
        fields = fields.filter_by(table_name=table_name)
        rules = rules.filter_by(table_name=table_name)
    return {
        "teams": [
            team.to_dict()
            for team in _query(EditTeam, environment_id, session).order_by(
                EditTeam.name
            )
        ],
        "fields": [
            field.to_dict()
            for field in fields.order_by(EditField.table_name, EditField.column_name)
        ],
        "rules": [rule.to_dict() for rule in rules.order_by(EditRule.id)],
    }


def _get(kind, environment_id, entry_id, session):
    entry = _query(MODELS[kind], environment_id, session).filter_by(id=entry_id).first()
    if entry is None:
        raise EditMapError("It's no longer there. Reload the page.")
    return entry


def _apply(kind, entry, values, session):
    values = {name: _clean(value) for name, value in values.items()}
    team_ids = values.pop("team_ids", None)
    for name, value in values.items():
        setattr(entry, name, value)
    if team_ids is not None:
        entry.teams = (
            _query(EditTeam, entry.environment_id, session)
            .filter(EditTeam.id.in_(team_ids))
            .all()
        )
    if kind == "rule":
        if entry.kind in GENERAL_KINDS:
            entry.table_name = entry.column_names = None
        elif not entry.table_name:
            raise EditMapError("Fill in the table this rule is about.")


def _verify_unique(kind, entry, session):
    if kind == "rule":
        return
    same = _query(MODELS[kind], entry.environment_id, session)
    if kind == "team":
        same = same.filter_by(name=entry.name)
        message = f"There's already a team named {entry.name}."
    else:
        same = same.filter_by(
            table_name=entry.table_name, column_name=entry.column_name
        )
        message = f"{entry.table_name}.{entry.column_name} is already listed."
    if any(other is not entry for other in same):
        raise EditMapError(message)


def _fill(kind, entry, values, session):
    """Set the entry's values. A refused change leaves nothing behind."""
    try:
        with session.no_autoflush:
            _apply(kind, entry, values, session)
            _verify_unique(kind, entry, session)
    except EditMapError:
        session.rollback()
        raise


@with_session
def create_entry(environment_id, kind, values, session=None):
    entry = MODELS[kind](environment_id=environment_id)
    _fill(kind, entry, values, session)
    session.add(entry)
    session.commit()
    return entry.to_dict()


@with_session
def update_entry(environment_id, kind, entry_id, values, session=None):
    entry = _get(kind, environment_id, entry_id, session)
    _fill(kind, entry, values, session)
    session.commit()
    return entry.to_dict()


@with_session
def delete_entry(environment_id, kind, entry_id, session=None):
    session.delete(_get(kind, environment_id, entry_id, session))
    session.commit()


@with_session
def import_map(environment_id, content, session=None):
    """Add the teams, fields and rules of an exported map. What's already
    listed stays as it is, so decisions made here survive a second import.
    Returns how many of each were added."""
    teams = {
        team.name: team for team in _query(EditTeam, environment_id, session).all()
    }
    fields = {
        (field.table_name, field.column_name)
        for field in _query(EditField, environment_id, session)
    }
    rules = {
        (rule.table_name, rule.column_names, rule.kind, rule.rule)
        for rule in _query(EditRule, environment_id, session)
    }
    added = {"teams": 0, "fields": 0, "rules": 0}

    for values in content.get("teams") or []:
        if values["name"] not in teams:
            team = EditTeam(environment_id=environment_id)
            _apply("team", team, values, session)
            session.add(team)
            teams[team.name] = team
            added["teams"] += 1

    for values in content.get("fields") or []:
        key = (values["table_name"], values["column_name"])
        if key not in fields:
            field = EditField(environment_id=environment_id)
            team_names = values.get("teams") or []
            _apply(
                "field",
                field,
                {name: value for name, value in values.items() if name != "teams"},
                session,
            )
            field.teams = [teams[name] for name in team_names if name in teams]
            session.add(field)
            fields.add(key)
            added["fields"] += 1

    for values in content.get("rules") or []:
        rule = EditRule(environment_id=environment_id)
        try:
            _apply("rule", rule, values, session)
        except EditMapError:
            session.rollback()
            raise
        key = (rule.table_name, rule.column_names, rule.kind, rule.rule)
        if key not in rules:
            session.add(rule)
            rules.add(key)
            added["rules"] += 1

    session.commit()
    return added


def _is_on(team, person):
    names = {name.strip().lower() for name in person if name}
    return team.everyone or any(
        member.strip().lower() in names for member in team.members or []
    )


def _covers(rule, column_name):
    names = [name.strip() for name in (rule.column_names or "*").split(",")]
    return "*" in names or column_name in names


@with_session
def check_edit(
    environment_id,
    table_name,
    column_name,
    value=None,
    reason=None,
    is_delete=False,
    person=(),
    session=None,
):
    """Whether `person`, given as the email and username they go by, may
    change a record's field to `value`. Returns the problems that stop it,
    and what else the change sets off. No role is exempt."""
    if is_delete:
        return {
            "allowed": False,
            "problems": [
                "Records are never deleted here. Delete in the app that owns them."
            ],
            "linked_changes": [],
        }

    name = f"{table_name}.{column_name}"
    field = (
        _query(EditField, environment_id, session)
        .filter_by(table_name=table_name, column_name=column_name)
        .first()
    )
    problems = []
    if field is None:
        problems.append(f"{name} isn't on the list of fields that can be edited.")
    elif field.status == "locked":
        problems.append(f"{name} is locked. Nobody can edit it, admins included.")
    elif field.status not in EDITABLE_STATUSES:
        problems.append(f"{name} is proposed. An admin has to approve it first.")
    elif not field.teams:
        problems.append(f"No team is set to edit {name}.")
    elif not any(_is_on(team, person) for team in field.teams):
        teams = ", ".join(team.name for team in field.teams)
        problems.append(f"You aren't on a team that may edit {name}: {teams}.")

    rules = [
        rule
        for rule in _query(EditRule, environment_id, session)
        .filter_by(table_name=table_name)
        .order_by(EditRule.id)
        if _covers(rule, column_name)
    ]
    text = "" if value is None else str(value)
    for rule in rules:
        if rule.allowed_values is not None and text not in rule.allowed_values:
            problems.append(
                f"{text or 'An empty value'} isn't allowed. "
                f"Use one of: {', '.join(rule.allowed_values)}."
            )
        needs_reason = rule.reason_values is not None and (
            not rule.reason_values or text in rule.reason_values
        )
        if needs_reason and not (reason or "").strip():
            problems.append("Give a reason for this change.")
    return {
        "allowed": not problems,
        "problems": list(dict.fromkeys(problems)),
        "linked_changes": [rule.rule for rule in rules if rule.kind in LINKED_KINDS],
    }
