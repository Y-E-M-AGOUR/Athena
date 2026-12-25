import json
import uuid

import pytest
import sqlalchemy as sa

from app.db import DBSession
from lib.dictionary_store import DictionaryError, DictionaryViewOnly
from lib.record_store import RecordConflict, RecordStore, get_record_store
from logic import edit_map as edit_map_logic
from logic import quality as logic
from models.quality import QualityCheckRun
from logic import schedule as schedule_logic
from tests.dictionary_fixtures import POSTGRES_URL, make_environment

ANA = ["ana@example.org"]
LINK = "https://athena.example.org/demo/dictionary/quality/?check=1"
ROWS = [
    {"id": 1, "name": "Ana", "status": "active", "left_on": None},
    {"id": 2, "name": "Ben", "status": "left", "left_on": None},
    {"id": 3, "name": "Cy", "status": "left", "left_on": None},
    {"id": 4, "name": "Di", "status": "left", "left_on": "2026-03-01"},
]


class Records:
    """A database with one table of enrollments, in an Athena environment."""

    def __init__(self, kind, tmp_path, can_save=True):
        if kind == "postgres":
            schema = f"quality_test_{uuid.uuid4().hex[:12]}"
            self.url, self.table = POSTGRES_URL, f"{schema}.enrollment"
            self.engine = sa.create_engine(self.url)
            self.engine.execute(sa.text(f"create schema {schema}"))
        else:
            self.url, self.table = f"sqlite:///{tmp_path}/records.db", "enrollment"
            self.engine = sa.create_engine(self.url)
        self.engine.execute(
            sa.text(
                f"create table {self.table} "
                "(id integer primary key, name text, status text, left_on date)"
            )
        )
        self.engine.execute(
            sa.text(f"insert into {self.table} values (:id, :name, :status, :left_on)"),
            ROWS,
        )
        self.environment_id = make_environment(self.url, "d_", can_save=can_save)[0]
        edit_map_logic.import_map(
            self.environment_id,
            {
                "teams": [{"name": "Coaches", "members": ANA}],
                "fields": [
                    {
                        "table_name": self.table,
                        "column_name": column,
                        "status": status,
                        "teams": ["Coaches"],
                    }
                    for column, status in (
                        ("left_on", "live"),
                        ("status", "live"),
                        ("name", "locked"),
                    )
                ],
                "rules": [
                    {
                        "table_name": self.table,
                        "column_names": "status",
                        "kind": "allowed",
                        "rule": "One of the three statuses.",
                        "allowed_values": ["active", "left", "finished"],
                    },
                    {
                        "table_name": self.table,
                        "column_names": "status",
                        "kind": "required",
                        "rule": "A change of status needs a reason.",
                        "reason_values": [],
                    },
                ],
            },
        )

    def add_check(self, **values):
        """A check, and the run that lists what it flags."""
        check_id = self.create_check(**values)
        logic.run_check(self.environment_id, check_id, "Ana Diaz")
        return check_id

    def create_check(self, **values):
        return logic.create_check(
            self.environment_id,
            {
                "name": "Left with no leave date",
                "severity": "figure",
                "sql_query": f"select id, name from {self.table} "
                "where status = 'left' and left_on is null order by id",
                "total_sql": f"select count(*) from {self.table} "
                "where status = 'left'",
                "fix_table": self.table,
                "fix_key": "id",
                "fix_columns": ["left_on", "status", "name"],
                **values,
            },
        )["id"]

    def value(self, record_id, column="left_on"):
        return self.engine.execute(
            sa.text(f"select {column} from {self.table} where id = :id"),
            {"id": record_id},
        ).scalar()


@pytest.fixture(
    params=[
        "sqlite",
        pytest.param(
            "postgres",
            marks=pytest.mark.skipif(not POSTGRES_URL, reason="no test Postgres"),
        ),
    ]
)
def records(request, db_engine, tmp_path):
    return Records(request.param, tmp_path)


def _fix(records, check_id, key_value=2, changes=None, reason=None, person=ANA):
    return logic.save_fix(
        records.environment_id,
        check_id,
        key_value,
        {"left_on": "2026-02-10"} if changes is None else changes,
        reason,
        "Ana Diaz",
        person,
    )


