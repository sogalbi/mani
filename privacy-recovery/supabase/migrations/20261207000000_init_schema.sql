-- 내정보지킴 v0.1 — initial schema, row level security and approval transaction.
--
-- Targets Supabase Postgres (15+). Uses Supabase's auth schema (auth.users,
-- auth.uid(), auth.jwt()) and its API roles anon / authenticated / service_role.
--
-- Access model (see DECISIONS.md D08–D14):
--   * anon / authenticated  read only the revision an incident's approved pointer
--                           names, through RLS. No direct writes to content tables.
--   * authenticated users   read and write only their own watchlist, checklist and
--                           consent rows.
--   * pr_collector          (DB role for the collector / AI pipeline, no BYPASSRLS)
--                           may only EXECUTE ingest.submit_draft(), which always
--                           stores a NEEDS_REVIEW revision and never moves the
--                           approved pointer.
--   * admins                listed in app_private.staff_roles (never user metadata)
--                           with an MFA (aal2) session approve through
--                           public.approve_revision(), which re-checks evidence
--                           rules inside one transaction and writes review_events.
--   * content tables are append-only: triggers refuse UPDATE/DELETE whoever runs
--     them; incident_revisions only allow the review-status transition.

-- ---------------------------------------------------------------------------
-- Schemas and roles
-- ---------------------------------------------------------------------------

create schema if not exists app_private;
create schema if not exists ingest;
revoke all on schema app_private from public;
revoke all on schema ingest from public;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'pr_collector') then
    -- NOLOGIN: operators create a separate LOGIN role and grant pr_collector to it
    -- (README.md). Never grant this role to authenticator, and never give the
    -- collector the service_role key.
    create role pr_collector nologin nosuperuser nobypassrls nocreatedb nocreaterole;
  end if;
end
$$;

grant usage on schema ingest to pr_collector;
-- Policy helper functions live in app_private; callers need USAGE to evaluate
-- policies. app_private is not exposed through the Data API.
grant usage on schema app_private to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tables: incident content (append-only)
-- ---------------------------------------------------------------------------

create table public.incidents (
  id uuid primary key,
  slug text not null unique
    check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) <= 120),
  parent_incident_id uuid references public.incidents (id),
  -- Public pointer. Only public.approve_revision() / unpublish_incident() move it.
  approved_revision_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (parent_incident_id is distinct from id)
);

create table public.incident_revisions (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.incidents (id),
  revision integer not null check (revision >= 1),
  base_revision_id uuid,
  company_name text not null check (length(btrim(company_name)) between 1 and 200),
  category text not null
    check (category in ('금융', '통신', '쇼핑', 'OTT', '공공', '생활', 'IT/플랫폼', '기타')),
  incident_status text not null
    check (incident_status in ('UNKNOWN', 'INVESTIGATING', 'CONFIRMED', 'CLOSED_NO_LEAK')),
  investigation_status text not null
    check (investigation_status in ('UNKNOWN', 'ONGOING', 'CLOSED')),
  remedy_status text not null
    check (remedy_status in ('UNKNOWN', 'ANNOUNCED', 'ONGOING', 'CLOSED')),
  review_status text not null default 'NEEDS_REVIEW'
    check (review_status in ('DRAFT', 'NEEDS_REVIEW', 'APPROVED', 'REJECTED')),
  occurred_from date,
  occurred_to date,
  detected_on date,
  first_reported_on date,
  last_checked_at timestamptz not null,
  scale_count bigint check (scale_count >= 0),
  scale_unit text not null check (scale_unit in ('PERSONS', 'RECORDS', 'ACCOUNTS', 'UNKNOWN')),
  scale_approximate boolean not null,
  scale_as_of date,
  official_check_url text
    check (official_check_url is null or (official_check_url ~ '^https://[^\s/@:?#\[\]]+(:[0-9]+)?([/?#][^\s]*)?$' and length(official_check_url) <= 2048)),
  submitted_via text not null check (submitted_via in ('collector', 'admin')),
  submitted_by uuid,
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_note text check (length(review_note) <= 2000),
  created_at timestamptz not null default now(),
  unique (incident_id, revision),
  unique (id, incident_id),
  foreign key (base_revision_id, incident_id) references public.incident_revisions (id, incident_id),
  check (occurred_from is null or occurred_to is null or occurred_from <= occurred_to),
  check ((review_status in ('APPROVED', 'REJECTED')) = (reviewed_by is not null and reviewed_at is not null))
);

-- The pointer may only name a revision of the same incident.
alter table public.incidents
  add constraint incidents_approved_revision_fk
  foreign key (approved_revision_id, id) references public.incident_revisions (id, incident_id);

create table public.sources (
  id uuid primary key,
  incident_id uuid not null references public.incidents (id),
  publisher text not null check (length(btrim(publisher)) between 1 and 200),
  title text not null check (length(btrim(title)) between 1 and 500),
  url text not null
    check (url ~ '^https://[^\s/@:?#\[\]]+(:[0-9]+)?([/?#][^\s]*)?$' and length(url) <= 2048),
  kind text not null check (kind in ('GOV_NOTICE', 'COMPANY_NOTICE', 'NEWS_ARTICLE', 'LAW_FIRM')),
  published_on date,
  retrieved_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (id, incident_id),
  unique (incident_id, url)
);

-- Which sources a revision cites. The composite keys guarantee the source
-- belongs to the same incident as the revision.
create table public.revision_sources (
  revision_id uuid not null,
  incident_id uuid not null,
  source_id uuid not null,
  primary key (revision_id, source_id),
  foreign key (revision_id, incident_id) references public.incident_revisions (id, incident_id),
  foreign key (source_id, incident_id) references public.sources (id, incident_id)
);

-- Claims and leaked items of a revision ("claims" and "leaked_items" in the JSON contract).
create table public.revision_claims (
  id uuid primary key default gen_random_uuid(),
  revision_id uuid not null references public.incident_revisions (id),
  claim_type text not null check (claim_type in ('CLAIM', 'LEAKED_ITEM')),
  field text check (field is null or length(btrim(field)) between 1 and 100),
  value text not null check (length(btrim(value)) between 1 and 1000),
  certainty text not null check (certainty in ('REPORTED', 'CONFIRMED', 'DISPUTED')),
  position integer not null check (position >= 0),
  unique (revision_id, id),
  unique (revision_id, claim_type, position),
  check ((claim_type = 'CLAIM') = (field is not null))
);

