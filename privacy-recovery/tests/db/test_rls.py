"""Row level security, privilege and approval-transaction tests.

Most tests are negative: they prove a role CANNOT see or change something.
Run: TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres pytest tests/db
"""

from __future__ import annotations

import copy
import uuid

import pytest
from psycopg import errors
from psycopg.types.json import Jsonb

import load_seed
from conftest import (
    ADMIN,
    ADMIN_AAL1,
    ADMIN_ID,
    ANON,
    COLLECTOR,
    METADATA_ADMIN,
    USER_A,
    USER_A_ID,
    USER_B,
    USER_B_ID,
    acting,
)

SEED = {r["slug"]: r for r in load_seed.read_records(load_seed.DEFAULT_FILE)}
GABIA = "gabia-2026-09"
KEPCO = "kepco-2026-11"
SAMSUNG = "samsung-securities-2026-11"
NEWS_ONLY = [SAMSUNG, "korea-investment-savings-2026-11", "nate-2026-12"]

PUBLIC_READ_TABLES = [
    "incidents",
    "incident_revisions",
    "sources",
    "revision_sources",
    "revision_claims",
    "legal_actions",
    "change_logs",
    "claim_evidence",
    "published_incidents",
]
NON_ADMIN_ACTORS = {
    "anon": ANON,
    "user": USER_A,
    "metadata_admin": METADATA_ADMIN,
    "admin_without_mfa": ADMIN_AAL1,
}


# ---------------------------------------------------------------- helpers


def seed(slug: str) -> dict:
    return copy.deepcopy(SEED[slug])


def revision_id(db, slug: str, revision: int = 1) -> uuid.UUID:
    return db.execute(
        "select r.id from public.incident_revisions r join public.incidents i on i.id = r.incident_id"
        " where i.slug = %s and r.revision = %s",
        [slug, revision],
    ).fetchone()[0]


def pointer(db, slug: str):
    return db.execute("select approved_revision_id from public.incidents where slug = %s", [slug]).fetchone()[0]


def submit(db, record: dict) -> uuid.UUID:
    with acting(db, COLLECTOR):
        return db.execute("select ingest.submit_draft(%s)", [Jsonb(record)]).fetchone()[0]


def approve(db, rev_id, expected=None, actor=ADMIN, note=None):
    with acting(db, actor):
        return db.execute(
            "select public.approve_revision(%s::uuid, %s::uuid, %s::text)", [rev_id, expected, note]
        ).fetchone()[0]


def visible_count(db, actor: dict, table: str) -> int:
    with acting(db, actor):
        return db.execute(f"select count(*) from public.{table}").fetchone()[0]


def published(db, actor: dict, slug: str):
    with acting(db, actor):
        return db.execute("select public.get_published_incident(%s)", [slug]).fetchone()[0]


def next_revision(slug: str, revision: int, **changes) -> dict:
    record = seed(slug)
    record["revision"] = revision
    record.update(changes)
    return record


# ---------------------------------------------------------------- seed state


def test_seed_is_loaded_as_private_review_drafts(db):
    rows = db.execute(
        "select i.slug, i.approved_revision_id, r.review_status, r.submitted_via"
        " from public.incidents i join public.incident_revisions r on r.incident_id = i.id order by i.slug"
    ).fetchall()
    assert sorted(r[0] for r in rows) == sorted(SEED)
    assert all(r[1] is None for r in rows), "no seed incident may be published"
    assert all(r[2] == "NEEDS_REVIEW" and r[3] == "collector" for r in rows)
    events = db.execute("select action, actor_kind, count(*) from public.review_events group by 1, 2").fetchall()
    assert events == [("SUBMITTED", "collector", 5)]


def test_rls_is_enabled_on_every_table(db):
    rows = db.execute(
        "select n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace"
        " where c.relkind = 'r' and n.nspname in ('public', 'app_private') and not c.relrowsecurity"
    ).fetchall()
    assert rows == []


# ---------------------------------------------------------------- unapproved content stays hidden


