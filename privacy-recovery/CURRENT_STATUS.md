# CURRENT_STATUS
기준: 2026-12-07 KST.

## 지금 상태 (요약)
- **사업 정의 변경:** v0.1 "내정보지킴"에서 v0.2 "내보상찾기"(피해보상 기회 발굴 및 청구 지원 플랫폼)로 바뀌었다. 현행 정의는 PROJECT_MASTER.md v0.2, 결정은 DECISIONS.md D19~D22, 법률 쟁점은 LEGAL_COMPLIANCE.md "v0.2 검토 쟁점"에 있다.
- **배포:** v0.1 정보 포털의 공개 배포는 보류했다. 배포 절차(DEPLOY.md)와 운영 빌드 안전장치는 준비돼 있어 필요할 때 그대로 쓴다.
- **다음:** 법률사무소 5곳 미팅으로 지불 의사(광고 vs 업무관리 기술)를 먼저 확인하고, 과금 구조의 적법성 검토를 받은 뒤 v0.2 MVP 범위를 정한다.

## v0.2에서도 그대로 쓰는 1일차 결과물
- 사건 DB: 리비전·출처·근거·변경 전후 기록, append-only, 공개 포인터(과거 유출 사건 데이터베이스 "유지").
- 수집기 권한 분리(`pr_collector`)와 사람 승인 게이트(관리자 역할 + MFA, DB가 승인 조건 재검사). AI가 보상 기회를 발견해도 공개는 사람이 승인한다.
- `legal_actions`(구제 유형·기관·마감·공식 URL)는 v0.2 "보상 기회"의 출발점, `watchlists`는 "등록한 서비스", `recovery_tasks`는 "신청 현황 단계"로 바꿔 쓸 수 있다(아래 제안, 미결정).
- `law_firm_listing` 플래그: 법무법인 정보 노출은 법률 검토 전까지 계속 꺼 둔다.

## 완료 (1일차)
- v0.1 설계 파일, 스키마, 출처가 있는 비공개 후보 5건, 검증 스크립트, 프롬프트, SEO/영업 초안 (인계 원본 그대로 보존).
- DB: `supabase/migrations/20261207000000_init_schema.sql`
  - 테이블: incidents(공개 포인터), incident_revisions, sources, revision_sources, revision_claims, claim_evidence, legal_actions, change_logs, review_events, watchlists, recovery_tasks, alert_consents, app_private.staff_roles, app_private.feature_flags.
  - RLS: 익명·일반 사용자는 공개 포인터가 가리키는 승인 리비전만 조회. 사용자 데이터는 본인 행만. 수집기 역할 `pr_collector`는 `ingest.submit_draft()` 실행만 가능.
  - 승인 트랜잭션: `approve_revision`/`reject_revision`/`unpublish_incident` — 관리자 역할(staff_roles) + MFA(aal2) 확인, 승인 조건(공식 출처 등) 재검사, 낙관적 동시성, review_events 기록.
  - Append-only 트리거: 출처·근거·이력은 소유자도 수정·삭제 불가.
- seed 적재: `scripts/load_seed.py` — 스키마 검증 후 수집기 권한으로 5건을 NEEDS_REVIEW 비공개 초안으로 적재. 재실행해도 중복 없음.
- 웹앱: Next.js 16.5 · TypeScript strict · Tailwind 4.
  - `/` 게시된 사건 목록, `/incidents/[slug]` 승인본 상세(상태 3종 분리, 날짜 분리, 규모·근거, 출처, 공공 구제 기관), 미게시 slug는 찾을 수 없음 + noindex, sitemap은 승인본만.
  - `/login` 비밀번호 없는 이메일 코드/링크 로그인, `/admin` 검수 대기열·리비전 검수·승인/반려, `/admin/mfa` TOTP 등록·인증.
  - 외부 링크 https·공개 호스트 검증, noreferrer. 보안 헤더. 웹앱에 비밀 키 없음.
- CI: `.github/workflows/privacy-recovery.yml` (lint·typecheck·unit·build / 계약 검증·seed dry-run·DB 테스트 on postgres:17).

## 1일차 이후 추가 (2026-12-07, "오늘 배포" 준비 중 만든 것)
- `/admin` 게시 중인 사건 목록과 게시 중단(사유 필수, 기록 남음). DB 함수는 1일차에 있었고 화면을 붙였다.
- 로그인은 관리자 전용: 대시보드에서 만든 계정만 로그인, 가입 차단, 주소 등록 여부를 드러내지 않는 응답.
- `/privacy` 개인정보 처리방침 초안(v0.1 기준: 일반 방문자 개인정보 미수집). 운영자·보호책임자·연락처는 환경 변수(`OPERATOR_NAME`, `PRIVACY_OFFICER`, `CONTACT_EMAIL`)로 받아 저장소에 넣지 않는다. 푸터에 처리방침·문의 링크, 사건 페이지에 정정 요청 메일 링크.
- 운영 빌드 안전장치 `config/deploy-guard.ts`, 검색 노출 스위치 `SITE_INDEXING`(기본 차단), `vercel.json`(서울 icn1).
- `supabase/seed.sql` + `scripts/build_seed_sql.py`: 로컬 도구 없이 Supabase SQL Editor로 비공개 초안 5건 적재.
- DEPLOY.md: Supabase·Vercel 배포 순서(보류 표시).
- 만들었다가 뺀 것: 보안 자가 점검 체크리스트(비밀번호·2단계 인증·스미싱)와 완료 익명 집계. v0.2에서 "비밀번호 보안 관리 삭제"로 정해져 커밋하지 않았다(D22).

