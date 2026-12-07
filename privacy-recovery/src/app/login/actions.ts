"use server";

import { redirect } from "next/navigation";

import { siteUrl } from "@/lib/env";
import { safeNextPath } from "@/lib/safe-url";
import { createServerSupabase } from "@/lib/supabase/server";

export type LoginState = { step: "email" | "code"; email: string; next: string; message: string | null };

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

// Passwordless sign-in: Supabase emails a one-time code and a sign-in link.
// The email address and code are never logged.
export async function login(prev: LoginState, formData: FormData): Promise<LoginState> {
  // The previous state comes back from the browser: treat it as untrusted input.
  const safePrev: LoginState = { ...prev, next: safeNextPath(prev?.next), email: String(prev?.email ?? "") };
  const intent = formData.get("intent");
  if (intent === "restart") return { step: "email", email: "", next: safePrev.next, message: null };
  if (intent === "verify" && safePrev.step === "code") return verifyCode(safePrev, formData);
  return sendCode(formData);
}

async function sendCode(formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const next = safeNextPath(formData.get("next"));
  if (!EMAIL.test(email) || email.length > 254) {
    return { step: "email", email, next, message: "이메일 주소를 확인해 주세요." };
  }
  const supabase = await createServerSupabase();
  if (!supabase) return { step: "email", email, next, message: "데이터베이스가 연결되지 않았습니다." };

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      shouldCreateUser: true,
      emailRedirectTo: `${siteUrl()}/auth/confirm?next=${encodeURIComponent(next)}`,
    },
  });
  if (error) {
    return { step: "email", email, next, message: "인증 메일을 보내지 못했습니다. 잠시 후 다시 시도하세요." };
  }
  return { step: "code", email, next, message: "메일로 받은 6자리 코드를 입력하거나, 메일의 로그인 링크를 누르세요." };
}

async function verifyCode(prev: LoginState, formData: FormData): Promise<LoginState> {
  const token = String(formData.get("code") ?? "").replace(/\s/g, "");
  if (!/^\d{6,10}$/.test(token)) {
    return { ...prev, step: "code", message: "숫자 코드를 입력하세요." };
  }
  const supabase = await createServerSupabase();
  if (!supabase) return { ...prev, message: "데이터베이스가 연결되지 않았습니다." };
  const { error } = await supabase.auth.verifyOtp({ email: prev.email, token, type: "email" });
  if (error) {
    return { ...prev, step: "code", message: "코드가 맞지 않거나 만료되었습니다." };
  }
  redirect(safeNextPath(prev.next));
}

export async function signOut() {
  const supabase = await createServerSupabase();
  if (supabase) await supabase.auth.signOut();
  redirect("/");
}
