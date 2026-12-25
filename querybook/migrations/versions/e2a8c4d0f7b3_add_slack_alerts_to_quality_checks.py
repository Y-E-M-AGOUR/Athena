"""Add Slack alerts to quality checks

Revision ID: e2a8c4d0f7b3
Revises: d1f7b3c9e6a2
Create Date: 2026-12-25 12:00:00.000000

"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "e2a8c4d0f7b3"
down_revision = "d1f7b3c9e6a2"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "quality_check",
        sa.Column("slack_channel", sa.String(length=255), nullable=True),
    )
    op.add_column(
        "quality_check", sa.Column("alerted_at", sa.DateTime(), nullable=True)
    )
    op.add_column(
        "quality_check", sa.Column("alerted_by", sa.String(length=255), nullable=True)
    )


def downgrade():
    op.drop_column("quality_check", "alerted_by")
    op.drop_column("quality_check", "alerted_at")
    op.drop_column("quality_check", "slack_channel")
