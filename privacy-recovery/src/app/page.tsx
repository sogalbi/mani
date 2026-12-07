import Link from "next/link";
import { Suspense } from "react";

import { PublicRemedyLinks } from "@/components/public-remedy-links";
import { listPublishedIncidents } from "@/lib/incidents";
import { INCIDENT_STATUS, formatDate, label } from "@/lib/labels";

export default function Home() {
  return (
    <>
      <h1 className="text-2xl font-bold leading-snug">개인정보 유출 사건, 공식 자료로 확인하세요</h1>
      <p className="mt-2 text-[15px] leading-7 text-zinc-700">
        검수자가 공식 출처를 확인하고 승인한 사건만 게시합니다. 의혹과 확정, 조사와 구제 진행 상황을 구분해 보여 드립니다.
      </p>

      <section className="mt-8">
        <h2 className="text-lg font-semibold">게시된 사건</h2>
        <Suspense fallback={<p className="mt-3 text-zinc-500">불러오는 중…</p>}>
          <IncidentList />
        </Suspense>
      </section>

      <section className="mt-10">
        <h2 className="text-lg font-semibold">공공 구제 기관</h2>
        <div className="mt-3 text-[15px] leading-7">
          <PublicRemedyLinks />
        </div>
      </section>
    </>
  );
}

async function IncidentList() {
  const { configured, items } = await listPublishedIncidents();
  if (!configured) {
    return <p className="mt-3 text-zinc-500">데이터베이스가 연결되지 않았습니다. (환경 변수 미설정)</p>;
  }
  if (items.length === 0) {
    return <p className="mt-3 text-zinc-500">아직 게시된 사건이 없습니다. 후보 사건은 공식 출처 검수 중입니다.</p>;
  }
  return (
    <ul className="mt-3 divide-y divide-zinc-200">
      {items.map((item) => (
        <li key={item.slug} className="py-3">
          <Link href={`/incidents/${item.slug}`} className="font-medium underline-offset-2 hover:underline">
            {item.company_name}
          </Link>
          <p className="text-sm text-zinc-600">
            {label(INCIDENT_STATUS, item.incident_status)} · 최초 공지·보도 {formatDate(item.first_reported_on)} · {item.category}
          </p>
        </li>
      ))}
    </ul>
  );
}
