# DECISIONS
D01 사건 확정 여부, 기관 조사 진행, 구제 진행, 편집 승인 상태 분리.
D02 원본 사건마다 UUID, 출처는 안정 UUID로 참조; 배열 인덱스 사용 금지.
D03 JSON은 교환 계약이며 DB는 정규화, 승인된 revision과 초안 분리.
D04 passwordless 인증, 민감 증빙 업로드 없음. 비로그인 조회 우선.
D05 B2B 실데이터 접수 및 법무법인 목록은 법률·보안 승인 전 비활성. 별도 SaaS 데모로 영업.
D06 검색엔진은 승인본만; 조사 단계 공개는 공식 근거와 사람 승인 필요. SSR 자체를 목표로 삼지 않고 정적 생성/재검증도 허용.
D07 최초 5개 사건은 검수 후보로만 seed. 사실의 최신성·공식 링크 확인 후 공개.

## 1일차 개발 결정 (2026-12-07)
D08 스택 고정: Next.js 16.5.0(App Router, create-next-app 기본값인 Cache Components·Partial Prefetching 사용, middleware는 Next 16 명칭인 proxy), React 19.3.1, TypeScript 5.9.3(7.x는 eslint-config-next가 아직 미지원), Tailwind 4.3.3, @supabase/ssr 0.12.7, supabase-js 2.120.0, ESLint 10.16.0. package.json 정확한 버전 + package-lock.json. shadcn/ui는 화면을 본격적으로 만드는 3일차에 도입하고, 1일차 화면은 Tailwind만으로 최소 구성.
D09 수집기(AI) 권한은 Supabase API 역할이 아닌 별도 DB 역할 `pr_collector`(NOLOGIN, BYPASSRLS 없음)로 둔다. 가진 권한은 `ingest.submit_draft(jsonb)` 실행 하나뿐이며 이 함수는 항상 NEEDS_REVIEW 리비전만 만들고 공개 포인터를 건드리지 않는다. 운영자는 이 역할의 멤버인 LOGIN 계정을 따로 만든다. `ingest`·`app_private` 스키마는 Data API에 노출하지 않는다. service_role 키는 웹앱·수집기 모두 쓰지 않는다.
D10 관리자 = `app_private.staff_roles`에 등록 + JWT `aal2`(TOTP MFA 완료). user_metadata·app_metadata·임의 JWT 클레임은 무시한다. 관리자에게도 콘텐츠 테이블 직접 쓰기 권한은 없고 승인/반려/게시중단 RPC로만 바꾼다. 관리자 등록은 DB 소유자(SQL Editor)만 한다.
D11 승인 조건을 DB가 강제한다: 공식 출처(GOV_NOTICE 또는 COMPANY_NOTICE) 1건 이상, `CONFIRMED` 항목은 공식 출처 근거 필수, 모든 항목·구제절차·변경기록에 근거 1건 이상, 규모 숫자에 근거 필수, 이미 승인된 리비전보다 새 번호일 것. 결과적으로 seed 5건 중 언론 보도만 있는 삼성증권·한국투자저축은행·네이트는 공식 공지를 확보하기 전에는 승인되지 않는다(한국전력·가비아만 승인 조건 충족, 내용 검수는 별도).
D12 승인 요청에는 검수자가 화면에서 본 "현재 공개 리비전 ID"를 함께 보낸다. 그 사이 공개본이 바뀌었으면 DB가 거부한다(낙관적 동시성).
D13 Append-only는 권한이 아닌 트리거로도 막는다: 출처·근거·주장·구제절차·변경기록·검수이력은 테이블 소유자도 수정·삭제 불가. 리비전은 검수 상태 전이(DRAFT→NEEDS_REVIEW→APPROVED/REJECTED) 1회만 가능하고 결정된 리비전에는 하위 항목을 추가할 수 없다. 공개 철회는 포인터를 비우고 사유를 review_events에 남긴다.
D14 수집기 제출 규칙: payload의 review_status가 DRAFT여도 NEEDS_REVIEW로 저장해 검수 대기열에 넣는다. is_published=true, APPROVED/REJECTED 제출은 거부. 같은 사건·같은 revision 번호를 같은 내용으로 다시 보내면 무시(idempotent), 다른 내용이면 거부(새 번호 필요). 같은 출처 ID로 다른 내용을 보내면 거부(출처는 불변, 새 ID 사용). JSON 키·타입은 DB에서도 다시 검사한다.
D15 법무법인 노출 기본 차단(D05 구현): LAW_FIRM 출처와 JOINT_LITIGATION 구제 항목은 `law_firm_listing` 플래그(기본 꺼짐)를 켜기 전까지 RLS로 공개 조회에서 빠진다. 플래그는 법률 검토 후 DB 소유자만 켠다.
D16 공개 페이지는 쿠키 없는 anon 클라이언트 + `use cache`(1시간) + 태그로 읽고, 승인 server action에서 `updateTag`로 즉시 갱신한다. 세션 갱신 proxy는 /admin·/login·/auth에서만 돈다. Cache Components 특성상 런타임에 처음 보는 미게시 slug는 HTTP 200 + `noindex` + 찾을 수 없음 화면으로 응답한다(빌드 때 알려진 경로는 404). 검색 노출 차단은 noindex·sitemap 제외로 충족하며, 실제 404 상태코드가 필요해지면 Partial Prefetching 설정을 재검토한다.
D17 이용자 데이터: 체크리스트는 고정 항목 5종(task_key)만 저장하고 자유 입력은 받지 않는다. 관심 등록·체크리스트는 게시된 사건에만 가능. 알림 동의는 이력 방식(철회도 새 행), 사건 알림과 마케팅 동의를 분리. 탈퇴하면 이용자 행은 cascade로 삭제된다.
D18 이 개발 환경에는 Docker가 없어 Supabase 로컬 스택 대신 일반 PostgreSQL + `tests/db/supabase_shim.sql`(API 역할, auth.uid()/auth.jwt(), Supabase 기본 권한 재현)로 RLS를 검증한다. 실제 Supabase Auth/PostgREST를 거친 확인은 프로젝트 연결 후 남은 작업이다.
