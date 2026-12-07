import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { ERROR_MESSAGES, errorCode } from "@/lib/auth";
import { APPROVAL_BLOCKER, INCIDENT_STATUS, formatDateTime, label } from "@/lib/labels";
import { createServerSupabase } from "@/lib/supabase/server";

import { AdminGate } from "./gate";

export const metadata: Metadata = {
  title: "검수",
  robots: { index: false, follow: false },
};

type QueueRow = {
  revision_id: string;
  slug: string;
  company_name: string;
  revision: number;
  incident_status: string;
  submitted_via: string;
  created_at: string;
  source_count: number;
  official_source_count: number;
  current_approved_revision: number | null;
  blockers: string[];
};

const DONE: Record<string, string> = {
  approved: "승인했습니다. 공개 페이지에 반영되었습니다.",
  rejected: "반려했습니다.",
};

export default function AdminPage({ searchParams }: PageProps<"/admin">) {
  return (
    <>
      <h1 className="text-2xl font-bold">검수 대기열</h1>
      <Suspense fallback={<p className="mt-4 text-zinc-500">확인 중…</p>}>
        <AdminGate path="/admin">{() => <Queue searchParams={searchParams} />}</AdminGate>
      </Suspense>
    </>
  );
}

async function Queue({ searchParams }: Pick<PageProps<"/admin">, "searchParams">) {
  const params = await searchParams;
  const supabase = await createServerSupabase();
  const { data, error } = supabase ? await supabase.rpc("admin_review_queue") : { data: null, error: null };
  const rows = (data ?? []) as QueueRow[];
  const done = typeof params.done === "string" ? DONE[params.done] : undefined;
  const failed = typeof params.error === "string" ? ERROR_MESSAGES[params.error] : undefined;

  return (
    <>
      {done && <p className="mt-4 rounded bg-green-50 p-3 text-sm text-green-900">{done}</p>}
      {(failed || error) && (
        <p className="mt-4 rounded bg-red-50 p-3 text-sm text-red-900">{failed ?? ERROR_MESSAGES[errorCode(error)]}</p>
      )}
      <p className="mt-2 text-sm text-zinc-600">
        수집기·AI가 만든 초안은 모두 여기서 사람이 승인해야 공개됩니다. 공식 출처가 없는 사건은 승인할 수 없습니다.
      </p>
      {rows.length === 0 ? (
        <p className="mt-6 text-zinc-500">검수할 리비전이 없습니다.</p>
      ) : (
        <ul className="mt-6 divide-y divide-zinc-200">
          {rows.map((row) => (
            <li key={row.revision_id} className="py-3">
              <Link href={`/admin/revisions/${row.revision_id}`} className="font-medium underline underline-offset-2">
                {row.company_name} · 리비전 {row.revision}
              </Link>
              <p className="text-sm text-zinc-600">
                {row.slug} · {label(INCIDENT_STATUS, row.incident_status)} · 출처 {row.source_count}건 (공식{" "}
                {row.official_source_count}건) · 공개 중 리비전 {row.current_approved_revision ?? "없음"} · 제출{" "}
                {formatDateTime(row.created_at)}
              </p>
              {row.blockers.length > 0 ? (
                <ul className="mt-1 list-disc pl-5 text-sm text-amber-900">
                  {row.blockers.map((b) => (
                    <li key={b}>{label(APPROVAL_BLOCKER, b)}</li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-green-800">승인 조건 충족 — 내용 검토 후 승인 가능</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
