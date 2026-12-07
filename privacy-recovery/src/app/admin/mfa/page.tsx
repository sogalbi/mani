import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { createServerSupabase } from "@/lib/supabase/server";

import { AdminGate } from "../gate";
import { MfaForm } from "./mfa-form";

export const metadata: Metadata = {
  title: "2단계 인증",
  robots: { index: false, follow: false },
};

export default function MfaPage() {
  return (
    <>
      <h1 className="text-2xl font-bold">관리자 2단계 인증</h1>
      <Suspense fallback={<p className="mt-4 text-zinc-500">확인 중…</p>}>
        <AdminGate path="/admin/mfa" requireMfa={false}>
          {(staff) => <MfaBody alreadyVerified={staff.is_admin} />}
        </AdminGate>
      </Suspense>
    </>
  );
}

async function MfaBody({ alreadyVerified }: { alreadyVerified: boolean }) {
  if (alreadyVerified) redirect("/admin");
  const supabase = await createServerSupabase();
  const { data } = supabase ? await supabase.auth.mfa.listFactors() : { data: null };
  const verified = data?.totp.find((factor) => factor.status === "verified") ?? null;
  return <MfaForm verifiedFactorId={verified?.id ?? null} />;
}
