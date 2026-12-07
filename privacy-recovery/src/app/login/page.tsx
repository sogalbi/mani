import type { Metadata } from "next";
import { Suspense } from "react";

import { safeNextPath } from "@/lib/safe-url";

import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "로그인",
  robots: { index: false, follow: false },
};

const LINK_ERRORS: Record<string, string> = {
  link: "로그인 링크가 만료되었거나 이미 사용되었습니다. 다시 요청하세요.",
  config: "데이터베이스가 연결되지 않았습니다.",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <>
      <h1 className="text-2xl font-bold">로그인</h1>
      <p className="mt-2 text-[15px] leading-7 text-zinc-700">
        검수 관리자용 로그인입니다. 비밀번호 없이 이메일 인증으로 로그인합니다. 사건 조회에는 로그인이 필요하지
        않습니다.
      </p>
      <Suspense fallback={null}>
        <LoginBody searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function LoginBody({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  const error = typeof params.error === "string" ? LINK_ERRORS[params.error] : undefined;
  return (
    <>
      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
      <LoginForm next={next} />
    </>
  );
}
