"use client";

import { useActionState } from "react";

import { mfaAction, type MfaState } from "./actions";

export function MfaForm({ verifiedFactorId }: { verifiedFactorId: string | null }) {
  const [state, action, pending] = useActionState<MfaState, FormData>(mfaAction, {
    factorId: verifiedFactorId,
    qrCode: null,
    secret: null,
    message: null,
  });

  if (!state.factorId) {
    return (
      <form action={action} className="mt-6 space-y-3">
        <input type="hidden" name="intent" value="enroll" />
        <p className="text-sm text-zinc-700">OTP 앱(Google Authenticator 등)을 등록합니다.</p>
        {state.message && <p className="text-sm text-red-700">{state.message}</p>}
        <button disabled={pending} className="rounded bg-zinc-900 px-4 py-2 text-white disabled:opacity-50">
          OTP 앱 등록 시작
        </button>
      </form>
    );
  }

  return (
    <form action={action} className="mt-6 space-y-3">
      <input type="hidden" name="intent" value="verify" />
      <input type="hidden" name="factor_id" value={state.factorId} />
      {state.qrCode && (
        <>
          <p className="text-sm text-zinc-700">OTP 앱으로 QR 코드를 찍거나 아래 키를 입력하세요.</p>
          {/* eslint-disable-next-line @next/next/no-img-element -- data: URL from Supabase Auth */}
          <img src={state.qrCode} alt="OTP 등록 QR 코드" width={180} height={180} className="bg-white" />
          {state.secret && <p className="break-all font-mono text-sm">{state.secret}</p>}
        </>
      )}
      <label className="block text-sm font-medium" htmlFor="code">
        OTP 앱의 6자리 코드
      </label>
      <input
        id="code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        required
        className="w-full rounded border border-zinc-300 px-3 py-2 tracking-widest"
      />
      {state.message && <p className="text-sm text-red-700">{state.message}</p>}
      <button disabled={pending} className="rounded bg-zinc-900 px-4 py-2 text-white disabled:opacity-50">
        {pending ? "확인 중…" : "인증"}
      </button>
    </form>
  );
}
