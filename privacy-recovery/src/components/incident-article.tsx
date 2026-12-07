import type { ReactNode } from "react";

import type { IncidentData } from "@/lib/incidents";
import { incidentHeadline } from "@/lib/incidents";
import {
  CERTAINTY,
  INCIDENT_STATUS,
  INVESTIGATION_STATUS,
  LEGAL_ACTION_STATE,
  LEGAL_ACTION_TYPE,
  REMEDY_STATUS,
  SCALE_UNIT,
  SOURCE_KIND,
  formatDate,
  formatDateTime,
  label,
} from "@/lib/labels";
import { mailto, operatorInfo } from "@/lib/operator";
import { safeExternalUrl } from "@/lib/safe-url";

import { ExternalLink } from "./external-link";
import { PublicRemedyLinks } from "./public-remedy-links";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-3 space-y-2 text-[15px] leading-7">{children}</div>
    </section>
  );
}

function Badge({ children, tone = "zinc" }: { children: ReactNode; tone?: "zinc" | "red" | "amber" | "blue" }) {
  const tones = {
    zinc: "bg-zinc-100 text-zinc-800",
    red: "bg-red-50 text-red-800",
    amber: "bg-amber-50 text-amber-900",
    blue: "bg-blue-50 text-blue-900",
  };
  return <span className={`inline-block rounded px-2 py-0.5 text-sm ${tones[tone]}`}>{children}</span>;
}

function SourceRefs({ ids, index }: { ids: string[]; index: Map<string, number> }) {
  const refs = ids.map((id) => index.get(id)).filter((n): n is number => n !== undefined);
  if (refs.length === 0) return null;
  return (
    <span className="ml-1 whitespace-nowrap text-sm text-zinc-500">
      {refs.map((n) => (
        <a key={n} href={`#source-${n}`} className="ml-0.5 underline-offset-2 hover:underline">
          [{n}]
        </a>
      ))}
    </span>
  );
}

