"""The metrics dictionary: what the pages show, saving edits, and the
notebooks made from metrics. lib/dictionary_store.py does the reading and
saving in the dictionary's own database."""

import datetime
import json
import re
import uuid

from sqlalchemy import func

from app.db import with_session
from const.db import now
from lib.dictionary_store import (
    DictionaryUnavailable,
    as_version,
    get_store,
    merge_measures,
)
from lib.logger import get_logger
from logic import admin as admin_logic
from logic import datadoc as datadoc_logic
from models.datadoc import DataCellQueryExecution, DataDoc
from models.dictionary import DictionaryNotebook, DictionaryNotebookCell
from models.query_execution import QueryExecution

LOG = get_logger(__file__)

# What Athena shows and edits: its name for each value -> the column
FIELDS = {
    "metric": {
        "name": "name",
        "area": "stage",
        "subdomain": "subdomain",
        "status": "status",
        "is_north_star": "is_north_star",
        "hidden": "hidden",
        "owner": "owner_person",
        "team": "owner_team",
        "definition": "definition",
        "population": "base_population",
        "caveats": "caveats",
    },
    "segment": {
        "name": "name",
        "description": "description",
        "table_name": "table_name",
        "column_name": "column_name",
        "status": "status",
        "caveats": "caveats",
    },
    "field": {
        "table_name": "table_name",
        "column_name": "column_name",
        "description": "description",
        "source_of_truth": "source_of_truth",
        "team": "owner_team",
        "status": "status",
    },
}
MEASURE_FIELDS = ("label", "status", "is_rate", "hidden", "definition", "sql_query")
MEASURE_FLAGS = ("is_rate", "hidden")
DEFAULT_AREA = "Uncategorized"
USAGE_DAYS = 30


# ---------- reading ----------


@with_session
def find_store(environment_id, session=None):
    """The environment's dictionary, or None if no query engine holds one."""
    for engine in admin_logic.get_query_engines_by_environment(
        environment_id, ordered=True, session=session
    ):
        store = get_store(engine.get_engine_params() or {})
        if store is not None:
            return store
    return None


def require_store(environment_id, session=None):
    store = find_store(environment_id, session=session)
    if store is None:
        raise DictionaryUnavailable("This environment has no dictionary yet.")
    return store


def parse_datetime(value):
    """Naive UTC, which is what the API sends."""
    if not value:
        return None
    if not isinstance(value, datetime.datetime):
        try:
            value = datetime.datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except ValueError:
            return None
    if value.tzinfo is not None:
        value = value.astimezone(datetime.timezone.utc).replace(tzinfo=None)
    return value


def _entry(kind, row):
    id_column = f"{kind}_id"
    return {
        "id": row[id_column],
        **{name: row[column] for name, column in FIELDS[kind].items()},
        "version": as_version(row),
        "updated_at": parse_datetime(row["updated_at"]),
    }


def _summary(row):
    return {
        "id": row["metric_id"],
        "name": row["name"],
        "area": row["stage"],
        "status": row["status"],
        "is_north_star": row["is_north_star"],
        "hidden": row["hidden"],
    }


SUMMARY_COLUMNS = ("metric_id", "name", "stage", "status", "is_north_star", "hidden")


def get_overview(environment_id, session=None):
    store = find_store(environment_id, session=session)
    if store is None:
        return {"configured": False, "can_save": False, "metrics": []}
    metrics = store.tables["metric"].c
    rows = store.list(
        "metric",
        columns=SUMMARY_COLUMNS,
        order_by=(metrics.stage, metrics.sort_order, metrics.name),
    )
    return {
        "configured": True,
        "can_save": store.can_save,
        "metrics": [_summary(row) for row in rows],
    }


def get_columns(row):
    """Every column the metric or one of its measures reads, listed once."""
    columns = {}
    mappings = list(row["mappings"] or [])
    for measure in row["cuts"] or []:
        mappings += measure.get("mappings") or []
    for mapping in mappings:
        table, column = mapping.get("table_name"), mapping.get("column_name") or None
        if table and (table, column) not in columns:
            columns[(table, column)] = {
                "table_name": table,
                "column_name": column,
                "role": mapping.get("role"),
                "note": mapping.get("note"),
            }
    return list(columns.values())


def get_metrics_by_table(store):
    """Table name -> summaries of the visible metrics that read it."""
    tables = {}
    for row in store.list_visible_metrics(SUMMARY_COLUMNS):
        for table in sorted({column["table_name"] for column in get_columns(row)}):
            tables.setdefault(table, []).append(_summary(row))
    return tables


