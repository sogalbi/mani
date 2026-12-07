# CURRENT_STATUS
기준: 2026-12-07 KST, ROADMAP 1일차 종료.

## 완료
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

## 검증 결과 (2026-12-07, 이 개발 환경)
| 검사 | 명령 | 결과 |
|---|---|---|
| JSON 계약(인계 원본) | `python tests/validate.py` | PASS 5건 |
| seed 검증 | `python scripts/load_seed.py --dry-run` | valid 5건 |
| RLS·권한·승인 | `TEST_DATABASE_URL=... python -m pytest tests/db` | 115 passed (PostgreSQL 16) |
| 미승인 공개 차단 | 위 DB 테스트 중 익명/일반/메타데이터 위조/MFA 미완료 관리자 × 9개 공개 테이블 | 모두 0행 |
| 테스트 자체 검증 | 정책을 일부러 약화(리비전 전체 공개, MFA 조건 제거) | 각각 5개·9개 테스트 실패로 탐지 후 원복 |
| Lint | `npm run lint` | 오류 0 |
| Typecheck | `npm run typecheck` | 오류 0 |
| Unit | `npm test` | 5 passed (URL 검증, 비밀 키 부재, .env.example 이름만) |
| Build | `npm run build` | 성공 (Supabase 미설정 상태) |
| 빌드 결과 HTTP 확인 | `next start` 후 curl | `/admin`·`/login` noindex, 미게시 slug noindex, robots·sitemap·보안 헤더 정상 |

seed 승인 가능 여부(DB 판정): 한국전력·가비아 = 승인 조건 충족(내용 검수는 사람이 해야 함), 삼성증권·한국투자저축은행·네이트 = 공식 출처 없음으로 승인 불가.

## 실행하지 못한 검증과 이유
- 실제 Supabase(Auth·PostgREST·이메일·MFA)를 거친 동작: Supabase 프로젝트·키가 없고 이 환경에 Docker가 없어 로컬 Supabase도 실행 불가. 연결 후 확인 방법: README "Supabase 연결" 1~6 → `npm run dev` → `/login` 로그인 → `/admin/mfa` → `/admin`에서 가비아 승인 → 로그아웃 상태로 `/incidents/gabia-2026-09` 표시, `/incidents/samsung-securities-2026-11` 미표시 확인.
- 로컬 PostgREST로 앱→RLS 경로 확인: 외부 실행 파일 다운로드가 이 환경의 권한 정책으로 차단되어 실시하지 않음.
- PostgreSQL 17: 로컬은 16에서만 실행. CI(postgres:17)에서 첫 PR 때 확인.
- 화면 스크린샷 검수: 1일차는 기능 위주라 실시하지 않음(3일차 UI 작업 때).

## 미완료 / 다음 작업
- 2일차(ROADMAP): 허용 출처 수집기(WATCHER/VERIFIER/UPDATER, Python, `pr_collector` 계정 사용), 중복·충돌 검수 큐, 재시도 제한·실패 격리·로그 민감정보 제거.
- seed 후속 검수: 삼성증권·한국투자저축은행·네이트는 기업/기관 공식 공지 확보 필요. 한국전력은 incident_status가 CONFIRMED인데 근거가 "조사 착수" 발표뿐이라 검수자가 확정 여부를 다시 판단해야 함.
- 3일차: 검색, 상세 화면 디자인(shadcn/ui 도입), 모바일 점검. 4일차: `/my-recovery` 체크리스트·관심 등록 화면, 알림 동의/철회. 5일차: 정정 요청 흐름, 게시 중단 화면(DB 함수 `unpublish_incident`는 있음), Article JSON-LD, CSP 헤더.
- `supabase/config.toml` 미포함: `npx supabase init`으로 생성(README).
- 미완료(인계 시점과 동일): 공식 링크 최종 검수, 실제 알림, 법률 자문, 법무법인 제휴, 배포 및 결제.

## 차단 조건
승인 없는 공개 금지; 실데이터 처리 및 법무법인 목록/광고/결제 도입 전 법률·보안 검토. 미완료 기능을 세일즈에서 구현 완료라고 표현 금지.
