"""The Schema Explorer's graph: saving the primary keys and relationships a
metastore loader reads, guessing links the database does not declare,
reading the graph back for the explorer, and planning joins across it."""

from collections import deque
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Tuple

from app.db import with_session
from const.db import now
from logic import dictionary as dictionary_logic
from models.metastore import DataSchema, DataTable, DataTableColumn
from models.schema_graph import (
    DataTableGraphInfo,
    DataTableRelationship,
    MetastoreGraphSync,
)

# Plain table names in the dictionary resolve to this schema first.
DEFAULT_SCHEMA = "public"

TableName = Tuple[str, str]  # (schema, table)


@dataclass(frozen=True)
class ForeignKey:
    from_table: TableName
    from_columns: Tuple[str, ...]
    to_table: TableName
    to_columns: Tuple[str, ...]


@dataclass
class SchemaGraphMetadata:
    """What a loader reads from the database. Tables are keyed by
    (schema, table); names that Athena has not synced are ignored."""

    primary_keys: Dict[TableName, List[str]] = field(default_factory=dict)
    foreign_keys: List[ForeignKey] = field(default_factory=list)
    row_estimates: Dict[TableName, Optional[int]] = field(default_factory=dict)
    size_bytes: Dict[TableName, Optional[int]] = field(default_factory=dict)
    # Only tables with a column the login may not select
    unreadable_columns: Dict[TableName, List[str]] = field(default_factory=dict)


def _metastore_table_ids(metastore_id, session):
    return (
        session.query(DataTable.id)
        .join(DataSchema, DataTable.schema_id == DataSchema.id)
        .filter(DataSchema.metastore_id == metastore_id)
    )


def _table_ids_by_name(metastore_id, session) -> Dict[TableName, int]:
    rows = (
        session.query(DataSchema.name, DataTable.name, DataTable.id)
        .join(DataTable, DataTable.schema_id == DataSchema.id)
        .filter(DataSchema.metastore_id == metastore_id)
    )
    return {(schema, table): table_id for schema, table, table_id in rows}


def _candidate_table_names(base: str) -> List[str]:
    names = [base, base + "s", base + "es"]
    if base.endswith("y"):
        names.append(base[:-1] + "ies")
    return names


def infer_relationships(
    table_names: Dict[int, TableName],
    columns: Dict[int, List[str]],
    primary_keys: Dict[int, List[str]],
    declared: Iterable[Tuple[int, str]],
) -> List[Tuple[int, str, int, str]]:
    """Guess links for `<name>_id` columns that no declared FK covers.

    A column `<name>_id` points at another table called `<name>` (or its
    plural) when that table has a single-column primary key. A target in the
    same schema wins, then one in the default schema, then the only match
    anywhere; otherwise the guess is ambiguous and skipped.

    Returns (from_table_id, column, to_table_id, primary key column) tuples.
    """
    declared = set(declared)
    targets: Dict[str, List[int]] = {}
    for table_id, pk in primary_keys.items():
        if len(pk) == 1 and table_id in table_names:
            targets.setdefault(table_names[table_id][1], []).append(table_id)

    links = []
    for table_id, column_names in columns.items():
        schema = table_names[table_id][0]
        for column in column_names:
            if not column.endswith("_id") or (table_id, column) in declared:
                continue
            matches = [
                target
                for name in _candidate_table_names(column[: -len("_id")])
                for target in targets.get(name, [])
                if target != table_id
            ]
            target = (
                next((t for t in matches if table_names[t][0] == schema), None)
                or next(
                    (t for t in matches if table_names[t][0] == DEFAULT_SCHEMA), None
                )
                or (matches[0] if len(matches) == 1 else None)
            )
            if target is not None:
                links.append((table_id, column, target, primary_keys[target][0]))
    return links


