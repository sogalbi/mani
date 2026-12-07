import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { IncidentArticle } from "@/components/incident-article";
import { getPublishedIncident, incidentHeadline, listPublishedIncidents } from "@/lib/incidents";
import { INCIDENT_STATUS, formatDate, label } from "@/lib/labels";

// Cache Components needs at least one param at build time. With nothing
// published yet, a placeholder that can never match a slug renders the 404.
const PLACEHOLDER = "__none__";

export async function generateStaticParams() {
  const { items } = await listPublishedIncidents();
  return items.length > 0 ? items.map((item) => ({ slug: item.slug })) : [{ slug: PLACEHOLDER }];
}

export async function generateMetadata({ params }: PageProps<"/incidents/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const data = await getPublishedIncident(slug);
  if (!data) {
    return { title: "사건을 찾을 수 없음", robots: { index: false, follow: false } };
  }
  const title = incidentHeadline(data);
  const description = `${data.company_name} 개인정보 유출 관련 ${label(INCIDENT_STATUS, data.incident_status)}. 최초 공지·보도 ${formatDate(
    data.first_reported_on,
  )}. 공식 출처, 피해 확인 방법, 공공 구제 기관 안내.`;
  return {
    title,
    description,
    alternates: { canonical: `/incidents/${data.slug}` },
    openGraph: { title, description, type: "article", url: `/incidents/${data.slug}` },
  };
}

export default function IncidentPage({ params }: PageProps<"/incidents/[slug]">) {
  return (
    <Suspense fallback={<p className="text-zinc-500">불러오는 중…</p>}>
      <IncidentDetail params={params} />
    </Suspense>
  );
}

async function IncidentDetail({ params }: Pick<PageProps<"/incidents/[slug]">, "params">) {
  const { slug } = await params;
  const data = await getPublishedIncident(slug);
  if (!data) notFound();
  return <IncidentArticle data={data} mode="public" />;
}
