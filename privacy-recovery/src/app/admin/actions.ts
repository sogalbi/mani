"use server";

import { updateTag } from "next/cache";
import { redirect } from "next/navigation";

import { errorCode } from "@/lib/auth";
import { uuidOrNull } from "@/lib/safe-url";
import { createServerSupabase } from "@/lib/supabase/server";

function note(raw: FormDataEntryValue | null): string | null {
  const text = typeof raw === "string" ? raw.trim() : "";
  return text ? text.slice(0, 2000) : null;
}

// Approve: the database function checks the admin role, MFA, evidence rules
// and the expected current revision, all in one transaction.
export async function approveRevision(formData: FormData) {
  const revisionId = uuidOrNull(formData.get("revision_id"));
  if (!revisionId) redirect("/admin?error=invalid");
  const expected = uuidOrNull(formData.get("expected_current_revision_id"));
  const supabase = await createServerSupabase();
  if (!supabase) redirect("/admin?error=config");

  const { data, error } = await supabase.rpc("approve_revision", {
    p_revision_id: revisionId,
    p_expected_current_revision_id: expected,
    p_note: note(formData.get("note")),
  });
  if (error) redirect(`/admin/revisions/${revisionId}?error=${errorCode(error)}`);

  const slug = (data as { slug: string }).slug;
  updateTag("incidents");
  updateTag(`incident:${slug}`);
  redirect("/admin?done=approved");
}

export async function rejectRevision(formData: FormData) {
  const revisionId = uuidOrNull(formData.get("revision_id"));
  if (!revisionId) redirect("/admin?error=invalid");
  const reason = note(formData.get("note"));
  if (!reason) redirect(`/admin/revisions/${revisionId}?error=invalid`);
  const supabase = await createServerSupabase();
  if (!supabase) redirect("/admin?error=config");

  const { error } = await supabase.rpc("reject_revision", { p_revision_id: revisionId, p_note: reason });
  if (error) redirect(`/admin/revisions/${revisionId}?error=${errorCode(error)}`);
  redirect("/admin?done=rejected");
}

// Take a published incident off the public site (corrections, takedown
// requests). The database checks admin + MFA and the expected revision, keeps
// every revision, and logs the reason in review_events.
export async function unpublishIncident(formData: FormData) {
  const incidentId = uuidOrNull(formData.get("incident_id"));
  const expected = uuidOrNull(formData.get("expected_current_revision_id"));
  if (!incidentId || !expected) redirect("/admin?error=invalid");
  const reason = note(formData.get("note"));
  if (!reason) redirect("/admin?error=invalid");
  const supabase = await createServerSupabase();
  if (!supabase) redirect("/admin?error=config");

  const { error } = await supabase.rpc("unpublish_incident", {
    p_incident_id: incidentId,
    p_expected_current_revision_id: expected,
    p_reason: reason,
  });
  if (error) redirect(`/admin?error=${errorCode(error)}`);
  // Every public incident page and the list are cached under this tag.
  updateTag("incidents");
  redirect("/admin?done=unpublished");
}