@pytest.mark.parametrize("actor", NON_ADMIN_ACTORS.values(), ids=NON_ADMIN_ACTORS.keys())
@pytest.mark.parametrize("table", PUBLIC_READ_TABLES)
def test_unapproved_rows_are_invisible(db, actor, table):
    assert visible_count(db, actor, table) == 0


@pytest.mark.parametrize("actor", NON_ADMIN_ACTORS.values(), ids=NON_ADMIN_ACTORS.keys())
def test_get_published_incident_returns_nothing_for_drafts(db, actor):
    for slug in SEED:
        assert published(db, actor, slug) is None


def test_admin_with_mfa_can_review_drafts(db):
    assert visible_count(db, ADMIN, "incidents") == 5
    assert visible_count(db, ADMIN, "incident_revisions") == 5
    # Even an admin gets only the published revision from the public function.
    assert published(db, ADMIN, GABIA) is None
    with acting(db, ADMIN):
        queue = db.execute("select slug, blockers from public.admin_review_queue()").fetchall()
    blockers = dict(queue)
    assert set(blockers) == set(SEED)
    assert blockers[GABIA] == [] and blockers[KEPCO] == []
    for slug in NEWS_ONLY:
        assert "NO_OFFICIAL_SOURCE" in blockers[slug]


def test_internal_review_columns_are_not_readable_by_api_roles(db):
    for actor in (ANON, USER_A, ADMIN):
        with pytest.raises(errors.InsufficientPrivilege):
            with acting(db, actor):
                db.execute("select reviewed_by, review_note from public.incident_revisions")


# ---------------------------------------------------------------- no writes for API roles


WRITE_ATTEMPTS = [
    ("insert into public.incidents (id, slug) values (gen_random_uuid(), 'x-1')",),
    ("update public.incidents set approved_revision_id = null",),
    ("update public.incident_revisions set review_status = 'APPROVED'",),
    ("delete from public.sources",),
    ("insert into public.review_events (incident_id, action, actor_kind)"
     " select id, 'APPROVED', 'admin' from public.incidents limit 1",),
    ("insert into app_private.staff_roles (user_id, role) values (auth.uid(), 'admin')",),
    ("update app_private.feature_flags set enabled = true",),
]


@pytest.mark.parametrize("actor", [ANON, USER_A, METADATA_ADMIN, ADMIN], ids=["anon", "user", "metadata_admin", "admin"])
@pytest.mark.parametrize("statement", [w[0] for w in WRITE_ATTEMPTS])
def test_api_roles_cannot_write_content_or_grant_themselves_roles(db, actor, statement):
    with pytest.raises(errors.InsufficientPrivilege):
        with acting(db, actor):
            db.execute(statement)


def test_staff_roles_are_unreadable_from_the_api(db):
    for actor in (ANON, USER_A, ADMIN):
        with pytest.raises(errors.InsufficientPrivilege):
            with acting(db, actor):
                db.execute("select * from app_private.staff_roles")


def test_anon_cannot_call_admin_or_collector_functions(db):
    rev = revision_id(db, GABIA)
    for statement, args in [
        ("select public.approve_revision(%s::uuid)", [rev]),
        ("select public.reject_revision(%s::uuid, 'x')", [rev]),
        ("select * from public.admin_review_queue()", []),
        ("select public.admin_get_revision(%s::uuid)", [rev]),
        ("select public.my_staff_status()", []),
        ("select ingest.submit_draft(%s)", [Jsonb(seed(GABIA))]),
    ]:
        with pytest.raises(errors.InsufficientPrivilege):
            with acting(db, ANON):
                db.execute(statement, args)


def test_signed_in_user_cannot_submit_drafts(db):
    with pytest.raises(errors.InsufficientPrivilege):
        with acting(db, USER_A):
            db.execute("select ingest.submit_draft(%s)", [Jsonb(seed(GABIA))])


# ---------------------------------------------------------------- admin is a server-side role


@pytest.mark.parametrize("actor", [USER_A, METADATA_ADMIN, ADMIN_AAL1], ids=["user", "metadata_admin", "admin_without_mfa"])
def test_only_admin_with_mfa_can_approve(db, actor):
    rev = revision_id(db, GABIA)
    with pytest.raises(errors.InsufficientPrivilege):
        approve(db, rev, actor=actor)
    with pytest.raises(errors.InsufficientPrivilege):
        with acting(db, actor):
            db.execute("select * from public.admin_review_queue()")
    assert pointer(db, GABIA) is None