## 검증 결과 (2026-12-07, 이 개발 환경)
| 검사 | 명령 | 결과 |
|---|---|---|
| JSON 계약(인계 원본) | `python tests/validate.py` | PASS 5건 |
| seed 검증 | `python scripts/load_seed.py --dry-run` | valid 5건 |
| RLS·권한·승인·seed.sql | `TEST_DATABASE_URL=... python -m pytest tests/db` | 118 passed (PostgreSQL 16; CI는 postgres:17) |
| 미승인 공개 차단 | 위 DB 테스트 중 익명/일반/메타데이터 위조/MFA 미완료 관리자 × 9개 공개 테이블 | 모두 0행 |
| 테스트 자체 검증 | 정책을 일부러 약화(리비전 전체 공개, MFA 조건 제거) | 각각 5개·9개 테스트 실패로 탐지 후 원복 |
| Lint | `npm run lint` | 오류 0 |
| Typecheck | `npm run typecheck` | 오류 0 |
| Unit | `npm test` | 10 passed (URL 검증, 비밀 키 부재, .env.example 이름만, 배포 안전장치 5건) |
| 배포 안전장치 | `VERCEL_ENV=production next build` (설정 없음) / `NEXT_PUBLIC_…KEY=sb_secret_…` | 둘 다 빌드 중단, 메시지에 변수 이름만 출력 |
| 화면 끝까지 확인 | 로컬 PostgreSQL + PostgREST 대용 스크립트(익명 역할로 실행, 커밋하지 않음)에 seed.sql 적재·가비아·한국전력 승인 → 빌드 → 휴대폰 화면 크기 브라우저 | 목록·상세에 승인한 2건만, 미승인 slug는 찾을 수 없음 화면, `/privacy` 운영자 정보 표시, 로그아웃 상태 `/admin` → `/login`, robots 전체 차단 |
| Build | `npm run build` | 성공 (Supabase 미설정 상태) |
| 빌드 결과 HTTP 확인 | `next start` 후 curl | `/admin`·`/login` noindex, 미게시 slug noindex, robots·sitemap·보안 헤더 정상 |

seed 승인 가능 여부(DB 판정): 한국전력·가비아 = 승인 조건 충족(내용 검수는 사람이 해야 함), 삼성증권·한국투자저축은행·네이트 = 공식 출처 없음으로 승인 불가.

## 실행하지 못한 검증과 이유
- 실제 Supabase(Auth·PostgREST·이메일·MFA)를 거친 동작: Supabase 프로젝트·키가 없고 이 환경에 Docker가 없어 로컬 Supabase도 실행 불가. 연결 후 확인 방법: README "Supabase 연결" 1~6 → `npm run dev` → `/login` 로그인 → `/admin/mfa` → `/admin`에서 가비아 승인 → 로그아웃 상태로 `/incidents/gabia-2026-09` 표시, `/incidents/samsung-securities-2026-11` 미표시 확인.
- 로컬 PostgREST로 앱→RLS 경로 확인: 외부 실행 파일 다운로드가 이 환경의 권한 정책으로 차단되어 실시하지 않음.
- PostgreSQL 17: 로컬은 16에서만 실행. CI(postgres:17)에서 첫 PR 때 확인.
- 관리자 화면(로그인·MFA·승인·게시 중단)을 브라우저로 끝까지 누르는 확인: 실제 Supabase Auth가 있어야 해서 못 했다. 승인·게시 중단 자체는 DB 테스트로 확인했다.

## 다음 작업 (v0.2 기준, 제안 — 사용자 결정 필요)
1. 법률사무소 미팅 준비: v0.2 인터뷰 질문(광고와 업무관리 기술 각각의 지불 의사, 가격 가설 5종, 법적 우려), 합성 데이터 시연(보상 기회 페이지, 피해보상 관리함, 전용 사건 접수 페이지). SALES_PLAYBOOK.md는 v0.1 기준이라 v0.2에 맞춰 고쳐야 한다("포털 유입을 판매하지 않는다"는 문장이 광고 상품과 충돌).
2. 변호사 검토용 질문 목록: LEGAL_COMPLIANCE.md "v0.2 검토 쟁점".
3. v0.2 데이터 모델(미결정, 미구현): `legal_actions` → 보상 기회(유형: 기업 자체 보상·분쟁조정·공동소송 모집·개별 손해배상, 신청 조건, 필요 서류, 비용, 마감, 공식 URL), `recovery_tasks` → 신청 단계 6종(조건 확인 → 공식 피해 확인 → 서류 준비 → 직접 신청 → 접수 확인 → 결과·지급 확인), 수령액은 사용자 입력(청구액과 구분). 이용자의 사건 참여·진행 정보는 법무법인에 제공하지 않는다.
4. seed 후속 검수(v0.1과 동일): 삼성증권·한국투자저축은행·네이트는 공식 공지 필요, 한국전력은 확정 여부 재판단.
5. 이용자 로그인·알림을 열 때: 별도 SMTP, 알림 동의·철회, 처리방침 개정(v0.2는 계정·진행 상태·수령액을 처리하게 된다).

## 차단 조건
승인 없는 공개 금지; 실데이터 처리 및 법무법인 목록/광고/결제 도입 전 법률·보안 검토. 미완료 기능을 세일즈에서 구현 완료라고 표현 금지.
