"""Add measure sign-offs and the list of queries certified in Claude Data

Revision ID: a8c4e0f6b3d9
Revises: f7b3d9e5a2c8
Create Date: 2026-12-23 19:30:00.000000

"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "a8c4e0f6b3d9"
down_revision = "f7b3d9e5a2c8"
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
        "measure_certification",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        *_environment(),
        sa.Column("metric_id", sa.Integer(), nullable=False),
        sa.Column("measure_key", sa.String(length=191), nullable=False),
        sa.Column("sql_query", SQL_TEXT, nullable=False),
        sa.Column("certified_by", sa.String(length=255), nullable=False),
        sa.Column("certified_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "environment_id",
            "metric_id",
            "measure_key",
            name="unique_measure_certification",
        ),
        **TABLE_ARGS,
    )
    op.create_table(
        "claude_data_query",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        *_environment(),
        sa.Column("query_id", sa.String(length=191), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("description", sa.String(length=5000), nullable=True),
        sa.Column("sql_query", SQL_TEXT, nullable=False),
        sa.Column("metric_name", sa.String(length=255), nullable=True),
        sa.Column("measure_name", sa.String(length=255), nullable=True),
        sa.Column("imported_at", sa.DateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "environment_id", "query_id", name="unique_claude_data_query"
        ),
        **TABLE_ARGS,
    )


def downgrade():
    op.drop_table("claude_data_query")
    op.drop_table("measure_certification")