def test_metadata_claims_do_not_make_an_admin(db):
    with acting(db, METADATA_ADMIN):
        status = db.execute("select public.my_staff_status()").fetchone()[0]
    assert status == {"has_admin_role": False, "aal": "aal2", "is_admin": False}
    with acting(db, ADMIN_AAL1):
        status = db.execute("select public.my_staff_status()").fetchone()[0]
    assert status == {"has_admin_role": True, "aal": "aal1", "is_admin": False}


# ---------------------------------------------------------------- collector: drafts only


def test_collector_has_no_direct_table_access(db):
    for statement in [
        "select * from public.incidents",
        "update public.incidents set approved_revision_id = null",
        "insert into public.incident_revisions (incident_id) values (gen_random_uuid())",
        "select * from app_private.staff_roles",
    ]:
        with pytest.raises(errors.InsufficientPrivilege):
            with acting(db, COLLECTOR):
                db.execute(statement)
    with pytest.raises(errors.InsufficientPrivilege):
        approve(db, revision_id(db, GABIA), actor=COLLECTOR)


@pytest.mark.parametrize(
    "changes",
    [{"is_published": True}, {"review_status": "APPROVED"}, {"review_status": "REJECTED"}],
    ids=["is_published", "approved", "rejected"],
)
def test_collector_cannot_submit_published_or_reviewed_content(db, changes):
    with pytest.raises(errors.InsufficientPrivilege):
        submit(db, next_revision(GABIA, 2, **changes))
    assert db.execute("select count(*) from public.incident_revisions").fetchone()[0] == 5


def test_resubmitting_the_same_revision_is_idempotent(db):
    first = revision_id(db, GABIA)
    assert submit(db, seed(GABIA)) == first
    assert db.execute("select count(*) from public.incident_revisions").fetchone()[0] == 5


def test_same_revision_number_with_different_content_is_refused(db):
    record = seed(GABIA)
    record["company_name"] = "가비아 (수정)"
    with pytest.raises(errors.UniqueViolation):
        submit(db, record)


def test_evidence_must_reference_a_source_of_the_same_revision(db):
    record = next_revision(GABIA, 2)
    record["claims"][0]["source_ids"] = [SEED[KEPCO]["sources"][0]["id"]]  # another incident's source
    with pytest.raises(errors.ForeignKeyViolation):
        submit(db, record)
    assert db.execute("select count(*) from public.incident_revisions").fetchone()[0] == 5


def test_stored_sources_cannot_be_rewritten(db):
    record = next_revision(GABIA, 2)
    record["sources"][0]["url"] = "https://example.com/rewritten"
    with pytest.raises(errors.UniqueViolation):
        submit(db, record)


def test_unknown_payload_keys_are_refused(db):
    record = next_revision(GABIA, 2)
    record["approved_revision_id"] = str(uuid.uuid4())
    with pytest.raises(errors.InvalidParameterValue):
        submit(db, record)


def test_wrong_json_types_are_refused(db):
    record = next_revision(GABIA, 2)
    record["estimated_scale"]["approximate"] = "yes"
    with pytest.raises(errors.InvalidParameterValue):
        submit(db, record)


# ---------------------------------------------------------------- approval transaction


