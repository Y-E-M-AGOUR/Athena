"""Add unreadable columns to the schema graph

Revision ID: d5f1b7c3a2e8
Revises: c4e8a2f1d9b3
Create Date: 2026-12-22 12:00:00.000000

"""

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision = "d5f1b7c3a2e8"
down_revision = "c4e8a2f1d9b3"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "data_table_graph_info",
        sa.Column("unreadable_columns", sa.JSON(), nullable=True),
    )


def downgrade():
    op.drop_column("data_table_graph_info", "unreadable_columns")
