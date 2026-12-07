"""Checks for the incident JSON exchange contract (schemas/incident.json).

Shared by the seed loader and, later, the collector. Everything here runs
before any database call; the database re-checks the same rules on its side.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from jsonschema import Draft7Validator, FormatChecker

ROOT = Path(__file__).resolve().parents[1]
SCHEMA_PATH = ROOT / "schemas" / "incident.json"


def load_validator() -> Draft7Validator:
    schema = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
    Draft7Validator.check_schema(schema)
    return Draft7Validator(schema, format_checker=FormatChecker())


def draft_errors(record: Any, validator: Draft7Validator) -> list[str]:
    """Problems that stop a record from being submitted as a draft."""
    errors = [
        f"{'/'.join(str(p) for p in e.absolute_path) or '<root>'}: {e.message}"
        for e in sorted(validator.iter_errors(record), key=lambda e: list(e.absolute_path))
    ]
    if errors or not isinstance(record, dict):
        return errors or ["record is not an object"]

    if record["is_published"] is not False:
        errors.append("is_published must be false: drafts are never published on submission")
    if record["review_status"] not in ("DRAFT", "NEEDS_REVIEW"):
        errors.append("review_status must be DRAFT or NEEDS_REVIEW: only an admin can approve or reject")

    source_ids = [s["id"] for s in record["sources"]]
    if len(set(source_ids)) != len(source_ids):
        errors.append("sources: duplicate source id")
    urls = [s["url"] for s in record["sources"]]
    if len(set(urls)) != len(urls):
        errors.append("sources: duplicate source url")

    known = set(source_ids)
    referencing = (
        [("estimated_scale", record["estimated_scale"])]
        + [(f"claims/{i}", c) for i, c in enumerate(record["claims"])]
        + [(f"leaked_items/{i}", c) for i, c in enumerate(record["leaked_items"])]
        + [(f"legal_actions/{i}", c) for i, c in enumerate(record["legal_actions"])]
        + [(f"change_logs/{i}", c) for i, c in enumerate(record["change_logs"])]
    )
    for path, item in referencing:
        ids = item["source_ids"]
        if len(set(ids)) != len(ids):
            errors.append(f"{path}: source_ids repeat")
        unknown = sorted(set(ids) - known)
        if unknown:
            errors.append(f"{path}: source_ids not in sources: {', '.join(unknown)}")
    return errors
