# 08. Security and Privacy

## 절대 규칙

- SmartThings Rules API에 SmartApp token을 사용하지 않는다.
- PAT, Authorization header, client secret 및 OAuth token을 로그·오류 응답·일반 API 응답에
  넣지 않는다. OAuth token은 유효한 grant에 대한 표준 token endpoint 성공 응답에서만
  반환한다.
- PAT를 localStorage, sessionStorage, cookie, KV, D1에 평문 저장하지 않는다.
- 공식 GPT/Claude 지침은 최종 변경 내용과 대상을 보여주고 사용자 명시 확인을 받은 뒤 Rule
  write tool을 호출하도록 요구한다. 서버는 외부 AI 채팅의 실제 확인 여부를 독립적으로
  검증하지 않는다.
- readback이 확인하지 못한 write를 성공으로 보고하지 않는다.

## 공개 저장소의 관리자 신원

- private 개발 신원과 공개 관리자 신원을 분리한다. 공개 관리자 commit의 author/committer는
  `WoongTs`의 GitHub noreply 신원을 사용하며, 실제 push 인증 계정도 `WoongTs`여야 한다.
- private export 도구가 새 checkout에 신원 설정과 commit/merge/message/push 훅을 설치한다.
  push 전에 전체 커밋 이력의 원본 신원·서명·공동 작성자와 비공개 파일·값을 검사한다.
- 전용 게시 명령은 선택한 토큰의 로그인과 계정 ID를 GitHub에서 확인하고 같은 토큰을 Git에
  전달한다. 전역 개인 계정으로 fallback하지 않는다. 자격 증명은 파일·일반 로그에 남기지 않는다.
- 공개 일시 중지는 명시적인 재개 지시 전까지 유지한다. 새 export도 기본 잠금 상태다.
- 로컬 훅은 의도적인 우회를 막는 보안 경계가 아니다. 훅 우회와 웹/API를 이용한 우회 게시를
  금지하며, 게시 후 CI 검사는 개인정보 유출 예방을 대신하지 못한다.

## PAT 저장

```text
Browser HTTPS form
→ Worker
→ AES-GCM encryption
→ connection별 ConnectionGate SQLite Durable Object
→ 최대 24시간 alarm 삭제
```

암호화 키는 Worker secret으로만 제공한다. ciphertext에는 version, IV, ciphertext처럼
복호화에 필요한 비밀이 아닌 metadata만 함께 저장한다. alarm과 모든 read 경로는
만료된 PAT ciphertext를 삭제한다.

브라우저의 HttpOnly cookie에는 임의 connection ID만 저장한다. 이 cookie는 최대
30일 유지될 수 있지만 PAT나 OAuth token을 포함하지 않는다.

## OAuth와 ConnectionGate

Cloudflare Workers OAuth Provider가 client registration, authorization code, grant,
access/refresh token을 관리한다. 애플리케이션은 Provider 저장 형식을 다시 구현하지
않는다.

고정 GPT Actions client는 공식 Provider helper로 만료일 없이 사전 등록한다. Worker는
client ID, `client_secret_post`, exact OpenAI callback이 운영 설정과 일치하는지 검사한다.
누락이나 불일치 시 승인을 중단하며 사용자 요청 중 등록을 수정하지 않는다. callback
변경은 운영자가 등록과 배포 설정에 함께 반영한다.

- 정식 scope는 `smartthings:rules`다. 베타는 `smartthings:rules:beta`만 허용한다.
- access token: 1시간
- refresh token과 grant: 최대 30일
- MCP 동적 등록(DCR): 최초 1년, 성공한 승인 코드 또는 refresh token 교환마다 1년 연장
- MCP는 HTTPS CIMD도 지원하며, 해당 client는 자체 metadata 문서로 관리된다.
- public client: PKCE S256 필수
- confidential `client_secret_basic|client_secret_post`: exact redirect URI와 secret 검증
  후 PKCE 생략 가능
- explicit `plain`과 implicit flow: 항상 거부

GET authorize는 동의 화면만 표시한다. 승인은 현재 connection과 OAuth 요청 hash에 묶인
10분짜리 일회성 CSRF nonce를 검증하는 POST에서만 완료한다. nonce replay와 다른 요청에
대한 재사용을 거부한다.

OAuth token이 유효해도 SmartThings 접근 전에 ConnectionGate active 상태를 검사한다.
reset에서 gate를 먼저 닫기 때문에 Provider KV 폐기 전파가 늦어도 이전 token으로
SmartThings 자원에 접근할 수 없어야 한다.