def test_approval_publishes_exactly_that_revision(db):
    rev = revision_id(db, GABIA)
    result = approve(db, rev, note="공식 공지 2건 확인")
    assert result["previous_approved_revision_id"] is None

    for actor in (ANON, USER_A):
        assert visible_count(db, actor, "published_incidents") == 1
        assert visible_count(db, actor, "incident_revisions") == 1
    data = published(db, ANON, GABIA)
    assert data["revision"] == 1 and data["review_status"] == "APPROVED"
    assert data["estimated_scale"]["count"] == 3110 and data["estimated_scale"]["unit"] == "PERSONS"
    assert [i["name"] for i in data["leaked_items"]] == ["성명", "아이디", "이메일 주소", "휴대전화번호"]
    assert {s["id"] for s in data["sources"]} == {s["id"] for s in SEED[GABIA]["sources"]}
    assert data["change_logs"][0]["before"] == 2998 and data["change_logs"][0]["after"] == 3110
    for slug in SEED.keys() - {GABIA}:
        assert published(db, ANON, slug) is None

    event = db.execute(
        "select action, actor_kind, actor_id, previous_approved_revision_id, new_approved_revision_id, note"
        " from public.review_events where action = 'APPROVED'"
    ).fetchone()
    assert event == ("APPROVED", "admin", uuid.UUID(ADMIN_ID), None, rev, "공식 공지 2건 확인")
    reviewed = db.execute("select reviewed_by, reviewed_at is not null from public.incident_revisions where id = %s", [rev]).fetchone()
    assert reviewed == (uuid.UUID(ADMIN_ID), True)


@pytest.mark.parametrize("slug", NEWS_ONLY)
def test_news_only_incidents_cannot_be_approved(db, slug):
    with pytest.raises(errors.CheckViolation, match="NO_OFFICIAL_SOURCE"):
        approve(db, revision_id(db, slug))
    assert pointer(db, slug) is None


def test_confirmed_claim_needs_official_evidence(db):
    record = next_revision(KEPCO, 2)
    # The CONFIRMED scope claim now cites only the news article.
    record["claims"][0]["source_ids"] = ["bcf34df1-0091-58fa-aa2a-6ed0a00be36c"]
    rev = submit(db, record)
    with pytest.raises(errors.CheckViolation, match="CONFIRMED_WITHOUT_OFFICIAL_EVIDENCE"):
        approve(db, rev)


def test_stale_review_is_refused(db):
    with pytest.raises(errors.SerializationFailure):
        approve(db, revision_id(db, GABIA), expected=uuid.uuid4())
    assert pointer(db, GABIA) is None


def test_new_revision_waits_for_review_and_keeps_history(db):
    r1 = revision_id(db, GABIA)
    approve(db, r1)

    record = next_revision(GABIA, 2, last_checked_at="2026-12-08T09:00:00+09:00")
    record["estimated_scale"]["count"] = 3200
    record["change_logs"].append({
        "field": "estimated_scale",
        "before": 3110,
        "after": 3200,
        "reason": "테스트용 가상 변경",
        "source_ids": ["07906d4c-46d4-59f3-9497-78d62560c318"],
        "changed_at": "2026-12-08T09:00:00+09:00",
    })
    r2 = submit(db, record)

    # Not public until approved: the old figure stays.
    assert published(db, ANON, GABIA)["estimated_scale"]["count"] == 3110
    with pytest.raises(errors.SerializationFailure):
        approve(db, r2, expected=None)  # reviewer must name the revision they compared against
    approve(db, r2, expected=r1)

    data = published(db, ANON, GABIA)
    assert data["revision"] == 2 and data["estimated_scale"]["count"] == 3200
    assert len(data["change_logs"]) == 2
    statuses = dict(db.execute("select revision, review_status from public.incident_revisions r"
                               " join public.incidents i on i.id = r.incident_id where i.slug = %s", [GABIA]).fetchall())
    assert statuses == {1: "APPROVED", 2: "APPROVED"}
    chain = db.execute("select previous_approved_revision_id, new_approved_revision_id from public.review_events"
                       " where action = 'APPROVED' order by id").fetchall()
    assert chain == [(None, r1), (r1, r2)]
    with pytest.raises(errors.CheckViolation, match="NOT_IN_REVIEW"):
        approve(db, r1, expected=r2)


def test_older_draft_cannot_replace_a_newer_approval(db):
    r2 = submit(db, next_revision(GABIA, 2, last_checked_at="2026-12-08T09:00:00+09:00"))
    r3 = submit(db, next_revision(GABIA, 3, last_checked_at="2026-12-09T09:00:00+09:00"))
    approve(db, r3)
    with pytest.raises(errors.CheckViolation, match="NOT_NEWER_THAN_APPROVED"):
        approve(db, r2, expected=r3)