@with_session
def save_schema_graph(metastore_id: int, metadata: SchemaGraphMetadata, session=None):
    """Replace the metastore's keys, sizes and relationships with `metadata`,
    then add inferred links. Tables Athena has not synced are skipped."""
    ids = _table_ids_by_name(metastore_id, session)
    names = {table_id: name for name, table_id in ids.items()}
    table_ids = _metastore_table_ids(metastore_id, session)

    session.query(DataTableGraphInfo).filter(
        DataTableGraphInfo.table_id.in_(table_ids.subquery())
    ).delete(synchronize_session=False)
    session.query(DataTableRelationship).filter_by(metastore_id=metastore_id).delete(
        synchronize_session=False
    )

    primary_keys = {
        ids[name]: list(pk) for name, pk in metadata.primary_keys.items() if name in ids
    }
    for table_id, name in names.items():
        session.add(
            DataTableGraphInfo(
                table_id=table_id,
                primary_key=primary_keys.get(table_id, []),
                row_estimate=metadata.row_estimates.get(name),
                size_bytes=metadata.size_bytes.get(name),
                unreadable_columns=metadata.unreadable_columns.get(name, []),
            )
        )

    declared = set()
    for fk in metadata.foreign_keys:
        if fk.from_table not in ids or fk.to_table not in ids:
            continue
        from_id = ids[fk.from_table]
        declared.update((from_id, column) for column in fk.from_columns)
        session.add(
            DataTableRelationship(
                metastore_id=metastore_id,
                from_table_id=from_id,
                from_columns=list(fk.from_columns),
                to_table_id=ids[fk.to_table],
                to_columns=list(fk.to_columns),
                kind="fk",
            )
        )

    columns: Dict[int, List[str]] = {}
    for table_id, column in (
        session.query(DataTableColumn.table_id, DataTableColumn.name)
        .filter(DataTableColumn.table_id.in_(table_ids.subquery()))
        .order_by(DataTableColumn.id)
    ):
        columns.setdefault(table_id, []).append(column)

    for from_id, column, to_id, pk_column in infer_relationships(
        names, columns, primary_keys, declared
    ):
        session.add(
            DataTableRelationship(
                metastore_id=metastore_id,
                from_table_id=from_id,
                from_columns=[column],
                to_table_id=to_id,
                to_columns=[pk_column],
                kind="inferred",
            )
        )

    session.merge(MetastoreGraphSync(metastore_id=metastore_id, synced_at=now()))
    session.commit()


@with_session
def get_schema_graph(metastore_id: int, session=None):
    """Every synced table in the metastore with its columns, primary key and
    size, plus the relationships between them."""
    tables = (
        session.query(DataTable.id, DataTable.name, DataSchema.name, DataTableGraphInfo)
        .join(DataSchema, DataTable.schema_id == DataSchema.id)
        .outerjoin(DataTableGraphInfo, DataTableGraphInfo.table_id == DataTable.id)
        .filter(DataSchema.metastore_id == metastore_id)
        .order_by(DataSchema.name, DataTable.name)
        .all()
    )
    columns: Dict[int, list] = {}
    for table_id, name, column_type in (
        session.query(
            DataTableColumn.table_id, DataTableColumn.name, DataTableColumn.type
        )
        .filter(
            DataTableColumn.table_id.in_(
                _metastore_table_ids(metastore_id, session).subquery()
            )
        )
        .order_by(DataTableColumn.id)
    ):
        columns.setdefault(table_id, []).append({"name": name, "type": column_type})

    sync = session.query(MetastoreGraphSync).get(metastore_id)
    relationships = session.query(DataTableRelationship).filter_by(
        metastore_id=metastore_id
    )
    return {
        "synced_at": sync.synced_at if sync else None,
        "tables": [
            {
                "id": table_id,
                "schema": schema,
                "name": name,
                "primary_key": info.primary_key if info else [],
                "row_estimate": info.row_estimate if info else None,
                "size_bytes": info.size_bytes if info else None,
                "unreadable_columns": (info and info.unreadable_columns) or [],
                "columns": columns.get(table_id, []),
            }
            for table_id, name, schema, info in tables
        ],
        "relationships": [r.to_dict() for r in relationships],
    }


@with_session
def get_links_between(metastore_id: int, table_names, session=None) -> List[str]:
    """How these tables link to each other, one `a.x = b.y` for each
    relationship between two of them."""
    ids = _table_ids_by_name(metastore_id, session)
    names = {table_id: ".".join(name) for name, table_id in ids.items()}
    wanted = {resolve_table_name(name, ids) for name in table_names} - {None}
    relationships = (
        session.query(DataTableRelationship)
        .filter_by(metastore_id=metastore_id)
        .filter(
            DataTableRelationship.from_table_id.in_(wanted),
            DataTableRelationship.to_table_id.in_(wanted),
        )
    )
    return sorted(
        " and ".join(
            f"{names[link.from_table_id]}.{from_column} = "
            f"{names[link.to_table_id]}.{to_column}"
            for from_column, to_column in zip(link.from_columns, link.to_columns)
        )
        for link in relationships
    )


