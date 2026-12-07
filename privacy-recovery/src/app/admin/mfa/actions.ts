"use server";

import { redirect } from "next/navigation";

import { createServerSupabase } from "@/lib/supabase/server";

export type MfaState = {
  factorId: string | null;
  qrCode: string | null;
  secret: string | null;
  message: string | null;
};

// TOTP enrolment for admins. The QR code and secret go only to the admin's
// own browser and are not stored by this app.
export async function mfaAction(prev: MfaState, formData: FormData): Promise<MfaState> {
  const supabase = await createServerSupabase();
  if (!supabase) return { ...prev, message: "데이터베이스가 연결되지 않았습니다." };

  if (formData.get("intent") === "enroll") {
    const { data: factors } = await supabase.auth.mfa.listFactors();
    for (const factor of factors?.all ?? []) {
      if (factor.factor_type === "totp" && factor.status === "unverified") {
        await supabase.auth.mfa.unenroll({ factorId: factor.id });
      }
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "내정보지킴 관리자" });
    if (error || !data) return { ...prev, message: "등록을 시작하지 못했습니다. 잠시 후 다시 시도하세요." };
    return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret, message: null };
  }

  const factorId = String(formData.get("factor_id") ?? "");
  const code = String(formData.get("code") ?? "").replace(/\s/g, "");
  if (!factorId || !/^\d{6}$/.test(code)) return { ...prev, message: "OTP 앱의 6자리 숫자를 입력하세요." };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (error) return { ...prev, message: "코드가 맞지 않습니다. 앱의 최신 코드를 입력하세요." };
  redirect("/admin");
}
