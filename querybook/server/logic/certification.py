"""Certification of dictionary measures. An admin signs off on a measure's
SQL here. Claude Data keeps its own list of certified queries, imported from
a file, and each measure is compared with it."""

import re

import sqlparse
from sqlparse import tokens

from app.db import with_session
from const.db import now
from lib.dictionary_store import DictionaryError
from logic.dictionary import require_store
from models.certification import ClaudeDataQuery, MeasureCertification


class CertificationError(DictionaryError):
    pass


def _normalize(sql_query):
    """SQL without the differences that don't change what it does: spacing
    and line breaks outside quotes and comments. A comment keeps its line
    end, so joining lines can't hide the SQL that follows it."""
    parts = []
    for statement in sqlparse.parse(sql_query or ""):
        for token in statement.flatten():
            if token.ttype in tokens.Comment.Single:
                parts.append(token.value.rstrip() + "\n")
            elif token.ttype in tokens.Comment or token.ttype in tokens.String:
                parts.append(token.value)
            elif token.ttype in tokens.Whitespace:
                if parts and not parts[-1].endswith((" ", "\n")):
                    parts.append(" ")
            else:
                # Keywords such as GROUP BY come as one piece, spaces included
                parts.append(" ".join(token.value.split()))
    return "".join(parts).strip().rstrip("; \n")


# Claude Data writes a filter into its SQL as {{name}}
_FILTER = re.compile(r"\{\{\s*(\w+)\s*\}\}")
# What a filter may be filled in with: one word, or nothing. Anything longer
# could bring more SQL with it.
_FILTER_VALUE = r"[\w.:+/-]*"


def _fill_in(claude_sql, sql_query):
    """The filter values that turn Claude Data's query into this SQL, or
    None when nothing does. A filter used twice takes one value. Both are
    normalized."""
    pattern, groups, position = "", {}, 0
    for found in _FILTER.finditer(claude_sql):
        pattern += re.escape(claude_sql[position : found.start()])
        name = found.group(1)
        if name in groups:
            pattern += f"(?P={groups[name]})"
        else:
            groups[name] = f"f{len(groups)}"
            pattern += f"(?P<{groups[name]}>{_FILTER_VALUE})"
        position = found.end()
    pattern += re.escape(claude_sql[position:])

    filled = re.fullmatch(pattern, sql_query)
    if filled is None:
        return None
    return {name: filled.group(group) for name, group in groups.items()}


def _name(value):
    return " ".join((value or "").split()).casefold()


def _describe(measure, sign_off, claude_query):
    """One measure's standing here and in Claude Data."""
    sql_query = _normalize(measure.get("sql_query"))
    state = "none"
    if sign_off is not None:
        is_current = _normalize(sign_off.sql_query) == sql_query
        state = "certified" if is_current else "needs_review"

    filters = None
    if claude_query is None:
        match = "athena_only" if state == "certified" else "none"
    elif state != "certified":
        match = "claude_only"
    else:
        filters = _fill_in(_normalize(claude_query.sql_query), sql_query)
        match = "different" if filters is None else "both"

    return {
        "key": measure["key"],
        "label": measure.get("label"),
        "has_sql": bool(sql_query),
        "state": state,
        "certified_by": sign_off.certified_by if sign_off else None,
        "certified_at": sign_off.certified_at if sign_off else None,
        # The SQL as it was signed off
        "certified_sql": sign_off.sql_query if sign_off else None,
        "match": match,
        "claude_query": (
            {
                "query_id": claude_query.query_id,
                "title": claude_query.title,
                "sql_query": claude_query.sql_query if match == "different" else None,
                # What its filters are filled in with here, when the SQL is
                # otherwise the same
                "filters": filters,
            }
            if claude_query
            else None
        ),
    }


def _find_claude_query(queries, metric_name, measure):
    for query in queries:
        if _name(query.metric_name) == _name(metric_name) and _name(
            query.measure_name
        ) in (_name(measure.get("label")), _name(measure["key"])):
            return query
    return None


