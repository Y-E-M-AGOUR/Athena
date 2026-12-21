"""Add the schema graph tables for the Schema Explorer

Revision ID: c4e8a2f1d9b3
Revises: b7d1c2e3f4a5
Create Date: 2026-12-18 12:00:00.000000

"""

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "c4e8a2f1d9b3"
down_revision = "b7d1c2e3f4a5"
branch_labels = None
depends_on = None

TABLE_ARGS = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}


def upgrade():
    op.create_table(
        "metastore_graph_sync",
        sa.Column("metastore_id", sa.Integer(), nullable=False),
        sa.Column("synced_at", sa.DateTime(), nullable=False),
        sa.ForeignKeyConstraint(
            ["metastore_id"], ["query_metastore.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("metastore_id"),
        **TABLE_ARGS,
    )
    op.create_table(
        "data_table_graph_info",
        sa.Column("table_id", sa.Integer(), nullable=False),
        sa.Column("primary_key", sa.JSON(), nullable=False),
        sa.Column("row_estimate", sa.BigInteger(), nullable=True),
        sa.Column("size_bytes", sa.BigInteger(), nullable=True),
        sa.ForeignKeyConstraint(["table_id"], ["data_table.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("table_id"),
        **TABLE_ARGS,
    )
    op.create_table(
        "data_table_relationship",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("metastore_id", sa.Integer(), nullable=False),
        sa.Column("from_table_id", sa.Integer(), nullable=False),
        sa.Column("from_columns", sa.JSON(), nullable=False),
        sa.Column("to_table_id", sa.Integer(), nullable=False),
        sa.Column("to_columns", sa.JSON(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.ForeignKeyConstraint(
            ["metastore_id"], ["query_metastore.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["from_table_id"], ["data_table.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["to_table_id"], ["data_table.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        **TABLE_ARGS,
    )
    op.create_index(
        op.f("ix_data_table_relationship_metastore_id"),
        "data_table_relationship",
        ["metastore_id"],
        unique=False,
    )


def downgrade():
    op.drop_table("data_table_relationship")
    op.drop_table("data_table_graph_info")
    op.drop_table("metastore_graph_sync")
