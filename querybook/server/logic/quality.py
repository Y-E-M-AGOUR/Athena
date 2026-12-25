"""Data quality: checks that list the records with a problem, what each run
found, and fixing a flagged record in place. A fix follows the rules in Who
can edit, admins included, and is logged so it can be undone."""

import re

import requests

from app.db import with_session
from const.db import description_length, now
from env import QuerybookSettings
from lib.dictionary_store import (
    DictionaryError,
    DictionaryUnavailable,
    DictionaryViewOnly,
)
from lib.logger import get_logger
from lib.record_store import RecordConflict, as_one_select, get_record_store
from logic import admin as admin_logic
from logic import edit_map as edit_map_logic
from logic import schedule as schedule_logic
from models.quality import QualityCheck, QualityCheckRun, RecordEdit

LOG = get_logger(__file__)

# Figure: the problem changes a reported number. Gap: data is missing or
# wrong, but the numbers work around it. Info: worth knowing, nothing more.
SEVERITIES = ("figure", "gap", "info")
VALUES = (
    "key",
    "name",
    "description",
    "metric_name",
    "severity",
    "owner_team",
    "suggested_fix",
    "sql_query",
    "total_sql",
    "fix_table",
    "fix_key",
    "fix_columns",
    "slack_channel",
)
# A check's row can suggest a field's new value in a column with this start
SUGGESTED = "suggested_"
# How many flagged records a run keeps
ROW_LIMIT = 500
RUN_HISTORY = 30
EDIT_LIMIT = 200
SCHEDULED_BY = "Schedule"
SCHEDULE_NAME = "run_quality_checks"
SCHEDULE_TASK = "tasks.run_quality_checks.run_quality_checks"
SCHEDULE_CRON = "0 6 * * *"


class QualityError(DictionaryError):
    pass


def _clean(value):
    return (value.strip() or None) if isinstance(value, str) else value


@with_session
def _find_records(environment_id, session=None):
    """The database the environment's checks run on: its first query engine
    that is reached with a connection string."""
    for engine in admin_logic.get_query_engines_by_environment(
        environment_id, ordered=True, session=session
    ):
        records = get_record_store(engine.get_engine_params() or {})
        if records is not None:
            return records
    return None


def _records(environment_id, session):
    records = _find_records(environment_id, session=session)
    if records is None:
        raise DictionaryUnavailable("This environment has no database to check.")
    return records


def _checks(environment_id, session):
    return session.query(QualityCheck).filter_by(environment_id=environment_id)


def _get(environment_id, check_id, session):
    check = _checks(environment_id, session).filter_by(id=check_id).first()
    if check is None:
        raise QualityError("This check is no longer there. Reload the page.")
    return check


# ---------- the checks ----------


@with_session
def get_checks(environment_id, session=None):
    """Every check with its latest runs, newest first, without the records."""
    records = _find_records(environment_id, session=session)
    checks = _checks(environment_id, session).order_by(QualityCheck.name).all()
    today = now().replace(hour=0, minute=0, second=0, microsecond=0)
    return {
        "checks": [
            {
                **check.to_dict(),
                "runs": [run.to_dict() for run in check.runs.limit(RUN_HISTORY)],
            }
            for check in checks
        ],
        "can_save": records is not None and records.can_save,
        # Whether Athena can post to Slack itself
        "can_send": bool(QuerybookSettings.QUERYBOOK_SLACK_TOKEN),
        "alerted_today": sum(
            check.alerted_at is not None and check.alerted_at >= today
            for check in checks
        ),
        "fixed_this_month": count_fixes_this_month(environment_id, session),
    }


def count_fixes_this_month(environment_id, session):
    """The fixes saved this month that still stand."""
    month = now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return (
        session.query(RecordEdit)
        .filter(
            RecordEdit.environment_id == environment_id,
            RecordEdit.undone_at.is_(None),
            RecordEdit.edited_at >= month,
        )
        .count()
    )


@with_session
def get_check(environment_id, check_id, link, session=None):
    """One check with the records its latest run flagged, and the message
    for its team. `link` is where the check opens in Athena."""
    check = _get(environment_id, check_id, session)
    latest = check.runs.first()
    return {
        **check.to_dict(),
        "run": latest.to_dict(with_rows=True) if latest else None,
        # What each of the run's rows suggests, in the same order
        "suggestions": _suggestions(check, latest),
        "message": alert_message(check, link),
    }


def _key(values):
    """A check's key: the one given, or one made from its name."""
    name = (values.get("key") or values.get("name") or "").strip().lower()
    return re.sub(r"[^a-z0-9]+", "-", name).strip("-")


