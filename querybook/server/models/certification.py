"""Sign-offs on dictionary measures, and the list of queries certified in
Claude Data that they are compared with."""

import sqlalchemy as sql

from app import db
from const.db import (
    description_length,
    mediumtext_length,
    name_length,
    now,
    utf8mb4_name_length,
)
from lib.sqlalchemy import CRUDMixin

Base = db.Base

TABLE_ARGS = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}


def _environment_id():
    return sql.Column(
        sql.Integer,
        sql.ForeignKey("environment.id", ondelete="CASCADE"),
        nullable=False,
    )


class MeasureCertification(Base, CRUDMixin):
    """An admin's sign-off on one measure, with the SQL they approved."""

    __tablename__ = "measure_certification"
    __table_args__ = (
        sql.UniqueConstraint(
            "environment_id",
            "metric_id",
            "measure_key",
            name="unique_measure_certification",
        ),
        TABLE_ARGS,
    )

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    environment_id = _environment_id()
    # The metric's id in the dictionary's own database
    metric_id = sql.Column(sql.Integer, nullable=False)
    measure_key = sql.Column(sql.String(length=utf8mb4_name_length), nullable=False)
    sql_query = sql.Column(sql.Text(length=mediumtext_length), nullable=False)
    certified_by = sql.Column(sql.String(length=name_length), nullable=False)
    certified_at = sql.Column(sql.DateTime, nullable=False, default=now)


class ClaudeDataQuery(Base, CRUDMixin):
    """A query certified in Claude Data, as of the last import."""

    __tablename__ = "claude_data_query"
    __table_args__ = (
        sql.UniqueConstraint(
            "environment_id", "query_id", name="unique_claude_data_query"
        ),
        TABLE_ARGS,
    )

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    environment_id = _environment_id()
    query_id = sql.Column(sql.String(length=utf8mb4_name_length), nullable=False)
    title = sql.Column(sql.String(length=name_length), nullable=False)
    description = sql.Column(sql.String(length=description_length))
    sql_query = sql.Column(sql.Text(length=mediumtext_length), nullable=False)
    # The measure it answers, by the names the dictionary uses
    metric_name = sql.Column(sql.String(length=name_length))
    measure_name = sql.Column(sql.String(length=name_length))
    imported_at = sql.Column(sql.DateTime, nullable=False, default=now)