def test_rejection_needs_a_reason_and_is_final(db):
    rev = revision_id(db, SAMSUNG)
    with pytest.raises(errors.InvalidParameterValue):
        with acting(db, ADMIN):
            db.execute("select public.reject_revision(%s::uuid, %s)", [rev, " "])
    with acting(db, ADMIN):
        db.execute("select public.reject_revision(%s::uuid, %s)", [rev, "공식 공지 없음"])
    assert db.execute("select review_status from public.incident_revisions where id = %s", [rev]).fetchone()[0] == "REJECTED"
    with pytest.raises(errors.CheckViolation, match="NOT_IN_REVIEW"):
        approve(db, rev)


def test_unpublish_hides_the_incident_and_is_logged(db):
    rev = revision_id(db, GABIA)
    approve(db, rev)
    with pytest.raises(errors.InvalidParameterValue):
        with acting(db, ADMIN):
            db.execute("select public.unpublish_incident(%s::uuid, %s::uuid, '')", [SEED[GABIA]["id"], rev])
    with acting(db, ADMIN):
        db.execute("select public.unpublish_incident(%s::uuid, %s::uuid, %s)", [SEED[GABIA]["id"], rev, "정정 요청 검토"])
    assert published(db, ANON, GABIA) is None
    assert visible_count(db, ANON, "sources") == 0
    assert db.execute("select action from public.review_events order by id desc limit 1").fetchone()[0] == "UNPUBLISHED"


# ---------------------------------------------------------------- append-only, even for the owner


def test_content_is_append_only_even_for_the_owner(db):
    gabia_rev = revision_id(db, GABIA)
    approve(db, gabia_rev)
    for statement, args in [
        ("update public.sources set title = 'x'", []),
        ("delete from public.sources", []),
        ("delete from public.incident_revisions", []),
        ("delete from public.incidents", []),
        ("update public.incident_revisions set company_name = 'x' where id = %s", [gabia_rev]),
        ("update public.incident_revisions set review_status = 'NEEDS_REVIEW' where id = %s", [gabia_rev]),
        ("delete from public.review_events", []),
        ("update public.change_logs set reason = 'x'", []),
        ("insert into public.revision_claims (revision_id, claim_type, value, certainty, position)"
         " values (%s, 'LEAKED_ITEM', '주민등록번호', 'CONFIRMED', 99)", [gabia_rev]),
    ]:
        with pytest.raises(errors.InsufficientPrivilege):
            with db.transaction():
                db.execute(statement, args)


def test_pointer_can_only_name_an_approved_revision_of_the_same_incident(db):
    samsung_draft = revision_id(db, SAMSUNG)
    with pytest.raises(errors.InsufficientPrivilege):
        with db.transaction():
            db.execute("update public.incidents set approved_revision_id = %s where slug = %s", [samsung_draft, SAMSUNG])
    kepco_rev = revision_id(db, KEPCO)
    approve(db, kepco_rev)
    # Another incident's approved revision: refused by the trigger (the composite
    # foreign key incidents_approved_revision_fk is a second barrier).
    with pytest.raises(errors.InsufficientPrivilege):
        with db.transaction():
            db.execute("update public.incidents set approved_revision_id = %s where slug = %s", [kepco_rev, GABIA])
    with pytest.raises(errors.InsufficientPrivilege):
        with db.transaction():
            db.execute("insert into public.incidents (id, slug, approved_revision_id) values (gen_random_uuid(), 'x-2', %s)", [kepco_rev])


# ---------------------------------------------------------------- user data: own rows only


