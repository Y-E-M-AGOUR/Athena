import sqlalchemy as sa

from metastore_plugin.athena_sqlalchemy_loader import AthenaSqlAlchemyMetastoreLoader


def _loader(tmp_path, acl_control=None):
    path = tmp_path / "source.db"
    engine = sa.create_engine(f"sqlite:///{path}")
    with engine.begin() as conn:
        conn.execute(sa.text("create table cohorts (id integer primary key)"))
        conn.execute(
            sa.text(
                "create table seats (cohort_id integer, seat integer,"
                " primary key (cohort_id, seat))"
            )
        )
        conn.execute(
            sa.text(
                "create table bookings (id integer primary key,"
                " cohort_id integer, seat integer,"
                " foreign key (cohort_id, seat) references seats (cohort_id, seat),"
                " foreign key (cohort_id) references cohorts (id))"
            )
        )
    return AthenaSqlAlchemyMetastoreLoader(
        {
            "id": 1,
            "acl_control": acl_control or {},
            "metastore_params": {"connection_string": f"sqlite:///{path}"},
        }
    )


def test_inspector_reads_composite_keys_and_foreign_keys(tmp_path):
    metadata = _loader(tmp_path).read_schema_graph()

    assert metadata.primary_keys == {
        ("main", "cohorts"): ["id"],
        ("main", "seats"): ["cohort_id", "seat"],
        ("main", "bookings"): ["id"],
    }
    assert {
        (fk.from_table[1], fk.from_columns, fk.to_table, fk.to_columns)
        for fk in metadata.foreign_keys
    } == {
        ("bookings", ("cohort_id", "seat"), ("main", "seats"), ("cohort_id", "seat")),
        ("bookings", ("cohort_id",), ("main", "cohorts"), ("id",)),
    }


def test_inspector_skips_tables_the_acl_hides(tmp_path):
    loader = _loader(tmp_path, {"type": "denylist", "tables": ["main.bookings"]})
    metadata = loader.read_schema_graph()

    assert ("main", "bookings") not in metadata.primary_keys
    assert metadata.foreign_keys == []
