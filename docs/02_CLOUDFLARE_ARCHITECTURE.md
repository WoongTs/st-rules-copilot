# 02. Cloudflare Architecture

## 배포 형태

하나의 Cloudflare Worker가 API, OAuth, MCP, GPT Actions와 Vite 정적 assets를 제공한다.

```text
Browser ───────────────┐
Claude Remote MCP ─────┼─> Cloudflare Worker ─> SmartThings REST API
ChatGPT GPT Actions ───┘           │
                                   ├─ OAuth Provider + OAUTH_KV
                                   ├─ ConnectionGate Durable Object
                                   ├─ RuleReviews Durable Object
                                   └─ APP_KV
```

`worker/wrangler.jsonc`의 assets binding은 `frontend/dist`를 제공하고, API·OAuth·MCP
경로는 `run_worker_first`로 Worker 코드에 먼저 전달한다. 공개 repo에서는
`worker/wrangler.example.jsonc`를 복사해 환경별 binding을 설정한다.

## 런타임 책임

### Worker

- Hono 기반 web/action/oauth route
- 공식 Workers OAuth Provider의 authorize/token/register/revoke 처리
- MCP Streamable HTTP 요청과 tool adapter
- SmartThings REST 호출, 오류 매핑, pagination
- Rule reference 검색과 JSON 참조 점검
- Rule write 전후 조회와 결과 envelope 구성

### ConnectionGate Durable Object

`connectionId`마다 하나의 SQLite Durable Object를 사용한다.

- 암호화된 PAT와 만료 시각 저장
- 24시간 만료 alarm과 물리 삭제
- 연결 활성/inactive 상태
- OAuth consent CSRF nonce와 요청 hash 결합
- reconnect ticket nonce의 원자적 소비
- reset 시 SmartThings 접근을 즉시 차단하는 강한 일관성 경계

OAuth Provider의 KV grant가 아직 전파 중이어도 ConnectionGate가 inactive면 SmartThings
자원 접근은 허용하지 않는다.

### Workers KV

- `OAUTH_KV`: 공식 OAuth Provider가 관리하는 client, code, grant, token 기록
- `APP_KV`: 공개 Rule 생성 성공 counter 같은 비권한 데이터

PAT는 KV에 저장하지 않는다. 검색 가능한 실행 이력과 draft store가 필요해질 때만 D1을
검토한다.

## 공개 HTTP 표면

### Web/API

```text
POST   /api/session
POST   /api/session/reset
POST   /api/smartthings/connect
GET    /api/smartthings/status
GET    /api/smartthings/locations
GET    /api/smartthings/devices?locationId=...
GET    /api/smartthings/rules?locationId=...
GET    /api/smartthings/rules/:ruleId?locationId=...
GET    /api/rule-references
GET    /api/rule-references/:referenceId
GET    /api/public/metrics
DELETE /api/smartthings/token
```

`/api/session`은 `{ "ok": true }`, `/api/session/reset`은
`{ "ok": true, "connected": false }`만 반환한다. 임의 `connectionId`는 응답 JSON에
노출하지 않고 HttpOnly cookie로만 전달한다.

### AI clients

```text
POST /mcp
DELETE /mcp          (카드 연결 세션 종료)
POST /mcp/beta       (선택 기능)
DELETE /mcp/beta     (카드 연결 세션 종료)
GET  /action/openapi.json
GET/POST /action/*
```

정확한 Actions endpoint와 MCP tool 계약은 `04_MCP_AND_ACTION_CONTRACTS.md`가 설명한다.

### OAuth

authorization server metadata와 protected resource metadata는 표준 `.well-known` 경로로
제공한다. 애플리케이션 동의 화면은 다음 경로를 사용한다.

```text
GET  /oauth/authorize
POST /oauth/continue
POST /oauth/authorize/approve
```

GET은 동의 화면을 표시하거나 PAT 설정으로 이동한다. cookie/PAT가 없으면 검증된
원래 요청을 10분짜리 암호화 continuation에 보관하고 같은 origin의
`/connect#oauth_continue=...`로 이동한다. PAT 저장 후 `/oauth/continue`에 form body로
제출하면 원래 동의 화면으로 돌아간다. continuation은 브라우저 connection과 origin에
묶이며 client·redirect·scope·PKCE를 다시 검증한다. 승인은 기존 일회성 nonce를 검증하는
`/oauth/authorize/approve` POST에서만 완료한다.

## OAuth client 정책

- 기본 scope `smartthings:rules`는 조회와 관리 권한을 함께 표시한다. 베타를 켠 환경에서만 별도 관리 범위 `smartthings:rules:beta`를 추가로 광고한다.
- public client는 authorization code + PKCE S256이 필수다.
- `plain` PKCE와 implicit flow는 client 종류와 관계없이 거부한다.
- `client_secret_basic` 또는 `client_secret_post`로 인증하는 confidential client는
  GPT Actions 호환을 위해 PKCE를 생략할 수 있다.