function jsonValue(value: unknown): string {
  if (value === null || value === undefined) return "없음";
  if (typeof value === "number") return value.toLocaleString("ko-KR");
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

export function IncidentArticle({ data, mode }: { data: IncidentData; mode: "public" | "review" }) {
  const sourceIndex = new Map(data.sources.map((s, i) => [s.id, i + 1]));
  const scale = data.estimated_scale;
  const officialCheck = safeExternalUrl(data.official_check_url);
  const correctionEmail = operatorInfo()?.email;

  return (
    <article>
      <h1 className="text-2xl font-bold leading-snug">{incidentHeadline(data)}</h1>

      <div className="mt-3 flex flex-wrap gap-2">
        <Badge tone={data.incident_status === "CONFIRMED" ? "red" : "amber"}>
          {label(INCIDENT_STATUS, data.incident_status)}
        </Badge>
        <Badge>{label(INVESTIGATION_STATUS, data.investigation_status)}</Badge>
        <Badge>{label(REMEDY_STATUS, data.remedy_status)}</Badge>
      </div>

      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm text-zinc-600">
        <dt>최종 검수</dt>
        <dd>{data.reviewed_at ? formatDateTime(data.reviewed_at) : "검수 전"}</dd>
        <dt>자료 확인 시각</dt>
        <dd>{formatDateTime(data.last_checked_at)}</dd>
        <dt>공식 출처</dt>
        <dd>
          {data.sources.filter((s) => s.kind === "GOV_NOTICE" || s.kind === "COMPANY_NOTICE").length}건 (전체 출처{" "}
          {data.sources.length}건)
        </dd>
      </dl>

      <Section title="날짜">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-zinc-600">발생 기간</dt>
          <dd>
            {data.occurred_from || data.occurred_to
              ? `${formatDate(data.occurred_from)} ~ ${formatDate(data.occurred_to)}`
              : "확인되지 않음"}
          </dd>
          <dt className="text-zinc-600">기업 인지일</dt>
          <dd>{formatDate(data.detected_on)}</dd>
          <dt className="text-zinc-600">최초 공지·보도일</dt>
          <dd>{formatDate(data.first_reported_on)}</dd>
        </dl>
      </Section>

      <Section title="유출 규모">
        {scale.count === null ? (
          <p>공식 근거로 확인된 규모가 없습니다. 아래 확인 내용의 보도 수치는 자료마다 다를 수 있습니다.</p>
        ) : (
          <p>
            {scale.approximate ? "약 " : ""}
            {scale.count.toLocaleString("ko-KR")}
            {label(SCALE_UNIT, scale.unit)}
            {scale.as_of ? ` (${formatDate(scale.as_of)} 기준)` : ""}
            <SourceRefs ids={scale.source_ids} index={sourceIndex} />
          </p>
        )}
      </Section>

      {data.leaked_items.length > 0 && (
        <Section title="유출 항목">
          <ul className="list-disc pl-5">
            {data.leaked_items.map((item, i) => (
              <li key={i}>
                {item.name} <Badge>{label(CERTAINTY, item.certainty)}</Badge>
                <SourceRefs ids={item.source_ids} index={sourceIndex} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      {data.claims.length > 0 && (
        <Section title="확인된 내용">
          <ul className="list-disc pl-5">
            {data.claims.map((claim, i) => (
              <li key={i}>
                <Badge tone={claim.certainty === "DISPUTED" ? "amber" : "zinc"}>{label(CERTAINTY, claim.certainty)}</Badge>{" "}
                {claim.value}
                <SourceRefs ids={claim.source_ids} index={sourceIndex} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="공식 피해 확인">
        {officialCheck ? (
          <p>
            <ExternalLink href={officialCheck}>기업·기관의 공식 확인 페이지</ExternalLink>에서 본인 해당 여부를 확인하세요.
          </p>
        ) : (
          <p>공식 피해 확인 페이지가 아직 확인되지 않았습니다. 기업의 개별 통지(이메일·문자)를 확인하세요.</p>
        )}
        <p className="text-sm text-zinc-600">
          이 페이지는 본인의 피해 여부를 판정하지 않습니다. 로그인 이상 징후는 별도의 보안 점검 대상이며, 이 사건의 피해 근거가
          아닙니다.
        </p>
      </Section>

      {data.legal_actions.length > 0 && (
        <Section title="구제 절차">
          <ul className="space-y-2">
            {data.legal_actions.map((action, i) => {
              const href = safeExternalUrl(action.external_url);
              return (
                <li key={i}>
                  <Badge tone="blue">{label(LEGAL_ACTION_TYPE, action.type)}</Badge> {action.organization} ·{" "}
                  {label(LEGAL_ACTION_STATE, action.state)}
                  {action.deadline ? ` · 마감 ${formatDate(action.deadline)}` : ""} · 확인 {formatDateTime(action.checked_at)}
                  {href && (
                    <>
                      {" "}
                      <ExternalLink href={href}>공식 안내</ExternalLink>
                    </>
                  )}
                  <SourceRefs ids={action.source_ids} index={sourceIndex} />
                </li>
              );
            })}
          </ul>
        </Section>
      )}

      <Section title="공공 구제 기관">
        <PublicRemedyLinks />
      </Section>

      <Section title="출처">
        <ol className="space-y-2">
          {data.sources.map((source, i) => {
            const href = safeExternalUrl(source.url);
            return (
              <li key={source.id} id={`source-${i + 1}`} className="text-sm">
                [{i + 1}] {label(SOURCE_KIND, source.kind)} · {source.publisher} ·{" "}
                {href ? <ExternalLink href={href}>{source.title}</ExternalLink> : source.title}
                {source.published_on ? ` (${formatDate(source.published_on)})` : ""}
                {mode === "review" && source.kind === "LAW_FIRM" && (
                  <span className="ml-1 text-amber-800">— 법무법인 기능이 꺼져 있어 공개 페이지에는 표시되지 않음</span>
                )}
              </li>
            );
          })}
        </ol>
      </Section>

      {data.change_logs.length > 0 && (
        <Section title="변경 이력">
          <ul className="space-y-1 text-sm">
            {data.change_logs.map((log, i) => (
              <li key={i}>
                {formatDateTime(log.changed_at)} · {log.field}: {jsonValue(log.before)} → {jsonValue(log.after)} · {log.reason}
                <SourceRefs ids={log.source_ids} index={sourceIndex} />
              </li>
            ))}
          </ul>
        </Section>
      )}

      <p className="mt-10 rounded bg-zinc-50 p-3 text-sm text-zinc-600">
        공개 자료를 검수해 정리한 정보입니다. 피해 여부 판정, 보상 약속, 법률 자문이 아니며, 법률 판단은 변호사에게 받으세요.
        사실과 다른 내용은{" "}
        {correctionEmail ? (
          <a href={mailto(correctionEmail, `[정정 요청] ${data.slug}`)} className="underline underline-offset-2">
            정정을 요청
          </a>
        ) : (
          "정정을 요청"
        )}
        할 수 있습니다.
      </p>
    </article>
  );
}