def _apply(check, values, session):
    for name, value in values.items():
        setattr(check, name, _clean(value))
    check.fix_columns = [
        column.strip() for column in check.fix_columns or [] if column.strip()
    ]
    check.key = _key({"key": check.key, "name": check.name})
    for sql_query in (check.sql_query, check.total_sql):
        if sql_query:
            as_one_select(sql_query)
    fix = (check.fix_table, check.fix_key, check.fix_columns)
    if any(fix) and not all(fix):
        raise QualityError(
            "To fix records from this check, fill in its table, the column "
            "that identifies a record, and the columns to change."
        )
    same = _checks(check.environment_id, session).filter_by(key=check.key)
    if any(other is not check for other in same):
        raise QualityError(f"There's already a check with the key {check.key}.")


def _fill(check, values, session):
    """Set the check's values. A refused change leaves nothing behind."""
    try:
        with session.no_autoflush:
            _apply(check, values, session)
    except QualityError:
        session.rollback()
        raise


def _ensure_schedule(session):
    """Checks run once a day. Admins change when under Admin, Job Status."""
    if schedule_logic.get_task_schedule_by_name(SCHEDULE_NAME, session=session) is None:
        schedule_logic.create_task_schedule(
            SCHEDULE_NAME,
            SCHEDULE_TASK,
            cron=SCHEDULE_CRON,
            enabled=True,
            commit=False,
            session=session,
        )


@with_session
def create_check(environment_id, values, session=None):
    check = QualityCheck(environment_id=environment_id)
    _fill(check, values, session)
    session.add(check)
    _ensure_schedule(session)
    session.commit()
    return check.to_dict()


@with_session
def update_check(environment_id, check_id, values, session=None):
    check = _get(environment_id, check_id, session)
    _fill(check, values, session)
    session.commit()
    return check.to_dict()


@with_session
def delete_check(environment_id, check_id, session=None):
    session.delete(_get(environment_id, check_id, session))
    session.commit()


@with_session
def import_checks(environment_id, checks, session=None):
    """Add the checks of an exported list. A check that is already here, by
    its key, stays as it is. Returns how many were added."""
    known = {check.key for check in _checks(environment_id, session)}
    added = 0
    for values in checks:
        if _key(values) in known:
            continue
        check = QualityCheck(environment_id=environment_id)
        _fill(check, values, session)
        session.add(check)
        known.add(check.key)
        added += 1
    if added:
        _ensure_schedule(session)
    session.commit()
    return {"count": added}


# ---------- running ----------


def _run(check, records, actor, session):
    run = QualityCheckRun(check_id=check.id, run_by=actor, run_at=now())
    try:
        found = records.select(check.sql_query, ROW_LIMIT)
        if check.total_sql:
            total = records.select(check.total_sql, 1)["rows"]
            try:
                run.total_count = int(total[0][0])
            except (IndexError, TypeError, ValueError):
                raise QualityError(
                    "The query for how many records were checked must return "
                    "one number."
                )
        run.columns, run.rows = found["columns"], found["rows"]
        run.failing_count = found["count"]
    except DictionaryError as error:
        run.total_count = None
        run.error = str(error)[:description_length]
    # Only the latest run keeps its records
    session.query(QualityCheckRun).filter_by(check_id=check.id).update(
        {"columns": None, "rows": None}
    )
    session.add(run)
    session.commit()
    return run.to_dict(with_rows=True)


@with_session
def run_check(environment_id, check_id, actor, session=None):
    check = _get(environment_id, check_id, session)
    return _run(check, _records(environment_id, session), actor, session)


@with_session
def run_all_checks(session=None):
    """Run every check in every environment. Returns how many ran."""
    count = 0
    environment_ids = [
        row[0] for row in session.query(QualityCheck.environment_id).distinct()
    ]
    for environment_id in environment_ids:
        try:
            records = _records(environment_id, session)
        except DictionaryError as error:
            LOG.warning("Environment %s: %s", environment_id, error)
            continue
        for check_id in [check.id for check in _checks(environment_id, session)]:
            # One check that can't be stored shouldn't stop the rest
            try:
                _run(
                    _get(environment_id, check_id, session),
                    records,
                    SCHEDULED_BY,
                    session,
                )
                count += 1
            except Exception as error:
                session.rollback()
                LOG.error("Check %s could not run: %s", check_id, type(error).__name__)
    return count


# ---------- fixing a record ----------


def _as_new_values(changes):
    """What was typed, as the values to save. Nothing typed clears a field."""
    return {
        column: None if value is None or str(value).strip() == "" else str(value)
        for column, value in changes.items()
    }


def _require_flagged(check, key_value):
    """A fix is for a record the check's latest run lists, not for any
    record in the table."""
    run = check.runs.first()
    columns = (run.columns if run else None) or []
    flagged = check.fix_key in columns and any(
        str(row[columns.index(check.fix_key)]) == str(key_value)
        for row in run.rows or []
    )
    if not flagged:
        raise QualityError(
            "This check's latest run doesn't list this record. Run it again."
        )


