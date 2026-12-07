# 내정보지킴 v0.1 — 개발 인계 패키지
작성 기준: 2026-12-07 KST. 이 패키지는 실행 가능한 앱이 아닌 설계·데이터·테스트 계약이다.
1. 전체 폴더를 프로젝트 루트에 복사한다.
2. Claude Code에서 START_HERE.md의 지시를 실행한다.
3. JSON 검증: `python -m pip install jsonschema` 후 `python tests/validate.py`.
4. seed는 모두 비공개 검수 후보. 운영 DB에는 관리자 승인 전 노출 금지.
5. 법률 검토, 실제 배포, 수집기, DB 마이그레이션, 제휴는 미완료.
우선순위: 공개정보 포털 → 사용자의 대응 체크리스트 → 독립형 B2B 데모 → 유료계약 검증.

> 위 1~5는 인계 당시(설계 패키지) 안내다. 1일차 개발 이후 현재 상태는 `CURRENT_STATUS.md`, 설계 변경은 `DECISIONS.md` D08 이후를 본다.

---

## 개발 (1일차 이후)

구성: Next.js 16.5 (App Router, Cache Components) · TypeScript strict · Tailwind 4 · Supabase (PostgreSQL/Auth/RLS) · Python 3.11+ 도구.
Node.js 22.18 이상 필요.

```
src/app/                 화면 (/ · /incidents/[slug] · /privacy · /login · /admin · /admin/mfa)
src/lib/                 데이터 조회, 라벨, URL 검증
config/deploy-guard.ts   운영 빌드 차단 규칙 (비밀 키 노출, 필수 설정 누락)
supabase/migrations/     DB 스키마 · RLS · 승인 RPC (Supabase에 그대로 적용)
supabase/seed.sql        SQL Editor용 seed (scripts/build_seed_sql.py가 생성, 비공개 초안 5건)
scripts/load_seed.py     seed를 비공개 검수 초안으로 적재 (수집기 역할로만 기록)
tests/validate.py        JSON 계약 검증 (인계 원본)
tests/db/                RLS·권한·승인 트랜잭션 테스트 (PostgreSQL + Supabase 대체 shim)
```

### 로컬 실행

```bash
npm ci
cp .env.example .env.local   # 값 채우기 (Supabase 미연결이면 비워 두어도 화면은 뜸)
npm run dev                  # http://localhost:3000
```

### 검사

```bash
npm run lint && npm run typecheck && npm test && npm run build
python -m pip install -r requirements-dev.txt
python tests/validate.py
python scripts/load_seed.py --dry-run
# DB 테스트: DB와 역할을 만들 수 있는 PostgreSQL 15+ 계정 필요
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres python -m pytest tests/db
```

PR마다 `.github/workflows/privacy-recovery.yml`이 위 검사를 모두 실행한다(DB 테스트는 postgres:17).

### 배포

**DEPLOY.md**의 순서를 따른다(Supabase SQL Editor + Vercel, 로컬 도구 불필요). 계정 작업이라 사용자가 직접 한다.
seed 파일을 바꾸면 `python scripts/build_seed_sql.py`로 `supabase/seed.sql`을 다시 만든다(DB 테스트가 불일치를 잡는다).

### 수집기 DB 계정 (2일차 수집기를 돌릴 때)

SQL Editor에서 `create role pr_collector_login login password '<긴 무작위 비밀번호>' in role pr_collector;`
이 계정의 Postgres 접속 URL은 수집기 실행 환경의 `COLLECTOR_DATABASE_URL`에만 둔다. 웹앱과 수집기에 service_role 키를 주지 않는다.
그 뒤 `COLLECTOR_DATABASE_URL=... python scripts/load_seed.py`로도 같은 seed를 적재할 수 있다(이미 적재됐으면 변화 없음).

### 데이터가 공개되는 유일한 경로

수집기/AI → `ingest.submit_draft()` (항상 NEEDS_REVIEW, 비공개) → 관리자 검수 화면 → `approve_revision()`
(관리자 역할 + MFA + 공식 출처 등 승인 조건을 DB가 한 트랜잭션 안에서 다시 확인하고 `review_events`에 기록) → 공개 포인터 이동 → 공개 페이지.