def _describe_change(row):
    """The names of what changed, as `name` or `measure:<label>:<what>`."""
    if row["operation"] != "UPDATE":
        return ["added" if row["operation"] == "INSERT" else "removed"]
    names = {column: name for name, column in FIELDS["metric"].items()}
    old, new = row["old_value"] or {}, row["new_value"] or {}
    changes = []
    for column in row["changed_fields"] or []:
        if column == "cuts":
            changes += _describe_measure_changes(
                old.get("cuts") or [], new.get("cuts") or []
            )
        else:
            changes.append(names.get(column, column))
    return changes


def _describe_measure_changes(old, new):
    before = {measure.get("key"): measure for measure in old}
    after = {measure.get("key"): measure for measure in new}
    changes = [
        f"measure:{measure.get('label')}:removed"
        for key, measure in before.items()
        if key not in after
    ]
    for key, measure in after.items():
        if key not in before:
            changes.append(f"measure:{measure.get('label')}:added")
            continue
        known = before[key]
        changes += [
            f"measure:{known.get('label')}:{name}"
            for name in sorted({*known, *measure})
            if known.get(name) != measure.get(name)
        ]
    return changes or ["measures"]


def get_metric_changes(environment_id, metric_id, session=None):
    """Latest changes first, or None if Athena may not read the change log."""
    store = require_store(environment_id, session=session)
    rows = store.get_history("metric", metric_id)
    if rows is None:
        return None
    return [
        {
            "id": row["id"],
            "changed_by": row["changed_by_label"] or row["changed_by"],
            "created_at": parse_datetime(row["changed_at"]),
            "changes": _describe_change(row),
            "status": (row["new_value"] or {}).get("status"),
        }
        for row in rows
    ]


@with_session
def get_metric_detail(environment_id, metric_id, session=None):
    store = require_store(environment_id, session=session)
    row = store.get("metric", metric_id)
    notebook = get_notebook(environment_id, metric_id, session=session)
    runs = get_measure_runs(notebook, session=session) if notebook else {}
    return {
        **_entry("metric", row),
        "data_doc_id": notebook.data_doc_id if notebook else None,
        "measures": [
            {
                "key": measure["key"],
                **{name: measure.get(name) for name in MEASURE_FIELDS},
                **{name: bool(measure.get(name)) for name in MEASURE_FLAGS},
                "last_result": measure.get("last_result"),
                "last_validated_at": parse_datetime(measure.get("last_validated_at")),
                "runs": runs.get(measure["key"], 0),
            }
            for measure in row["cuts"] or []
        ],
        "columns": get_columns(row),
        "can_save": store.can_save,
    }


def get_segments(environment_id, session=None):
    store = require_store(environment_id, session=session)
    rows = store.list("segment", order_by=(store.tables["segment"].c.name,))
    return [_entry("segment", row) for row in rows]


def get_field_tables(environment_id, session=None):
    """Tables that have column notes, with how many. Most notes first."""
    store = require_store(environment_id, session=session)
    counts = {}
    for row in store.list("field", columns=("table_name",)):
        counts[row["table_name"]] = counts.get(row["table_name"], 0) + 1
    return [
        {"table_name": table, "count": count}
        for table, count in sorted(counts.items(), key=lambda x: (-x[1], x[0]))
    ]


def get_table_dictionary(environment_id, table_name, session=None):
    """Column notes for one table, and the metrics that read it."""
    store = require_store(environment_id, session=session)
    fields = store.tables["field"].c
    rows = store.list(
        "field",
        where=fields.table_name == table_name,
        order_by=(fields.column_name,),
    )
    return {
        "fields": [_entry("field", row) for row in rows],
        "metrics": get_metrics_by_table(store).get(table_name, []),
        "can_save": store.can_save,
    }


# ---------- saving ----------


def _to_columns(kind, values):
    """Athena's names to columns. An emptied text box saves as no value."""
    columns = {
        FIELDS[kind][name]: (value.strip() or None) if isinstance(value, str) else value
        for name, value in values.items()
    }
    if kind == "metric" and "stage" in columns:
        columns["stage"] = columns["stage"] or DEFAULT_AREA
    return columns


def _clean_measure(measure):
    return {
        key: value
        for key, value in measure.items()
        if key in MEASURE_FIELDS or key == "key"
    }


def create_entry(environment_id, kind, values, actor, session=None):
    store = require_store(environment_id, session=session)
    columns = _to_columns(kind, values)
    if kind == "metric":
        columns["sort_order"] = 1 + max(
            (row["sort_order"] for row in store.list("metric", columns=["sort_order"])),
            default=0,
        )
    return store.create(kind, columns, actor)