def test_watchlist_is_private_and_limited_to_published_incidents(db):
    approve(db, revision_id(db, GABIA))
    gabia_id, samsung_id = SEED[GABIA]["id"], SEED[SAMSUNG]["id"]
    with acting(db, USER_A):
        db.execute("insert into public.watchlists (incident_id) values (%s)", [gabia_id])
    with pytest.raises(errors.InsufficientPrivilege):  # unpublished incident
        with acting(db, USER_A):
            db.execute("insert into public.watchlists (incident_id) values (%s)", [samsung_id])
    with pytest.raises(errors.InsufficientPrivilege):  # someone else's user_id
        with acting(db, USER_A):
            db.execute("insert into public.watchlists (user_id, incident_id) values (%s, %s)", [USER_B_ID, gabia_id])
    with pytest.raises(errors.InsufficientPrivilege):
        with acting(db, ANON):
            db.execute("insert into public.watchlists (user_id, incident_id) values (%s, %s)", [USER_A_ID, gabia_id])
    assert visible_count(db, USER_B, "watchlists") == 0
    with pytest.raises(errors.InsufficientPrivilege):  # anon has no grant at all
        with acting(db, ANON):
            db.execute("select * from public.watchlists")
    with acting(db, USER_B):
        assert db.execute("delete from public.watchlists").rowcount == 0
    assert visible_count(db, USER_A, "watchlists") == 1


def test_checklist_is_private_and_has_no_free_text(db):
    approve(db, revision_id(db, GABIA))
    gabia_id = SEED[GABIA]["id"]
    with acting(db, USER_A):
        db.execute("insert into public.recovery_tasks (incident_id, task_key) values (%s, 'PASSWORD_CHANGED')", [gabia_id])
    with pytest.raises(errors.CheckViolation):
        with acting(db, USER_A):
            db.execute("insert into public.recovery_tasks (incident_id, task_key) values (%s, '계좌번호 123-456')", [gabia_id])
    with pytest.raises(errors.InsufficientPrivilege):
        with acting(db, USER_A):
            db.execute("update public.recovery_tasks set completed_at = now()")
    assert visible_count(db, USER_B, "recovery_tasks") == 0
    with acting(db, USER_B):
        assert db.execute("delete from public.recovery_tasks").rowcount == 0
    assert visible_count(db, USER_A, "recovery_tasks") == 1


def test_consents_are_append_only_history(db):
    with acting(db, USER_A):
        db.execute("insert into public.alert_consents (consent_type, granted, policy_version) values ('INCIDENT_ALERT', true, '2026-12-07')")
        db.execute("insert into public.alert_consents (consent_type, granted, policy_version) values ('INCIDENT_ALERT', false, '2026-12-07')")
    for statement in ["update public.alert_consents set granted = true", "delete from public.alert_consents"]:
        with pytest.raises(errors.InsufficientPrivilege):
            with acting(db, USER_A):
                db.execute(statement)
    with pytest.raises(errors.InsufficientPrivilege):
        with acting(db, USER_A):
            db.execute("insert into public.alert_consents (user_id, consent_type, granted, policy_version)"
                       " values (%s, 'MARKETING', true, '2026-12-07')", [USER_B_ID])
    assert visible_count(db, USER_B, "alert_consents") == 0
    assert visible_count(db, USER_A, "alert_consents") == 2


def test_account_deletion_removes_the_users_rows(db):
    approve(db, revision_id(db, GABIA))
    with acting(db, USER_A):
        db.execute("insert into public.watchlists (incident_id) values (%s)", [SEED[GABIA]["id"]])
        db.execute("insert into public.alert_consents (consent_type, granted, policy_version) values ('INCIDENT_ALERT', true, '2026-12-07')")
    db.execute("delete from auth.users where id = %s", [USER_A_ID])
    for table in ("watchlists", "alert_consents", "recovery_tasks"):
        assert db.execute(f"select count(*) from public.{table}").fetchone()[0] == 0


# ---------------------------------------------------------------- law-firm content gated by a flag


