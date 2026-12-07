"use client";

import { useActionState } from "react";

import { login, type LoginState } from "./actions";

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {
    step: "email",
    email: "",
    next,
    message: null,
  });

  if (state.step === "email") {
    return (
      <form action={action} className="mt-6 space-y-3">
        <input type="hidden" name="intent" value="send" />
        <input type="hidden" name="next" value={next} />
        <label className="block text-sm font-medium" htmlFor="email">
          이메일
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={state.email}
          className="w-full rounded border border-zinc-300 px-3 py-2"
        />
        {state.message && <p className="text-sm text-red-700">{state.message}</p>}
        <button disabled={pending} className="w-full rounded bg-zinc-900 px-4 py-2 text-white disabled:opacity-50">
          {pending ? "보내는 중…" : "인증 메일 받기"}
        </button>
      </form>
    );
  }

  return (
    <div className="mt-6 space-y-3">
      <form action={action} className="space-y-3">
        <input type="hidden" name="intent" value="verify" />
        <p className="text-sm text-zinc-700">{state.message}</p>
        <label className="block text-sm font-medium" htmlFor="code">
          인증 코드
        </label>
        <input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          className="w-full rounded border border-zinc-300 px-3 py-2 tracking-widest"
        />
        <button disabled={pending} className="w-full rounded bg-zinc-900 px-4 py-2 text-white disabled:opacity-50">
          {pending ? "확인 중…" : "로그인"}
        </button>
      </form>
      <form action={action}>
        <input type="hidden" name="intent" value="restart" />
        <button className="text-sm text-zinc-600 underline underline-offset-2">다른 이메일로 다시 받기</button>
      </form>
    </div>
  );
}
