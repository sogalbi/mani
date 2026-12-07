# Claude Code 첫 실행 프롬프트
다음 문서를 먼저 읽어라: CLAUDE.md, LEGAL_COMPLIANCE.md, PROJECT_MASTER.md, ROADMAP.md, DECISIONS.md, schemas/incident.json, CURRENT_STATUS.md.
목표는 1일차 구현이다. 현재 폴더를 확인하고 기존 파일을 보존하라. Next.js App Router + TypeScript + Tailwind 프로젝트를 초기화하고, Supabase migration 및 RLS를 작성하라. 사건 revision/승인 포인터/출처/검수 로그/관심 목록과 대응 체크리스트를 포함하라. 익명은 승인본만 조회, 일반 유저는 자기 데이터만, 수집기는 비공개 초안만 생성, 관리자는 서버 검증 후 승인하도록 구현한다. data/seed_incidents.json 5건을 모두 비공개 상태로 적재하는 스크립트를 작성하라. 관리자 권한은 사용자 입력 메타데이터로 부여하지 마라. .env.example에는 키 이름만 넣고 실제 키를 요청하거나 외부 배포하지 마라. 법무법인 실제 접수·결제·개인정보 증빙 기능은 구현하지 마라.
완료 기준: schema validation, RLS negative tests, 승인되지 않은 데이터의 공개 차단, lint/typecheck/build, 변경 사항 및 다음 작업을 CURRENT_STATUS.md에 기록. 실행 불가 항목은 이유와 검증 명령을 보고하라. 1일차 범위를 넘겨 자동 배포하지 마라.