@with_session
def preview_fix(
    environment_id, check_id, key_value, changes, reason, person, session=None
):
    """What a fix would change on one flagged record, and whether the rules
    in Who can edit allow each change. With no changes, the record's values
    as they are now."""
    check = _get(environment_id, check_id, session)
    if not check.fix_table:
        raise QualityError("This check has no fix set up yet.")
    unknown = sorted(set(changes) - set(check.fix_columns))
    if unknown:
        raise QualityError(f"This check can't change {', '.join(unknown)}.")
    changes = _as_new_values(changes)
    _require_flagged(check, key_value)

    records = _records(environment_id, session)
    current = records.get_values(
        check.fix_table, check.fix_key, key_value, check.fix_columns
    )
    fields = []
    for column in check.fix_columns:
        field = {
            "column": column,
            "old_value": current[column],
            "new_value": changes.get(column, current[column]),
        }
        field["changed"] = field["new_value"] != field["old_value"]
        verdict = (
            edit_map_logic.check_edit(
                environment_id,
                check.fix_table,
                column,
                value=field["new_value"],
                reason=reason,
                person=person,
                session=session,
            )
            if field["changed"]
            else {"allowed": True, "problems": [], "linked_changes": []}
        )
        fields.append({**field, **verdict})
    return {
        "table_name": check.fix_table,
        "key_column": check.fix_key,
        "key_value": key_value,
        "fields": fields,
        "can_save": records.can_save,
    }


@with_session
def save_fix(
    environment_id,
    check_id,
    key_value,
    changes,
    reason,
    actor,
    person,
    seen=None,
    session=None,
):
    """Save a fix right away and log each field it changed. `seen` is what
    each field held when the person opened the record."""
    check = _get(environment_id, check_id, session)
    preview = preview_fix(
        environment_id, check_id, key_value, changes, reason, person, session=session
    )
    changed = [field for field in preview["fields"] if field["changed"]]
    if not changed:
        raise QualityError("Nothing was saved. No value was changed.")
    problems = [problem for field in changed for problem in field["problems"]]
    if problems:
        raise QualityError("Nothing was saved. " + " ".join(dict.fromkeys(problems)))
    moved = [
        field["column"]
        for field in changed
        if field["column"] in (seen or {})
        and seen[field["column"]] != field["old_value"]
    ]
    if moved:
        raise RecordConflict(
            f"Nothing was saved. {', '.join(moved)} changed after you opened "
            "this record. Open it again."
        )

    edits = [
        RecordEdit(
            environment_id=environment_id,
            check_id=check.id,
            check_name=check.name,
            table_name=check.fix_table,
            key_column=check.fix_key,
            key_value=str(key_value),
            column_name=field["column"],
            old_value=field["old_value"],
            new_value=field["new_value"],
            reason=_clean(reason),
            edited_by=actor,
        )
        for field in changed
    ]
    session.add_all(edits)
    # The log is written first, so a record never changes without it
    session.flush()
    try:
        saved = _records(environment_id, session).set_values(
            check.fix_table,
            check.fix_key,
            key_value,
            {field["column"]: field["new_value"] for field in changed},
            expected={field["column"]: field["old_value"] for field in changed},
            actor=actor,
        )
    except Exception:
        session.rollback()
        raise
    for edit in edits:
        # As the database holds it, which is what an undo looks for
        edit.new_value = saved[edit.column_name]
    session.commit()
    return [edit.to_dict() for edit in edits]


def _suggestions(check, run):
    """What a run suggests for each record it flagged, in the order of its
    rows: the fix columns whose `suggested_<column>` value isn't empty."""
    if run is None:
        return []
    columns = [str(column).lower() for column in run.columns or []]
    offered = {
        column: columns.index(SUGGESTED + column.lower())
        for column in check.fix_columns or []
        if SUGGESTED + column.lower() in columns
    }
    return [
        {
            column: str(row[index])
            for column, index in offered.items()
            if row[index] is not None and str(row[index]).strip()
        }
        for row in run.rows or []
    ]


@with_session
def save_suggested_fixes(environment_id, check_id, reason, actor, person, session=None):
    """Save the fix the latest run suggests for each flagged record. Each
    record is saved on its own, by the same rules as a single fix, so one
    that is refused doesn't stop the rest."""
    check = _get(environment_id, check_id, session)
    run = check.runs.first()
    columns = (run.columns if run else None) or []
    fixes = (
        [
            (row[columns.index(check.fix_key)], changes)
            for row, changes in zip(run.rows or [], _suggestions(check, run))
            if changes
        ]
        if check.fix_key in columns
        else []
    )
    if not fixes:
        raise QualityError("This check's latest run suggests no fix.")
    records = _records(environment_id, session)
    if not records.can_save:
        raise DictionaryViewOnly(
            "Nothing was saved. Athena has view-only access to this database."
        )
    saved, refused = 0, {}
    for key_value, changes in fixes:
        try:
            save_fix(
                environment_id,
                check_id,
                key_value,
                changes,
                reason,
                actor,
                person,
                session=session,
            )
            saved += 1
        except DictionaryError as error:
            session.rollback()
            refused[str(error)] = refused.get(str(error), 0) + 1
    return {
        "saved": saved,
        "refused": [
            {"message": message, "count": count} for message, count in refused.items()
        ],
    }