@with_session
def get_unreadable_columns(table_id: int, session=None) -> List[str]:
    row = (
        session.query(DataTableGraphInfo.unreadable_columns)
        .filter(DataTableGraphInfo.table_id == table_id)
        .first()
    )
    return (row and row[0]) or []


def resolve_table_name(name: str, ids: Dict[TableName, int]) -> Optional[int]:
    """Find a table from "schema.table" or a plain name. A plain name matches
    the default schema first, then a table of that name in any one schema."""
    if "." in name:
        schema, table = name.split(".", 1)
        return ids.get((schema, table))
    if (DEFAULT_SCHEMA, name) in ids:
        return ids[(DEFAULT_SCHEMA, name)]
    matches = [table_id for (_, table), table_id in ids.items() if table == name]
    return matches[0] if len(matches) == 1 else None


@with_session
def get_core_tables(metastore_id: int, environment_id: int, session=None):
    """Tables the environment's dictionary metrics read, each with the metrics
    that use it, plus the table names that match nothing in this metastore."""
    store = dictionary_logic.find_store(environment_id, session=session)
    if store is None:
        return {"tables": [], "unmatched": []}

    ids = _table_ids_by_name(metastore_id, session)
    metrics_by_table: Dict[int, Dict[int, dict]] = {}
    unmatched = []
    for table_name, metrics in dictionary_logic.get_metrics_by_table(store).items():
        table_id = resolve_table_name(table_name, ids)
        if table_id is None:
            unmatched.append(table_name)
            continue
        for metric in metrics:
            metrics_by_table.setdefault(table_id, {})[metric["id"]] = {
                key: metric[key] for key in ("id", "name", "area")
            }
    return {
        "tables": [
            {
                "table_id": table_id,
                "metrics": sorted(metrics.values(), key=lambda m: m["name"]),
            }
            for table_id, metrics in sorted(metrics_by_table.items())
        ],
        "unmatched": sorted(unmatched),
    }


def _shortest_path(adjacency, start_ids, target):
    """BFS from any of `start_ids` to `target`. Returns the relationships
    along the path, each paired with the table it brings in."""
    previous = {table_id: None for table_id in start_ids}
    queue = deque(start_ids)
    while queue:
        node = queue.popleft()
        if node == target:
            steps = []
            while previous[node] is not None:
                parent, relationship = previous[node]
                steps.append((node, relationship))
                node = parent
            return steps[::-1]
        for neighbor, relationship in adjacency.get(node, []):
            if neighbor not in previous:
                previous[neighbor] = (node, relationship)
                queue.append(neighbor)
    return None


def _plan(table_ids, relationships):
    adjacency: Dict[int, list] = {}
    for r in relationships:
        if r["from_table_id"] == r["to_table_id"]:
            continue
        adjacency.setdefault(r["from_table_id"], []).append((r["to_table_id"], r))
        adjacency.setdefault(r["to_table_id"], []).append((r["from_table_id"], r))
    for neighbors in adjacency.values():
        neighbors.sort(key=lambda pair: pair[0])

    joined = [table_ids[0]]
    joins = []
    for target in table_ids[1:]:
        if target in joined:
            continue
        steps = _shortest_path(adjacency, joined, target)
        if steps is None:
            return None
        for table_id, relationship in steps:
            joined.append(table_id)
            joins.append({"table_id": table_id, "relationship": relationship})
    return {"from_table_id": table_ids[0], "joins": joins}


def plan_joins(table_ids: List[int], relationships: List[dict]) -> Optional[dict]:
    """Join `table_ids` along the fewest relationships, in the order given,
    adding any tables needed in between. Declared FKs are used alone when
    they connect everything; inferred links are only added when needed.
    Returns None when the tables are not connected."""
    declared = [r for r in relationships if r["kind"] == "fk"]
    return _plan(table_ids, declared) or _plan(table_ids, relationships)
