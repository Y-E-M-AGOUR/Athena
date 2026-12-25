import pytest

from logic import edit_map as logic
from tests.dictionary_fixtures import make_environment

EXPORTED = {
    "teams": [
        {"name": "Coaches", "description": "Run a class", "members": ["a@example.org"]},
        {"name": "Front desk", "everyone": True},
        {"name": "Office"},
    ],
    "fields": [
        {
            "table_name": "enrollment",
            "column_name": "status",
            "status": "live",
            "reach": "Their own classes",
            "teams": ["Coaches"],
        },
        {
            "table_name": "enrollment",
            "column_name": "notes",
            "status": "proposed",
            "teams": ["Coaches", "Office"],
        },
        {"table_name": "enrollment", "column_name": "deleted_at", "status": "locked"},
        {
            "table_name": "people",
            "column_name": "nickname",
            "status": "approved",
            "teams": ["Front desk"],
        },
        {"table_name": "people", "column_name": "city", "status": "approved"},
        {
            "table_name": "people",
            "column_name": "phone",
            "status": "live",
            "teams": ["Office"],
        },
    ],
    "rules": [
        {
            "table_name": "enrollment",
            "column_names": "status",
            "kind": "allowed",
            "rule": "One of the three statuses.",
            "allowed_values": ["active", "left", "finished"],
        },
        {
            "table_name": "enrollment",
            "column_names": "status, left_on",
            "kind": "required",
            "rule": "Leaving needs a reason.",
            "reason_values": ["left"],
        },
        {
            "table_name": "enrollment",
            "column_names": "status",
            "kind": "also",
            "rule": "Leaving stamps left_on with today's date.",
        },
        {
            "table_name": "people",
            "column_names": "*",
            "kind": "required",
            "rule": "Every change to a person needs a reason.",
            "reason_values": [],
        },
        {"kind": "general", "title": "Never delete", "rule": "Only updates."},
    ],
}


@pytest.fixture
def environment_id(db_engine):
    environment_id = make_environment("sqlite://", "d_")[0]
    logic.import_map(environment_id, EXPORTED)
    return environment_id


def _check(environment_id, column="status", table="enrollment", **kwargs):
    kwargs.setdefault("person", ["A@Example.org ", "ana"])
    return logic.check_edit(environment_id, table, column, **kwargs)


def test_an_import_lists_fields_with_their_teams_and_rules(environment_id):
    edit_map = logic.get_map(environment_id)

    teams = {team["id"]: team["name"] for team in edit_map["teams"]}
    status = next(f for f in edit_map["fields"] if f["column_name"] == "status")
    assert [teams[team_id] for team_id in status["team_ids"]] == ["Coaches"]
    assert status["reach"] == "Their own classes"
    assert len(edit_map["fields"]) == 6 and len(edit_map["rules"]) == 5

    for_table = logic.get_map(environment_id, table_name="people")
    assert [f["column_name"] for f in for_table["fields"]] == [
        "city",
        "nickname",
        "phone",
    ]
    assert [rule["kind"] for rule in for_table["rules"]] == ["required"]


def test_a_second_import_adds_only_what_is_new(environment_id):
    notes = next(
        f
        for f in logic.get_map(environment_id)["fields"]
        if f["column_name"] == "notes"
    )
    logic.update_entry(environment_id, "field", notes["id"], {"status": "approved"})

    added = logic.import_map(
        environment_id,
        {
            **EXPORTED,
            "fields": EXPORTED["fields"]
            + [{"table_name": "people", "column_name": "age", "status": "proposed"}],
        },
    )

    assert added == {"teams": 0, "fields": 1, "rules": 0}
    fields = {
        f["column_name"]: f["status"] for f in logic.get_map(environment_id)["fields"]
    }
    assert fields["notes"] == "approved"


def test_an_allowed_change_lists_what_else_it_sets_off(environment_id):
    assert _check(environment_id, value="finished") == {
        "allowed": True,
        "problems": [],
        "linked_changes": ["Leaving stamps left_on with today's date."],
    }


