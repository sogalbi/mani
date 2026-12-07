import "server-only";

import { createServerSupabase } from "@/lib/supabase/server";

export type StaffStatus = { has_admin_role: boolean; aal: string; is_admin: boolean };

export type Viewer =
  | { configured: false }
  | { configured: true; userId: null }
  | { configured: true; userId: string; staff: StaffStatus };

// Who is signing in, checked against Supabase Auth (getClaims verifies the
// JWT) and the database's own staff table. Never trusts user metadata.
export async function getViewer(): Promise<Viewer> {
  const supabase = await createServerSupabase();
  if (!supabase) return { configured: false };
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) return { configured: true, userId: null };
  const { data: staff, error } = await supabase.rpc("my_staff_status");
  const status: StaffStatus =
    error || !staff ? { has_admin_role: false, aal: "aal1", is_admin: false } : (staff as StaffStatus);
  return { configured: true, userId, staff: status };
}

// Maps database error codes (SQLSTATE via PostgREST) to short, non-sensitive codes for the UI.
export function errorCode(error: { code?: string } | null): string {
  switch (error?.code) {
    case "42501":
      return "forbidden";
    case "23514":
      return "blocked";
    case "40001":
      return "stale";
    case "P0002":
      return "notfound";
    case "22023":
      return "invalid";
    default:
      return "failed";
  }
}

export const ERROR_MESSAGES: Record<string, string> = {
  forbidden: "권한이 없습니다. 관리자 역할과 2단계 인증이 필요합니다.",
  blocked: "승인 조건을 충족하지 않습니다. 아래 승인 불가 사유를 확인하세요.",
  stale: "검수하는 동안 공개된 리비전이 바뀌었습니다. 새로고침 후 다시 검토하세요.",
  notfound: "대상을 찾을 수 없습니다.",
  invalid: "입력값이 올바르지 않습니다. 반려와 게시 중단에는 사유가 필요합니다.",
  config: "데이터베이스가 연결되지 않았습니다.",
  failed: "처리하지 못했습니다. 잠시 후 다시 시도하세요.",
};
