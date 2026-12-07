import Link from "next/link";
import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { getViewer, type StaffStatus } from "@/lib/auth";

import { signOut } from "../login/actions";

// Server-side gate for every admin page. The database checks the same thing
// again inside each admin function; this only decides what to render.
export async function AdminGate({
  path,
  requireMfa = true,
  children,
}: {
  path: string;
  requireMfa?: boolean;
  children: (staff: StaffStatus) => ReactNode;
}) {
  const viewer = await getViewer();
  if (!viewer.configured) {
    return <p className="text-zinc-600">데이터베이스가 연결되지 않았습니다. (환경 변수 미설정)</p>;
  }
  if (!viewer.userId) redirect(`/login?next=${encodeURIComponent(path)}`);

  const signOutForm = (
    <form action={signOut} className="mt-8">
      <button className="text-sm text-zinc-600 underline underline-offset-2">로그아웃</button>
    </form>
  );

  if (!viewer.staff.has_admin_role) {
    return (
      <>
        <p className="text-zinc-700">이 계정에는 관리자 권한이 없습니다.</p>
        {signOutForm}
      </>
    );
  }
  if (requireMfa && !viewer.staff.is_admin) {
    return (
      <>
        <p className="text-zinc-700">검수 작업에는 2단계 인증(OTP 앱)이 필요합니다.</p>
        <p className="mt-3">
          <Link href="/admin/mfa" className="underline underline-offset-2">
            2단계 인증하기
          </Link>
        </p>
        {signOutForm}
      </>
    );
  }
  return (
    <>
      {children(viewer.staff)}
      {signOutForm}
    </>
  );
}