def test_a_run_keeps_the_flagged_records_and_the_counts(records):
    check_id = records.create_check()

    run = logic.run_check(records.environment_id, check_id, "Ana Diaz")

    assert run["columns"] == ["id", "name"]
    assert run["rows"] == [[2, "Ben"], [3, "Cy"]]
    assert (run["failing_count"], run["total_count"]) == (2, 3)
    assert (run["run_by"], run["error"]) == ("Ana Diaz", None)


def test_only_the_latest_run_keeps_its_records(records, monkeypatch):
    monkeypatch.setattr(logic, "ROW_LIMIT", 1)
    check_id = records.create_check()

    logic.run_check(records.environment_id, check_id, "Ana Diaz")
    logic.run_check(records.environment_id, check_id, "Ben")

    check = logic.get_check(records.environment_id, check_id, LINK)
    assert check["run"]["rows"] == [[2, "Ben"]]
    assert check["run"]["failing_count"] == 2
    (listed,) = logic.get_checks(records.environment_id)["checks"]
    assert [run["run_by"] for run in listed["runs"]] == ["Ben", "Ana Diaz"]
    assert all("rows" not in run for run in listed["runs"])
    with DBSession() as session:
        runs = session.query(QualityCheckRun).order_by(QualityCheckRun.id.desc())
        assert [run.rows for run in runs.filter_by(check_id=check_id)] == [
            [[2, "Ben"]],
            None,
        ]


@pytest.mark.parametrize(
    "values,error",
    [
        ({"sql_query": "select nothing from nowhere"}, "refused the query"),
        ({"total_sql": "select 'many'"}, "must return one number"),
    ],
)
def test_a_query_that_fails_is_recorded_and_changes_nothing(records, values, error):
    check_id = records.create_check(**values)

    run = logic.run_check(records.environment_id, check_id, "Ana Diaz")

    assert error in run["error"]
    assert (run["failing_count"], run["total_count"], run["rows"]) == (None, None, [])
    assert records.value(1, "status") == "active"


def test_a_query_may_use_percent_signs_and_colons(records):
    check_id = records.create_check(
        sql_query=f"select id from {records.table} "
        "where name like 'B%' and ':name' = ':name';",
        total_sql=None,
    )

    run = logic.run_check(records.environment_id, check_id, "Ana Diaz")

    assert (run["rows"], run["total_count"], run["error"]) == ([[2]], None, None)


def test_a_stored_query_runs_only_as_one_statement_that_reads(records):
    """A check saved before this was checked, or changed in the database."""
    store = get_record_store({"connection_string": records.url})

    for sql_query in (
        f"commit; update {records.table} set status = 'gone'; select 1",
        f"select 1; delete from {records.table}",
        f"delete from {records.table}",
    ):
        with pytest.raises(DictionaryError, match="A check's query must"):
            store.select(sql_query, 5)

    assert records.value(1, "status") == "active"


def test_a_comment_on_the_last_line_and_odd_numbers_are_fine(records):
    check_id = records.create_check(
        sql_query=f"select id, 9e999 as score from {records.table} -- everyone",
        total_sql=None,
    )

    run = logic.run_check(records.environment_id, check_id, "Ana Diaz")

    assert (run["error"], run["failing_count"]) == (None, 4)
    json.dumps(run["rows"], allow_nan=False)


def test_one_check_that_blows_up_does_not_stop_the_rest(records, monkeypatch):
    records.create_check(name="Broken", sql_query="select 'boom'")
    records.create_check(name="Everyone", sql_query=f"select id from {records.table}")
    select = RecordStore.select

    def explode(store, sql_query, limit):
        if "boom" in sql_query:
            raise RuntimeError("The driver fell over")
        return select(store, sql_query, limit)

    monkeypatch.setattr(RecordStore, "select", explode)

    logic.run_all_checks()

    checks = logic.get_checks(records.environment_id)["checks"]
    assert [len(check["runs"]) for check in checks] == [0, 1]


