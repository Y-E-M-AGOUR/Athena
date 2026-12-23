"""Ask Claude: what the dictionary says about a question, written out for
the person to take to Claude under their own account. Athena never calls
Claude itself.

Only definitions, table and column names and certified SQL go in. Query
results, sample rows and record values never do: everything here is built
from the named fields below, and tests/test_logic/test_ask.py checks it."""

import re

from app.db import with_session
from logic import admin as admin_logic
from logic import certification as certification_logic
from logic import schema_graph as schema_graph_logic
from logic.dictionary import get_columns, require_store

MAX_METRICS = 5
MAX_SEGMENTS = 5
STEM_LENGTH = 5
# The dictionary values that may be sent. Nothing else is read from a row
METRIC_COLUMNS = (
    "metric_id",
    "name",
    "stage",
    "definition",
    "base_population",
    "caveats",
    "hidden",
    "mappings",
    "cuts",
)
SEGMENT_COLUMNS = ("name", "description", "table_name", "column_name")
STOP_WORDS = frozenset(
    "a about all an and any are as at be been by can did do does each for from "
    "had has have how i in is it its many me much my of on or our per that the "
    "their there these this to us was we were what when where which who why "
    "will with you your number count total rate show tell give get".split()
)
INTRO = (
    "Use the definitions below, from the Athena metrics dictionary. Where a "
    "certified query is given, use it as written instead of writing a new "
    "one, and say which definition you used. If the definitions don't cover "
    "the question, say so before answering."
)
NOTHING_FOUND = (
    "The Athena metrics dictionary has no definition that matches this "
    "question. Say so, and ask what is meant before answering."
)


def _stem(word):
    """Enough of a word to match its other forms: enrolled and enrollment,
    jobs and job."""
    if len(word) > STEM_LENGTH:
        return word[:STEM_LENGTH]
    return word[:-1] if len(word) > 3 and word.endswith("s") else word


def _words(text):
    """The words of some text that are worth matching."""
    words = set(re.findall(r"[a-z0-9]+", (text or "").lower())) - STOP_WORDS
    return {_stem(word) for word in words}


def _measures(row):
    return [measure for measure in row["cuts"] or [] if not measure.get("hidden")]


def _score(words, row):
    """How well a metric matches: its name counts most, then its measures."""
    labels = _words(" ".join(m.get("label") or "" for m in _measures(row)))
    body = _words(f"{row['stage']} {row['definition']} {row['base_population']}")
    return (
        3 * len(words & _words(row["name"]))
        + 2 * len(words & labels)
        + len(words & body)
    )


def _tables(row):
    """The tables a metric reads, each with the columns it uses."""
    tables = {}
    for column in get_columns(row):
        names = tables.setdefault(column["table_name"], [])
        if column["column_name"]:
            names.append(
                f"{column['column_name']} ({column['role']})"
                if column["role"]
                else column["column_name"]
            )
    return [{"table_name": table, "columns": names} for table, names in tables.items()]


def _links(environment_id, table_names, session):
    """How the tables link to each other, from the Schema Explorer."""
    metastore_ids = {
        engine.metastore_id
        for engine in admin_logic.get_query_engines_by_environment(
            environment_id, session=session
        )
        if engine.metastore_id
    }
    links = set()
    for metastore_id in metastore_ids:
        links.update(
            schema_graph_logic.get_links_between(
                metastore_id, table_names, session=session
            )
        )
    return sorted(links)


@with_session
def get_context(environment_id, question, session=None):
    """The definitions that match a question, the certified measures among
    them, and the text to give Claude."""
    store = require_store(environment_id, session=session)
    words = _words(question)
    scored = [
        (_score(words, row), row)
        for row in store.list("metric", columns=METRIC_COLUMNS)
        if not row["hidden"]
    ]
    # A metric that only shares a common word with the question is noise
    # next to one that is about it
    enough = max((score for score, _ in scored), default=0) / 2
    rows = [
        row
        for score, row in sorted(
            scored, key=lambda scored_row: (-scored_row[0], scored_row[1]["name"])
        )
        if score > 0 and score >= enough
    ][:MAX_METRICS]
    certified = {
        (metric["id"], measure["key"])
        for metric in certification_logic.get_certifications(
            environment_id, session=session
        )["metrics"]
        for measure in metric["measures"]
        if measure["state"] == "certified"
    }

    metrics = []
    for row in rows:
        measures = [
            {
                "key": measure["key"],
                "label": measure.get("label"),
                "definition": measure.get("definition"),
                "certified": (row["metric_id"], measure["key"]) in certified,
                # Only SQL an admin has signed off on is passed along
                "sql_query": (
                    measure.get("sql_query")
                    if (row["metric_id"], measure["key"]) in certified
                    else None
                ),
                "matches": bool(words & _words(measure.get("label"))),
            }
            for measure in _measures(row)
        ]
        metrics.append(
            {
                "id": row["metric_id"],
                "name": row["name"],
                "area": row["stage"],
                "definition": row["definition"],
                "population": row["base_population"],
                "caveats": row["caveats"],
                "tables": _tables(row),
                "measures": measures,
            }
        )
    segments = [
        {name: row[name] for name in SEGMENT_COLUMNS}
        for row in store.list("segment", columns=SEGMENT_COLUMNS)
        if words & _words(row["name"])
    ][:MAX_SEGMENTS]
    links = _links(
        environment_id,
        {table["table_name"] for metric in metrics for table in metric["tables"]},
        session,
    )
    return {
        "metrics": metrics,
        "prompt": _write_prompt(question, metrics, segments, links),
    }


def _write_prompt(question, metrics, segments, links):
    if not metrics and not segments:
        return f"{question}\n\n{NOTHING_FOUND}"
    parts = [question, INTRO]
    for metric in metrics:
        lines = [f"## {metric['name']} ({metric['area']})"]
        lines += [
            f"{label}: {metric[name]}"
            for label, name in (
                ("Definition", "definition"),
                ("Who is counted", "population"),
                ("Caveats", "caveats"),
            )
            if metric[name]
        ]
        for table in metric["tables"]:
            columns = f": {', '.join(table['columns'])}" if table["columns"] else ""
            lines.append(f"Table {table['table_name']}{columns}")
        for measure in metric["measures"]:
            standing = "certified" if measure["certified"] else "not certified yet"
            about = f": {measure['definition']}" if measure["definition"] else ""
            lines.append(f"- Measure {measure['label']} ({standing}){about}")
            if measure["sql_query"]:
                lines.append(f"```sql\n{measure['sql_query'].strip()}\n```")
        parts.append("\n".join(lines))
    if segments:
        lines = ["## Segments"]
        for segment in segments:
            where = (
                f" ({segment['table_name']}.{segment['column_name']})"
                if segment["table_name"] and segment["column_name"]
                else ""
            )
            about = f": {segment['description']}" if segment["description"] else ""
            lines.append(f"- {segment['name']}{where}{about}")
        parts.append("\n".join(lines))
    if links:
        parts.append("\n".join(["## How the tables link", *(f"- {x}" for x in links)]))
    return "\n\n".join(parts)
