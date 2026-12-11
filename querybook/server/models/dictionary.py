"""Athena's metrics dictionary: metrics, their measures, the table columns
they read, column notes (fields), segments, and a log of every change."""

import sqlalchemy as sql
from sqlalchemy.orm import backref, relationship

from app import db
from const.db import (
    mediumtext_length,
    name_length,
    now,
    text_length,
    utf8mb4_name_length,
)
from lib.sqlalchemy import CRUDMixin

Base = db.Base

TABLE_ARGS = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}


class DictionaryMetric(Base, CRUDMixin):
    __tablename__ = "dictionary_metric"
    __table_args__ = (
        sql.UniqueConstraint(
            "environment_id", "name", name="unique_dictionary_metric_name"
        ),
        TABLE_ARGS,
    )

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    environment_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("environment.id", ondelete="CASCADE"),
        nullable=False,
    )
    name = sql.Column(sql.String(length=utf8mb4_name_length), nullable=False)
    area = sql.Column(sql.String(length=name_length), nullable=False, default="")
    status = sql.Column(sql.String(length=32), nullable=False, default="draft")
    is_north_star = sql.Column(sql.Boolean, nullable=False, default=False)
    owner = sql.Column(sql.String(length=name_length))
    team = sql.Column(sql.String(length=name_length))
    definition = sql.Column(sql.Text(length=text_length))
    population = sql.Column(sql.Text(length=text_length))
    caveats = sql.Column(sql.Text(length=text_length))
    data_doc_id = sql.Column(
        sql.Integer, sql.ForeignKey("data_doc.id", ondelete="SET NULL")
    )

    created_at = sql.Column(sql.DateTime, default=now, nullable=False)
    updated_at = sql.Column(sql.DateTime, default=now, nullable=False)
    updated_by = sql.Column(sql.Integer, sql.ForeignKey("user.id", ondelete="SET NULL"))

    measures = relationship(
        "DictionaryMeasure",
        order_by="DictionaryMeasure.position",
        cascade="all, delete-orphan",
        backref=backref("metric"),
    )
    columns = relationship(
        "DictionaryMetricColumn",
        cascade="all, delete-orphan",
        backref=backref("metric"),
    )


class DictionaryMeasure(Base, CRUDMixin):
    __tablename__ = "dictionary_measure"
    __table_args__ = TABLE_ARGS

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    metric_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("dictionary_metric.id", ondelete="CASCADE"),
        nullable=False,
    )
    position = sql.Column(sql.Integer, nullable=False, default=0)
    label = sql.Column(sql.String(length=name_length), nullable=False)
    status = sql.Column(sql.String(length=32), nullable=False, default="draft")
    is_rate = sql.Column(sql.Boolean, nullable=False, default=False)
    definition = sql.Column(sql.Text(length=text_length))
    sql_query = sql.Column(sql.Text(length=mediumtext_length))
    # The first row of the last validated run, as JSON
    last_result = sql.Column(sql.Text(length=text_length))
    last_validated_at = sql.Column(sql.DateTime)
    # The query cell for this measure in the metric's notebook
    data_cell_id = sql.Column(
        sql.Integer, sql.ForeignKey("data_cell.id", ondelete="SET NULL")
    )


class DictionaryMetricColumn(Base, CRUDMixin):
    __tablename__ = "dictionary_metric_column"
    __table_args__ = TABLE_ARGS

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    metric_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("dictionary_metric.id", ondelete="CASCADE"),
        nullable=False,
    )
    table_name = sql.Column(sql.String(length=name_length), nullable=False)
    # Empty when the metric reads the whole table (for example its source)
    column_name = sql.Column(sql.String(length=name_length))
    role = sql.Column(sql.String(length=32))
    note = sql.Column(sql.Text(length=text_length))


class DictionaryField(Base, CRUDMixin):
    """A dictionary note on one table column."""

    __tablename__ = "dictionary_field"
    __table_args__ = (
        sql.UniqueConstraint(
            "environment_id",
            "table_name",
            "column_name",
            name="unique_dictionary_field_column",
        ),
        TABLE_ARGS,
    )

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    environment_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("environment.id", ondelete="CASCADE"),
        nullable=False,
    )
    table_name = sql.Column(sql.String(length=utf8mb4_name_length), nullable=False)
    column_name = sql.Column(sql.String(length=utf8mb4_name_length), nullable=False)
    description = sql.Column(sql.Text(length=text_length))
    status = sql.Column(sql.String(length=32))
    team = sql.Column(sql.String(length=name_length))
    source_of_truth = sql.Column(sql.String(length=name_length))


class DictionarySegment(Base, CRUDMixin):
    __tablename__ = "dictionary_segment"
    __table_args__ = TABLE_ARGS

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    environment_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("environment.id", ondelete="CASCADE"),
        nullable=False,
    )
    name = sql.Column(sql.String(length=name_length), nullable=False)
    table_name = sql.Column(sql.String(length=name_length))
    column_name = sql.Column(sql.String(length=name_length))
    description = sql.Column(sql.Text(length=text_length))
    status = sql.Column(sql.String(length=32))


class DictionaryChange(Base, CRUDMixin):
    __tablename__ = "dictionary_change"
    __table_args__ = TABLE_ARGS

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    metric_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("dictionary_metric.id", ondelete="CASCADE"),
        nullable=False,
    )
    uid = sql.Column(sql.Integer, sql.ForeignKey("user.id", ondelete="SET NULL"))
    created_at = sql.Column(sql.DateTime, default=now, nullable=False)
    field = sql.Column(sql.String(length=name_length), nullable=False)
    old_value = sql.Column(sql.Text(length=mediumtext_length))
    new_value = sql.Column(sql.Text(length=mediumtext_length))