def test_the_schedule_runs_every_check(records):
    records.create_check()
    records.create_check(name="Everyone", sql_query=f"select id from {records.table}")
    schedule = schedule_logic.get_task_schedule_by_name(logic.SCHEDULE_NAME)

    assert logic.run_all_checks() >= 2

    assert (schedule.task, schedule.enabled) == (logic.SCHEDULE_TASK, True)
    checks = logic.get_checks(records.environment_id)["checks"]
    assert [check["runs"][0]["failing_count"] for check in checks] == [4, 2]
    assert {check["runs"][0]["run_by"] for check in checks} == {"Schedule"}


def test_an_import_adds_only_the_checks_that_are_new(records):
    check = {"name": "Everyone", "severity": "info", "sql_query": "select 1"}
    records.create_check()

    first = logic.import_checks(
        records.environment_id, [check, {**check, "name": "Left with no leave date"}]
    )
    second = logic.import_checks(
        records.environment_id, [{**check, "sql_query": "select 2"}]
    )

    assert (first, second) == ({"count": 1}, {"count": 0})
    checks = logic.get_checks(records.environment_id)["checks"]
    assert [(c["key"], c["severity"]) for c in checks] == [
        ("everyone", "info"),
        ("left-with-no-leave-date", "figure"),
    ]
    assert checks[0]["sql_query"] == "select 1"


@pytest.mark.parametrize(
    "values,problem",
    [
        ({"fix_key": None}, "fill in its table"),
        ({"fix_columns": [" "]}, "fill in its table"),
        ({"key": "Left with no leave date"}, "already a check"),
        ({"sql_query": "update enrollment set status = 'gone'"}, "start with SELECT"),
        ({"sql_query": "select 1; update enrollment set id = 0"}, "one statement"),
        ({"total_sql": "commit; delete from enrollment; select 1"}, "one statement"),
    ],
)
def test_a_check_that_cannot_work_is_refused(records, values, problem):
    records.create_check()

    with pytest.raises(DictionaryError, match=problem):
        records.create_check(name="Another", **values)

    assert len(logic.get_checks(records.environment_id)["checks"]) == 1


def test_a_preview_shows_each_change_against_the_rules(records):
    check_id = records.add_check()

    preview = logic.preview_fix(
        records.environment_id,
        check_id,
        2,
        {"left_on": "2026-02-10", "status": "paused", "name": "Benny"},
        None,
        ANA,
    )

    fields = {field["column"]: field for field in preview["fields"]}
    assert preview["can_save"] is True
    assert (fields["left_on"]["old_value"], fields["left_on"]["new_value"]) == (
        None,
        "2026-02-10",
    )
    assert fields["left_on"]["allowed"] is True
    assert fields["status"]["problems"] == [
        "paused isn't allowed. Use one of: active, left, finished.",
        "Give a reason for this change.",
    ]
    assert "is locked" in fields["name"]["problems"][0]
    assert records.value(2) is None


def test_a_fix_is_saved_logged_and_can_be_undone(records):
    check_id = records.add_check()

    (edit,) = _fix(records, check_id, reason="Last class attended")

    assert str(records.value(2)) == "2026-02-10"
    assert edit["old_value"] is None and edit["new_value"] == "2026-02-10"
    assert (edit["edited_by"], edit["reason"]) == ("Ana Diaz", "Last class attended")
    assert (edit["table_name"], edit["key_column"], edit["key_value"]) == (
        records.table,
        "id",
        "2",
    )
    run = logic.run_check(records.environment_id, check_id, "Ana Diaz")
    assert run["rows"] == [[3, "Cy"]]

    undone = logic.undo_edit(records.environment_id, edit["id"], None, "Ben", ANA)

    assert records.value(2) is None
    assert undone["undone_by"] == "Ben" and undone["undone_at"] is not None
    assert logic.get_edits(records.environment_id) == [undone]
    with pytest.raises(logic.QualityError, match="already undone"):
        logic.undo_edit(records.environment_id, edit["id"], None, "Ben", ANA)


def test_several_fields_are_saved_together(records):
    check_id = records.add_check()

    edits = _fix(
        records,
        check_id,
        changes={"left_on": "2026-02-10", "status": "finished"},
        reason="Finished after all",
    )

    assert [edit["column_name"] for edit in edits] == ["left_on", "status"]
    assert records.value(2, "status") == "finished"
    assert str(records.value(2)) == "2026-02-10"


