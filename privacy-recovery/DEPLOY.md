# DEPLOY — 배포 순서

> **보류 (2026-12-07):** 사업 정의가 v0.2 "내보상찾기"(피해보상 기회 발굴·청구 지원)로 바뀌어 v0.1 정보 포털의 공개 배포를 멈췄다(DECISIONS.md D19).
> 아래 절차는 v0.2 화면이 준비되거나 법무법인 미팅용 시연 주소가 필요할 때 그대로 쓴다.

계정이 필요한 작업이라 사용자가 직접 진행한다. 순서대로 하면 약 40분이 걸린다.
대시보드 메뉴 이름은 Supabase·Vercel 화면 개편에 따라 조금 다를 수 있다.

## 먼저 알아둘 것

- **배포와 출시는 다르다.** 배포하면 주소가 생기지만 검색 노출은 꺼져 있다(`SITE_INDEXING` 미설정 → robots.txt 전체 차단, 모든 페이지 noindex).
  LEGAL_COMPLIANCE.md는 출시 전 국내 변호사 검토를 요구한다. 검토 뒤에 검색 노출을 켜고 홍보한다(8단계).
  검토 전에 링크를 공유할지는 운영자가 판단한다.
- **공개되는 사건은 관리자가 2단계 인증 상태에서 승인한 것뿐이다.** 지금 승인 조건을 충족하는 것은 가비아와 한국전력 두 건이다.
  나머지 세 건은 공식 출처가 없어 DB가 승인을 거부한다.
- **일반 이용자는 아직 로그인하지 않는다.** 로그인은 검수 관리자 전용이고, 관리자 계정은 Supabase 대시보드에서만 만든다.
- **웹앱에는 비밀 키를 넣지 않는다.** 운영 빌드는 secret/service_role 키, DB 비밀번호가 환경 변수에 있거나 필수 값이 빠지면 스스로 멈춘다(`config/deploy-guard.ts`). 오류 메시지에는 변수 이름만 나오고 값은 나오지 않는다.

준비물: Supabase 계정, Vercel 계정(GitHub 로그인), 휴대폰 OTP 앱(Google Authenticator 등).
정해 둘 값: 운영자 이름 또는 상호, 개인정보 보호책임자 이름, 문의용 이메일 주소.

## 1. 코드 반영 — GitHub (1분)

PR #13의 CI가 통과한 것을 확인하고 병합한다. 저장소 기본 브랜치(`ccr-bc37d147-85gn25`)가 Vercel의 운영 브랜치가 된다.
병합 전에 먼저 띄워 보려면 3단계에서 Vercel의 Production Branch를 `ccr-8bf1ff9d-hrcmwy`로 바꾼다.

## 2. Supabase 프로젝트 — DB 만들기 (10분)

1. supabase.com → New project. Region은 **Northeast Asia (Seoul)**. 다른 리전을 고르면 `/privacy`의 저장 위치 문구(`src/app/privacy/page.tsx`의 `DATABASE_REGION`)도 바꿔야 한다.
   DB 비밀번호는 비밀번호 관리자에만 저장한다. 웹앱에는 쓰지 않는다.
2. SQL Editor → New query. GitHub에서 아래 파일을 열고 Raw 화면의 내용을 전부 복사해 붙여넣은 뒤 Run 한다. 파일마다 따로, 이 순서로 실행한다.
   1. `privacy-recovery/supabase/migrations/20261207000000_init_schema.sql`
   2. `privacy-recovery/supabase/seed.sql` → 마지막 결과 표가 5행이고 모두 `NEEDS_REVIEW`, `published = false`이면 정상이다.

   권한 회수(revoke) 때문에 "destructive operation" 경고가 나오면 그대로 실행한다.
   나중에 Supabase CLI를 쓰게 되면 `npx supabase migration repair --status applied 20261207000000`으로 이미 적용했음을 표시한다.
3. Project Settings → API Keys에서 **Project URL**과 **Publishable key**(`sb_publishable_…`)를 복사한다. Publishable key가 없는 프로젝트는 legacy `anon` public 키를 쓴다.
   **Secret key와 `service_role` 키는 어디에도 복사하지 않는다.**
4. Data API의 노출 스키마(Exposed schemas)는 기본값(`public`, `graphql_public`)으로 둔다. `app_private`, `ingest`는 추가하지 않는다.

## 3. Vercel 프로젝트 — 웹앱 올리기 (10분)

1. vercel.com → Add New → Project → GitHub 저장소 `sogalbi/mani`를 Import 한다.
2. **Root Directory: `privacy-recovery`**. Framework는 Next.js로 자동 인식된다. 서버 함수는 서울 리전에서 실행된다(`vercel.json`).
3. Environment Variables(Production)를 입력한다.

   | 이름 | 값 |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | 2-3의 Project URL |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 2-3의 Publishable key |
   | `NEXT_PUBLIC_SITE_URL` | `https://<프로젝트 이름>.vercel.app` (끝에 `/` 없이) |
   | `OPERATOR_NAME` | 운영자 이름 또는 상호 |
   | `PRIVACY_OFFICER` | 개인정보 보호책임자 이름 |
   | `CONTACT_EMAIL` | 문의·정정 요청을 받을 이메일 |

   `SITE_INDEXING`은 넣지 않는다(검색 차단 유지). 이 값들은 저장소에 커밋하지 않는다. 저장소가 공개 상태다.