PAT 입력을 위해 중단된 승인 요청은 10분짜리 OAuth continuation으로 이어간다.
원래 client/redirect/PKCE/scope를 검증한 뒤 요청 query를 용도 분리된 AES-GCM key로
암호화하고, 현재 origin과 브라우저 connection에 묶는다. 웹에는 fragment로 전달하고
`POST /oauth/continue`의 form body로만 받는다. 재개 시 요청을 다시 검증하고 동의 화면을
표시한다. continuation 재사용 자체는 grant를 만들지 않으며, 최종 승인은 기존 CSRF
nonce를 소비해야 한다. 쿠키가 없거나 다른 connection이면 재개를 거부한다.

### MCP Apps 편집기

정식 `/mcp` 편집기는 같은 연결의 사용자 PAT와 기존 OAuth 범위를 사용한다. 기존 베타 경로를 켠 경우에만 별도 동의가 필요하다. 과거 조회 전용 `smartthings:rules:preview` 토큰과 갱신 요청, 대기 중이던 승인 화면과 세션으로 베타 관리 권한을 얻을 수 없다. 조회 전용 베타 사용자는 관리 권한에 다시 동의한다. 클라이언트가 같아도 다른 범위의 연결을 유지한다. 베타 범위는 베타 리소스에 묶고 정식 MCP와 Actions에서는 거부한다. 연결 종료·만료와 무관하게 각 도구에서 PAT를 다시 확인한다. 카드와 모델의 도구 노출은 호스트가 구분한다. 카드에는 쓰기 구현을 넣지 않는다. 서버에서 유효한 OAuth 요청만으로 외부 채팅에서 사용자가 승인했는지, 모델과 카드 중 어디서 호출했는지 판별할 수 없다. 채팅 승인을 요구하는 지침과 실제 쓰기 도구의 노출 범위를 함께 적용한다.

연결별로 세션 ID 해시, 카드 지원 여부와 초기화 상태, 만료 시각만 보관한다. 수명은 최대 1시간이며 세션 종료와 연결 초기화 시 삭제한다. 서버에 카드 초안을 따로 보관하지 않는다. 장소·기기·상태·룰 정보와 편집 내용은 AI 서비스에 전달될 수 있다. 호스트의 대화 기록 및 보관 정책은 별도로 적용된다.

