import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "페이지를 찾을 수 없음",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <>
      <h1 className="text-2xl font-bold">페이지를 찾을 수 없습니다</h1>
      <p className="mt-2 text-zinc-700">게시되지 않았거나 검수 중인 사건일 수 있습니다.</p>
      <p className="mt-4">
        <Link href="/" className="underline underline-offset-2">
          사건 목록으로
        </Link>
      </p>
    </>
  );
}
