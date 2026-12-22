"""SqlAlchemyMetastoreLoader plus the Schema Explorer's graph: primary keys,
foreign keys and table sizes, saved after every full sync."""

from sqlalchemy import text

from lib.metastore.loaders.sqlalchemy_metastore_loader import (
    SqlAlchemyMetastoreLoader,
)
from logic.schema_graph import ForeignKey, SchemaGraphMetadata, save_schema_graph

SYSTEM_SCHEMAS = "('pg_catalog', 'information_schema')"

# One query each for every key and size in the database, so a sync of a
# thousand tables does not make thousands of round trips.
POSTGRES_PRIMARY_KEYS = f"""
select n.nspname, cl.relname, array_agg(a.attname order by k.ord)
from pg_constraint c
join pg_class cl on cl.oid = c.conrelid
join pg_namespace n on n.oid = cl.relnamespace
cross join lateral unnest(c.conkey) with ordinality as k(attnum, ord)
join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
where c.contype = 'p' and n.nspname not in {SYSTEM_SCHEMAS}
group by c.oid, n.nspname, cl.relname
"""

POSTGRES_FOREIGN_KEYS = f"""
select n.nspname, cl.relname, array_agg(a.attname order by k.ord),
       fn.nspname, fcl.relname, array_agg(fa.attname order by k.ord)
from pg_constraint c
join pg_class cl on cl.oid = c.conrelid
join pg_namespace n on n.oid = cl.relnamespace
join pg_class fcl on fcl.oid = c.confrelid
join pg_namespace fn on fn.oid = fcl.relnamespace
cross join lateral unnest(c.conkey, c.confkey) with ordinality as k(attnum, fattnum, ord)
join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum
join pg_attribute fa on fa.attrelid = c.confrelid and fa.attnum = k.fattnum
where c.contype = 'f' and n.nspname not in {SYSTEM_SCHEMAS}
group by c.oid, n.nspname, cl.relname, fn.nspname, fcl.relname
"""

# reltuples is -1 for a table Postgres has never analyzed.
POSTGRES_SIZES = f"""
select n.nspname, c.relname,
       case when c.reltuples < 0 then null else c.reltuples::bigint end,
       pg_total_relation_size(c.oid)
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p', 'm') and n.nspname not in {SYSTEM_SCHEMAS}
"""

# A login can be granted some columns of a table and not others, for example
# everything but password hashes.
POSTGRES_UNREADABLE_COLUMNS = f"""
select n.nspname, c.relname, array_agg(a.attname order by a.attnum)
from pg_attribute a
join pg_class c on c.oid = a.attrelid
join pg_namespace n on n.oid = c.relnamespace
where c.relkind in ('r', 'p', 'v', 'm', 'f') and n.nspname not in {SYSTEM_SCHEMAS}
  and a.attnum > 0 and not a.attisdropped
  and not has_column_privilege(c.oid, a.attnum, 'select')
group by n.nspname, c.relname
"""


class AthenaSqlAlchemyMetastoreLoader(SqlAlchemyMetastoreLoader):
    def load(self):
        super().load()
        self.load_schema_graph()

    def load_schema_graph(self):
        save_schema_graph(self.metastore_id, self.read_schema_graph())

    def read_schema_graph(self) -> SchemaGraphMetadata:
        if self._engine.dialect.name == "postgresql":
            return self._read_postgres()
        return self._read_with_inspector()

    def _read_postgres(self) -> SchemaGraphMetadata:
        def run(query):
            return self._conn.execute(text(query)).fetchall()

        metadata = SchemaGraphMetadata()
        for schema, table, columns in run(POSTGRES_PRIMARY_KEYS):
            metadata.primary_keys[(schema, table)] = list(columns)
        for schema, table, columns, to_schema, to_table, to_columns in run(
            POSTGRES_FOREIGN_KEYS
        ):
            metadata.foreign_keys.append(
                ForeignKey(
                    from_table=(schema, table),
                    from_columns=tuple(columns),
                    to_table=(to_schema, to_table),
                    to_columns=tuple(to_columns),
                )
            )
        for schema, table, rows, size in run(POSTGRES_SIZES):
            metadata.row_estimates[(schema, table)] = rows
            metadata.size_bytes[(schema, table)] = size
        for schema, table, columns in run(POSTGRES_UNREADABLE_COLUMNS):
            metadata.unreadable_columns[(schema, table)] = list(columns)
        return metadata

    def _read_with_inspector(self) -> SchemaGraphMetadata:
        """Any other SQLAlchemy dialect: keys only, one table at a time."""
        metadata = SchemaGraphMetadata()
        for schema in self._get_all_filtered_schema_names():
            for table in self._get_all_filtered_table_names(schema):
                pk = self._inspect.get_pk_constraint(table, schema=schema)
                if pk and pk.get("constrained_columns"):
                    metadata.primary_keys[(schema, table)] = pk["constrained_columns"]
                for fk in self._inspect.get_foreign_keys(table, schema=schema):
                    metadata.foreign_keys.append(
                        ForeignKey(
                            from_table=(schema, table),
                            from_columns=tuple(fk["constrained_columns"]),
                            to_table=(
                                fk.get("referred_schema") or schema,
                                fk["referred_table"],
                            ),
                            to_columns=tuple(fk["referred_columns"]),
                        )
                    )
        return metadata
