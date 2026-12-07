import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { IncidentArticle } from "@/components/incident-article";
import { ERROR_MESSAGES } from "@/lib/auth";
import type { IncidentData } from "@/lib/incidents";
import { APPROVAL_BLOCKER, label } from "@/lib/labels";
import { uuidOrNull } from "@/lib/safe-url";
import { createServerSupabase } from "@/lib/supabase/server";

import { approveRevision, rejectRevision } from "../../actions";
import { AdminGate } from "../../gate";

export const metadata: Metadata = {
  title: "리비전 검수",
  robots: { index: false, follow: false },
};

type ReviewData = IncidentData & { blockers: string[]; current_approved_revision_id: string | null };

export default function RevisionPage({ params, searchParams }: PageProps<"/admin/revisions/[id]">) {
  return (
    <>
      <p className="mb-4 text-sm">
        <Link href="/admin" className="underline underline-offset-2">
          ← 검수 대기열
        </Link>
      </p>
      <Suspense fallback={<p className="text-zinc-500">확인 중…</p>}>
        <AdminGate path="/admin">{() => <Review params={params} searchParams={searchParams} />}</AdminGate>
      </Suspense>
    </>
  );
}

async function Review({ params, searchParams }: PageProps<"/admin/revisions/[id]">) {
  const id = uuidOrNull((await params).id);
  if (!id) notFound();
  const query = await searchParams;
  const supabase = await createServerSupabase();
  if (!supabase) notFound();

  const { data, error } = await supabase.rpc("admin_get_revision", { p_revision_id: id });
  if (error || !data) notFound();
  const review = data as ReviewData;
  // The reviewer approves against the revision that is public right now; if it
  // changes before they submit, the database refuses (stale review).
  const expected = review.current_approved_revision_id ?? "";
  const failed = typeof query.error === "string" ? ERROR_MESSAGES[query.error] : undefined;
  const canDecide = review.review_status === "NEEDS_REVIEW";

  return (
    <>
      <div className="mb-6 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
        검수 화면입니다 (리비전 {review.revision}, 상태 {review.review_status}). 승인 전까지 공개되지 않습니다.
      </div>
      {failed && <p className="mb-4 rounded bg-red-50 p-3 text-sm text-red-900">{failed}</p>}

      <IncidentArticle data={review} mode="review" />

      <section className="mt-10 border-t border-zinc-200 pt-6">
        <h2 className="text-lg font-semibold">검수 결정</h2>
        {review.blockers.length > 0 && (
          <ul className="mt-3 list-disc pl-5 text-sm text-amber-900">
            {review.blockers.map((b) => (
              <li key={b}>{label(APPROVAL_BLOCKER, b)}</li>
            ))}
          </ul>
        )}
        {canDecide ? (
          <div className="mt-4 space-y-6">
            <form action={approveRevision} className="space-y-2">
              <input type="hidden" name="revision_id" value={review.revision_id} />
              <input type="hidden" name="expected_current_revision_id" value={expected} />
              <label className="block text-sm font-medium" htmlFor="approve-note">
                승인 메모 (선택, 내부 기록)
              </label>
              <textarea id="approve-note" name="note" maxLength={2000} rows={2} className="w-full rounded border border-zinc-300 p-2" />
              <button
                disabled={review.blockers.length > 0}
                className="rounded bg-zinc-900 px-4 py-2 text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                승인하고 공개
              </button>
            </form>
            <form action={rejectRevision} className="space-y-2">
              <input type="hidden" name="revision_id" value={review.revision_id} />
              <label className="block text-sm font-medium" htmlFor="reject-note">
                반려 사유 (필수)
              </label>
              <textarea id="reject-note" name="note" required maxLength={2000} rows={2} className="w-full rounded border border-zinc-300 p-2" />
              <button className="rounded border border-zinc-400 px-4 py-2">반려</button>
            </form>
          </div>
        ) : (
          <p className="mt-3 text-sm text-zinc-600">이미 결정된 리비전입니다.</p>
        )}
      </section>
    </>
  );
}
