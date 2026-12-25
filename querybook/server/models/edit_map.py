"""Which fields may be edited outside the apps that own them, by which
teams, and under which rules."""

import sqlalchemy as sql
from sqlalchemy.orm import relationship

from app import db
from const.db import description_length, name_length, utf8mb4_name_length
from lib.sqlalchemy import CRUDMixin

Base = db.Base

TABLE_ARGS = {"mysql_engine": "InnoDB", "mysql_charset": "utf8mb4"}


def _environment_id():
    return sql.Column(
        sql.Integer,
        sql.ForeignKey("environment.id", ondelete="CASCADE"),
        nullable=False,
    )


class EditTeam(Base, CRUDMixin):
    __tablename__ = "edit_team"
    __table_args__ = (
        sql.UniqueConstraint("environment_id", "name", name="unique_edit_team_name"),
        TABLE_ARGS,
    )

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    environment_id = _environment_id()
    name = sql.Column(sql.String(length=utf8mb4_name_length), nullable=False)
    description = sql.Column(sql.String(length=description_length))
    # Where the members come from when the list isn't kept here
    members_source = sql.Column(sql.String(length=name_length))
    # The emails or usernames of the people on it
    members = sql.Column(sql.JSON, nullable=False, default=list)
    # Everyone in the environment is on it
    everyone = sql.Column(
        sql.Boolean, nullable=False, default=False, server_default=sql.false()
    )

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "members_source": self.members_source,
            "members": self.members or [],
            "everyone": bool(self.everyone),
        }


edit_field_team = sql.Table(
    "edit_field_team",
    Base.metadata,
    sql.Column(
        "field_id",
        sql.Integer,
        sql.ForeignKey("edit_field.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    sql.Column(
        "team_id",
        sql.Integer,
        sql.ForeignKey("edit_team.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    **TABLE_ARGS,
)


class EditField(Base, CRUDMixin):
    __tablename__ = "edit_field"
    __table_args__ = (
        sql.UniqueConstraint(
            "environment_id", "table_name", "column_name", name="unique_edit_field"
        ),
        TABLE_ARGS,
    )

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    environment_id = _environment_id()
    table_name = sql.Column(sql.String(length=utf8mb4_name_length), nullable=False)
    column_name = sql.Column(sql.String(length=utf8mb4_name_length), nullable=False)
    status = sql.Column(sql.String(length=32), nullable=False)
    # Which rows a team may edit, in words: "All rows", "Their own record only"
    reach = sql.Column(sql.String(length=name_length))
    note = sql.Column(sql.String(length=description_length))

    teams = relationship("EditTeam", secondary=edit_field_team, order_by=EditTeam.name)

    def to_dict(self):
        return {
            "id": self.id,
            "table_name": self.table_name,
            "column_name": self.column_name,
            "status": self.status,
            "reach": self.reach,
            "note": self.note,
            "team_ids": [team.id for team in self.teams],
        }


class EditRule(Base, CRUDMixin):
    __tablename__ = "edit_rule"
    __table_args__ = TABLE_ARGS

    id = sql.Column(sql.Integer, primary_key=True, autoincrement=True)
    environment_id = _environment_id()
    # No table: the rule is about every edit
    table_name = sql.Column(sql.String(length=utf8mb4_name_length))
    # The columns it covers, separated by commas. "*" is the whole table
    column_names = sql.Column(sql.String(length=name_length))
    kind = sql.Column(sql.String(length=32), nullable=False)
    title = sql.Column(sql.String(length=name_length))
    rule = sql.Column(sql.String(length=description_length), nullable=False)
    # Where the rule comes from, such as the app that applies it today
    source = sql.Column(sql.String(length=name_length))
    # The only values a covered column may be set to
    allowed_values = sql.Column(sql.JSON)
    # The new values that need a reason. An empty list: every change does
    reason_values = sql.Column(sql.JSON)

    def to_dict(self):
        return {
            "id": self.id,
            "table_name": self.table_name,
            "column_names": self.column_names,
            "kind": self.kind,
            "title": self.title,
            "rule": self.rule,
            "source": self.source,
            "allowed_values": self.allowed_values,
            "reason_values": self.reason_values,
        }