- confidential client의 secret과 exact redirect URI는 code 교환 시 다시 검증한다.
- access token은 1시간이고 refresh token과 grant는 최대 30일이다.
- MCP의 동적 클라이언트 등록(DCR)은 최초 1년이다. 승인 코드나 refresh token 교환에
  성공하면 등록 만료 시각을 그때부터 1년으로 연장한다.
- HTTPS Client ID Metadata Document(CIMD)를 지원하고 DCR도 계속 제공한다.
- 고정 GPT Actions 클라이언트는 만료일 없이 사전 등록한다. Worker는 등록과 배포 설정의
  일치 여부를 확인하고 사용자 승인 요청에서 등록을 수정하지 않는다.
- 기존 자체 OAuth 형식과의 dual-stack 또는 token bridge는 두지 않는다.

Claude 같은 MCP 클라이언트는 CIMD 또는 DCR과 S256을 사용할 수 있다. GPT Actions는 고정
confidential client를 사용한다. 이 차이는 OAuth adapter 경계에만 있고 MCP/Action 도구
계약이나 SmartThings write 안전 동작은 동일하다.

## 연결 식별과 삭제

브라우저는 최대 30일의 HttpOnly `st_rule_copilot` cookie로 임의 `connectionId`를
유지한다. PAT나 OAuth token은 cookie/localStorage에 넣지 않는다.

- SmartThings 연결 해제: PAT만 삭제하고 OAuth grant와 browser connection은 유지
- PAT 재등록: 기존 AI 승인을 재사용
- 연결 초기화: ConnectionGate를 먼저 inactive로 만들고 PAT/reconnect nonce를 지운 뒤
  OAuth grant를 폐기하고 새 `connectionId` 발급
- PAT 없음·만료 또는 SmartThings의 401 거부: 10분짜리 opaque reconnect URL로 기존
  AI 연결에 PAT를 다시 저장

reconnect URL은 `/connect#reconnect=...` 형식을 사용한다. URL fragment는 HTTP 요청과
Workers invocation log에 전달되지 않는다. browser는 탭의 sessionStorage에 복구 정보를
보관한 후 주소창에서 제거하며 새로고침에도 같은 대상과 기한을 유지한다. 저장소가
차단되면 fragment를 유지한다. 성공·취소·만료 시 임시 token을 정리하고 만료·완료 상태는
일반 연결 화면으로 명시적으로 이동할 때까지 표시한다. PAT는 이 저장소에 넣지 않는다.
서버는 reconnect ticket을 JSON body로만 받으며 구형 query 형식은 해석하지 않는다.
잘못된 새 PAT는 기존 ticket을 소비하지 않고, ticket 발급 실패를 일반 `/connect`로
대체하지 않는다.

## 공개 요청 보호

Cloudflare 기본 DDoS 방어는 그대로 사용한다. 애플리케이션 제한은 일반 조회가 아니라
정상 요청 형태로 서버 또는 SmartThings 자원을 반복 소비하는 경우만 대상으로 한다.

- 세션 생성·초기화, PAT 연결, OAuth 등록·token·이어하기·승인 POST: 행위자별 30회/분
- 세션 초기화와 PAT 연결: 같은 제한에 IP+route 보조 bucket을 추가해 cookie 회전을 제한
- OAuth token: browser cookie보다 OAuth client ID를 actor로 우선 사용
- SmartThings Rule write와 reconnect ticket 발급: connection별 합산 10회/분
- 초과: HTTP 429, `Retry-After: 60`, `Cache-Control: no-store`
- 일반 page, 상태·location·device·rule 조회: 애플리케이션 제한 없음

본문은 OAuth/라우터보다 먼저 실제 stream 크기까지 검사한다.

| 요청 | 최대 본문 |
| --- | ---: |
| PAT 연결 | 16 KiB |
| OAuth | 64 KiB |
| GPT Actions | 512 KiB |
| MCP | 1 MiB |
| 그 밖의 body 포함 요청 | 64 KiB |

초과 요청은 처리기에 전달하지 않고 HTTP 413 `PAYLOAD_TOO_LARGE`로 종료한다. OAuth와
MCP는 각 protocol 형식의 오류 body를 사용한다.

## SmartThings 호출 경계

- 모든 Rules 호출에 저장된 PAT를 사용한다.
- list endpoint는 `_links.next.href`를 따라 모든 page를 합친다.
- pagination link는 HTTPS, configured API exact origin과 최초 요청의 동일 collection path만
  허용한다. SmartThings가 `/v1/devices`의 다음 링크를 `/devices`처럼 versionless 동등
  경로로 반환하면 configured `/v1` 경로로 정규화한 뒤 요청한다.
