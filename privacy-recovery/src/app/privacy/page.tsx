import type { Metadata } from "next";
import type { ReactNode } from "react";

import { ExternalLink } from "@/components/external-link";
import { mailto, operatorInfo } from "@/lib/operator";

export const metadata: Metadata = {
  title: "개인정보 처리방침",
  description: "내정보지킴이 처리하는 개인정보, 보유 기간, 위탁·국외 이전, 이용자의 권리와 연락처.",
  alternates: { canonical: "/privacy" },
};

// Keep in step with what the code and the hosting setup actually do
// (DEPLOY.md). Change the region text if the database is not in Seoul.
const EFFECTIVE_DATE = "2026년 12월 7일";
const DATABASE_REGION = "대한민국 서울(AWS ap-northeast-2)";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-2 space-y-2 text-[15px] leading-7">{children}</div>
    </section>
  );
}

function Item({ title, rows }: { title: string; rows: [string, ReactNode][] }) {
  return (
    <div className="rounded border border-zinc-200 p-3">
      <p className="font-medium">{title}</p>
      <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {rows.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-zinc-600">{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function PrivacyPage() {
  const operator = operatorInfo();
  const operatorName = operator?.name ?? "운영자";

  return (
    <article>
      <h1 className="text-2xl font-bold">개인정보 처리방침</h1>
      <p className="mt-2 text-sm text-zinc-600">시행일: {EFFECTIVE_DATE}</p>
      {!operator && (
        <p className="mt-4 rounded bg-amber-50 p-3 text-sm text-amber-900">
          운영자 정보가 설정되지 않았습니다. 배포 전에 운영자 이름, 개인정보 보호책임자, 연락처를 설정해야 합니다.
        </p>
      )}
      <p className="mt-4 text-[15px] leading-7">
        {operatorName}(이하 &lsquo;운영자&rsquo;)는 「개인정보 보호법」에 따라 이용자의 개인정보를 보호하고 관련 고충을
        원활하게 처리하기 위해 다음과 같이 개인정보 처리방침을 둡니다.
      </p>

      <Section title="1. 처리하는 개인정보와 목적, 보유 기간">
        <p>
          내정보지킴은 회원가입 없이 이용하는 정보 서비스입니다. 사건 조회에는 이름, 이메일, 연락처 등 어떤 개인정보도
          입력받지 않습니다.
        </p>
        <div className="space-y-2">
          <Item
            title="서비스 접속"
            rows={[
              ["항목", "IP 주소, 접속 일시, 요청 주소, 브라우저 정보(접속 기록)"],
              ["목적", "서비스 제공, 장애 대응, 부정 이용 방지"],
              ["보유 기간", "운영자는 따로 저장하지 않으며, 호스팅 사업자의 로그 보관 기간이 지나면 자동 삭제"],
            ]}
          />
          <Item
            title="문의·정정 요청(이메일)"
            rows={[
              ["항목", "보낸 사람의 이메일 주소, 요청 내용"],
              ["목적", "문의 답변, 사건 정보의 정정·삭제 처리"],
              ["보유 기간", "처리 완료 후 지체 없이 파기"],
            ]}
          />
          <Item
            title="검수 관리자 계정(운영자 소속 검수자만 해당)"
            rows={[
              ["항목", "이메일 주소, 로그인 기록, 2단계 인증 설정 정보"],
              ["목적", "사건 정보 검수·승인 권한 관리"],
              ["보유 기간", "관리자 권한이 끝나면 삭제"],
            ]}
          />
        </div>
        <p className="text-sm text-zinc-700">
          문의할 때 주민등록번호, 계좌번호, 신분증, 유출 피해 증빙 자료는 보내지 마세요. 받은 경우 답변 없이 바로
          삭제합니다. 피해 증빙은 공식 기관이나 기업의 안내에 따라 직접 제출하세요.
        </p>
      </Section>

      <Section title="2. 쿠키와 추적 도구">
        <p>
          공개 페이지는 쿠키를 쓰지 않으며 광고·행태 추적 도구를 사용하지 않습니다. 관리자 로그인 화면과 관리자 화면에서만
          로그인 상태를 유지하기 위한 인증 쿠키를 사용합니다.
        </p>
      </Section>

      <Section title="3. 제3자 제공">
        <p>운영자는 개인정보를 제3자에게 제공하지 않습니다. 법령에 따른 요구가 있는 경우에만 예외로 합니다.</p>
      </Section>

      <Section title="4. 처리 위탁과 국외 이전">
        <p>서비스 운영을 위해 다음 사업자에게 처리를 위탁하며, 이 과정에서 개인정보가 국외로 이전될 수 있습니다.</p>
        <div className="space-y-2">
          <Item
            title="Vercel Inc."
            rows={[
              ["국가", "미국(전 세계 전송망 이용)"],
              ["업무", "웹사이트 호스팅·전송"],
              ["항목", "접속 기록"],
              ["시기·방법", "서비스에 접속할 때 네트워크로 전송"],
              ["보유 기간", "1항과 같음"],
              ["연락처", <ExternalLink key="v" href="https://vercel.com/legal/privacy-policy">Vercel 개인정보처리방침</ExternalLink>],
            ]}
          />
          <Item
            title="Supabase, Inc."
            rows={[
              ["국가", `미국(데이터 저장 위치: ${DATABASE_REGION})`],
              ["업무", "데이터베이스 운영, 관리자 인증"],
              ["항목", "관리자 이메일 주소, 로그인 기록, 2단계 인증 정보"],
              ["시기·방법", "관리자가 로그인할 때 네트워크로 전송"],
              ["보유 기간", "1항과 같음"],
              ["연락처", <ExternalLink key="s" href="https://supabase.com/privacy">Supabase 개인정보처리방침</ExternalLink>],
            ]}
          />
        </div>
        <p className="text-sm text-zinc-700">
          접속 기록의 국외 이전을 원하지 않으면 서비스 이용을 중단할 수 있습니다. 이 경우 서비스를 이용할 수 없습니다.
        </p>
      </Section>

      <Section title="5. 파기 절차와 방법">
        <p>
          보유 기간이 끝났거나 처리 목적을 달성한 개인정보는 지체 없이 파기합니다. 전자 파일은 복구할 수 없는 방법으로
          삭제합니다.
        </p>
      </Section>

      <Section title="6. 이용자의 권리와 행사 방법">
        <p>
          이용자는 운영자에게 개인정보 열람, 정정·삭제, 처리 정지를 요구할 수 있습니다. 아래 연락처로 요청하면 지체 없이
          조치하고 결과를 알려드립니다.
        </p>
      </Section>

      <Section title="7. 안전성 확보 조치">
        <ul className="list-disc pl-5">
          <li>관리자 2단계 인증과 최소 권한 부여</li>
          <li>데이터베이스 행 단위 접근 통제와 검수·승인 이력 기록</li>
          <li>전송 구간 암호화(HTTPS)</li>
          <li>광고·행태 추적 도구 미사용</li>
        </ul>
      </Section>

      <Section title="8. 개인정보 보호책임자">
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          <dt className="text-zinc-600">책임자</dt>
          <dd>{operator?.officer ?? "설정 필요"}</dd>
          <dt className="text-zinc-600">연락처</dt>
          <dd>
            {operator ? (
              <a href={mailto(operator.email, "[내정보지킴] 개인정보 문의")} className="underline underline-offset-2">
                {operator.email}
              </a>
            ) : (
              "설정 필요"
            )}
          </dd>
        </dl>
      </Section>

      <Section title="9. 권익 침해 구제 방법">
        <p>개인정보 침해에 대한 상담이나 피해 구제가 필요하면 아래 기관에 문의할 수 있습니다.</p>
        <ul className="list-disc pl-5">
          <li>
            개인정보 분쟁조정위원회: 1833-6972 (<ExternalLink href="https://www.kopico.go.kr/">www.kopico.go.kr</ExternalLink>)
          </li>
          <li>
            개인정보침해 신고센터: 118 (<ExternalLink href="https://privacy.kisa.or.kr/">privacy.kisa.or.kr</ExternalLink>)
          </li>
          <li>
            대검찰청: 1301 (<ExternalLink href="https://www.spo.go.kr/">www.spo.go.kr</ExternalLink>)
          </li>
          <li>
            경찰청: 182 (<ExternalLink href="https://ecrm.police.go.kr/">ecrm.police.go.kr</ExternalLink>)
          </li>
        </ul>
      </Section>

      <Section title="10. 처리방침의 변경">
        <p>이 처리방침은 시행일부터 적용됩니다. 내용이 바뀌면 시행 7일 전부터 이 페이지에서 알립니다.</p>
      </Section>
    </article>
  );
}
