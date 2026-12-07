"""Load incident candidates as NON-PUBLIC review drafts.

    python scripts/load_seed.py --dry-run          # validate only, no database
    COLLECTOR_DATABASE_URL=... python scripts/load_seed.py

Each record is validated against schemas/incident.json and must be
unpublished. Records are written through ingest.submit_draft() after
`SET ROLE pr_collector`, i.e. with the collector's privileges only: the
loader cannot publish, approve or edit anything. Loading the same file twice
is a no-op (the database compares content hashes per revision).

The connection URL is read from --database-url or COLLECTOR_DATABASE_URL and
is never printed.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from incident_contract import ROOT, draft_errors, load_validator

DEFAULT_FILE = ROOT / "data" / "seed_incidents.json"


def read_records(path: Path) -> list[dict]:
    records = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(records, list):
        raise SystemExit(f"{path.name}: expected a JSON array of incidents")
    return records


def validate(records: list[dict]) -> list[str]:
    validator = load_validator()
    problems: list[str] = []
    slugs: set[str] = set()
    for index, record in enumerate(records):
        label = record.get("slug", f"#{index}") if isinstance(record, dict) else f"#{index}"
        problems += [f"{label}: {e}" for e in draft_errors(record, validator)]
        if isinstance(record, dict) and record.get("slug") in slugs:
            problems.append(f"{label}: duplicate slug in file")
        if isinstance(record, dict):
            slugs.add(record.get("slug"))
    return problems


def submit_all(conn, records: list[dict]) -> list[tuple[str, str]]:
    """Submit every record in one transaction as pr_collector. Returns (slug, revision_id)."""
    from psycopg.types.json import Jsonb

    results: list[tuple[str, str]] = []
    with conn.transaction():
        conn.execute("set local role pr_collector")
        row = conn.execute(
            "select rolsuper, rolbypassrls from pg_roles where rolname = current_user"
        ).fetchone()
        if row is None or row[0] or row[1]:
            raise RuntimeError("refusing to load: the collector role must not bypass row level security")
        for record in records:
            revision_id = conn.execute(
                "select ingest.submit_draft(%s)", [Jsonb(record)]
            ).fetchone()[0]
            results.append((record["slug"], str(revision_id)))
    return results


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--file", type=Path, default=DEFAULT_FILE, help="JSON array of incidents")
    parser.add_argument("--database-url", default=None, help="defaults to $COLLECTOR_DATABASE_URL")
    parser.add_argument("--dry-run", action="store_true", help="validate only, do not connect")
    args = parser.parse_args(argv)

    records = read_records(args.file)
    problems = validate(records)
    if problems:
        print(f"INVALID: {len(problems)} problem(s) in {args.file.name}", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1
    print(f"valid: {len(records)} draft incident(s) in {args.file.name}")
    if args.dry_run:
        return 0

    url = args.database_url or os.environ.get("COLLECTOR_DATABASE_URL")
    if not url:
        print("no database: pass --database-url or set COLLECTOR_DATABASE_URL (or use --dry-run)", file=sys.stderr)
        return 2

    import psycopg

    with psycopg.connect(url, autocommit=True) as conn:
        for slug, revision_id in submit_all(conn, records):
            print(f"  {slug}: revision {revision_id} (NEEDS_REVIEW, not public)")
    print("done: drafts are in the review queue; nothing was published")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