# ---------- telling the team ----------


def alert_message(check, link):
    """What to post to the owning team. Counts and a link only: no records."""
    run = check.runs.first()
    if run is None:
        count = "It has not run yet"
    elif run.error or run.failing_count is None:
        count = "Its last run couldn't finish"
    elif run.total_count:
        count = (
            f"Flagged: {run.failing_count:,} of {run.total_count:,} "
            f"record{'' if run.total_count == 1 else 's'}"
        )
    else:
        count = (
            f"Flagged: {run.failing_count:,} "
            f"record{'' if run.failing_count == 1 else 's'}"
        )
    affects = f" This affects {check.metric_name}." if check.metric_name else ""
    lines = [
        f"*Data quality: {check.name}*",
        check.owner_team and f"For: {check.owner_team}",
        f"{count}.{affects}",
        check.description and f"Why it matters: {check.description}",
        check.suggested_fix and f"Suggested fix: {check.suggested_fix}",
        f"See the records in Athena: {link}",
    ]
    return "\n".join(line for line in lines if line)


def _post_to_slack(channel, text):
    try:
        reply = requests.post(
            "https://slack.com/api/chat.postMessage",
            json={"channel": channel, "text": text},
            headers={
                "Authorization": f"Bearer {QuerybookSettings.QUERYBOOK_SLACK_TOKEN}"
            },
            timeout=15,
        ).json()
    except (requests.RequestException, ValueError):
        raise QualityError("Slack didn't answer. Nothing was sent.")
    if not reply.get("ok"):
        raise QualityError(
            f"Slack refused the message ({reply.get('error', 'no reason given')}). "
            "Nothing was sent."
        )


@with_session
def alert_team(environment_id, check_id, link, actor, send, session=None):
    """Note that a check's team was told about it. With `send`, Athena posts
    the message to the check's Slack channel first."""
    check = _get(environment_id, check_id, session)
    if send:
        if not QuerybookSettings.QUERYBOOK_SLACK_TOKEN or not check.slack_channel:
            raise QualityError(
                "Athena can't post this itself: it needs a Slack token and "
                "the check needs a channel. Copy the message instead."
            )
        _post_to_slack(check.slack_channel, alert_message(check, link))
    check.alerted_at, check.alerted_by = now(), actor
    session.commit()
    return check.to_dict()


@with_session
def get_edits(environment_id, session=None):
    """The latest record fixes, newest first."""
    return [
        edit.to_dict()
        for edit in session.query(RecordEdit)
        .filter_by(environment_id=environment_id)
        .order_by(RecordEdit.id.desc())
        .limit(EDIT_LIMIT)
    ]


@with_session
def undo_edit(environment_id, edit_id, reason, actor, person, session=None):
    """Put a fixed field back as it was. The rules apply to this too, so an
    undo may need a reason of its own."""
    edit = (
        session.query(RecordEdit)
        .filter_by(environment_id=environment_id, id=edit_id)
        .first()
    )
    if edit is None:
        raise QualityError("This change is no longer in the log.")
    if edit.undone_at is not None:
        raise QualityError("This change was already undone.")
    verdict = edit_map_logic.check_edit(
        environment_id,
        edit.table_name,
        edit.column_name,
        value=edit.old_value,
        reason=reason,
        person=person,
        session=session,
    )
    if not verdict["allowed"]:
        raise QualityError("Nothing was undone. " + " ".join(verdict["problems"]))

    edit.undone_by, edit.undone_at, edit.undone_reason = actor, now(), _clean(reason)
    session.flush()
    try:
        _records(environment_id, session).set_values(
            edit.table_name,
            edit.key_column,
            edit.key_value,
            {edit.column_name: edit.old_value},
            expected={edit.column_name: edit.new_value},
            actor=actor,
        )
    except Exception:
        session.rollback()
        raise
    session.commit()
    return edit.to_dict()


@with_session
def rerun_check(environment_id, check_id, actor, session=None):
    """Look again after a record changed. A check that has since been
    removed is left alone."""
    check = _checks(environment_id, session).filter_by(id=check_id).first()
    if check is not None:
        return _run(check, _records(environment_id, session), actor, session)