create table public.legal_actions (
  id uuid primary key default gen_random_uuid(),
  revision_id uuid not null references public.incident_revisions (id),
  action_type text not null
    check (action_type in ('PUBLIC_MEDIATION', 'COMPANY_SUPPORT', 'JOINT_LITIGATION', 'LEGAL_INFORMATION')),
  organization text not null check (length(btrim(organization)) between 1 and 200),
  state text not null
    check (state in ('UNKNOWN', 'ANNOUNCED', 'OPEN', 'CLOSED', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED')),
  deadline date,
  external_url text not null
    check (external_url ~ '^https://[^\s/@:?#\[\]]+(:[0-9]+)?([/?#][^\s]*)?$' and length(external_url) <= 2048),
  checked_at timestamptz not null,
  position integer not null check (position >= 0),
  unique (revision_id, id),
  unique (revision_id, position)
);

create table public.change_logs (
  id uuid primary key default gen_random_uuid(),
  revision_id uuid not null references public.incident_revisions (id),
  field text not null check (length(btrim(field)) between 1 and 100),
  before_value jsonb not null,
  after_value jsonb not null,
  reason text not null check (length(btrim(reason)) between 1 and 1000),
  changed_at timestamptz not null,
  position integer not null check (position >= 0),
  unique (revision_id, id),
  unique (revision_id, position)
);

-- Evidence links: every subject points at a source the same revision cites.
create table public.claim_evidence (
  id bigint generated always as identity primary key,
  revision_id uuid not null,
  source_id uuid not null,
  subject text not null check (subject in ('CLAIM', 'SCALE', 'LEGAL_ACTION', 'CHANGE_LOG')),
  claim_id uuid,
  legal_action_id uuid,
  change_log_id uuid,
  foreign key (revision_id, source_id) references public.revision_sources (revision_id, source_id),
  foreign key (revision_id, claim_id) references public.revision_claims (revision_id, id),
  foreign key (revision_id, legal_action_id) references public.legal_actions (revision_id, id),
  foreign key (revision_id, change_log_id) references public.change_logs (revision_id, id),
  check (
    (subject = 'CLAIM' and claim_id is not null and legal_action_id is null and change_log_id is null)
    or (subject = 'LEGAL_ACTION' and legal_action_id is not null and claim_id is null and change_log_id is null)
    or (subject = 'CHANGE_LOG' and change_log_id is not null and claim_id is null and legal_action_id is null)
    or (subject = 'SCALE' and num_nonnulls(claim_id, legal_action_id, change_log_id) = 0)
  ),
  unique nulls not distinct (revision_id, subject, claim_id, legal_action_id, change_log_id, source_id)
);

-- Append-only audit log of every review decision.
create table public.review_events (
  id bigint generated always as identity primary key,
  incident_id uuid not null references public.incidents (id),
  revision_id uuid references public.incident_revisions (id),
  action text not null check (action in ('SUBMITTED', 'APPROVED', 'REJECTED', 'UNPUBLISHED')),
  actor_kind text not null check (actor_kind in ('admin', 'collector')),
  actor_id uuid,
  from_status text,
  to_status text,
  previous_approved_revision_id uuid,
  new_approved_revision_id uuid,
  note text check (length(note) <= 2000),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Tables: user data (minimum: watch list, checklist, consent history)
-- ---------------------------------------------------------------------------

create table public.watchlists (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  incident_id uuid not null references public.incidents (id),
  created_at timestamptz not null default now(),
  primary key (user_id, incident_id)
);

-- Checklist progress. Fixed task keys only: no free-text damage descriptions.
create table public.recovery_tasks (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  incident_id uuid not null references public.incidents (id),
  task_key text not null check (task_key in (
    'OFFICIAL_NOTICE_CHECKED',
    'PASSWORD_CHANGED',
    'MFA_ENABLED',
    'SMISHING_ALERT_READ',
    'REMEDY_CHANNEL_CHECKED'
  )),
  completed_at timestamptz not null default now(),
  primary key (user_id, incident_id, task_key)
);

-- Consent history: one row per grant or withdrawal. Current state = latest row.
-- Incident alerts and marketing are separate consents.
create table public.alert_consents (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  consent_type text not null check (consent_type in ('INCIDENT_ALERT', 'MARKETING')),
  granted boolean not null,
  policy_version text not null check (policy_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Private tables: staff roles and feature flags (not exposed, no API grants)
-- ---------------------------------------------------------------------------

-- Admin rights come only from this table, written by the database owner.
-- Never from user_metadata / app_metadata or any value a user can edit.
create table app_private.staff_roles (
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('admin')),
  granted_at timestamptz not null default now(),
  note text,
  primary key (user_id, role)
);

create table app_private.feature_flags (
  key text primary key,
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Law-firm listings stay hidden until legal review (LEGAL_COMPLIANCE.md, D05).
insert into app_private.feature_flags (key, enabled) values ('law_firm_listing', false);

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

create index incidents_approved_revision_idx on public.incidents (approved_revision_id);
create index incident_revisions_incident_idx on public.incident_revisions (incident_id);
create index incident_revisions_review_queue_idx on public.incident_revisions (created_at)
  where review_status = 'NEEDS_REVIEW';
create index sources_incident_idx on public.sources (incident_id);
create index revision_sources_source_idx on public.revision_sources (source_id);
create index claim_evidence_claim_idx on public.claim_evidence (claim_id) where claim_id is not null;
create index claim_evidence_legal_action_idx on public.claim_evidence (legal_action_id) where legal_action_id is not null;
create index claim_evidence_change_log_idx on public.claim_evidence (change_log_id) where change_log_id is not null;
create index claim_evidence_source_idx on public.claim_evidence (source_id);
create index review_events_incident_idx on public.review_events (incident_id, created_at);
create index watchlists_incident_idx on public.watchlists (incident_id);
create index recovery_tasks_incident_idx on public.recovery_tasks (incident_id);
create index alert_consents_user_idx on public.alert_consents (user_id, consent_type, created_at desc);

-- ---------------------------------------------------------------------------
-- Integrity triggers
-- ---------------------------------------------------------------------------

create function app_private.forbid_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only: % is not allowed', tg_table_name, lower(tg_op)
    using errcode = '42501';
end;
$$;

create trigger sources_append_only before update or delete on public.sources
  for each row execute function app_private.forbid_change();
create trigger revision_sources_append_only before update or delete on public.revision_sources
  for each row execute function app_private.forbid_change();
create trigger revision_claims_append_only before update or delete on public.revision_claims
  for each row execute function app_private.forbid_change();
create trigger legal_actions_append_only before update or delete on public.legal_actions
  for each row execute function app_private.forbid_change();
create trigger change_logs_append_only before update or delete on public.change_logs
  for each row execute function app_private.forbid_change();
create trigger claim_evidence_append_only before update or delete on public.claim_evidence
  for each row execute function app_private.forbid_change();
create trigger review_events_append_only before update or delete on public.review_events
  for each row execute function app_private.forbid_change();
create trigger incident_revisions_no_delete before delete on public.incident_revisions
  for each row execute function app_private.forbid_change();
create trigger incidents_no_delete before delete on public.incidents
  for each row execute function app_private.forbid_change();

-- New revisions always start unreviewed.
create function app_private.guard_revision_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.review_status not in ('DRAFT', 'NEEDS_REVIEW')
     or new.reviewed_by is not null or new.reviewed_at is not null then
    raise exception 'a new revision must start as DRAFT or NEEDS_REVIEW' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger incident_revisions_insert_guard before insert on public.incident_revisions
  for each row execute function app_private.guard_revision_insert();

-- Content of a revision never changes; only the review decision is recorded once.
create function app_private.guard_revision_update()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  review_cols constant text[] := array['review_status', 'reviewed_by', 'reviewed_at', 'review_note'];
begin
  if (to_jsonb(new) - review_cols) is distinct from (to_jsonb(old) - review_cols) then
    raise exception 'revision content is immutable; submit a new revision instead' using errcode = '42501';
  end if;
  if new.review_status is distinct from old.review_status then
    if not ((old.review_status = 'DRAFT' and new.review_status = 'NEEDS_REVIEW')
         or (old.review_status = 'NEEDS_REVIEW' and new.review_status in ('APPROVED', 'REJECTED'))) then
      raise exception 'review status cannot change from % to %', old.review_status, new.review_status
        using errcode = '42501';
    end if;
  elsif old.review_status in ('APPROVED', 'REJECTED') then
    raise exception 'a % revision is final', old.review_status using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger incident_revisions_update_guard before update on public.incident_revisions
  for each row execute function app_private.guard_revision_update();

-- Child rows may only be added while their revision is still unreviewed,
-- so an approved revision can never gain claims or evidence afterwards.
create function app_private.guard_child_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.incident_revisions r
    where r.id = new.revision_id and r.review_status in ('DRAFT', 'NEEDS_REVIEW')
  ) then
    raise exception 'cannot add % to a reviewed or missing revision', tg_table_name using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger revision_sources_child_guard before insert on public.revision_sources
  for each row execute function app_private.guard_child_insert();
create trigger revision_claims_child_guard before insert on public.revision_claims
  for each row execute function app_private.guard_child_insert();
create trigger legal_actions_child_guard before insert on public.legal_actions
  for each row execute function app_private.guard_child_insert();
create trigger change_logs_child_guard before insert on public.change_logs
  for each row execute function app_private.guard_child_insert();
create trigger claim_evidence_child_guard before insert on public.claim_evidence
  for each row execute function app_private.guard_child_insert();

create function app_private.guard_incident_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.approved_revision_id is not null then
      raise exception 'a new incident cannot start published' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id or new.slug is distinct from old.slug
     or new.created_at is distinct from old.created_at then
    raise exception 'incident id, slug and created_at are immutable' using errcode = '42501';
  end if;
  if new.approved_revision_id is not null
     and new.approved_revision_id is distinct from old.approved_revision_id
     and not exists (
       select 1 from public.incident_revisions r
       where r.id = new.approved_revision_id
         and r.incident_id = new.id
         and r.review_status = 'APPROVED'
     ) then
    raise exception 'the public pointer may only name an APPROVED revision of this incident'
      using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger incidents_write_guard before insert or update on public.incidents
  for each row execute function app_private.guard_incident_write();

-- ---------------------------------------------------------------------------
-- Access helpers used by policies (SECURITY DEFINER so they can read the
-- pointer without recursive RLS; they return booleans only)
-- ---------------------------------------------------------------------------

create function app_private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select auth.uid()) is not null
    and exists (
      select 1 from app_private.staff_roles s
      where s.user_id = (select auth.uid()) and s.role = 'admin'
    )
    and coalesce((select auth.jwt()) ->> 'aal', '') = 'aal2',
    false
  );
$$;

create function app_private.flag_enabled(p_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select f.enabled from app_private.feature_flags f where f.key = p_key), false);
$$;

create function app_private.is_published_revision(p_revision_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.incidents i where i.approved_revision_id = p_revision_id);
$$;

create function app_private.is_published_incident(p_incident_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.incidents i
    where i.id = p_incident_id and i.approved_revision_id is not null
  );
$$;

-- A source is public when the currently published revision cites it.
-- Law-firm sources stay hidden until the law_firm_listing flag is on.
create function app_private.is_public_source(p_source_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.revision_sources rs
    join public.incidents i on i.approved_revision_id = rs.revision_id
    join public.sources s on s.id = rs.source_id
    where rs.source_id = p_source_id
      and (s.kind <> 'LAW_FIRM' or app_private.flag_enabled('law_firm_listing'))
  );
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.incidents enable row level security;
alter table public.incident_revisions enable row level security;
alter table public.sources enable row level security;
alter table public.revision_sources enable row level security;
alter table public.revision_claims enable row level security;
alter table public.legal_actions enable row level security;
alter table public.change_logs enable row level security;
alter table public.claim_evidence enable row level security;
alter table public.review_events enable row level security;
alter table public.watchlists enable row level security;
alter table public.recovery_tasks enable row level security;
alter table public.alert_consents enable row level security;
alter table app_private.staff_roles enable row level security;
alter table app_private.feature_flags enable row level security;

create policy incidents_read on public.incidents
  for select to anon, authenticated
  using (approved_revision_id is not null or (select app_private.is_admin()));

create policy incident_revisions_read on public.incident_revisions
  for select to anon, authenticated
  using (app_private.is_published_revision(id) or (select app_private.is_admin()));

create policy sources_read on public.sources
  for select to anon, authenticated
  using (app_private.is_public_source(id) or (select app_private.is_admin()));

create policy revision_sources_read on public.revision_sources
  for select to anon, authenticated
  using (
    (app_private.is_published_revision(revision_id) and app_private.is_public_source(source_id))
    or (select app_private.is_admin())
  );

create policy revision_claims_read on public.revision_claims
  for select to anon, authenticated
  using (app_private.is_published_revision(revision_id) or (select app_private.is_admin()));

create policy legal_actions_read on public.legal_actions
  for select to anon, authenticated
  using (
    (app_private.is_published_revision(revision_id)
      and (action_type <> 'JOINT_LITIGATION' or app_private.flag_enabled('law_firm_listing')))
    or (select app_private.is_admin())
  );

create policy change_logs_read on public.change_logs
  for select to anon, authenticated
  using (app_private.is_published_revision(revision_id) or (select app_private.is_admin()));

create policy claim_evidence_read on public.claim_evidence
  for select to anon, authenticated
  using (
    (app_private.is_published_revision(revision_id) and app_private.is_public_source(source_id))
    or (select app_private.is_admin())
  );

create policy review_events_admin_read on public.review_events
  for select to authenticated
  using ((select app_private.is_admin()));

-- Own rows only. Watch and checklist entries only for published incidents.
create policy watchlists_select_own on public.watchlists
  for select to authenticated using (user_id = (select auth.uid()));
create policy watchlists_insert_own on public.watchlists
  for insert to authenticated
  with check (user_id = (select auth.uid()) and app_private.is_published_incident(incident_id));
create policy watchlists_delete_own on public.watchlists
  for delete to authenticated using (user_id = (select auth.uid()));

create policy recovery_tasks_select_own on public.recovery_tasks
  for select to authenticated using (user_id = (select auth.uid()));
create policy recovery_tasks_insert_own on public.recovery_tasks
  for insert to authenticated
  with check (user_id = (select auth.uid()) and app_private.is_published_incident(incident_id));
create policy recovery_tasks_delete_own on public.recovery_tasks
  for delete to authenticated using (user_id = (select auth.uid()));

create policy alert_consents_select_own on public.alert_consents
  for select to authenticated using (user_id = (select auth.uid()));
create policy alert_consents_insert_own on public.alert_consents
  for insert to authenticated with check (user_id = (select auth.uid()));

-- staff_roles and feature_flags: RLS on and no policies. Only the owner (and
-- definer functions) can read them.

-- ---------------------------------------------------------------------------
-- Public read helpers
-- ---------------------------------------------------------------------------

-- Assembles one revision as JSON. SECURITY INVOKER: when anon calls it through
-- get_published_incident, RLS still filters every row it reads.
create function app_private.build_revision_json(p_revision_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'incident_id', i.id,
    'slug', i.slug,
    'parent_incident_id', i.parent_incident_id,
    'revision_id', r.id,
    'revision', r.revision,
    'company_name', r.company_name,
    'category', r.category,
    'incident_status', r.incident_status,
    'investigation_status', r.investigation_status,
    'remedy_status', r.remedy_status,
    'review_status', r.review_status,
    'occurred_from', r.occurred_from,
    'occurred_to', r.occurred_to,
    'detected_on', r.detected_on,
    'first_reported_on', r.first_reported_on,
    'last_checked_at', r.last_checked_at,
    'reviewed_at', r.reviewed_at,
    'official_check_url', r.official_check_url,
    'estimated_scale', jsonb_build_object(
      'count', r.scale_count,
      'unit', r.scale_unit,
      'approximate', r.scale_approximate,
      'as_of', r.scale_as_of,
      'source_ids', coalesce((
        select jsonb_agg(e.source_id order by e.source_id)
        from public.claim_evidence e
        where e.revision_id = r.id and e.subject = 'SCALE'
      ), '[]'::jsonb)
    ),
    'claims', coalesce((
      select jsonb_agg(jsonb_build_object(
        'field', c.field,
        'value', c.value,
        'certainty', c.certainty,
        'source_ids', coalesce((
          select jsonb_agg(e.source_id order by e.source_id)
          from public.claim_evidence e where e.claim_id = c.id
        ), '[]'::jsonb)
      ) order by c.position)
      from public.revision_claims c
      where c.revision_id = r.id and c.claim_type = 'CLAIM'
    ), '[]'::jsonb),
    'leaked_items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', c.value,
        'certainty', c.certainty,
        'source_ids', coalesce((
          select jsonb_agg(e.source_id order by e.source_id)
          from public.claim_evidence e where e.claim_id = c.id
        ), '[]'::jsonb)
      ) order by c.position)
      from public.revision_claims c
      where c.revision_id = r.id and c.claim_type = 'LEAKED_ITEM'
    ), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id,
        'publisher', s.publisher,
        'title', s.title,
        'url', s.url,
        'kind', s.kind,
        'published_on', s.published_on,
        'retrieved_at', s.retrieved_at
      ) order by s.published_on nulls last, s.id)
      from public.revision_sources rs
      join public.sources s on s.id = rs.source_id
      where rs.revision_id = r.id
    ), '[]'::jsonb),
    'legal_actions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'type', l.action_type,
        'organization', l.organization,
        'state', l.state,
        'deadline', l.deadline,
        'external_url', l.external_url,
        'checked_at', l.checked_at,
        'source_ids', coalesce((
          select jsonb_agg(e.source_id order by e.source_id)
          from public.claim_evidence e where e.legal_action_id = l.id
        ), '[]'::jsonb)
      ) order by l.position)
      from public.legal_actions l
      where l.revision_id = r.id
    ), '[]'::jsonb),
    'change_logs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'field', g.field,
        'before', g.before_value,
        'after', g.after_value,
        'reason', g.reason,
        'changed_at', g.changed_at,
        'source_ids', coalesce((
          select jsonb_agg(e.source_id order by e.source_id)
          from public.claim_evidence e where e.change_log_id = g.id
        ), '[]'::jsonb)
      ) order by g.position)
      from public.change_logs g
      where g.revision_id = r.id
    ), '[]'::jsonb)
  )
  from public.incident_revisions r
  join public.incidents i on i.id = r.incident_id
  where r.id = p_revision_id;
