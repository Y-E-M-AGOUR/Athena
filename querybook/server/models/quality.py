"""Data quality checks, what each run found, and the record fixes made
from them."""

import sqlalchemy as sql
from sqlalchemy.orm import relationship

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


class QualityCheck(Base, CRUDMixin):
    """A query that returns the records with one kind of problem."""

    __tablename__ = "quality_check"
    __table_args__ = (
        sql.UniqueConstraint("environment_id", "key", name="unique_quality_check_key"),
        TABLE_ARGS,
    )

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    environment_id = _environment_id()
    key = sql.Column(sql.String(length=utf8mb4_name_length), nullable=False)
    name = sql.Column(sql.String(length=name_length), nullable=False)
    # Why the problem matters
    description = sql.Column(sql.String(length=description_length))
    # The dictionary metric it affects, by name
    metric_name = sql.Column(sql.String(length=name_length))
    severity = sql.Column(sql.String(length=32), nullable=False)
    owner_team = sql.Column(sql.String(length=name_length))
    suggested_fix = sql.Column(sql.String(length=description_length))
    # Returns one row for each record with the problem
    sql_query = sql.Column(sql.Text(length=mediumtext_length), nullable=False)
    # Returns one number: how many records were checked
    total_sql = sql.Column(sql.Text(length=mediumtext_length))
    # Where a flagged record is fixed: its table, the column that identifies
    # it (also a column of the check's rows), and the columns to change
    fix_table = sql.Column(sql.String(length=name_length))
    fix_key = sql.Column(sql.String(length=name_length))
    fix_columns = sql.Column(sql.JSON, nullable=False, default=list)
    # Where its team is told, such as #data-team, and the last time it was
    slack_channel = sql.Column(sql.String(length=name_length))
    alerted_at = sql.Column(sql.DateTime)
    alerted_by = sql.Column(sql.String(length=name_length))

    runs = relationship(
        "QualityCheckRun",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="QualityCheckRun.id.desc()",
        lazy="dynamic",
    )

    def to_dict(self):
        return {
            "id": self.id,
            "key": self.key,
            "name": self.name,
            "description": self.description,
            "metric_name": self.metric_name,
            "severity": self.severity,
            "owner_team": self.owner_team,
            "suggested_fix": self.suggested_fix,
            "sql_query": self.sql_query,
            "total_sql": self.total_sql,
            "fix_table": self.fix_table,
            "fix_key": self.fix_key,
            "fix_columns": self.fix_columns or [],
            "slack_channel": self.slack_channel,
            "alerted_at": self.alerted_at,
            "alerted_by": self.alerted_by,
        }


class QualityCheckRun(Base, CRUDMixin):
    __tablename__ = "quality_check_run"
    __table_args__ = TABLE_ARGS

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    check_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("quality_check.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    run_at = sql.Column(sql.DateTime, nullable=False, default=now)
    # A person's name, or "Schedule"
    run_by = sql.Column(sql.String(length=name_length), nullable=False)
    # Why the run failed. The counts are empty then
    error = sql.Column(sql.String(length=description_length))
    failing_count = sql.Column(sql.Integer)
    total_count = sql.Column(sql.Integer)
    # The flagged records, kept for the latest run only
    columns = sql.Column(sql.JSON)
    rows = sql.Column(sql.JSON)

    def to_dict(self, with_rows=False):
        run = {
            "id": self.id,
            "run_at": self.run_at,
            "run_by": self.run_by,
            "error": self.error,
            "failing_count": self.failing_count,
            "total_count": self.total_count,
        }
        if with_rows:
            run["columns"] = self.columns or []
            run["rows"] = self.rows or []
        return run


class RecordEdit(Base, CRUDMixin):
    """One field of one record, changed from Athena."""

    __tablename__ = "record_edit"
    __table_args__ = TABLE_ARGS

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    environment_id = _environment_id()
    check_id = sql.Column(
        sql.Integer, sql.ForeignKey("quality_check.id", ondelete="SET NULL")
    )
    check_name = sql.Column(sql.String(length=name_length))
    table_name = sql.Column(sql.String(length=name_length), nullable=False)
    key_column = sql.Column(sql.String(length=name_length), nullable=False)
    key_value = sql.Column(sql.String(length=name_length), nullable=False)
    column_name = sql.Column(sql.String(length=name_length), nullable=False)
    old_value = sql.Column(sql.Text(length=mediumtext_length))
    new_value = sql.Column(sql.Text(length=mediumtext_length))
    reason = sql.Column(sql.String(length=description_length))
    edited_by = sql.Column(sql.String(length=name_length), nullable=False)
    edited_at = sql.Column(sql.DateTime, nullable=False, default=now)
    undone_by = sql.Column(sql.String(length=name_length))
    undone_at = sql.Column(sql.DateTime)
    undone_reason = sql.Column(sql.String(length=description_length))

    def to_dict(self):
        return {
            "id": self.id,
            "check_id": self.check_id,
            "check_name": self.check_name,
            "table_name": self.table_name,
            "key_column": self.key_column,
            "key_value": self.key_value,
            "column_name": self.column_name,
            "old_value": self.old_value,
            "new_value": self.new_value,
            "reason": self.reason,
            "edited_by": self.edited_by,
            "edited_at": self.edited_at,
            "undone_by": self.undone_by,
            "undone_at": self.undone_at,
            "undone_reason": self.undone_reason,
        }
