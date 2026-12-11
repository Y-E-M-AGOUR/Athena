import datetime
import json
import re
import uuid

from sqlalchemy import func

from app.db import with_session
from const.db import now
from logic import datadoc as datadoc_logic
from models.datadoc import DataCellQueryExecution, DataDoc
from models.dictionary import (
    DictionaryChange,
    DictionaryField,
    DictionaryMeasure,
    DictionaryMetric,
    DictionaryMetricColumn,
    DictionarySegment,
)
from models.query_execution import QueryExecution

STATUSES = ("draft", "confirmed", "blocked")
METRIC_FIELDS = (
    "name",
    "area",
    "status",
    "is_north_star",
    "owner",
    "team",
    "definition",
    "population",
    "caveats",
)
MEASURE_FIELDS = ("label", "status", "is_rate", "definition", "sql_query")
USAGE_DAYS = 30


def _summary(metric):
    return {
        "id": metric.id,
        "name": metric.name,
        "area": metric.area,
        "status": metric.status,
        "is_north_star": metric.is_north_star,
    }


def _as_text(value):
    return None if value is None else str(value)


def _load_json(value):
    try:
        return json.loads(value) if value else None
    except ValueError:
        return None


@with_session
def get_metrics(environment_id, session=None):
    metrics = (
        session.query(DictionaryMetric)
        .filter_by(environment_id=environment_id)
        .order_by(DictionaryMetric.area, DictionaryMetric.name)
        .all()
    )
    return [_summary(metric) for metric in metrics]


@with_session
def get_metric_by_id(metric_id, session=None):
    return DictionaryMetric.get(id=metric_id, session=session)


@with_session
def get_metric_by_data_doc_id(data_doc_id, session=None):
    return DictionaryMetric.get(data_doc_id=data_doc_id, session=session)


@with_session
def get_measure_runs(metric, since=None, session=None):
    """Query runs per measure in the last USAGE_DAYS days, counted from the
    measure's cell in the metric's notebook. Keyed by measure id."""
    cell_to_measure = {m.data_cell_id: m.id for m in metric.measures if m.data_cell_id}
    if not cell_to_measure:
        return {}
    since = since or now() - datetime.timedelta(days=USAGE_DAYS)
    rows = (
        session.query(
            DataCellQueryExecution.data_cell_id, func.count(DataCellQueryExecution.id)
        )
        .join(
            QueryExecution,
            QueryExecution.id == DataCellQueryExecution.query_execution_id,
        )
        .filter(
            DataCellQueryExecution.data_cell_id.in_(cell_to_measure.keys()),
            QueryExecution.created_at >= since,
        )
        .group_by(DataCellQueryExecution.data_cell_id)
        .all()
    )
    return {cell_to_measure[cell_id]: count for cell_id, count in rows}


@with_session
def get_metric_detail(metric, session=None):
    changes = (
        session.query(DictionaryChange)
        .filter_by(metric_id=metric.id)
        .order_by(DictionaryChange.created_at.desc(), DictionaryChange.id.desc())
        .limit(20)
        .all()
    )
    runs = get_measure_runs(metric, session=session)
    return {
        **metric.to_dict(),
        "measures": [
            {
                **measure.to_dict(),
                "last_result": _load_json(measure.last_result),
                "runs": runs.get(measure.id, 0),
            }
            for measure in metric.measures
        ],
        "columns": [column.to_dict() for column in metric.columns],
        "changes": [change.to_dict() for change in changes],
    }


def _change(metric, uid, field, old, new):
    return DictionaryChange(
        metric_id=metric.id,
        uid=uid,
        field=field,
        old_value=_as_text(old),
        new_value=_as_text(new),
    )


def _update_measures(metric, uid, measures, session):
    existing = {measure.id: measure for measure in metric.measures}
    kept_ids = {m["id"] for m in measures if m.get("id") in existing}
    changes = []

    for measure in list(metric.measures):
        if measure.id not in kept_ids:
            changes.append(
                _change(metric, uid, f"measure:{measure.label}:removed", None, None)
            )
            metric.measures.remove(measure)

    for position, values in enumerate(measures):
        measure = existing.get(values.get("id"))
        if measure is None:
            measure = DictionaryMeasure(
                position=position,
                **{key: values.get(key) for key in MEASURE_FIELDS},
            )
            measure.status = measure.status or "draft"
            measure.is_rate = bool(measure.is_rate)
            metric.measures.append(measure)
            changes.append(
                _change(metric, uid, f"measure:{measure.label}:added", None, None)
            )
            continue

        measure.position = position
        for key in MEASURE_FIELDS:
            if key in values and getattr(measure, key) != values[key]:
                changes.append(
                    _change(
                        metric,
                        uid,
                        f"measure:{measure.label}:{key}",
                        getattr(measure, key),
                        values[key],
                    )
                )
                setattr(measure, key, values[key])
    return changes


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


