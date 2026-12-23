"""Let a team stand for everyone in its environment

Revision ID: b9d5f1a7c4e0
Revises: a8c4e0f6b3d9
Create Date: 2026-12-23 22:00:00.000000

"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "b9d5f1a7c4e0"
down_revision = "a8c4e0f6b3d9"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "edit_team",
        sa.Column("everyone", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade():
    op.drop_column("edit_team", "everyone")