@pytest.mark.parametrize(
    "column,kwargs,problem",
    [
        ("deleted_at", {"value": "x"}, "is locked"),
        ("notes", {"value": "x"}, "is proposed"),
        ("cohort", {"value": "x"}, "isn't on the list"),
        ("status", {"value": "paused"}, "isn't allowed. Use one of: active, left"),
        ("status", {"value": "left"}, "Give a reason"),
        ("status", {"value": "left", "reason": "  "}, "Give a reason"),
        ("status", {"is_delete": True}, "never deleted"),
        ("status", {"value": "active", "person": ["b@example.org"]}, "Coaches"),
        ("status", {"value": "active", "person": [None, ""]}, "aren't on a team"),
    ],
)
def test_a_change_that_breaks_a_rule_is_refused(
    environment_id, column, kwargs, problem
):
    result = _check(environment_id, column=column, **kwargs)

    assert not result["allowed"]
    assert problem in " ".join(result["problems"])


def test_a_reason_is_asked_for_only_where_a_rule_says_so(environment_id):
    assert _check(environment_id, value="left", reason="Moved away")["allowed"]
    assert _check(environment_id, value="active")["allowed"]
    assert not _check(environment_id, "nickname", "people", value="Al")["allowed"]
    assert _check(environment_id, "nickname", "people", value="Al", reason="Asked")[
        "allowed"
    ]


@pytest.mark.parametrize(
    "column,reason,problem",
    [
        ("nickname", "Asked", None),
        ("city", "Asked", "No team is set to edit people.city."),
        ("phone", "Asked", "You aren't on a team that may edit people.phone: Office."),
    ],
)
def test_only_someone_on_one_of_its_teams_may_edit_a_field(
    environment_id, column, reason, problem
):
    result = _check(environment_id, column, "people", value="x", reason=reason)

    assert result["problems"] == ([problem] if problem else [])


def test_approving_a_proposed_field_opens_it(environment_id):
    notes = next(
        f
        for f in logic.get_map(environment_id)["fields"]
        if f["column_name"] == "notes"
    )

    logic.update_entry(environment_id, "field", notes["id"], {"status": "approved"})

    assert _check(environment_id, column="notes", value="x")["allowed"]


def test_a_field_or_team_can_be_listed_only_once(environment_id):
    with pytest.raises(logic.EditMapError, match="already listed"):
        logic.create_entry(
            environment_id,
            "field",
            {"table_name": "people", "column_name": "nickname", "status": "live"},
        )
    with pytest.raises(logic.EditMapError, match="already a team"):
        logic.create_entry(environment_id, "team", {"name": "Coaches"})


def test_a_rule_about_a_table_needs_its_table(environment_id):
    rule = logic.create_entry(
        environment_id, "rule", {"kind": "general", "rule": "Never delete"}
    )

    with pytest.raises(logic.EditMapError, match="table"):
        logic.update_entry(environment_id, "rule", rule["id"], {"kind": "allowed"})
    with pytest.raises(logic.EditMapError, match="table"):
        logic.import_map(
            environment_id,
            {"teams": [{"name": "Mentors"}], "rules": [{"kind": "lock", "rule": "x"}]},
        )

    edit_map = logic.get_map(environment_id)
    assert rule in edit_map["rules"]
    assert "Mentors" not in [team["name"] for team in edit_map["teams"]]


def test_removing_a_team_takes_it_off_its_fields(environment_id):
    edit_map = logic.get_map(environment_id)
    coaches = next(team for team in edit_map["teams"] if team["name"] == "Coaches")

    logic.delete_entry(environment_id, "team", coaches["id"])

    fields = logic.get_map(environment_id)["fields"]
    assert all(coaches["id"] not in f["team_ids"] for f in fields)
    assert not _check(environment_id, value="active")["allowed"]


def test_entries_of_another_environment_are_out_of_reach(environment_id):
    other = make_environment("sqlite://", "d_")[0]
    field_id = logic.get_map(environment_id)["fields"][0]["id"]

    assert logic.get_map(other) == {"teams": [], "fields": [], "rules": []}
    with pytest.raises(logic.EditMapError):
        logic.update_entry(other, "field", field_id, {"status": "live"})