$$;

-- The published revision of one incident, or NULL. Follows the approved
-- pointer only, so even an admin session never gets a draft from it.
create function public.get_published_incident(p_slug text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select app_private.build_revision_json(i.approved_revision_id)
  from public.incidents i
  where i.slug = p_slug and i.approved_revision_id is not null;
$$;

create view public.published_incidents
with (security_invoker = true, security_barrier = true)
as
select
  i.id as incident_id,
  i.slug,
  r.id as revision_id,
  r.revision,
  r.company_name,
  r.category,
  r.incident_status,
  r.investigation_status,
  r.remedy_status,
  r.first_reported_on,
  r.last_checked_at,
  r.scale_count,
  r.scale_unit,
  r.scale_approximate,
  r.scale_as_of,
  r.reviewed_at,
  i.updated_at
from public.incidents i
join public.incident_revisions r on r.id = i.approved_revision_id;

-- ---------------------------------------------------------------------------
-- Payload helpers for ingest (strict JSON type checks; the Python side also
-- validates against schemas/incident.json before calling)
-- ---------------------------------------------------------------------------

create function app_private.assert_keys(p_obj jsonb, p_keys text[], p_context text)
returns void
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_extra text;
  v_missing text;
begin
  if p_obj is null or jsonb_typeof(p_obj) <> 'object' then
    raise exception '%: expected a JSON object', p_context using errcode = '22023';
  end if;
  select string_agg(k, ', ' order by k) into v_extra
  from jsonb_object_keys(p_obj) k where k <> all (p_keys);
  if v_extra is not null then
    raise exception '%: unknown keys: %', p_context, v_extra using errcode = '22023';
  end if;
  select string_agg(k, ', ' order by k) into v_missing
  from unnest(p_keys) k where not (p_obj ? k);
  if v_missing is not null then
    raise exception '%: missing keys: %', p_context, v_missing using errcode = '22023';
  end if;
end;
$$;

create function app_private.j_text(p_obj jsonb, p_key text, p_nullable boolean default false)
returns text
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_obj -> p_key) = 'null' and p_nullable then
    return null;
  end if;
  if jsonb_typeof(p_obj -> p_key) is distinct from 'string' then
    raise exception '% must be a string%', p_key, case when p_nullable then ' or null' else '' end
      using errcode = '22023';
  end if;
  return p_obj ->> p_key;