@pytest.mark.parametrize(
    "changes,reason,person,problem",
    [
        ({"left_on": "2026-02-10"}, None, ["ben@example.org"], "aren't on a team"),
        ({"status": "finished"}, None, ANA, "Give a reason"),
        ({"status": "paused"}, "Break", ANA, "isn't allowed"),
        ({"name": "Benny"}, "Typo", ANA, "is locked"),
        ({"left_on": "2026-02-10", "name": "Benny"}, "Typo", ANA, "is locked"),
        ({"id": "9"}, "Typo", ANA, "can't change id"),
        ({"left_on": ""}, "Typo", ANA, "No value was changed"),
        ({}, "Typo", ANA, "No value was changed"),
    ],
)
def test_a_fix_the_rules_refuse_saves_nothing(
    records, changes, reason, person, problem
):
    check_id = records.add_check()

    with pytest.raises(logic.QualityError, match=problem):
        _fix(records, check_id, changes=changes, reason=reason, person=person)

    assert (records.value(2), records.value(2, "name")) == (None, "Ben")
    assert logic.get_edits(records.environment_id) == []


def test_a_fix_is_only_for_a_record_the_latest_run_lists(records):
    """Di has a leave date, so the check never flagged her."""
    check_id = records.add_check()

    with pytest.raises(logic.QualityError, match="doesn't list this record"):
        _fix(records, check_id, key_value=4, changes={"left_on": "2026-02-10"})
    with pytest.raises(logic.QualityError, match="doesn't list this record"):
        logic.preview_fix(records.environment_id, check_id, 4, {}, None, ANA)

    assert str(records.value(4)) == "2026-03-01"
    assert logic.get_edits(records.environment_id) == []


def test_a_fix_needs_exactly_one_record(records):
    check_id = records.add_check()
    records.engine.execute(sa.text(f"delete from {records.table} where id = 2"))

    with pytest.raises(DictionaryError, match="has 0 records"):
        _fix(records, check_id)

    assert logic.get_edits(records.environment_id) == []


def test_a_value_changed_since_the_record_was_opened_is_not_overwritten(records):
    check_id = records.add_check()
    seen = {"left_on": None}
    records.engine.execute(
        sa.text(f"update {records.table} set left_on = '2026-05-05' where id = 2")
    )

    with pytest.raises(RecordConflict, match="left_on changed"):
        logic.save_fix(
            records.environment_id,
            check_id,
            2,
            {"left_on": "2026-02-10"},
            None,
            "Ana Diaz",
            ANA,
            seen=seen,
        )

    assert str(records.value(2)) == "2026-05-05"
    assert logic.get_edits(records.environment_id) == []


def test_a_value_changed_meanwhile_is_not_overwritten(records):
    check_id = records.add_check()
    (edit,) = _fix(records, check_id)
    records.engine.execute(
        sa.text(f"update {records.table} set left_on = '2026-05-05' where id = 2")
    )

    with pytest.raises(RecordConflict, match="left_on changed"):
        logic.undo_edit(records.environment_id, edit["id"], None, "Ben", ANA)

    assert str(records.value(2)) == "2026-05-05"
    assert logic.get_edits(records.environment_id)[0]["undone_at"] is None


def test_an_undo_follows_the_rules_too(records):
    check_id = records.add_check()
    (edit,) = _fix(records, check_id)

    with pytest.raises(logic.QualityError, match="Nothing was undone"):
        logic.undo_edit(
            records.environment_id, edit["id"], None, "Ben", ["ben@example.org"]
        )

    assert str(records.value(2)) == "2026-02-10"


def test_an_undo_needs_its_own_reason_where_a_rule_asks_for_one(records):
    check_id = records.add_check()
    (edit,) = _fix(
        records, check_id, changes={"status": "finished"}, reason="Finished after all"
    )

    with pytest.raises(logic.QualityError, match="Give a reason"):
        logic.undo_edit(records.environment_id, edit["id"], " ", "Ben", ANA)
    assert records.value(2, "status") == "finished"

    undone = logic.undo_edit(
        records.environment_id, edit["id"], "Signed off by mistake", "Ben", ANA
    )

    assert records.value(2, "status") == "left"
    assert undone["undone_reason"] == "Signed off by mistake"


