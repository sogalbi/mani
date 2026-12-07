import type { Metadata, Viewport } from "next";
import Link from "next/link";

import { siteUrl } from "@/lib/env";

import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: {
    default: "내정보지킴 — 개인정보 유출 사건 공식 확인 안내",
    template: "%s | 내정보지킴",
  },
  description:
    "국내 개인정보 유출 사건의 공개 자료와 공식 피해 확인·구제 경로를 검수 후 안내합니다. 피해 판정이나 법률 자문을 제공하지 않습니다.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko">
      <body className="flex min-h-dvh flex-col antialiased">
        <header className="border-b border-zinc-200">
          <div className="mx-auto flex w-full max-w-2xl items-center justify-between px-4 py-3">
            <Link href="/" className="text-lg font-bold">
              내정보지킴
            </Link>
          </div>
        </header>
        <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6">{children}</main>
        <footer className="border-t border-zinc-200">
          <p className="mx-auto w-full max-w-2xl px-4 py-6 text-xs leading-6 text-zinc-500">
            내정보지킴은 공개 자료를 검수해 정리하는 정보 서비스입니다. 피해 여부를 판정하거나 법률 자문·사건 소개를 하지
            않으며, 공식 기관과 기업의 안내를 우선합니다.
          </p>
        </footer>
      </body>
    </html>
  );
}
