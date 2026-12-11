"""Load a metrics dictionary into an Athena environment from a JSON file.

    cd querybook && PYTHONPATH=server python server/scripts/import_dictionary.py \
        dictionary.json --environment <environment name>

The file holds three lists. Every key except the names is optional:

    {
      "metrics": [{
        "name": "...", "area": "...", "status": "draft|confirmed|blocked",
        "is_north_star": false, "owner": "...", "team": "...",
        "definition": "...", "population": "...", "caveats": "...",
        "measures": [{"label": "...", "status": "...", "is_rate": false,
                      "definition": "...", "sql_query": "...",
                      "last_result": {...}, "last_validated_at": "ISO date"}],
        "columns": [{"table_name": "...", "column_name": "...",
                     "role": "...", "note": "..."}]
      }],
      "fields": [{"table_name": "...", "column_name": "...", "description": "...",
                  "status": "...", "team": "...", "source_of_truth": "..."}],
      "segments": [{"name": "...", "table_name": "...", "column_name": "...",
                    "description": "...", "status": "..."}]
    }

Entries that already exist (same metric name, same table and column, same
segment name) are skipped, so running it again never overwrites edits made
in Athena. Keep the file out of the repo: it holds Pursuit's definitions.
"""

import argparse
import json

from logic.dictionary import import_dictionary
from models.environment import Environment


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("path", help="JSON file to import")
    parser.add_argument("--environment", required=True, help="Environment name")
    args = parser.parse_args()

    environment = Environment.get(name=args.environment)
    if environment is None:
        raise SystemExit(f"No environment named {args.environment}")

    with open(args.path) as f:
        data = json.load(f)
    counts = import_dictionary(environment.id, data)
    print(
        "Imported {metrics} metrics, {fields} fields and {segments} segments; "
        "skipped {skipped} that already existed.".format(**counts)
    )


if __name__ == "__main__":
    main()
