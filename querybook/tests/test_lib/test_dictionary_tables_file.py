"""demo/dictionary_tables.sql is what a new organization runs to create its
dictionary, so it has to match the tables Athena reads and writes."""

from pathlib import Path

from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateTable

from lib.dictionary_store import define_tables

SQL_FILE = Path(__file__).parents[3] / "demo" / "dictionary_tables.sql"


def _statements(text):
    """Each statement on one line, without comments or spacing differences."""
    lines = [line for line in text.splitlines() if not line.startswith("--")]
    return [
        " ".join(statement.split())
        for statement in "\n".join(lines).split(";")
        if statement.strip()
    ]


def test_the_file_creates_the_tables_athena_uses():
    metadata, _ = define_tables("dictionary_")
    expected = [
        " ".join(str(CreateTable(table).compile(dialect=postgresql.dialect())).split())
        for table in metadata.sorted_tables
    ]

    assert _statements(SQL_FILE.read_text()) == expected