- list는 최대 100 page와 10,000 item, 응답 본문은 요청당 2 MiB로 제한한다.
- SmartThings 401/403/429를 안정적인 애플리케이션 오류로 매핑한다.
- write는 실행 전 필요한 Rule을 조회하고 실제 변경 요청 뒤 한 번만 같은 PAT로
  readback한다.
- 생성 성공 counter는 readback 확인 뒤 best-effort로 증가하며 counter 실패가 write
  결과를 바꾸지 않는다.

## 로그와 응답 header

Workers Logs는 활성 상태로 유지하지만 자동 invocation log는 실제 config와 공개 예시에서
명시적으로 끈다. 현재 Worker는 의도적인 custom 운영 로그를 출력하지 않는다.

session, SmartThings API, Actions, MCP, OAuth 응답은 `Cache-Control: no-store`를 사용한다.
정적 자산은 `_headers`로 frame 차단, MIME sniffing 차단, referrer policy와 최소
permissions policy를 적용한다.

## 배포 설정

### MCP Apps 편집기와 기존 베타 경로

환경별 변수 `MCP_BETA_ENABLED`가 문자열 `true`일 때만 베타 경로와 전용 보호 리소스 메타데이터를 연다. 생략하거나 끄면 둘 다 404를 반환한다. 기존 `/mcp/*`와 `/.well-known/*`는 Worker가 먼저 처리한다.

연결 안내는 항상 `/mcp`를 제시한다. 기존 `smartthings:rules` 권한을 유지하며 두 원격 MCP 경로는 같은 편집 도구를 사용한다. OAuth 초기화 시 카드 지원 여부를 세션에 기록한다. 카드 미지원 환경과 정식 경로의 세션 없는 단일 도구 요청도 텍스트로 원본과 수정안을 검토할 수 있다. 브라우저 쿠키만으로는 원격 편집 세션을 시작하거나 사용할 수 없다.

프런트엔드 빌드는 공통 편집기를 단일 HTML로 묶어 `dist/mcp/beta/card.txt`에 쓴다. Worker는 카드 리소스를 읽을 때만 ASSETS 바인딩으로 파일을 읽는다. 직접 요청은 차단하고 잘못된 자산이나 웹앱 기본 문서를 카드로 보내지 않는다. 앱 빌드에 시험 자료는 필요하지 않다.

요청마다 MCP 서버와 전송 객체를 만든다. 경로별 OAuth 범위와 세션 ID를 함께 해시해 정식·베타·이전 조회 전용 세션을 구분한다. 초기화 시 협상 결과만 기존 연결별 ConnectionGate의 SQLite에 보관한다. 한 연결에 최대 24개까지 유지하며 기존 만료 알람을 공유한다. 새 바인딩은 필요하지 않다.

### 공통 설정

공개 Wrangler 예시는 기본 Worker 하나의 KV namespace, Durable Object storage,
encryption secret, OAuth client만 설정한다. 공개 설계 문서는 코드 계약만 설명하며 실제
resource ID, deployment version, live 검증 원문은 포함하지 않는다.

## 실험실 편집기 HTTP와 저장소

`RuleReviews`는 연결별 SQLite Durable Object다. 검토 원본·최종 Rule·PAT 세대·결과를 최대 10분, 연결당 20개 보관하고 PAT 재등록·해제·초기화 시 삭제한다. 동일 검토는 한 번만 쓰기를 시작한다. 공유 초안 저장소나 AI 승인 수단은 아니다.

| 경로 | 역할 |
| --- | --- |
| GET /api/editor/session | 불투명 연결 scope·credential, 연결 여부·만료 시각 |
| GET /api/editor/devices?locationId=… | 편집용 기기 목록·최소 아이콘 정보 |
| GET /api/editor/modes?locationId=… | 선택한 장소의 모드 ID와 표시 이름. 브라우저 연결로만 조회 |
| GET /api/editor/rules?locationId=… | 편집용 룰 목록·최소 아이콘 대상 |
| GET /api/editor/capability-context | 지정 기기·컴포넌트·기능의 편집 정보만 조회 |
| POST /api/editor/reviews | 원본·초안 검증과 불변 검토 생성 |
| GET /api/editor/reviews/:id | 결과 조회·불확정 상태 읽기 확인 |
| POST /api/editor/reviews/:id/apply | 검토본의 기존 Rule 수정 |

Editor 경로는 browser cookie 전용이며 bearer/OAuth 접근을 거부한다. POST는 same-origin Origin, JSON Content-Type, `X-Editor-Intent: review-rule`을 검사한다. session의 scope·credential은 수명 구분용이며 raw 연결 ID나 인가 토큰이 아니다. 기존 MCP/Actions 계약은 유지한다.

공통 UI·초안 연산은 `frontend/src/editor`에 두며 웹 HTTP/결과 ID 저장은 adapter로 주입한다. 로컬 개발 진입부는 같은 소스를 사용하고 private 파일을 공개 번들에서 가져오지 않는다.
