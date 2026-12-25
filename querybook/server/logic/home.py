"""What Athena's home page says about an environment: how much is
certified, how many records need a fix, and what changed lately."""

from datetime import datetime

from app.db import with_session
from lib.dictionary_store import DictionaryError
from logic import certification as certification_logic
from logic import quality as quality_logic
from logic.dictionary import parse_datetime, find_store
from models.certification import MeasureCertification
from models.edit_map import EditField, EditTeam
from models.quality import QualityCheck, RecordEdit

CHANGE_LIMIT = 8
# How many checks the home page lists
TOP_CHECKS = 3
# How far back to read each log, so repeats don't leave the list short
READ_LIMIT = 40
DICTIONARY_CHANGES = {"INSERT": "added", "UPDATE": "changed", "DELETE": "removed"}


def _certified(environment_id, session):
    measures = [
        measure
        for metric in certification_logic.get_certifications(
            environment_id, session=session
        )["metrics"]
        for measure in metric["measures"]
    ]
    return {
        "measures": len(measures),
        "certified": sum(m["state"] == "certified" for m in measures),
        "needs_review": sum(m["state"] == "needs_review" for m in measures),
    }


def _flagged(environment_id, session):
    """What each check's latest run found. A run that failed counts nothing."""
    checks = session.query(QualityCheck).filter_by(environment_id=environment_id).all()
    found = [
        (check, run.failing_count)
        for check, run in ((check, check.runs.first()) for check in checks)
        if run is not None and run.failing_count is not None
    ]
    failing = sorted(
        ((check, count) for check, count in found if count > 0),
        key=lambda pair: (-pair[1], pair[0].name),
    )
    return {
        "checks": len(checks),
        "failing_checks": len(failing),
        "flagged": sum(count for _, count in found),
        "fixed_this_month": quality_logic.count_fixes_this_month(
            environment_id, session
        ),
        # The checks with the most flagged records, by name and team only
        "top": [
            {
                "id": check.id,
                "name": check.name,
                "owner_team": check.owner_team,
                "flagged": count,
            }
            for check, count in failing[:TOP_CHECKS]
        ],
    }


def _access(environment_id, session):
    """How much of Who can edit is filled in."""
    return {
        "teams": session.query(EditTeam)
        .filter_by(environment_id=environment_id)
        .count(),
        "fields": session.query(EditField)
        .filter_by(environment_id=environment_id)
        .count(),
    }


def _dictionary_changes(store):
    return [
        {
            "kind": "dictionary",
            "by": row["changed_by_label"] or row["changed_by"],
            "at": parse_datetime(row["changed_at"]),
            "what": DICTIONARY_CHANGES.get(row["operation"], "changed"),
            "name": row["entity_name"],
            "metric_id": (
                int(row["entity_id"])
                if row["entity_type"] == "metric" and row["operation"] != "DELETE"
                else None
            ),
        }
        for row in store.get_recent_history(READ_LIMIT) or []
    ]


def _changes(environment_id, dictionary_changes, metric_names, session):
    """The latest dictionary edits, sign-offs and record fixes, newest first.
    A fix is listed by its field, never by the record or its values."""
    sign_offs = (
        session.query(MeasureCertification)
        .filter_by(environment_id=environment_id)
        .order_by(MeasureCertification.certified_at.desc())
        .limit(READ_LIMIT)
    )
    edits = (
        session.query(RecordEdit)
        .filter_by(environment_id=environment_id)
        .order_by(RecordEdit.id.desc())
        .limit(READ_LIMIT)
    )
    changes = [
        *dictionary_changes,
        *(
            {
                "kind": "certification",
                "by": sign_off.certified_by,
                "at": sign_off.certified_at,
                "what": "signed off on a measure of",
                "name": metric_names[sign_off.metric_id],
                "metric_id": sign_off.metric_id,
            }
            for sign_off in sign_offs
            if sign_off.metric_id in metric_names
        ),
        *(
            {
                "kind": "fix",
                "by": edit.undone_by if edit.undone_at else edit.edited_by,
                "at": edit.undone_at or edit.edited_at,
                "what": "undid a fix to" if edit.undone_at else "fixed",
                "name": f"{edit.table_name}.{edit.column_name}",
                "metric_id": None,
            }
            for edit in edits
        ),
    ]
    changes.sort(key=lambda change: change["at"] or datetime.min, reverse=True)
    # Several saves of one thing in a row read as one line, at its latest
    latest = {}
    for change in changes:
        latest.setdefault(
            (change["kind"], change["by"], change["what"], change["name"]), change
        )
    return list(latest.values())[:CHANGE_LIMIT]


@with_session
def get_summary(environment_id, session=None):
    """The home page still loads when the dictionary can't be reached: its
    part is then left out."""
    summary = {
        "dictionary": None,
        "quality": _flagged(environment_id, session),
        "access": _access(environment_id, session),
    }
    dictionary_changes, metric_names = [], {}
    try:
        store = find_store(environment_id, session=session)
        if store is not None:
            metric_names = {
                row["metric_id"]: row["name"]
                for row in store.list("metric", columns=("metric_id", "name", "hidden"))
                if not row["hidden"]
            }
            summary["dictionary"] = {
                "metrics": len(metric_names),
                **_certified(environment_id, session),
            }
            dictionary_changes = _dictionary_changes(store)
    except DictionaryError:
        pass
    summary["changes"] = _changes(
        environment_id, dictionary_changes, metric_names, session
    )
    return summary