카드는 [MCP Apps 리소스 정책](https://apps.extensions.modelcontextprotocol.io/api/interfaces/app.McpUiResourceCsp.html)에 따라 `connectDomains`를 비워 두고 `resourceDomains`에는 `https://app-asset.samsungiotcloud.com` 한 곳만 지정한다. HTML에서도 삼성의 공개 아이콘 경로로 이미지 요청을 제한하고 외부 스크립트와 스타일은 허용하지 않는다. 기기에서 받은 값은 고정 목록을 조회하는 데만 쓰며 URL에 삽입하지 않는다. 익명 이미지 요청에 참조 페이지를 보내지 않는다. 삼성 이미지 서버에는 요청 IP 주소와 그림 종류가 보일 수 있다. 이미지가 없어도 카드 편집과 검사에는 영향이 없다.

## Reconnect ticket

PAT 없음·만료와 SmartThings의 인증 거부(401)는 확인된 AI connection에 대해 10분짜리
opaque reconnect URL을 제공할 수 있다. MCP `getReconnectLink`도 같은 발급 경로를
사용하며 사용자가 다른 connection ID를 지정하는 입력은 받지 않는다.

- URL에 PAT, OAuth token, Authorization header, raw connection ID를 넣지 않는다.
- ticket은 `/connect#reconnect=...` fragment에 두어 HTTP 요청·invocation log에 보내지
  않는다. 탭의 sessionStorage에 기한과 함께 보관한 후 주소창에서 제거한다. 저장소가
  차단되면 fragment를 유지해 새로고침으로 복구 대상이 사라지지 않게 한다.
- 복구·승인 token만 탭에서 임시 보관하고 PAT를 저장하지 않는다. 임시 token은
  성공·취소·만료 시 정리한다. 서버의 기한 검증은 브라우저 보관 기한과 별개로 적용한다.
- 서버는 reconnect ticket을 JSON body에서만 받으며 query fallback은 두지 않는다.
- payload는 용도 분리된 AES-GCM key로 암호화한다.
- ConnectionGate에는 nonce와 만료 시각만 저장한다.
- nonce 소비와 PAT 저장을 한 transaction으로 처리한다.
- 만료, replay, reset 전 ticket은 SmartThings 호출 전에 거부한다.
- 새 PAT 검증 실패는 ticket을 소비하거나 브라우저 cookie의 다른 연결로 링크를
  재발급하지 않는다. 기존 연결을 지정할 수 없으면 일반 URL을 복구 링크로 대체하지 않는다.

## 연결 해제와 초기화

| 동작 | PAT | OAuth grant/token | Browser connection |
| --- | --- | --- | --- |
| SmartThings 연결 해제 | 삭제 | 유지 | 유지 |
| PAT 재등록 | 교체 | 유지 | 유지 |
| 연결 초기화 | 삭제 | 폐기 | 새 ID 발급 |

공용 PC에서는 연결 초기화를 사용하도록 안내한다.

## AI write 안전 모델

1. AI가 실제 ID와 기존 Rule을 조회한다.
2. Rule JSON reference를 기계적으로 점검한다.
3. 최종 JSON, 삭제 대상, 또는 현재·목표 상태를 보여준다.
4. 사용자가 같은 채팅에서 명시 확인한다.
5. AI가 schema에 있는 최소 입력만 write tool로 보낸다.
6. 서버가 SmartThings 요청과 한 번의 same-PAT readback을 수행한다.
7. AI가 `executionStatus`, `request`, `response`, `readback`을 보고한다.

서버는 채팅 내용을 볼 수 없으므로 confirmation boolean을 신뢰 경계로 사용하지 않는다.
AI 지침과 client 대화 테스트가 확인 전 호출을 막고, 서버는 인증·schema·SmartThings
결과처럼 실제로 검증 가능한 경계만 강제한다.

update는 기존 Rule과 최종 전체 replacement JSON을 모두 보여준다. delete와 status는
대상과 목표를 보여준다. JSON이나 대상이 바뀌면 새로 점검·표시·확인한다.

unlock, disarm, gas/oven, heater처럼 영향이 큰 자동화는 초안 자체를 서버에서 차단하지
않되 AI가 효과를 설명하고 추가 확인한다.

## Write 결과와 오류

- SmartThings 400/422 원문을 모델이 수정할 수 있게 반환한다.
- 401/403/429/5xx와 network 오류를 성공으로 숨기지 않는다.
- create/update/status는 detail readback으로 확인한다. delete는 상세 404 또는 DELETE 성공
  뒤 상세 403과 같은 PAT Rules 목록의 대상 ID 부재를 함께 확인한다.
- status no-op은 변경 PUT을 보내지 않았음을 명시한다.
- 응답을 로그로 남길 때 token·header·PAT·사용자 Rule 원문을 제외한다.

## 로그 정책

Workers Logs 기능은 유지하되 private 실제 Wrangler 설정과 공개 예시 모두 자동
invocation log를 명시적으로 끈다. DCR 등록 연장 실패는 요청 정보나 client ID 없이 고정
문구만 기록한다.

허용:

- 요청 시각, method, route
- 안정적인 오류 code와 HTTP status
- operation/tool 이름
- 민감하지 않은 timing과 aggregate metric

금지:

- request/response Authorization header
- PAT, OAuth code/token, refresh token, client secret
- reconnect ticket과 consent nonce
- 사용자 device/location/rule 원문

디버깅이 필요해도 원문을 남기지 않고 request ID와 고정 오류 code를 사용한다.

## 요청 자원 보호

Cloudflare의 기본 DDoS 방어와 별도로, 소량의 정상 형태 요청으로 저장소나 SmartThings
API를 반복 소비하는 장난만 표적으로 제한한다.

- 공개 자원 생성 POST는 행위자별 30회/분이다. connection 또는 OAuth client를 우선
  식별하고, OAuth token 요청은 browser cookie보다 OAuth client ID를 우선한다. 아직
  식별자가 없는 세션 생성·dynamic registration은 Cloudflare 접속 IP를 사용한다. 제한
  key는 hash하며 로그에 남기지 않는다.
- browser connection ID cookie는 생성 형식과 정확히 일치할 때만 사용하고 malformed
  encoding과 임의 값은 새 세션이 필요한 값으로 취급한다. session reset과 PAT connect는
  cookie actor 제한과 별도로 IP+route 보조 제한을 함께 적용한다. OAuth token과 승인 POST도
  client ID 또는 connection actor를 회전해 보조 제한을 피하지 못하도록 IP+route 제한을
  함께 적용한다.
- Rule create/update/delete/status와 reconnect ticket 발급은 connection별 합산
  10회/분이다. 일반 read에는 이 제한을 적용하지 않는다.
- JSON/form body는 라우터보다 먼저 stream으로 최대 크기를 확인한다. PAT 연결 16 KiB,
  OAuth 64 KiB, Actions 및 GUI 검토 512 KiB, MCP 1 MiB, 그 밖의 body는 64 KiB다.
- 제한 초과는 `RATE_LIMITED`/HTTP 429, 본문 초과는
  `PAYLOAD_TOO_LARGE`/HTTP 413으로 종료하며 PAT·token·body 원문을 응답이나 로그에
  포함하지 않는다.

## SmartThings 응답 경계

- 모든 요청과 pagination `next.href`는 HTTPS와 configured SmartThings API exact origin을
  검사한다. pagination은 최초 요청과 동일 collection path만 허용하며 SmartThings의
  versionless `/devices` 같은 동등 경로는 configured `/v1` 경로로 정규화한 뒤 같은 PAT
  Authorization header를 붙인다.
- list pagination은 최대 100 page, 10,000 item까지만 합친다.
- SmartThings 응답 본문은 page 또는 단일 응답당 최대 2 MiB까지만 읽는다.
- origin·path·크기 경계를 벗어난 upstream 응답은 `SMARTTHINGS_API_ERROR`로 종료한다.

## 응답과 정적 자산 헤더

- session, SmartThings API, Actions, MCP, OAuth의 Worker 생성 응답에는
  `Cache-Control: no-store`를 일관되게 적용한다.
- 정적 자산에는 frame 차단, MIME sniffing 차단, referrer 및 최소 permissions policy를
  `_headers`로 적용한다. CSP는 inline privacy page 자산을 정리한 뒤 별도로 검토한다.

## 공개 집계

공개 counter는 confirmed create 성공 횟수만 best-effort로 증가시킨다. 사용자 ID,
location/device/rule ID나 이름을 저장하지 않는다. 정확한 결제·감사 지표가 아니다.

## Privacy Policy 동기화

`frontend/public/privacy.html`은 다음을 한국어와 영어로 같은 의미로 표시한다.

- 처리 목적과 SmartThings metadata 범위
- PAT 최대 24시간 암호화 보관
- OAuth access token 1시간, refresh/grant 최대 30일
- browser cookie 최대 30일과 비밀정보 미포함
- SmartThings 연결 해제와 연결 초기화의 차이
- 공식 AI client 지침의 채팅 확인 요구와 write 결과 보고
- 공식 AI client의 확인 정책과 서버가 외부 채팅 확인을 독립 검증하지 못한다는 경계
- 민감한 원문을 애플리케이션 로그에 기록하지 않는다는 현재 동작
- 오픈 베타와 문의 경로

보관 기간이나 삭제 동작을 변경하면 코드, 이 문서, Acceptance Tests, Privacy Policy를
같은 변경에서 갱신한다.

## 실험실 GUI 기존 룰 수정

- 웹 사용자가 대상·변경과 기존/최종 전체 JSON을 검토한 뒤 적용을 클릭한다. AI 도구의 채팅 확인 규칙은 유지한다.
- `/api/editor/*`는 인증된 browser cookie만 허용한다. bearer/OAuth 및 cross-site 요청을 거부하고 POST에 Origin·JSON·편집 헤더를 요구한다.
- 검토는 연결·PAT 세대·위치·Rule·원본·최종 JSON에 고정한다. 적용에는 검토 ID만 보내며 payload 교체를 허용하지 않는다.
- 적용 직전 원본과 인증을 재검사한다. 새 검토는 이전 준비본을 무효화하며 동일 검토 중복 제출은 PUT을 중복 전송하지 않는다.
- 검토 원본·최종 JSON·요청/응답·재조회 결과는 연결별 RuleReviews DO에서 최대 10분 보관한다. 연결당 20개, 검토 요청 512 KiB로 제한하며 PAT 재등록·해제·초기화 시 삭제한다. 검토 생성은 연결별 side-effect rate limit을 공유한다.
- 편집 초안·미확정 입력은 탭 메모리에만 둔다. 불투명 결과 복구 ID만 sessionStorage에 보관하며 서버 기한이 지난 ID는 사용할 수 없다.
- 만료·응답 유실·불확정 결과에 자동 쓰기 재시도를 하지 않는다. 상태 확인은 읽기만 한다.
- GUI 생성·삭제·활성/비활성, 채팅 카드 승인, 서버 공유 초안은 지원하지 않는다.
- 이 보관·삭제 동작과 GUI 승인 경계를 개인정보 처리방침 한국어·영어에 함께 표시한다.
