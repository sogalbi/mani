import "server-only";
import { cacheLife, cacheTag } from "next/cache";

import { createPublicClient } from "@/lib/supabase/public";

// Shapes returned by public.get_published_incident / admin_get_revision
// (app_private.build_revision_json in the migration).

export type Certainty = "REPORTED" | "CONFIRMED" | "DISPUTED";
export type SourceKind = "GOV_NOTICE" | "COMPANY_NOTICE" | "NEWS_ARTICLE" | "LAW_FIRM";

export type IncidentSource = {
  id: string;
  publisher: string;
  title: string;
  url: string;
  kind: SourceKind;
  published_on: string | null;
  retrieved_at: string;
};

export type IncidentData = {
  incident_id: string;
  slug: string;
  revision_id: string;
  revision: number;
  company_name: string;
  category: string;
  incident_status: "UNKNOWN" | "INVESTIGATING" | "CONFIRMED" | "CLOSED_NO_LEAK";
  investigation_status: "UNKNOWN" | "ONGOING" | "CLOSED";
  remedy_status: "UNKNOWN" | "ANNOUNCED" | "ONGOING" | "CLOSED";
  review_status: "DRAFT" | "NEEDS_REVIEW" | "APPROVED" | "REJECTED";
  occurred_from: string | null;
  occurred_to: string | null;
  detected_on: string | null;
  first_reported_on: string | null;
  last_checked_at: string;
  reviewed_at: string | null;
  official_check_url: string | null;
  estimated_scale: {
    count: number | null;
    unit: "PERSONS" | "RECORDS" | "ACCOUNTS" | "UNKNOWN";
    approximate: boolean;
    as_of: string | null;
    source_ids: string[];
  };
  claims: { field: string; value: string; certainty: Certainty; source_ids: string[] }[];
  leaked_items: { name: string; certainty: Certainty; source_ids: string[] }[];
  sources: IncidentSource[];
  legal_actions: {
    type: "PUBLIC_MEDIATION" | "COMPANY_SUPPORT" | "JOINT_LITIGATION" | "LEGAL_INFORMATION";
    organization: string;
    state: string;
    deadline: string | null;
    external_url: string;
    checked_at: string;
    source_ids: string[];
  }[];
  change_logs: {
    field: string;
    before: unknown;
    after: unknown;
    reason: string;
    changed_at: string;
    source_ids: string[];
  }[];
};

export type IncidentListItem = {
  slug: string;
  revision: number;
  company_name: string;
  category: string;
  incident_status: IncidentData["incident_status"];
  first_reported_on: string | null;
  last_checked_at: string;
  reviewed_at: string | null;
};

export type IncidentList = { configured: boolean; items: IncidentListItem[] };

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export async function listPublishedIncidents(): Promise<IncidentList> {
  "use cache";
  cacheTag("incidents");
  cacheLife("hours");

  const client = createPublicClient();
  if (!client) return { configured: false, items: [] };
  const { data, error } = await client
    .from("published_incidents")
    .select("slug, revision, company_name, category, incident_status, first_reported_on, last_checked_at, reviewed_at")
    .order("first_reported_on", { ascending: false, nullsFirst: false })
    .limit(500);
  if (error) throw new Error(`published incidents could not be loaded (${error.code})`);
  return { configured: true, items: (data ?? []) as IncidentListItem[] };
}

export async function getPublishedIncident(slug: string): Promise<IncidentData | null> {
  "use cache";
  cacheTag("incidents", `incident:${slug}`);
  cacheLife("hours");

  if (!SLUG_PATTERN.test(slug) || slug.length > 120) return null;
  const client = createPublicClient();
  if (!client) return null;
  const { data, error } = await client.rpc("get_published_incident", { p_slug: slug });
  if (error) throw new Error(`incident could not be loaded (${error.code})`);
  return (data as IncidentData | null) ?? null;
}

// Investigation-stage incidents say so in the title (SEO_STRATEGY.md).
export function incidentHeadline(data: Pick<IncidentData, "company_name" | "incident_status">): string {
  if (data.incident_status === "CONFIRMED") {
    return `${data.company_name} 개인정보 유출 사건 및 공식 확인 방법`;
  }
  if (data.incident_status === "CLOSED_NO_LEAK") {
    return `${data.company_name} 개인정보 유출 의혹 (유출 없음으로 종결)`;
  }
  return `${data.company_name} 개인정보 유출 가능성 (조사 중) 및 공식 확인 방법`;
}