@with_session
def update_entry(
    environment_id, kind, entity_id, version, values, actor, measures=None, session=None
):
    """Save edits to an entry and, for a metric, its full list of measures."""
    store = require_store(environment_id, session=session)

    def get_values(current):
        columns = _to_columns(kind, values)
        if measures is not None:
            columns["cuts"] = merge_measures(
                current["cuts"] or [], [_clean_measure(m) for m in measures]
            )
        return columns

    store.update(kind, entity_id, version, get_values, actor)
    if kind == "metric":
        try:
            sync_notebook(
                environment_id, store.get("metric", entity_id), session=session
            )
        except Exception as error:
            # The edit is saved. The notebook catches up when it's next opened.
            LOG.error(error, exc_info=True)
            session.rollback()


@with_session
def delete_entry(environment_id, kind, entity_id, version, actor, session=None):
    store = require_store(environment_id, session=session)
    store.delete(kind, entity_id, version, actor)
    if kind == "metric":
        # The notebook stays, as an ordinary one
        try:
            notebook = get_notebook(environment_id, entity_id, session=session)
            if notebook is not None:
                session.delete(notebook)
                session.commit()
        except Exception as error:
            # The metric is already removed, so this isn't the admin's problem
            LOG.error(error, exc_info=True)
            session.rollback()


# ---------- notebooks ----------


@with_session
def get_notebook(environment_id, metric_id, session=None):
    notebook = (
        session.query(DictionaryNotebook)
        .filter_by(environment_id=environment_id, metric_id=metric_id)
        .first()
    )
    if notebook is None:
        return None
    doc = DataDoc.get(id=notebook.data_doc_id, session=session)
    return None if doc is None or doc.archived else notebook


@with_session
def get_notebook_by_data_doc_id(data_doc_id, session=None):
    return DictionaryNotebook.get(data_doc_id=data_doc_id, session=session)


@with_session
def get_measure_runs(notebook, session=None):
    """Runs of each measure's cell in the last USAGE_DAYS days, by measure key."""
    keys = {cell.data_cell_id: cell.measure_key for cell in notebook.cells}
    if not keys:
        return {}
    rows = (
        session.query(
            DataCellQueryExecution.data_cell_id, func.count(DataCellQueryExecution.id)
        )
        .join(
            QueryExecution,
            QueryExecution.id == DataCellQueryExecution.query_execution_id,
        )
        .filter(
            DataCellQueryExecution.data_cell_id.in_(keys),
            QueryExecution.created_at >= now() - datetime.timedelta(days=USAGE_DAYS),
        )
        .group_by(DataCellQueryExecution.data_cell_id)
        .all()
    )
    return {keys[cell_id]: count for cell_id, count in rows}


_INLINE = re.compile(r"\*\*([^*]+)\*\*|`([^`]+)`")


def _draft_block(text):
    """A Draft.js paragraph. **bold** and `code` become inline styles, as on
    the metric page."""
    plain, styles, last = "", [], 0
    for match in _INLINE.finditer(text):
        plain += text[last : match.start()]
        content = match.group(1) or match.group(2)
        styles.append(
            {
                # Draft.js counts UTF-16 code units
                "offset": len(plain.encode("utf-16-le")) // 2,
                "length": len(content.encode("utf-16-le")) // 2,
                "style": "BOLD" if match.group(1) else "CODE",
            }
        )
        plain += content
        last = match.end()
    plain += text[last:]
    return {
        "key": uuid.uuid4().hex[:5],
        "text": plain,
        "type": "unstyled",
        "depth": 0,
        "inlineStyleRanges": styles,
        "entityRanges": [],
        "data": {},
    }


def notebook_text(row):
    """The notebook's first cell: the definition and population, as a
    Draft.js text cell."""
    blocks = [
        _draft_block(paragraph)
        for paragraph in (row["definition"] or "").split("\n\n")
        if paragraph.strip()
    ]
    if row["base_population"]:
        blocks.append(_draft_block(f"Population: {row['base_population']}"))
    return json.dumps({"blocks": blocks or [_draft_block("")], "entityMap": {}})


def _notebook_measures(row):
    return [m for m in row["cuts"] or [] if m.get("sql_query") and not m.get("hidden")]


# The notebook's first cell, which holds the metric's definition. Not a
# measure's key, which has no colon.
DEFINITION_CELL = ":definition"


