"""Add a reason to undone record fixes

Revision ID: d1f7b3c9e6a2
Revises: c0e6a2b8d5f1
Create Date: 2026-12-24 12:00:00.000000

"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "d1f7b3c9e6a2"
down_revision = "c0e6a2b8d5f1"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "record_edit", sa.Column("undone_reason", sa.String(length=5000), nullable=True)
    )


def downgrade():
    op.drop_column("record_edit", "undone_reason")
