"""Notebooks made from dictionary metrics. The dictionary itself lives in the
database it describes (see lib/dictionary_store.py)."""

import sqlalchemy as sql
from sqlalchemy.orm import relationship

from app import db
from const.db import name_length, utf8mb4_name_length
from lib.sqlalchemy import CRUDMixin

Base = db.Base

TABLE_ARGS = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}


class DictionaryNotebook(Base, CRUDMixin):
    __tablename__ = "dictionary_notebook"
    __table_args__ = (
        sql.UniqueConstraint(
            "environment_id", "metric_id", name="unique_dictionary_notebook_metric"
        ),
        TABLE_ARGS,
    )

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    environment_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("environment.id", ondelete="CASCADE"),
        nullable=False,
    )
    # The metric's id in the dictionary's own database
    metric_id = sql.Column(sql.Integer, nullable=False)
    metric_name = sql.Column(sql.String(length=name_length), nullable=False)
    data_doc_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("data_doc.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    # The saved state of the metric the notebook was last updated from
    metric_version = sql.Column(sql.String(length=64))

    cells = relationship(
        "DictionaryNotebookCell",
        cascade="all, delete-orphan",
    )


class DictionaryNotebookCell(Base, CRUDMixin):
    """The query cell a measure has in its metric's notebook."""

    __tablename__ = "dictionary_notebook_cell"
    __table_args__ = (
        sql.UniqueConstraint(
            "notebook_id", "measure_key", name="unique_dictionary_notebook_measure"
        ),
        TABLE_ARGS,
    )

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    notebook_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("dictionary_notebook.id", ondelete="CASCADE"),
        nullable=False,
    )
    measure_key = sql.Column(sql.String(length=utf8mb4_name_length), nullable=False)
    data_cell_id = sql.Column(
        sql.Integer,
        sql.ForeignKey("data_cell.id", ondelete="CASCADE"),
        nullable=False,
    )
