# CLAUDE.md
한국어 UI, TypeScript strict, 모바일 우선. 시작 전 PROJECT_MASTER.md, LEGAL_COMPLIANCE.md, DECISIONS.md, ROADMAP.md, schemas/incident.json을 읽는다. 충돌 시 안전 규약 우선.
## 구현 계약
- Next.js App Router, Tailwind, shadcn/ui, Supabase PostgreSQL/Auth/RLS, Vercel, Python 수집기. 지원되는 안정 버전을 확인 후 lockfile 고정. 비밀키 .env.example에는 이름만.
- `/` 검색/목록, `/incidents/[slug]` 공개 승인본만 서버 렌더링/캐시 무효화, `/my-recovery` 로그인 사용자 체크리스트, `/admin` 검수/정정, `/for-law-firms` B2B 독립 데모. 미승인 경로는 공개 API·검색·sitemap·메타데이터에서 제외, 404/noindex 처리.
- JSON schema는 외부 데이터 계약. DB 정규화 migration은 별도 설계: incidents, revisions, sources, claim_evidence, legal_actions, review_events, watchlists, recovery_tasks, alert_consents. 승인본 포인터와 새 초안을 분리. append-only 변경 기록. FK 및 unique 제약, 증거 ID 참조 무결성, 동일 사건 병합 검수.
- 일반 사용자는 본인 체크리스트만, 공개 조회는 승인본만. AI/수집기에는 초안 생성 권한만; 관리자 승인 RPC는 관리자 역할 서버 검사 및 트랜잭션 기록. 서비스키 브라우저 노출 금지. RLS 우회 service_role을 수집기에 제공 금지.
- 상태와 숫자·단위·날짜 의미 분리; 새 자료가 상충하면 자동 덮어쓰지 않고 검수 큐에 보낸다. 승인 시 이전 버전 유지, 변경 전후·근거·검수자·시간 기록. 새 출처는 기존 출처 삭제 불가.
- AI 출력 JSON schema 및 참조 무결성 검증. 실패는 격리, 재시도 제한, idempotency 및 로그 민감정보 제거. AI는 출처를 창작하지 않는다.
- 구현마다 lint/typecheck/test/build 실행, 실패 명시. CURRENT_STATUS.md·DECISIONS.md 갱신. 작업 범위 확대 및 실제 외부 발송·결제·배포는 사용자 승인 후 실행.