@with_session
def get_certifications(environment_id, metric_id=None, session=None):
    """Every visible measure with its standing, grouped by metric, and the
    Claude Data queries that match no measure."""
    store = require_store(environment_id, session=session)
    metrics = store.tables["metric"].c
    rows = store.list(
        "metric",
        columns=("metric_id", "name", "stage", "hidden", "cuts"),
        where=None if metric_id is None else metrics.metric_id == metric_id,
        order_by=(metrics.stage, metrics.sort_order, metrics.name),
    )
    sign_offs = {
        (sign_off.metric_id, sign_off.measure_key): sign_off
        for sign_off in session.query(MeasureCertification).filter_by(
            environment_id=environment_id
        )
    }
    queries = (
        session.query(ClaudeDataQuery)
        .filter_by(environment_id=environment_id)
        .order_by(ClaudeDataQuery.title)
        .all()
    )

    matched, result = set(), []
    for row in rows:
        if row["hidden"]:
            continue
        measures = []
        for measure in row["cuts"] or []:
            if measure.get("hidden"):
                continue
            query = _find_claude_query(queries, row["name"], measure)
            if query is not None:
                matched.add(query.id)
            measures.append(
                _describe(
                    measure, sign_offs.get((row["metric_id"], measure["key"])), query
                )
            )
        if measures:
            result.append(
                {
                    "id": row["metric_id"],
                    "name": row["name"],
                    "area": row["stage"],
                    "measures": measures,
                }
            )
    return {
        "metrics": result,
        "unmatched_queries": [
            {
                "query_id": query.query_id,
                "title": query.title,
                "description": query.description,
            }
            for query in queries
            if query.id not in matched
        ],
        "imported_at": max((query.imported_at for query in queries), default=None),
    }


def _get_sign_off(environment_id, metric_id, measure_key, session):
    return (
        session.query(MeasureCertification)
        .filter_by(
            environment_id=environment_id, metric_id=metric_id, measure_key=measure_key
        )
        .first()
    )


@with_session
def certify(environment_id, metric_id, measure_key, sql_query, actor, session=None):
    """Sign off on the measure's SQL as it is now. `sql_query` is what the
    admin was looking at: if the measure has changed since, nothing is
    recorded."""
    row = require_store(environment_id, session=session).get("metric", metric_id)
    measure = next((m for m in row["cuts"] or [] if m.get("key") == measure_key), None)
    if measure is None:
        raise CertificationError("This measure is no longer there. Reload the page.")
    if not _normalize(measure.get("sql_query")):
        raise CertificationError("Add SQL to this measure before signing off on it.")
    if _normalize(measure["sql_query"]) != _normalize(sql_query):
        raise CertificationError(
            "This measure's SQL has changed. Reload the page and read it again."
        )

    sign_off = _get_sign_off(environment_id, metric_id, measure_key, session)
    if sign_off is None:
        sign_off = MeasureCertification(
            environment_id=environment_id, metric_id=metric_id, measure_key=measure_key
        )
        session.add(sign_off)
    sign_off.sql_query = measure["sql_query"]
    sign_off.certified_by = actor
    sign_off.certified_at = now()
    session.commit()


@with_session
def remove_certification(environment_id, metric_id, measure_key, session=None):
    sign_off = _get_sign_off(environment_id, metric_id, measure_key, session)
    if sign_off is not None:
        session.delete(sign_off)
        session.commit()


@with_session
def import_claude_queries(environment_id, queries, session=None):
    """Replace the list of queries certified in Claude Data."""
    session.query(ClaudeDataQuery).filter_by(environment_id=environment_id).delete()
    imported_at = now()
    for query in queries:
        session.add(
            ClaudeDataQuery(
                environment_id=environment_id,
                query_id=query["id"],
                title=query["title"],
                description=query.get("description"),
                sql_query=query["sql"],
                metric_name=query.get("metric"),
                measure_name=query.get("measure"),
                imported_at=imported_at,
            )
        )
    session.commit()
    return len(queries)