end;
$$;

create function app_private.j_date(p_obj jsonb, p_key text, p_nullable boolean default true)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := app_private.j_text(p_obj, p_key, p_nullable);
begin
  if v is null then
    return null;
  end if;
  if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    raise exception '% must be a YYYY-MM-DD date', p_key using errcode = '22007';
  end if;
  return v::date;
end;
$$;

create function app_private.j_timestamptz(p_obj jsonb, p_key text)
returns timestamptz
language plpgsql
stable
set search_path = ''
as $$
declare
  v text := app_private.j_text(p_obj, p_key);
begin
  if v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?(Z|[+-][0-9]{2}:[0-9]{2})$' then
    raise exception '% must be an ISO 8601 date-time with a time zone', p_key using errcode = '22007';
  end if;
  return v::timestamptz;
end;
$$;

create function app_private.j_bool(p_obj jsonb, p_key text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_obj -> p_key) is distinct from 'boolean' then
    raise exception '% must be a boolean', p_key using errcode = '22023';
  end if;
  return (p_obj -> p_key)::boolean;
end;
$$;

create function app_private.j_int(p_obj jsonb, p_key text, p_nullable boolean default false)
returns bigint
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_obj -> p_key) = 'null' and p_nullable then
    return null;
  end if;
  if jsonb_typeof(p_obj -> p_key) is distinct from 'number'
     or (p_obj ->> p_key) !~ '^-?[0-9]+$' then
    raise exception '% must be an integer', p_key using errcode = '22023';
  end if;
  return (p_obj ->> p_key)::bigint;
