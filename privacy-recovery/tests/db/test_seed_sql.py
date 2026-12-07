"""supabase/seed.sql (for the Supabase SQL Editor) must match the seed file and
load exactly what the collector path loads: private drafts, nothing published."""

from __future__ import annotations

import uuid

import psycopg
from psycopg import sql

import build_seed_sql
from conftest import ROOT, SERVER_URL, _apply, _url_for

SEED_SQL = ROOT / "supabase" / "seed.sql"


def test_seed_sql_is_generated_from_the_current_seed_file():
    assert build_seed_sql.main(["--check"]) == 0


def test_seed_sql_matches_the_collector_load_byte_for_byte(db):
    # The template was loaded through load_seed.py as pr_collector. Running the
    # SQL file on top must be a no-op: same revisions, same content hashes.
    before = db.execute("select id, payload_sha256 from public.incident_revisions order by id").fetchall()
    _apply(db, SEED_SQL)
    after = db.execute("select id, payload_sha256 from public.incident_revisions order by id").fetchall()
    assert after == before and len(after) == 5


def test_seed_sql_on_an_empty_database_creates_only_private_drafts(template_db):
    name = f"pr_seed_{uuid.uuid4().hex[:10]}"
    with psycopg.connect(SERVER_URL, autocommit=True) as admin:
        admin.execute(sql.SQL("create database {}").format(sql.Identifier(name)))
    try:
        with psycopg.connect(_url_for(name), autocommit=True) as conn:
            _apply(conn, ROOT / "tests" / "db" / "supabase_shim.sql")
            for migration in sorted((ROOT / "supabase" / "migrations").glob("*.sql")):
                _apply(conn, migration)
            _apply(conn, SEED_SQL)
            _apply(conn, SEED_SQL)  # twice: still five drafts
            rows = conn.execute(
                "select r.review_status, i.approved_revision_id from public.incident_revisions r"
                " join public.incidents i on i.id = r.incident_id"
            ).fetchall()
            assert len(rows) == 5
            assert {status for status, _ in rows} == {"NEEDS_REVIEW"}
            assert all(pointer is None for _, pointer in rows)
            events = conn.execute("select action, count(*) from public.review_events group by action").fetchall()
            assert events == [("SUBMITTED", 5)]
    finally:
        with psycopg.connect(SERVER_URL, autocommit=True) as admin:
            admin.execute(sql.SQL("drop database if exists {} with (force)").format(sql.Identifier(name)))