def test_law_firm_sources_and_joint_litigation_stay_hidden_until_enabled(db):
    record = {
        **seed(GABIA),
        "id": "11111111-1111-4111-8111-111111111111",
        "slug": "synthetic-test-incident",
        "company_name": "합성 테스트 기업",
        "change_logs": [],
        "claims": [],
        "leaked_items": [],
        "estimated_scale": {"count": None, "unit": "UNKNOWN", "approximate": False, "as_of": None, "source_ids": []},
        "sources": [
            {"id": "22222222-2222-4222-8222-222222222222", "publisher": "합성 기업", "title": "합성 공지",
             "url": "https://example.com/notice", "kind": "COMPANY_NOTICE", "published_on": "2026-12-01",
             "retrieved_at": "2026-12-07T10:00:00+09:00"},
            {"id": "33333333-3333-4333-8333-333333333333", "publisher": "합성 법무법인", "title": "합성 소송 안내",
             "url": "https://example.org/lawsuit", "kind": "LAW_FIRM", "published_on": "2026-12-02",
             "retrieved_at": "2026-12-07T10:00:00+09:00"},
        ],
        "legal_actions": [
            {"type": "PUBLIC_MEDIATION", "organization": "개인정보분쟁조정위원회", "state": "OPEN", "deadline": None,
             "external_url": "https://www.kopico.go.kr/", "source_ids": ["22222222-2222-4222-8222-222222222222"],
             "checked_at": "2026-12-07T10:00:00+09:00"},
            {"type": "JOINT_LITIGATION", "organization": "합성 법무법인", "state": "OPEN", "deadline": None,
             "external_url": "https://example.org/lawsuit", "source_ids": ["33333333-3333-4333-8333-333333333333"],
             "checked_at": "2026-12-07T10:00:00+09:00"},
        ],
    }
    approve(db, submit(db, record))
    data = published(db, ANON, "synthetic-test-incident")
    assert [s["kind"] for s in data["sources"]] == ["COMPANY_NOTICE"]
    assert [a["type"] for a in data["legal_actions"]] == ["PUBLIC_MEDIATION"]

    db.execute("update app_private.feature_flags set enabled = true where key = 'law_firm_listing'")
    data = published(db, ANON, "synthetic-test-incident")
    assert sorted(s["kind"] for s in data["sources"]) == ["COMPANY_NOTICE", "LAW_FIRM"]
    assert sorted(a["type"] for a in data["legal_actions"]) == ["JOINT_LITIGATION", "PUBLIC_MEDIATION"]


# ---------------------------------------------------------------- role hygiene


def test_collector_role_cannot_bypass_rls_or_be_assumed_by_the_api(db):
    row = db.execute("select rolsuper, rolbypassrls, rolcanlogin from pg_roles where rolname = 'pr_collector'").fetchone()
    assert row == (False, False, False)
    member = db.execute("select pg_has_role('authenticator', 'pr_collector', 'MEMBER')").fetchone()[0]
    assert member is False


@pytest.mark.parametrize(
    "function",
    [
        "public.approve_revision(uuid, uuid, text)",
        "public.reject_revision(uuid, text)",
        "public.unpublish_incident(uuid, uuid, text)",
        "public.admin_review_queue()",
        "public.admin_get_revision(uuid)",
        "ingest.submit_draft(jsonb)",
        "app_private.approval_blockers(uuid)",
    ],
)
def test_anon_has_no_execute_on_privileged_functions(db, function):
    assert db.execute("select has_function_privilege('anon', %s, 'EXECUTE')", [function]).fetchone()[0] is False


def test_admin_review_detail_includes_blockers_and_current_pointer(db):
    gabia_r1 = revision_id(db, GABIA)
    with acting(db, ADMIN):
        detail = db.execute("select public.admin_get_revision(%s::uuid)", [revision_id(db, SAMSUNG)]).fetchone()[0]
        missing = db.execute("select public.admin_get_revision(%s::uuid)", [uuid.uuid4()]).fetchone()[0]
    assert "NO_OFFICIAL_SOURCE" in detail["blockers"]
    assert detail["current_approved_revision_id"] is None and detail["review_status"] == "NEEDS_REVIEW"
    assert len(detail["sources"]) == 3  # drafts show every source to the reviewer
    assert missing is None

    approve(db, gabia_r1)
    r2 = submit(db, next_revision(GABIA, 2, last_checked_at="2026-12-08T09:00:00+09:00"))
    with acting(db, ADMIN):
        detail = db.execute("select public.admin_get_revision(%s::uuid)", [r2]).fetchone()[0]
    assert detail["current_approved_revision_id"] == str(gabia_r1)
    assert detail["blockers"] == []
