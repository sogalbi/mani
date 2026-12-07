"""Fixtures for database tests.

Needs a PostgreSQL 15+ server and a role that may create databases and roles:

    TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres pytest tests/db

A template database is built once (Supabase shim + migrations + the five
seed drafts loaded as pr_collector); every test gets its own copy of it.
"""

from __future__ import annotations

import json
import os
import sys
import uuid
from contextlib import contextmanager
from pathlib import Path

import pytest

psycopg = pytest.importorskip("psycopg")
from psycopg import sql  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import load_seed  # noqa: E402

ADMIN_ID = "00000000-0000-4000-8000-00000000a001"
USER_A_ID = "00000000-0000-4000-8000-00000000b001"
USER_B_ID = "00000000-0000-4000-8000-00000000b002"
# Claims admin through every user-editable channel; must never become admin.
METADATA_ADMIN_ID = "00000000-0000-4000-8000-00000000c001"

SERVER_URL = os.environ.get("TEST_DATABASE_URL")


def _url_for(dbname: str) -> str:
    info = psycopg.conninfo.conninfo_to_dict(SERVER_URL)
    info["dbname"] = dbname
    return psycopg.conninfo.make_conninfo(**info)


def _apply(conn, path: Path) -> None:
    conn.execute(path.read_text(encoding="utf-8"))


@pytest.fixture(scope="session")
def template_db():
    if not SERVER_URL:
        if os.environ.get("CI"):
            pytest.fail("TEST_DATABASE_URL must be set in CI; database tests may not be skipped there")
        pytest.skip("TEST_DATABASE_URL is not set")
    name = f"pr_tpl_{uuid.uuid4().hex[:10]}"
    with psycopg.connect(SERVER_URL, autocommit=True) as admin:
        admin.execute(sql.SQL("create database {}").format(sql.Identifier(name)))
    try:
        with psycopg.connect(_url_for(name), autocommit=True) as conn:
            _apply(conn, ROOT / "tests" / "db" / "supabase_shim.sql")
            for migration in sorted((ROOT / "supabase" / "migrations").glob("*.sql")):
                _apply(conn, migration)
            conn.execute(
                "insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values"
                " (%s, 'admin@example.test', '{}', '{}'),"
                " (%s, 'a@example.test', '{}', '{}'),"
                " (%s, 'b@example.test', '{}', '{}'),"
                " (%s, 'sneaky@example.test', '{\"role\": \"admin\", \"is_admin\": true}',"
                "  '{\"role\": \"admin\", \"roles\": [\"admin\"]}')",
                [ADMIN_ID, USER_A_ID, USER_B_ID, METADATA_ADMIN_ID],
            )
            conn.execute(
                "insert into app_private.staff_roles (user_id, role, note) values (%s, 'admin', 'test')",
                [ADMIN_ID],
            )
            records = load_seed.read_records(load_seed.DEFAULT_FILE)
            assert load_seed.validate(records) == []
            load_seed.submit_all(conn, records)
        yield name
    finally:
        with psycopg.connect(SERVER_URL, autocommit=True) as admin:
            admin.execute(sql.SQL("drop database if exists {} with (force)").format(sql.Identifier(name)))


@pytest.fixture()
def db(template_db):
    """Owner connection to a fresh copy of the seeded template."""
    name = f"pr_t_{uuid.uuid4().hex[:10]}"
    with psycopg.connect(SERVER_URL, autocommit=True) as admin:
        admin.execute(
            sql.SQL("create database {} template {}").format(sql.Identifier(name), sql.Identifier(template_db))
        )
    try:
        with psycopg.connect(_url_for(name), autocommit=True) as conn:
            yield conn
    finally:
        with psycopg.connect(SERVER_URL, autocommit=True) as admin:
            admin.execute(sql.SQL("drop database if exists {} with (force)").format(sql.Identifier(name)))


ANON = {"role": "anon"}
USER_A = {"role": "authenticated", "sub": USER_A_ID, "aal": "aal2"}
USER_B = {"role": "authenticated", "sub": USER_B_ID, "aal": "aal1"}
ADMIN_AAL1 = {"role": "authenticated", "sub": ADMIN_ID, "aal": "aal1"}
ADMIN = {"role": "authenticated", "sub": ADMIN_ID, "aal": "aal2"}
METADATA_ADMIN = {
    "role": "authenticated",
    "sub": METADATA_ADMIN_ID,
    "aal": "aal2",
    "user_role": "admin",
    "app_metadata": {"role": "admin", "roles": ["admin"]},
    "user_metadata": {"role": "admin", "is_admin": True},
}
COLLECTOR = {"role": "pr_collector"}


@contextmanager
def acting(conn, claims: dict):
    """Run statements as a Supabase API role (or pr_collector) with JWT claims, in one transaction."""
    with conn.transaction():
        conn.execute("select set_config('request.jwt.claims', %s, true)", [json.dumps(claims)])
        conn.execute(sql.SQL("set local role {}").format(sql.Identifier(claims["role"])))
        yield conn