def _add_query_cell(notebook, doc, measure, engine_id, session):
    cell = datadoc_logic.create_data_cell(
        cell_type="query",
        context=measure["sql_query"],
        meta={"title": measure["label"], "engine": engine_id},
        commit=False,
        session=session,
    )
    datadoc_logic.insert_data_doc_cell(
        data_doc_id=doc.id,
        cell_id=cell.id,
        index=len(doc.cells),
        commit=False,
        session=session,
    )
    session.refresh(doc)
    notebook.cells.append(
        DictionaryNotebookCell(measure_key=measure["key"], data_cell_id=cell.id)
    )


def _update_search(data_doc_id):
    datadoc_logic.update_es_data_doc_by_id(data_doc_id)
    datadoc_logic.update_es_queries_by_datadoc_id(data_doc_id)


@with_session
def sync_notebook(environment_id, row, session=None):
    """Copy the metric's text and SQL into its notebook if the metric changed
    since the last copy, wherever it was edited. Cells of removed measures
    stay, so nothing a person added there is lost."""
    notebook = get_notebook(environment_id, row["metric_id"], session=session)
    if notebook is None or notebook.metric_version == as_version(row):
        return
    doc = DataDoc.get(id=notebook.data_doc_id, session=session)

    doc_cells = {cell.id: cell for cell in doc.cells}
    links = {cell.measure_key: cell for cell in notebook.cells}
    # The definition's cell is followed by id, so a note someone puts above
    # it is never written over
    text_link = links.get(DEFINITION_CELL)
    if text_link is None and doc.cells and doc.cells[0].cell_type.name == "text":
        # A notebook from before the cell was followed
        text_link = DictionaryNotebookCell(
            measure_key=DEFINITION_CELL, data_cell_id=doc.cells[0].id
        )
        notebook.cells.append(text_link)
    if text_link is not None and text_link.data_cell_id in doc_cells:
        datadoc_logic.update_data_cell(
            text_link.data_cell_id,
            context=notebook_text(row),
            commit=False,
            session=session,
        )

    engine_id = next(
        (
            cell.meta.get("engine")
            for cell in doc.cells
            if cell.cell_type.name == "query" and cell.meta.get("engine")
        ),
        None,
    )
    for measure in _notebook_measures(row):
        link = links.get(measure["key"])
        cell = doc_cells.get(link.data_cell_id) if link else None
        if cell is not None:
            datadoc_logic.update_data_cell(
                cell.id,
                context=measure["sql_query"],
                meta={**cell.meta, "title": measure["label"]},
                commit=False,
                session=session,
            )
        elif link is None and engine_id:
            _add_query_cell(notebook, doc, measure, engine_id, session)

    notebook.metric_name = row["name"]
    notebook.metric_version = as_version(row)
    session.commit()
    _update_search(doc.id)


@with_session
def get_or_create_notebook(
    environment_id, metric_id, uid, engine_id, public, session=None
):
    """The id of the metric's notebook: a text cell, then one query cell per
    measure with SQL. Made on first use and brought up to date after that."""
    row = require_store(environment_id, session=session).get("metric", metric_id)
    notebook = get_notebook(environment_id, metric_id, session=session)
    if notebook is not None:
        sync_notebook(environment_id, row, session=session)
        return notebook.data_doc_id

    # An archived notebook gives up its place to the new one
    session.query(DictionaryNotebook).filter_by(
        environment_id=environment_id, metric_id=metric_id
    ).delete()
    doc = datadoc_logic.create_data_doc(
        environment_id=environment_id,
        owner_uid=uid,
        public=public,
        archived=False,
        title=row["name"],
        meta={},
        commit=False,
        session=session,
    )
    text_cell = datadoc_logic.create_data_cell(
        cell_type="text",
        context=notebook_text(row),
        meta={},
        commit=False,
        session=session,
    )
    datadoc_logic.insert_data_doc_cell(
        data_doc_id=doc.id, cell_id=text_cell.id, index=0, commit=False, session=session
    )
    session.refresh(doc)
    notebook = DictionaryNotebook(
        environment_id=environment_id,
        metric_id=metric_id,
        metric_name=row["name"],
        metric_version=as_version(row),
        data_doc_id=doc.id,
    )
    session.add(notebook)
    notebook.cells.append(
        DictionaryNotebookCell(measure_key=DEFINITION_CELL, data_cell_id=text_cell.id)
    )
    for measure in _notebook_measures(row):
        _add_query_cell(notebook, doc, measure, engine_id, session)
    session.commit()
    _update_search(doc.id)
    return doc.id
