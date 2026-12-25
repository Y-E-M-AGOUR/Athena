"""Read the metrics dictionary from its own database

Drops Athena's copy of the dictionary. Notebooks made from its metrics stay as
ordinary notebooks: metric ids differ in the new location, so links aren't kept.

Revision ID: e6a2c8d4f1b7
Revises: d5f1b7c3a2e8
Create Date: 2026-12-23 14:00:00.000000

"""

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision = "e6a2c8d4f1b7"
down_revision = "d5f1b7c3a2e8"
branch_labels = None
depends_on = None

TABLE_ARGS = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}


def upgrade():
    op.drop_table("dictionary_change")
    op.drop_table("dictionary_segment")
    op.drop_table("dictionary_field")
    op.drop_table("dictionary_metric_column")
    op.drop_table("dictionary_measure")
    op.drop_table("dictionary_metric")
    op.create_table(
        "dictionary_notebook",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("environment_id", sa.Integer(), nullable=False),
        sa.Column("metric_id", sa.Integer(), nullable=False),
        sa.Column("metric_name", sa.String(length=255), nullable=False),
        sa.Column("data_doc_id", sa.Integer(), nullable=False),
        sa.Column("metric_version", sa.String(length=64), nullable=True),
        sa.ForeignKeyConstraint(
            ["environment_id"], ["environment.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["data_doc_id"], ["data_doc.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("data_doc_id"),
        sa.UniqueConstraint(
            "environment_id", "metric_id", name="unique_dictionary_notebook_metric"
        ),
        **TABLE_ARGS,
    )
    op.create_table(
        "dictionary_notebook_cell",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("notebook_id", sa.Integer(), nullable=False),
        sa.Column("measure_key", sa.String(length=191), nullable=False),
        sa.Column("data_cell_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(
            ["notebook_id"], ["dictionary_notebook.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["data_cell_id"], ["data_cell.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "notebook_id", "measure_key", name="unique_dictionary_notebook_measure"
        ),
        **TABLE_ARGS,
    )


def downgrade():
    op.drop_table("dictionary_notebook_cell")
    op.drop_table("dictionary_notebook")
    op.create_table(
        "dictionary_metric",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("environment_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=191), nullable=False),
        sa.Column("area", sa.String(length=255), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("is_north_star", sa.Boolean(), nullable=False),
        sa.Column("owner", sa.String(length=255), nullable=True),
        sa.Column("team", sa.String(length=255), nullable=True),
        sa.Column("definition", sa.Text(length=65535), nullable=True),
        sa.Column("population", sa.Text(length=65535), nullable=True),
        sa.Column("caveats", sa.Text(length=65535), nullable=True),
        sa.Column("data_doc_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("updated_at", sa.DateTime(), nullable=False),
        sa.Column("updated_by", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(
            ["environment_id"], ["environment.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["data_doc_id"], ["data_doc.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["updated_by"], ["user.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "environment_id", "name", name="unique_dictionary_metric_name"
        ),
        **TABLE_ARGS,
    )
    op.create_table(
        "dictionary_measure",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("metric_id", sa.Integer(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("label", sa.String(length=255), nullable=False),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("is_rate", sa.Boolean(), nullable=False),
        sa.Column("definition", sa.Text(length=65535), nullable=True),
        sa.Column("sql_query", sa.Text(length=16777215), nullable=True),
        sa.Column("last_result", sa.Text(length=65535), nullable=True),
        sa.Column("last_validated_at", sa.DateTime(), nullable=True),
        sa.Column("data_cell_id", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(
            ["metric_id"], ["dictionary_metric.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["data_cell_id"], ["data_cell.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
        **TABLE_ARGS,
    )
    op.create_table(
        "dictionary_metric_column",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("metric_id", sa.Integer(), nullable=False),
        sa.Column("table_name", sa.String(length=255), nullable=False),
        sa.Column("column_name", sa.String(length=255), nullable=True),
        sa.Column("role", sa.String(length=32), nullable=True),
        sa.Column("note", sa.Text(length=65535), nullable=True),
        sa.ForeignKeyConstraint(
            ["metric_id"], ["dictionary_metric.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
        **TABLE_ARGS,
    )
    op.create_table(
        "dictionary_field",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("environment_id", sa.Integer(), nullable=False),
        sa.Column("table_name", sa.String(length=191), nullable=False),
        sa.Column("column_name", sa.String(length=191), nullable=False),
        sa.Column("description", sa.Text(length=65535), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=True),
        sa.Column("team", sa.String(length=255), nullable=True),
        sa.Column("source_of_truth", sa.String(length=255), nullable=True),
        sa.ForeignKeyConstraint(
            ["environment_id"], ["environment.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "environment_id",
            "table_name",
            "column_name",
            name="unique_dictionary_field_column",
        ),
        **TABLE_ARGS,
    )
    op.create_table(
        "dictionary_segment",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("environment_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("table_name", sa.String(length=255), nullable=True),
        sa.Column("column_name", sa.String(length=255), nullable=True),
        sa.Column("description", sa.Text(length=65535), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=True),
        sa.ForeignKeyConstraint(
            ["environment_id"], ["environment.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
        **TABLE_ARGS,
    )
    op.create_table(
        "dictionary_change",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("metric_id", sa.Integer(), nullable=False),
        sa.Column("uid", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("field", sa.String(length=255), nullable=False),
        sa.Column("old_value", sa.Text(length=16777215), nullable=True),
        sa.Column("new_value", sa.Text(length=16777215), nullable=True),
        sa.ForeignKeyConstraint(
            ["metric_id"], ["dictionary_metric.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["uid"], ["user.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        **TABLE_ARGS,
    )