def notebook_text(metric):
    """The notebook's first cell: the definition and population, as a
    Draft.js text cell."""
    blocks = [
        _draft_block(paragraph)
        for paragraph in (metric.definition or "").split("\n\n")
        if paragraph.strip()
    ]
    if metric.population:
        blocks.append(_draft_block(f"Population: {metric.population}"))
    return json.dumps({"blocks": blocks or [_draft_block("")], "entityMap": {}})


def _get_notebook(metric, session):
    if not metric.data_doc_id:
        return None
    doc = DataDoc.get(id=metric.data_doc_id, session=session)
    return None if doc is None or doc.archived else doc


def _add_query_cell(doc, measure, engine_id, session):
    cell = datadoc_logic.create_data_cell(
        cell_type="query",
        context=measure.sql_query,
        meta={"title": measure.label, "engine": engine_id},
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
    measure.data_cell_id = cell.id


def _sync_notebook(metric, session):
    """Copy the metric's text and each measure's SQL into its notebook. Cells
    of removed measures stay, so nothing a user added there is lost."""
    doc = _get_notebook(metric, session)
    if doc is None:
        return

    if doc.cells and doc.cells[0].cell_type.name == "text":
        datadoc_logic.update_data_cell(
            doc.cells[0].id,
            context=notebook_text(metric),
            commit=False,
            session=session,
        )

    cells = {cell.id: cell for cell in doc.cells}
    engine_id = next(
        (
            cell.meta.get("engine")
            for cell in doc.cells
            if cell.cell_type.name == "query" and cell.meta.get("engine")
        ),
        None,
    )
    for measure in metric.measures:
        cell = cells.get(measure.data_cell_id)
        if cell is not None:
            datadoc_logic.update_data_cell(
                cell.id,
                context=measure.sql_query or "",
                meta={**cell.meta, "title": measure.label},
                commit=False,
                session=session,
            )
        elif measure.sql_query and engine_id:
            _add_query_cell(doc, measure, engine_id, session)


@with_session
def update_metric(metric_id, uid, fields, measures=None, commit=True, session=None):
    """Apply edits to a metric (and, if given, its full list of measures),
    log one change per edited value, and update the metric's notebook."""
    metric = get_metric_by_id(metric_id, session=session)
    changes = []
    for key in METRIC_FIELDS:
        if key in fields and getattr(metric, key) != fields[key]:
            changes.append(_change(metric, uid, key, getattr(metric, key), fields[key]))
            setattr(metric, key, fields[key])
    if measures is not None:
        changes += _update_measures(metric, uid, measures, session)

    if changes:
        metric.updated_at = now()
        metric.updated_by = uid
        session.add_all(changes)
        session.flush()
        _sync_notebook(metric, session)

    if commit:
        session.commit()
        if metric.data_doc_id:
            datadoc_logic.update_es_data_doc_by_id(metric.data_doc_id)
            datadoc_logic.update_es_queries_by_datadoc_id(metric.data_doc_id)
    else:
        session.flush()
    session.refresh(metric)
    return metric


@with_session
def get_or_create_notebook(metric, uid, engine_id, public, commit=True, session=None):
    """The metric's notebook: a text cell, then one query cell per measure
    with SQL. Made on first use."""
    doc = _get_notebook(metric, session)
    if doc is not None:
        return doc

    doc = datadoc_logic.create_data_doc(
        environment_id=metric.environment_id,
        owner_uid=uid,
        public=public,
        archived=False,
        title=metric.name,
        meta={},
        commit=False,
        session=session,
    )
    text_cell = datadoc_logic.create_data_cell(
        cell_type="text",
        context=notebook_text(metric),
        meta={},
        commit=False,
        session=session,
    )
    datadoc_logic.insert_data_doc_cell(
        data_doc_id=doc.id, cell_id=text_cell.id, index=0, commit=False, session=session
    )
    session.refresh(doc)
    for measure in metric.measures:
        if measure.sql_query:
            _add_query_cell(doc, measure, engine_id, session)
    metric.data_doc_id = doc.id

    if commit:
        session.commit()
        datadoc_logic.update_es_data_doc_by_id(doc.id)
        datadoc_logic.update_es_queries_by_datadoc_id(doc.id)
    else:
        session.flush()
    return doc


@with_session
def get_segments(environment_id, session=None):
    segments = (
        session.query(DictionarySegment)
        .filter_by(environment_id=environment_id)
        .order_by(DictionarySegment.name)
        .all()
    )
    return [segment.to_dict() for segment in segments]


@with_session
def get_field_tables(environment_id, session=None):
    """Tables that have column notes, with how many."""
    rows = (
        session.query(DictionaryField.table_name, func.count(DictionaryField.id))
        .filter_by(environment_id=environment_id)
        .group_by(DictionaryField.table_name)
        .order_by(func.count(DictionaryField.id).desc(), DictionaryField.table_name)
        .all()
    )
    return [{"table_name": table, "count": count} for table, count in rows]


@with_session
def get_table_dictionary(environment_id, table_name, session=None):
    """Column notes for one table, and the metrics that read it."""
    fields = (
        session.query(DictionaryField)
        .filter_by(environment_id=environment_id, table_name=table_name)
        .order_by(DictionaryField.column_name)
        .all()
    )
    metrics = (
        session.query(DictionaryMetric)
        .join(DictionaryMetricColumn)
        .filter(
            DictionaryMetric.environment_id == environment_id,
            DictionaryMetricColumn.table_name == table_name,
        )
        .distinct()
        .order_by(DictionaryMetric.name)
        .all()
    )
    return {
        "fields": [field.to_dict() for field in fields],
        "metrics": [_summary(metric) for metric in metrics],
    }


def _parse_datetime(value):
    if not value:
        return None
    return datetime.datetime.fromisoformat(str(value).replace("Z", "+00:00")).replace(
        tzinfo=None
    )


@with_session
def import_dictionary(environment_id, data, session=None):
    """Load metrics, fields and segments from a dict (see
    scripts/import_dictionary.py for the shape). Entries that already exist
    are skipped, so edits made in Athena are never overwritten."""
    counts = {"metrics": 0, "fields": 0, "segments": 0, "skipped": 0}
    metric_names = {
        name
        for (name,) in session.query(DictionaryMetric.name).filter_by(
            environment_id=environment_id
        )
    }
    for values in data.get("metrics", []):
        if values["name"] in metric_names:
            counts["skipped"] += 1
            continue
        metric_names.add(values["name"])
        status = values.get("status")
        metric = DictionaryMetric(
            environment_id=environment_id,
            name=values["name"],
            area=values.get("area") or "",
            status=status if status in STATUSES else "draft",
            is_north_star=bool(values.get("is_north_star")),
            owner=values.get("owner"),
            team=values.get("team"),
            definition=values.get("definition"),
            population=values.get("population"),
            caveats=values.get("caveats"),
        )
        metric.measures = [
            DictionaryMeasure(
                position=position,
                label=measure["label"],
                status=(
                    measure.get("status")
                    if measure.get("status") in STATUSES
                    else "draft"
                ),
                is_rate=bool(measure.get("is_rate")),
                definition=measure.get("definition"),
                sql_query=measure.get("sql_query"),
                last_result=(
                    json.dumps(measure["last_result"], default=str)
                    if measure.get("last_result") is not None
                    else None
                ),
                last_validated_at=_parse_datetime(measure.get("last_validated_at")),
            )
            for position, measure in enumerate(values.get("measures", []))
        ]
        metric.columns = [
            DictionaryMetricColumn(
                table_name=column["table_name"],
                column_name=column.get("column_name"),
                role=column.get("role"),
                note=column.get("note"),
            )
            for column in values.get("columns", [])
        ]
        session.add(metric)
        counts["metrics"] += 1

    field_keys = {
        key
        for key in session.query(
            DictionaryField.table_name, DictionaryField.column_name
        ).filter_by(environment_id=environment_id)
    }
    for values in data.get("fields", []):
        key = (values["table_name"], values["column_name"])
        if key in field_keys:
            counts["skipped"] += 1
            continue
        field_keys.add(key)
        session.add(
            DictionaryField(
                environment_id=environment_id,
                table_name=values["table_name"],
                column_name=values["column_name"],
                description=values.get("description"),
                status=values.get("status"),
                team=values.get("team"),
                source_of_truth=values.get("source_of_truth"),
            )
        )
        counts["fields"] += 1

    segment_names = {
        name
        for (name,) in session.query(DictionarySegment.name).filter_by(
            environment_id=environment_id
        )
    }
    for values in data.get("segments", []):
        if values["name"] in segment_names:
            counts["skipped"] += 1
            continue
        segment_names.add(values["name"])
        session.add(
            DictionarySegment(
                environment_id=environment_id,
                name=values["name"],
                table_name=values.get("table_name"),
                column_name=values.get("column_name"),
                description=values.get("description"),
                status=values.get("status"),
            )
        )
        counts["segments"] += 1

    session.commit()
    return counts
