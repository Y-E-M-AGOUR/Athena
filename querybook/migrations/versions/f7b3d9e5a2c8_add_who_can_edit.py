"""Add who can edit: teams, fields and rules

Revision ID: f7b3d9e5a2c8
Revises: e6a2c8d4f1b7
Create Date: 2026-12-23 19:00:00.000000

"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "f7b3d9e5a2c8"
down_revision = "e6a2c8d4f1b7"
branch_labels = None
depends_on = None

TABLE_ARGS = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}


def _environment():
    return [
        sa.Column("environment_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["environment_id"], ["environment.id"], ondelete="CASCADE"
        ),
    ]


def upgrade():
    op.create_table(
        "edit_team",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        *_environment(),
        sa.Column("name", sa.String(length=191), nullable=False),
        sa.Column("description", sa.String(length=5000), nullable=True),
        sa.Column("members_source", sa.String(length=255), nullable=True),
        sa.Column("members", sa.JSON(), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("environment_id", "name", name="unique_edit_team_name"),
        **TABLE_ARGS,
    )
    op.create_table(
        "edit_field",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        *_environment(),
        sa.Column("table_name", sa.String(length=191), nullable=False),
        sa.Column("column_name", sa.String(length=191), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("reach", sa.String(length=255), nullable=True),
        sa.Column("note", sa.String(length=5000), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "environment_id", "table_name", "column_name", name="unique_edit_field"
        ),
        **TABLE_ARGS,
    )
    op.create_table(
        "edit_field_team",
        sa.Column("field_id", sa.Integer(), nullable=False),
        sa.Column("team_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["field_id"], ["edit_field.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["team_id"], ["edit_team.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("field_id", "team_id"),
        **TABLE_ARGS,
    )
    op.create_table(
        "edit_rule",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        *_environment(),
        sa.Column("table_name", sa.String(length=191), nullable=True),
        sa.Column("column_names", sa.String(length=255), nullable=True),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=255), nullable=True),
        sa.Column("rule", sa.String(length=5000), nullable=False),
        sa.Column("source", sa.String(length=255), nullable=True),
        sa.Column("allowed_values", sa.JSON(), nullable=True),
        sa.Column("reason_values", sa.JSON(), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        **TABLE_ARGS,
    )
    op.create_index(
        "idx_edit_rule_table", "edit_rule", ["environment_id", "table_name"]
    )


def downgrade():
    op.drop_table("edit_rule")
    op.drop_table("edit_field_team")
    op.drop_table("edit_field")
    op.drop_table("edit_team")