end;
$$;

create function app_private.j_array(p_obj jsonb, p_key text, p_min integer, p_max integer)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_obj -> p_key) is distinct from 'array' then
    raise exception '% must be an array', p_key using errcode = '22023';
  end if;
  if jsonb_array_length(p_obj -> p_key) < p_min or jsonb_array_length(p_obj -> p_key) > p_max then
    raise exception '% must have between % and % items', p_key, p_min, p_max using errcode = '22023';
  end if;
  return p_obj -> p_key;
end;
$$;

-- source_ids list: strings, UUIDs, no duplicates.
create function app_private.j_source_ids(p_obj jsonb, p_min integer)
returns uuid[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  perform app_private.j_array(p_obj, 'source_ids', p_min, 50);
  if exists (select 1 from jsonb_array_elements(p_obj -> 'source_ids') x where jsonb_typeof(x) <> 'string') then
    raise exception 'source_ids must contain strings' using errcode = '22023';
  end if;
  select array_agg(x::uuid) into v_ids from jsonb_array_elements_text(p_obj -> 'source_ids') x;
  if cardinality(v_ids) <> (select count(distinct u) from unnest(v_ids) u) then
    raise exception 'source_ids must not repeat' using errcode = '22023';
  end if;
  return coalesce(v_ids, '{}');
end;
$$;

-- ---------------------------------------------------------------------------
-- Collector entry point: the only thing pr_collector may execute
-- ---------------------------------------------------------------------------

create function ingest.submit_draft(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_keys constant text[] := array[
    'id', 'parent_incident_id', 'company_name', 'slug', 'category', 'incident_status',
    'investigation_status', 'remedy_status', 'review_status', 'revision', 'occurred_from',
    'occurred_to', 'detected_on', 'first_reported_on', 'last_checked_at', 'estimated_scale',
    'leaked_items', 'claims', 'sources', 'change_logs', 'legal_actions', 'official_check_url',
    'is_published'];
  v_hash text;
  v_incident_id uuid;
  v_slug text;
  v_revision integer;
  v_incident public.incidents%rowtype;
  v_existing public.incident_revisions%rowtype;
  v_existing_source public.sources%rowtype;
  v_revision_id uuid;
  v_scale jsonb;
  v_item jsonb;
  v_source_id uuid;
  v_child_id uuid;
  v_pos integer;
begin
  perform app_private.assert_keys(p_payload, v_keys, 'incident');

  if (p_payload -> 'is_published') is distinct from 'false'::jsonb then
    raise exception 'a submitted draft must have is_published = false' using errcode = '42501';
  end if;
  if app_private.j_text(p_payload, 'review_status') not in ('DRAFT', 'NEEDS_REVIEW') then
    raise exception 'the collector may only submit DRAFT or NEEDS_REVIEW revisions' using errcode = '42501';
  end if;

  v_hash := encode(sha256(convert_to(p_payload::text, 'UTF8')), 'hex');
  v_incident_id := app_private.j_text(p_payload, 'id')::uuid;
  v_slug := app_private.j_text(p_payload, 'slug');
  v_revision := app_private.j_int(p_payload, 'revision');

  insert into public.incidents (id, slug, parent_incident_id)
  values (v_incident_id, v_slug, app_private.j_text(p_payload, 'parent_incident_id', true)::uuid)
  on conflict (id) do nothing;

  select * into strict v_incident from public.incidents where id = v_incident_id for update;
  if v_incident.slug <> v_slug then
    raise exception 'slug % does not match the stored slug % of incident %', v_slug, v_incident.slug, v_incident_id
      using errcode = '23505';
  end if;

  -- Idempotency: the same revision with the same content is a no-op.
  select * into v_existing from public.incident_revisions
  where incident_id = v_incident_id and revision = v_revision;
  if found then
    if v_existing.payload_sha256 = v_hash then
      return v_existing.id;
    end if;
    raise exception 'revision % of incident % already exists with different content; submit a new revision number',
      v_revision, v_incident_id using errcode = '23505';
  end if;

  v_scale := p_payload -> 'estimated_scale';
  perform app_private.assert_keys(v_scale, array['count', 'unit', 'approximate', 'as_of', 'source_ids'], 'estimated_scale');

  insert into public.incident_revisions (
    incident_id, revision, base_revision_id, company_name, category,
    incident_status, investigation_status, remedy_status, review_status,
    occurred_from, occurred_to, detected_on, first_reported_on, last_checked_at,
    scale_count, scale_unit, scale_approximate, scale_as_of,
    official_check_url, submitted_via, payload_sha256
  ) values (
    v_incident_id, v_revision, v_incident.approved_revision_id,
    app_private.j_text(p_payload, 'company_name'),
    app_private.j_text(p_payload, 'category'),
    app_private.j_text(p_payload, 'incident_status'),
    app_private.j_text(p_payload, 'investigation_status'),
    app_private.j_text(p_payload, 'remedy_status'),
    'NEEDS_REVIEW',
    app_private.j_date(p_payload, 'occurred_from'),
    app_private.j_date(p_payload, 'occurred_to'),
    app_private.j_date(p_payload, 'detected_on'),
    app_private.j_date(p_payload, 'first_reported_on'),
    app_private.j_timestamptz(p_payload, 'last_checked_at'),
    app_private.j_int(v_scale, 'count', true),
    app_private.j_text(v_scale, 'unit'),
    app_private.j_bool(v_scale, 'approximate'),
    app_private.j_date(v_scale, 'as_of'),
    app_private.j_text(p_payload, 'official_check_url', true),
    'collector',
    v_hash
  ) returning id into v_revision_id;

  -- Sources: stable IDs, immutable once stored, never removed.
  for v_item in select value from jsonb_array_elements(app_private.j_array(p_payload, 'sources', 1, 100)) loop
    perform app_private.assert_keys(v_item, array['id', 'publisher', 'title', 'url', 'kind', 'published_on', 'retrieved_at'], 'sources[]');
    v_source_id := app_private.j_text(v_item, 'id')::uuid;
    select * into v_existing_source from public.sources where id = v_source_id;
    if found then
      if v_existing_source.incident_id <> v_incident_id
         or v_existing_source.url <> app_private.j_text(v_item, 'url')
         or v_existing_source.kind <> app_private.j_text(v_item, 'kind')
         or v_existing_source.publisher <> app_private.j_text(v_item, 'publisher')
         or v_existing_source.title <> app_private.j_text(v_item, 'title')
         or v_existing_source.published_on is distinct from app_private.j_date(v_item, 'published_on') then
        raise exception 'source % conflicts with the stored source; sources are immutable, use a new id', v_source_id
          using errcode = '23505';
      end if;
    else
      insert into public.sources (id, incident_id, publisher, title, url, kind, published_on, retrieved_at)
      values (
        v_source_id, v_incident_id,
        app_private.j_text(v_item, 'publisher'),
        app_private.j_text(v_item, 'title'),
        app_private.j_text(v_item, 'url'),
        app_private.j_text(v_item, 'kind'),
        app_private.j_date(v_item, 'published_on'),
        app_private.j_timestamptz(v_item, 'retrieved_at')
      );
    end if;
    insert into public.revision_sources (revision_id, incident_id, source_id)
    values (v_revision_id, v_incident_id, v_source_id);
  end loop;

  -- Scale evidence.
  insert into public.claim_evidence (revision_id, source_id, subject)
  select v_revision_id, s, 'SCALE' from unnest(app_private.j_source_ids(v_scale, 0)) s;

  v_pos := 0;
  for v_item in select value from jsonb_array_elements(app_private.j_array(p_payload, 'claims', 0, 200)) loop
    perform app_private.assert_keys(v_item, array['field', 'value', 'certainty', 'source_ids'], 'claims[]');
    insert into public.revision_claims (revision_id, claim_type, field, value, certainty, position)
    values (v_revision_id, 'CLAIM', app_private.j_text(v_item, 'field'), app_private.j_text(v_item, 'value'),
            app_private.j_text(v_item, 'certainty'), v_pos)
    returning id into v_child_id;
    insert into public.claim_evidence (revision_id, source_id, subject, claim_id)
    select v_revision_id, s, 'CLAIM', v_child_id from unnest(app_private.j_source_ids(v_item, 1)) s;
    v_pos := v_pos + 1;
  end loop;

  v_pos := 0;
  for v_item in select value from jsonb_array_elements(app_private.j_array(p_payload, 'leaked_items', 0, 200)) loop
    perform app_private.assert_keys(v_item, array['name', 'certainty', 'source_ids'], 'leaked_items[]');
    insert into public.revision_claims (revision_id, claim_type, field, value, certainty, position)
    values (v_revision_id, 'LEAKED_ITEM', null, app_private.j_text(v_item, 'name'),
            app_private.j_text(v_item, 'certainty'), v_pos)
    returning id into v_child_id;
    insert into public.claim_evidence (revision_id, source_id, subject, claim_id)
    select v_revision_id, s, 'CLAIM', v_child_id from unnest(app_private.j_source_ids(v_item, 1)) s;
    v_pos := v_pos + 1;
  end loop;

  v_pos := 0;
  for v_item in select value from jsonb_array_elements(app_private.j_array(p_payload, 'legal_actions', 0, 50)) loop
    perform app_private.assert_keys(v_item, array['type', 'organization', 'state', 'deadline', 'external_url', 'source_ids', 'checked_at'], 'legal_actions[]');
    insert into public.legal_actions (revision_id, action_type, organization, state, deadline, external_url, checked_at, position)
    values (v_revision_id, app_private.j_text(v_item, 'type'), app_private.j_text(v_item, 'organization'),
            app_private.j_text(v_item, 'state'), app_private.j_date(v_item, 'deadline'),
            app_private.j_text(v_item, 'external_url'), app_private.j_timestamptz(v_item, 'checked_at'), v_pos)
    returning id into v_child_id;
    insert into public.claim_evidence (revision_id, source_id, subject, legal_action_id)
    select v_revision_id, s, 'LEGAL_ACTION', v_child_id from unnest(app_private.j_source_ids(v_item, 1)) s;
    v_pos := v_pos + 1;
  end loop;

  v_pos := 0;
  for v_item in select value from jsonb_array_elements(app_private.j_array(p_payload, 'change_logs', 0, 200)) loop
    perform app_private.assert_keys(v_item, array['field', 'before', 'after', 'reason', 'source_ids', 'changed_at'], 'change_logs[]');
    insert into public.change_logs (revision_id, field, before_value, after_value, reason, changed_at, position)
    values (v_revision_id, app_private.j_text(v_item, 'field'), v_item -> 'before', v_item -> 'after',
            app_private.j_text(v_item, 'reason'), app_private.j_timestamptz(v_item, 'changed_at'), v_pos)
    returning id into v_child_id;
    insert into public.claim_evidence (revision_id, source_id, subject, change_log_id)
    select v_revision_id, s, 'CHANGE_LOG', v_child_id from unnest(app_private.j_source_ids(v_item, 1)) s;
    v_pos := v_pos + 1;
  end loop;

  insert into public.review_events (incident_id, revision_id, action, actor_kind, to_status, previous_approved_revision_id)
  values (v_incident_id, v_revision_id, 'SUBMITTED', 'collector', 'NEEDS_REVIEW', v_incident.approved_revision_id);

  return v_revision_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Review: approval rules and admin RPCs
-- ---------------------------------------------------------------------------

-- Reasons a revision cannot be published yet. Empty array = approvable.
create function app_private.approval_blockers(p_revision_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  with r as (
    select * from public.incident_revisions where id = p_revision_id
  ),
  official as (
    select s.id
    from public.revision_sources rs
    join public.sources s on s.id = rs.source_id
    where rs.revision_id = p_revision_id and s.kind in ('GOV_NOTICE', 'COMPANY_NOTICE')
  )
  select array_remove(array[
    case when not exists (select 1 from r) then 'REVISION_NOT_FOUND' end,
    case when exists (select 1 from r where review_status <> 'NEEDS_REVIEW') then 'NOT_IN_REVIEW' end,
    case when not exists (select 1 from official) then 'NO_OFFICIAL_SOURCE' end,
    case when exists (
      select 1 from public.revision_claims c
      where c.revision_id = p_revision_id
        and not exists (select 1 from public.claim_evidence e where e.claim_id = c.id)
    ) then 'CLAIM_WITHOUT_EVIDENCE' end,
    case when exists (
      select 1 from public.revision_claims c
      where c.revision_id = p_revision_id and c.certainty = 'CONFIRMED'
        and not exists (
          select 1 from public.claim_evidence e
          where e.claim_id = c.id and e.source_id in (select id from official)
        )
    ) then 'CONFIRMED_WITHOUT_OFFICIAL_EVIDENCE' end,
    case when exists (
      select 1 from public.legal_actions l
      where l.revision_id = p_revision_id
        and not exists (select 1 from public.claim_evidence e where e.legal_action_id = l.id)
    ) then 'LEGAL_ACTION_WITHOUT_EVIDENCE' end,
    case when exists (
      select 1 from public.change_logs g
      where g.revision_id = p_revision_id
        and not exists (select 1 from public.claim_evidence e where e.change_log_id = g.id)
    ) then 'CHANGE_LOG_WITHOUT_EVIDENCE' end,
    case when exists (select 1 from r where scale_count is not null)
      and not exists (
        select 1 from public.claim_evidence e
        where e.revision_id = p_revision_id and e.subject = 'SCALE'
      ) then 'SCALE_WITHOUT_EVIDENCE' end,
    case when exists (
      select 1 from r
      join public.incident_revisions o on o.incident_id = r.incident_id
      where o.review_status = 'APPROVED' and o.revision >= r.revision
    ) then 'NOT_NEWER_THAN_APPROVED' end
  ], null);
$$;

create function public.approve_revision(
  p_revision_id uuid,
  p_expected_current_revision_id uuid default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_incident_id uuid;
  v_incident public.incidents%rowtype;
  v_blockers text[];
begin
  if not app_private.is_admin() then
    raise exception 'admin role with an MFA (aal2) session is required' using errcode = '42501';
  end if;
  if p_note is not null and length(p_note) > 2000 then
    raise exception 'note is too long' using errcode = '22023';
  end if;

  select incident_id into v_incident_id from public.incident_revisions where id = p_revision_id;
  if not found then
    raise exception 'revision not found' using errcode = 'P0002';
  end if;

  -- Serialize decisions per incident.
  select * into strict v_incident from public.incidents where id = v_incident_id for update;
  perform 1 from public.incident_revisions where id = p_revision_id for update;

  if v_incident.approved_revision_id is distinct from p_expected_current_revision_id then
    raise exception 'the published revision changed since this review started; reload and review again'
      using errcode = '40001';
  end if;

  v_blockers := app_private.approval_blockers(p_revision_id);
  if cardinality(v_blockers) > 0 then
    raise exception 'approval blocked: %', array_to_string(v_blockers, ', ') using errcode = '23514';
  end if;

  update public.incident_revisions
  set review_status = 'APPROVED', reviewed_by = v_actor, reviewed_at = now(), review_note = p_note
  where id = p_revision_id;

  update public.incidents set approved_revision_id = p_revision_id where id = v_incident.id;

  insert into public.review_events (
    incident_id, revision_id, action, actor_kind, actor_id, from_status, to_status,
    previous_approved_revision_id, new_approved_revision_id, note
  ) values (
    v_incident.id, p_revision_id, 'APPROVED', 'admin', v_actor, 'NEEDS_REVIEW', 'APPROVED',
    v_incident.approved_revision_id, p_revision_id, p_note
  );

  return jsonb_build_object(
    'incident_id', v_incident.id,
    'slug', v_incident.slug,
    'approved_revision_id', p_revision_id,
    'previous_approved_revision_id', v_incident.approved_revision_id
  );
end;
$$;

create function public.reject_revision(p_revision_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_incident_id uuid;
  v_status text;
begin
  if not app_private.is_admin() then
    raise exception 'admin role with an MFA (aal2) session is required' using errcode = '42501';
  end if;
  if p_note is null or length(btrim(p_note)) = 0 or length(p_note) > 2000 then
    raise exception 'a rejection needs a reason (1-2000 characters)' using errcode = '22023';
  end if;

  select incident_id into v_incident_id from public.incident_revisions where id = p_revision_id;
  if not found then
    raise exception 'revision not found' using errcode = 'P0002';
  end if;
  perform 1 from public.incidents where id = v_incident_id for update;
  select review_status into v_status from public.incident_revisions where id = p_revision_id for update;
  if v_status <> 'NEEDS_REVIEW' then
    raise exception 'only a NEEDS_REVIEW revision can be rejected (it is %)', v_status using errcode = '23514';
  end if;

  update public.incident_revisions
  set review_status = 'REJECTED', reviewed_by = v_actor, reviewed_at = now(), review_note = p_note
  where id = p_revision_id;

  insert into public.review_events (incident_id, revision_id, action, actor_kind, actor_id, from_status, to_status, note)
  values (v_incident_id, p_revision_id, 'REJECTED', 'admin', v_actor, 'NEEDS_REVIEW', 'REJECTED', p_note);

  return jsonb_build_object('incident_id', v_incident_id, 'rejected_revision_id', p_revision_id);
end;
$$;

-- Take an incident off the public site (correction or takedown request).
-- The revisions stay; a new approved revision publishes it again.
create function public.unpublish_incident(
  p_incident_id uuid,
  p_expected_current_revision_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_incident public.incidents%rowtype;
begin
  if not app_private.is_admin() then
    raise exception 'admin role with an MFA (aal2) session is required' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) = 0 or length(p_reason) > 2000 then
    raise exception 'unpublishing needs a reason (1-2000 characters)' using errcode = '22023';
  end if;

  select * into v_incident from public.incidents where id = p_incident_id for update;
  if not found then
    raise exception 'incident not found' using errcode = 'P0002';
  end if;
  if v_incident.approved_revision_id is null then
    raise exception 'incident is not published' using errcode = '23514';
  end if;
  if v_incident.approved_revision_id is distinct from p_expected_current_revision_id then
    raise exception 'the published revision changed; reload and try again' using errcode = '40001';
  end if;

  update public.incidents set approved_revision_id = null where id = p_incident_id;

  insert into public.review_events (
    incident_id, revision_id, action, actor_kind, actor_id,
    previous_approved_revision_id, new_approved_revision_id, note
  ) values (
    p_incident_id, v_incident.approved_revision_id, 'UNPUBLISHED', 'admin', v_actor,
    v_incident.approved_revision_id, null, p_reason
  );

  return jsonb_build_object('incident_id', p_incident_id, 'unpublished_revision_id', v_incident.approved_revision_id);
end;
$$;

-- What the signed-in user is allowed to do in the admin console.
create function public.my_staff_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'has_admin_role', exists (
      select 1 from app_private.staff_roles s
      where s.user_id = (select auth.uid()) and s.role = 'admin'
    ),
    'aal', coalesce((select auth.jwt()) ->> 'aal', 'aal1'),
    'is_admin', app_private.is_admin()
  );
$$;

-- Review queue for the admin console.
create function public.admin_review_queue()
returns table (
  revision_id uuid,
  incident_id uuid,
  slug text,
  company_name text,
  revision integer,
  incident_status text,
  submitted_via text,
  created_at timestamptz,
  source_count bigint,
  official_source_count bigint,
  current_approved_revision_id uuid,
  current_approved_revision integer,
  blockers text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_admin() then
    raise exception 'admin role with an MFA (aal2) session is required' using errcode = '42501';
  end if;
  return query
  select
    r.id, r.incident_id, i.slug, r.company_name, r.revision, r.incident_status, r.submitted_via, r.created_at,
    (select count(*) from public.revision_sources rs where rs.revision_id = r.id),
    (select count(*) from public.revision_sources rs join public.sources s on s.id = rs.source_id
      where rs.revision_id = r.id and s.kind in ('GOV_NOTICE', 'COMPANY_NOTICE')),
    i.approved_revision_id,
    cur.revision,
    app_private.approval_blockers(r.id)
  from public.incident_revisions r
  join public.incidents i on i.id = r.incident_id
  left join public.incident_revisions cur on cur.id = i.approved_revision_id
  where r.review_status = 'NEEDS_REVIEW'
  order by r.created_at, r.id;
end;
$$;

-- Full content of any revision (drafts included) for review.
create function public.admin_get_revision(p_revision_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_admin() then
    raise exception 'admin role with an MFA (aal2) session is required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.incident_revisions where id = p_revision_id) then
    return null;
  end if;
  return app_private.build_revision_json(p_revision_id)
    || jsonb_build_object(
      'blockers', to_jsonb(app_private.approval_blockers(p_revision_id)),
      'current_approved_revision_id', (
        select i.approved_revision_id
        from public.incidents i
        join public.incident_revisions r on r.incident_id = i.id
        where r.id = p_revision_id
      )
    );
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges. Supabase grants ALL on new public objects to anon and
-- authenticated by default, and functions are EXECUTE-able by PUBLIC: revoke
-- everything, then grant only what each role needs.
-- ---------------------------------------------------------------------------

revoke all on table
  public.incidents, public.incident_revisions, public.sources, public.revision_sources,
  public.revision_claims, public.legal_actions, public.change_logs, public.claim_evidence,
  public.review_events, public.watchlists, public.recovery_tasks, public.alert_consents,
  public.published_incidents
from public, anon, authenticated;
revoke all on table app_private.staff_roles, app_private.feature_flags from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;

revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema app_private from public, anon, authenticated;
revoke all on all functions in schema ingest from public, anon, authenticated;

-- Public reads (rows further limited by RLS).
grant select on public.incidents to anon, authenticated;
grant select (
  id, incident_id, revision, base_revision_id, company_name, category, incident_status,
  investigation_status, remedy_status, review_status, occurred_from, occurred_to, detected_on,
  first_reported_on, last_checked_at, scale_count, scale_unit, scale_approximate, scale_as_of,
  official_check_url, reviewed_at, created_at
) on public.incident_revisions to anon, authenticated;
grant select on public.sources, public.revision_sources, public.revision_claims,
  public.legal_actions, public.change_logs, public.claim_evidence, public.published_incidents
  to anon, authenticated;
grant select on public.review_events to authenticated;

-- Own data.
grant select, insert, delete on public.watchlists to authenticated;
grant select, insert, delete on public.recovery_tasks to authenticated;
grant select, insert on public.alert_consents to authenticated;

-- Functions.
grant execute on function app_private.is_admin() to anon, authenticated;
grant execute on function app_private.flag_enabled(text) to anon, authenticated;
grant execute on function app_private.is_published_revision(uuid) to anon, authenticated;
grant execute on function app_private.is_published_incident(uuid) to anon, authenticated;
grant execute on function app_private.is_public_source(uuid) to anon, authenticated;
grant execute on function app_private.build_revision_json(uuid) to anon, authenticated;
grant execute on function public.get_published_incident(text) to anon, authenticated;

grant execute on function public.approve_revision(uuid, uuid, text) to authenticated;
grant execute on function public.reject_revision(uuid, text) to authenticated;
grant execute on function public.unpublish_incident(uuid, uuid, text) to authenticated;
grant execute on function public.my_staff_status() to authenticated;
grant execute on function public.admin_review_queue() to authenticated;
grant execute on function public.admin_get_revision(uuid) to authenticated;

grant execute on function ingest.submit_draft(jsonb) to pr_collector;