@pytest.mark.skipif(not POSTGRES_URL, reason="no test Postgres")
def test_a_fix_reaches_only_the_table_in_its_own_schema(db_engine, tmp_path):
    """Two schemas can hold a table of the same name."""
    first, second = Records("postgres", tmp_path), Records("postgres", tmp_path)
    _fix(first, first.add_check())

    _fix(second, second.add_check(), changes={"left_on": "2026-04-04"})

    assert str(first.value(2)) == "2026-02-10"
    assert str(second.value(2)) == "2026-04-04"


def test_without_a_write_connection_nothing_is_saved(db_engine, tmp_path):
    records = Records("sqlite", tmp_path, can_save=False)
    check_id = records.add_check()

    preview = logic.preview_fix(records.environment_id, check_id, 2, {}, None, ANA)
    with pytest.raises(DictionaryViewOnly, match="view-only access"):
        _fix(records, check_id)

    assert preview["can_save"] is False
    assert logic.get_checks(records.environment_id)["can_save"] is False
    assert records.value(2) is None
    assert logic.get_edits(records.environment_id) == []


def test_checks_of_another_environment_are_out_of_reach(records):
    check_id = records.add_check()
    other = make_environment(records.url, "d_")[0]

    for use in (
        lambda: logic.get_check(other, check_id, LINK),
        lambda: logic.save_suggested_fixes(other, check_id, None, "Ana Diaz", ANA),
        lambda: logic.alert_team(other, check_id, LINK, "Ana Diaz", False),
        lambda: logic.run_check(other, check_id, "Ana Diaz"),
        lambda: logic.update_check(other, check_id, {"name": "Mine"}),
        lambda: logic.delete_check(other, check_id),
        lambda: logic.save_fix(other, check_id, 2, {}, None, "Ana Diaz", ANA),
    ):
        with pytest.raises(logic.QualityError, match="no longer there"):
            use()
    assert logic.get_checks(other)["checks"] == []


def _suggesting(records, **values):
    """A check whose rows suggest a leave date for Ben, and none for Cy."""
    return records.add_check(
        sql_query=f"select id, name, case when id = 2 then '2026-02-10' end "
        f"as suggested_left_on from {records.table} "
        "where status = 'left' and left_on is null order by id",
        **values,
    )


def test_a_check_says_what_each_flagged_record_suggests(records):
    """Only for columns the check can fix, whatever case the query names
    them in, and never an empty value, which would clear the field."""
    check_id = records.add_check(
        sql_query="select id, case when id = 2 then '2026-02-10' end "
        "as \"SUGGESTED_LEFT_ON\", '' as suggested_status, 5 as suggested_id "
        f"from {records.table} "
        "where status = 'left' and left_on is null order by id",
    )

    check = logic.get_check(records.environment_id, check_id, LINK)

    assert check["suggestions"] == [{"left_on": "2026-02-10"}, {}]


def test_the_suggested_fixes_are_saved_one_record_at_a_time(records):
    check_id = _suggesting(records)

    result = logic.save_suggested_fixes(
        records.environment_id, check_id, "Last class attended", "Ana Diaz", ANA
    )

    assert result == {"saved": 1, "refused": []}
    assert (str(records.value(2)), records.value(3)) == ("2026-02-10", None)
    (edit,) = logic.get_edits(records.environment_id)
    assert (edit["key_value"], edit["new_value"], edit["reason"]) == (
        "2",
        "2026-02-10",
        "Last class attended",
    )


def test_a_suggestion_the_rules_refuse_is_counted_and_not_saved(records):
    check_id = records.add_check(
        sql_query=f"select id, 'gone' as suggested_status from {records.table} "
        "where status = 'left' and left_on is null order by id",
    )

    result = logic.save_suggested_fixes(
        records.environment_id, check_id, "Tidying up", "Ana Diaz", ANA
    )

    assert result["saved"] == 0
    (refused,) = result["refused"]
    assert refused["count"] == 2 and "Nothing was saved" in refused["message"]
    assert records.value(2, "status") == "left"
    assert logic.get_edits(records.environment_id) == []


