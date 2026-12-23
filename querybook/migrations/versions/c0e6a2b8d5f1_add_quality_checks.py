"""Add data quality checks, their runs and the log of record fixes

Revision ID: c0e6a2b8d5f1
Revises: b9d5f1a7c4e0
Create Date: 2026-12-24 09:00:00.000000

"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "c0e6a2b8d5f1"
down_revision = "b9d5f1a7c4e0"
branch_labels = None
depends_on = None

TABLE_ARGS = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}
SQL_TEXT = sa.Text(length=16777215)


def _environment():
    return [
        sa.Column("environment_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["environment_id"], ["environment.id"], ondelete="CASCADE"
        ),
    ]


def upgrade():
    op.create_table(
        "quality_check",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        *_environment(),
        sa.Column("key", sa.String(length=191), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("description", sa.String(length=5000), nullable=True),
        sa.Column("metric_name", sa.String(length=255), nullable=True),
        sa.Column("severity", sa.String(length=32), nullable=False),
        sa.Column("owner_team", sa.String(length=255), nullable=True),
        sa.Column("suggested_fix", sa.String(length=5000), nullable=True),
        sa.Column("sql_query", SQL_TEXT, nullable=False),
        sa.Column("total_sql", SQL_TEXT, nullable=True),
        sa.Column("fix_table", sa.String(length=255), nullable=True),
        sa.Column("fix_key", sa.String(length=255), nullable=True),
        sa.Column("fix_columns", sa.JSON(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("environment_id", "key", name="unique_quality_check_key"),
        **TABLE_ARGS,
    )
    op.create_table(
        "quality_check_run",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("check_id", sa.Integer(), nullable=False),
        sa.Column("run_at", sa.DateTime(), nullable=False),
        sa.Column("run_by", sa.String(length=255), nullable=False),
        sa.Column("error", sa.String(length=5000), nullable=True),
        sa.Column("failing_count", sa.Integer(), nullable=True),
        sa.Column("total_count", sa.Integer(), nullable=True),
        sa.Column("columns", sa.JSON(), nullable=True),
        sa.Column("rows", sa.JSON(), nullable=True),
        sa.ForeignKeyConstraint(["check_id"], ["quality_check.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        **TABLE_ARGS,
    )
    op.create_index("ix_quality_check_run_check_id", "quality_check_run", ["check_id"])
    op.create_table(
        "record_edit",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        *_environment(),
        sa.Column("check_id", sa.Integer(), nullable=True),
        sa.Column("check_name", sa.String(length=255), nullable=True),
        sa.Column("table_name", sa.String(length=255), nullable=False),
        sa.Column("key_column", sa.String(length=255), nullable=False),
        sa.Column("key_value", sa.String(length=255), nullable=False),
        sa.Column("column_name", sa.String(length=255), nullable=False),
        sa.Column("old_value", SQL_TEXT, nullable=True),
        sa.Column("new_value", SQL_TEXT, nullable=True),
        sa.Column("reason", sa.String(length=5000), nullable=True),
        sa.Column("edited_by", sa.String(length=255), nullable=False),
        sa.Column("edited_at", sa.DateTime(), nullable=False),
        sa.Column("undone_by", sa.String(length=255), nullable=True),
        sa.Column("undone_at", sa.DateTime(), nullable=True),
        sa.ForeignKeyConstraint(
            ["check_id"], ["quality_check.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
        **TABLE_ARGS,
    )


def downgrade():
    op.drop_table("record_edit")
    op.drop_table("quality_check_run")
    op.drop_table("quality_check")
