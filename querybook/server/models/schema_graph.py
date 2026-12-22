"""Athena's schema graph: primary keys and table relationships read from a
metastore, used by the Schema Explorer. Kept apart from Querybook's
metastore models so upstream merges stay simple."""

import sqlalchemy as sql

from app import db

Base = db.Base

TABLE_ARGS = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}


class MetastoreGraphSync(Base):
    """When a metastore's relationships were last read."""

    __tablename__ = "metastore_graph_sync"
    __table_args__ = TABLE_ARGS

    metastore_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("query_metastore.id", ondelete="CASCADE"),
        primary_key=True,
    )
    synced_at = sql.Column(sql.DateTime, nullable=False)


class DataTableGraphInfo(Base):
    """A table's primary key and size, as of the last relationship sync.
    Row counts are the database's estimate, not an exact count."""

    __tablename__ = "data_table_graph_info"
    __table_args__ = TABLE_ARGS

    table_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("data_table.id", ondelete="CASCADE"),
        primary_key=True,
    )
    primary_key = sql.Column(sql.JSON, nullable=False)
    row_estimate = sql.Column(sql.BigInteger)
    size_bytes = sql.Column(sql.BigInteger)
    # Columns the metastore's login may not select, so `select *` would fail
    unreadable_columns = sql.Column(sql.JSON)


class DataTableRelationship(Base):
    """A link from columns of one table to columns of another. `kind` is "fk"
    for a constraint declared in the database, "inferred" for an `_id` column
    that matches another table's primary key without a constraint."""

    __tablename__ = "data_table_relationship"
    __table_args__ = TABLE_ARGS

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    metastore_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("query_metastore.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    from_table_id = sql.Column(
        sql.Integer, sql.ForeignKey("data_table.id", ondelete="CASCADE"), nullable=False
    )
    from_columns = sql.Column(sql.JSON, nullable=False)
    to_table_id = sql.Column(
        sql.Integer, sql.ForeignKey("data_table.id", ondelete="CASCADE"), nullable=False
    )
    to_columns = sql.Column(sql.JSON, nullable=False)
    kind = sql.Column(sql.String(length=16), nullable=False)

    def to_dict(self):
        return {
            "from_table_id": self.from_table_id,
            "from_columns": self.from_columns,
            "to_table_id": self.to_table_id,
            "to_columns": self.to_columns,
            "kind": self.kind,
        }