def test_a_check_that_suggests_nothing_has_nothing_to_save(records):
    check_id = records.add_check()

    with pytest.raises(logic.QualityError, match="suggests no fix"):
        logic.save_suggested_fixes(
            records.environment_id, check_id, None, "Ana Diaz", ANA
        )


def test_the_message_for_the_team_has_counts_and_no_records(records):
    check_id = records.add_check(
        metric_name="Completion",
        owner_team="Coaches",
        description="They still count as enrolled.",
        suggested_fix="Enter the last day attended.",
    )

    message = logic.get_check(records.environment_id, check_id, LINK)["message"]

    assert message == "\n".join(
        [
            "*Data quality: Left with no leave date*",
            "For: Coaches",
            "Flagged: 2 of 3 records. This affects Completion.",
            "Why it matters: They still count as enrolled.",
            "Suggested fix: Enter the last day attended.",
            f"See the records in Athena: {LINK}",
        ]
    )
    assert "Ben" not in message and "Cy" not in message


def test_the_message_says_when_a_check_has_no_count(records):
    never_run = records.create_check()
    broken = records.add_check(name="Broken", sql_query="select nothing from nowhere")

    assert "It has not run yet." in (
        logic.get_check(records.environment_id, never_run, LINK)["message"]
    )
    assert "Its last run couldn't finish." in (
        logic.get_check(records.environment_id, broken, LINK)["message"]
    )


def test_telling_the_team_is_noted_and_counted_for_today(records):
    check_id = records.add_check()
    assert logic.get_checks(records.environment_id)["alerted_today"] == 0

    check = logic.alert_team(records.environment_id, check_id, LINK, "Ana Diaz", False)

    assert check["alerted_by"] == "Ana Diaz" and check["alerted_at"] is not None
    assert logic.get_checks(records.environment_id)["alerted_today"] == 1


def test_athena_posts_to_slack_only_with_a_token_and_a_channel(records, monkeypatch):
    check_id = records.add_check(slack_channel="#coaches")
    posts = []

    class Reply:
        def json(self):
            return {"ok": len(posts) == 1, "error": "channel_not_found"}

    def post(url, json, headers, timeout):
        posts.append((url, json, headers))
        return Reply()

    monkeypatch.setattr(logic.requests, "post", post)
    monkeypatch.setattr(logic.QuerybookSettings, "QUERYBOOK_SLACK_TOKEN", None)
    assert logic.get_checks(records.environment_id)["can_send"] is False
    with pytest.raises(logic.QualityError, match="Copy the message instead"):
        logic.alert_team(records.environment_id, check_id, LINK, "Ana Diaz", True)
    assert posts == []

    monkeypatch.setattr(logic.QuerybookSettings, "QUERYBOOK_SLACK_TOKEN", "made-up")
    assert logic.get_checks(records.environment_id)["can_send"] is True
    logic.alert_team(records.environment_id, check_id, LINK, "Ana Diaz", True)

    ((url, body, headers),) = posts
    assert url == "https://slack.com/api/chat.postMessage"
    assert body["channel"] == "#coaches" and LINK in body["text"]
    assert headers == {"Authorization": "Bearer made-up"}

    # Slack says no: the team isn't marked as told again
    logic.update_check(records.environment_id, check_id, {"slack_channel": "#gone"})
    told_at = logic.get_checks(records.environment_id)["checks"][0]["alerted_at"]
    with pytest.raises(logic.QualityError, match="channel_not_found"):
        logic.alert_team(records.environment_id, check_id, LINK, "Ben", True)
    (check,) = logic.get_checks(records.environment_id)["checks"]
    assert (check["alerted_by"], check["alerted_at"]) == ("Ana Diaz", told_at)


def test_fixes_made_this_month_are_counted_until_they_are_undone(records):
    check_id = records.add_check()
    (edit,) = _fix(records, check_id)
    assert logic.get_checks(records.environment_id)["fixed_this_month"] == 1

    logic.undo_edit(records.environment_id, edit["id"], None, "Ben", ANA)

    assert logic.get_checks(records.environment_id)["fixed_this_month"] == 0