4. Deploy를 누른다.
   - 빌드가 `Deployment blocked by config/deploy-guard.ts`로 멈추면, 메시지에 나온 변수를 고친 뒤 다시 배포한다.
   - **Vercel의 Supabase 연동(Integration)은 쓰지 않는다.** 연동하면 secret 키와 DB 비밀번호가 웹앱 환경 변수에 들어가서 빌드가 막힌다. 키는 위 표대로 직접 넣는다.
5. Settings → Domains에서 실제 주소를 확인한다. `NEXT_PUBLIC_SITE_URL`과 다르면 값을 고치고 Deployments → Redeploy 한다.

## 4. Supabase 인증 설정 (5분)

1. Authentication → URL Configuration
   - Site URL: 서비스 주소(예: `https://<프로젝트 이름>.vercel.app`)
   - Redirect URLs: `https://<서비스 주소>/**`
2. Authentication → Sign In / Providers
   - Email 로그인: 켬
   - **Allow new users to sign up: 끔**. 관리자만 로그인하고, 관리자 계정은 대시보드에서 만든다.
3. Authentication → Emails → **Magic Link** 템플릿에 코드와 링크를 함께 넣는다.

   ```html
   <h2>내정보지킴 관리자 로그인</h2>
   <p>인증 코드: <strong>{{ .Token }}</strong></p>
   <p><a href="{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=email">이 링크로 로그인</a></p>
   ```

   템플릿을 바꿀 수 없으면 기본 메일의 로그인 링크를 **로그인을 요청한 그 브라우저에서** 누르면 된다.
4. Authentication → Multi-Factor: TOTP가 켜져 있는지 확인한다(기본값). 관리자 승인은 MFA 세션에서만 된다.
5. Supabase 기본 메일 발송은 시간당 발송 수가 적고, 프로젝트 팀원 주소로만 보낼 수 있다. 관리자 이메일은 Supabase 계정 주소(또는 조직 팀원 주소)로 한다.
   일반 이용자 메일 알림을 시작할 때 별도 SMTP를 설정한다.

## 5. 최초 관리자 등록 (5분)

1. Authentication → Users → Add user → Create new user. 관리자 이메일을 넣고 **Auto Confirm User**를 체크한다.
   비밀번호 칸이 필수라면 아무도 모르는 긴 무작위 값을 넣는다. 로그인에는 쓰지 않는다.
2. SQL Editor에서 관리자 역할을 준다. 사용자 메타데이터로는 관리자가 되지 않는다.

   ```sql
   insert into app_private.staff_roles (user_id, role, note)
   select id, 'admin', '최초 관리자' from auth.users where email = '관리자@이메일주소';
   ```

   결과가 `INSERT 0 1`이 아니면 이메일 주소를 확인한다.
3. `<서비스 주소>/login`에서 이메일 → 6자리 코드(또는 메일 링크) → `/admin/mfa`에서 OTP 앱을 등록한다 → `/admin`으로 이동한다.

## 6. 첫 게시 — 사람이 판단한다 (10분)

- `/admin` 대기열에서 가비아와 한국전력만 "승인 조건 충족"으로 나온다. **원문 출처를 직접 열어** 날짜·규모·유출 항목을 대조한 뒤 승인한다.
- 한국전력은 상태가 "유출 확정(CONFIRMED)"인데, 근거는 "조사 착수" 발표뿐이다. 확정으로 볼 수 없으면 반려하고 사유를 남긴다. 고친 리비전은 수집기 경로로 다시 제출한다(2일차 작업).
- 삼성증권, 한국투자저축은행, 네이트는 승인 버튼이 비활성이다. 기업·기관의 공식 공지를 확보한 뒤 새 리비전으로 제출한다.
- 잘못 게시했으면 `/admin` → 게시 중인 사건 → 게시 중단을 누른다. 사유가 기록되고 곧바로 내려간다.

## 7. 배포 확인 — 로그아웃 상태(시크릿 창)에서 (5분)

- [ ] `/`에 승인한 사건만 보인다
- [ ] `/incidents/<승인한 slug>`에 상세 내용, 출처, 공공 구제 기관이 보인다
- [ ] `/incidents/samsung-securities-2026-11`은 "찾을 수 없음"이다
- [ ] `/privacy`에 운영자, 보호책임자, 연락처가 보인다
- [ ] `/robots.txt`가 `Disallow: /`다(검색 차단 상태)
- [ ] `/admin`에 로그아웃 상태로 들어가면 로그인 화면으로 이동한다

문제가 있으면 Vercel → Deployments에서 이전 배포로 Instant Rollback 하거나, 6단계의 게시 중단을 쓴다.

## 8. 출시 — 검색 노출과 홍보 (변호사 검토 뒤)

1. LEGAL_COMPLIANCE.md에 따라 국내 변호사에게 화면, `/privacy` 처리방침, 홍보 문구를 검토받는다.
   `/privacy`는 코드가 실제로 하는 일을 기준으로 작성한 초안이다.
2. 검토가 끝나면 Vercel 환경 변수에 `SITE_INDEXING=on`을 추가하고 Redeploy 한다. 그다음 검색엔진(Google Search Console, 네이버 서치어드바이저)에 `/sitemap.xml`을 제출한다.
3. 홍보 문구에서 보상·승소 보장, 확인되지 않은 수치, 아직 없는 기능(알림, 법무법인 연결 등)을 말하지 않는다.
