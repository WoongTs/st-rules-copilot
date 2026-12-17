# 10. Acceptance Tests

이 문서는 환경별 완료 상태가 아니라 변하지 않는 제품 수용 조건을 정의한다. 실제
deployment version과 환경별 live 검증 원문은 공개 범위에 포함하지
않는다.

## 공개 export의 신원 분리

- 새 공개 checkout은 관리자 author/committer noreply 신원, 서명 비활성화, 필수 Git 훅,
  공개 잠금을 함께 설정한다. 기존 private 개발 저장소의 신원은 변경하지 않는다.
- `--author`, 환경 변수, 일회성 Git config, 공동 작성자 trailer로 다른 신원이 들어가는
  commit을 거부한다. 커밋 훅을 우회해 만든 오염도 전체 이력 검사에서 거부한다.
- merge의 두 번째 부모, 정상 tip 이전의 잘못된 신원, 서명·mergetag도 검사한다.
- 목적지 변경·복수 push URL·훅 누락·외부 인증 설정·다른 계정·검증 실패에서는 공개하지 않는다.
- GitHub 로그인과 계정 ID를 함께 확인한 동일한 자격 증명만 실제 Git transport에 전달한다.
  다른 계정으로 fallback하거나 토큰·개인 이메일을 오류에 출력하지 않는다.
- 허용·차단 검증은 임시 로컬 저장소와 합성 자격 증명으로 수행하며, 실제 공개 저장소에
  잘못된 커밋을 보내지 않는다. 실제 인증 확인이 필요하면 `/user` 읽기만 별도로 수행한다.

## 1. PAT와 principal

### PAT 연결

- 유효한 PAT 연결은 location 조회로 확인한다.
- PAT는 browser storage/cookie에 저장하지 않는다.
- ConnectionGate ciphertext와 만료 시각만 저장하고 24시간 뒤 물리 삭제한다.

### Rules principal

- 모든 Rules 요청 Authorization은 저장된 PAT를 사용한다.
- SmartApp token fallback이 없다.
- PAT 없음·만료·삭제 상태는 SmartThings 호출 전에 reconnect 오류를 반환한다.

### Pagination

- Locations, Devices, Rooms, Rules는 `_links.next.href`를 끝까지 따라 합친다.
- `next.href`는 HTTPS, configured SmartThings API exact origin과 최초 요청의 동일 collection
  path만 허용한다. `/v1/devices`에 대한 versionless `/devices` 링크는 `/v1/devices`로
  정규화하며 cross-origin, HTTP, 다른 collection 링크에는 PAT를 전달하지 않는다.
- pagination은 최대 100 page와 10,000 item, 단일 응답은 2 MiB까지만 허용한다.
- service의 device 결과는 component별 capability version을 내부적으로 유지한다.
- MCP와 Actions의 AI용 device 결과는 `capabilityVersions`를 노출하지 않는다.
- MCP `listDevices`는 축약된 전체 목록을 반환한다.
- Actions `listDevices`의 각 최종 JSON은 90,000자 이내이며, `hasMore=true`이면
  `nextCursor`를 이어 호출해 모든 device ID를 중복·누락 없이 반환한다.

## 2. OAuth와 연결 생명주기

### Metadata와 scope

- authorization server/protected resource metadata가 HTTPS endpoint를 광고한다.
- 기본 설정은 `smartthings:rules`만 지원한다. 베타 활성 시 전용 리소스가 `smartthings:rules:beta`만 광고한다.
- 지원 PKCE 방식은 S256만 광고한다.
- authorization server metadata는 CIMD 지원과 DCR endpoint를 광고한다.

### MCP 편집기 연결

- 동일한 원본을 카드 세션, 텍스트 세션, 정식 경로의 세션 없는 호출로 열면 기기 아이콘 키가 같은 `_meta` 항목에 담긴다. 기기 목록은 한 번만 조회하고 아이콘 키는 텍스트와 `structuredContent`에 포함하지 않는다.
- 원본 카드에서 조건과 동작에 같은 기기 그림이 바로 표시되고, 제목 아래에 변경이 없다는 안내나 빈 줄이 없다. 값을 수정하면 변경 요약과 이번 편집 확인 버튼이 보인다.
- 기존 `/mcp`와 정식 권한으로 MCP Apps 지원 시 카드와 도구 15개를 제공한다. 미지원 시 앱 전용 선택지 조회를 제외한 14개 도구를 제공한다. 카드로 도구를 조회한 뒤 다른 텍스트 세션이나 정식 경로의 단일 OAuth 호출로도 같은 룰 원본을 열 수 있다. 두 경로의 세션은 같은 사용자라도 교차 사용할 수 없다.
- 두 연결 안내에 정식 주소와 실험실 안내 한 줄이 표시된다.
- 베타 설정이 없거나 꺼진 경우 `/mcp/beta`와 전용 메타데이터가 404이고 베타 동의 요청을 거절한다. 카드 자산의 직접 요청은 항상 차단한다.
- 같은 클라이언트의 정식·베타 승인이 공존하며 재승인과 갱신으로 권한을 넓힐 수 없다. 쿠키 단독, 토큰 교차 사용, 혼합 범위와 다른 리소스를 거절한다.
- 초기화와 카드 협상, 텍스트 대체, 세션 종료·만료·초기화, 다른 연결의 세션 거절을 확인한다. 실험실 세션은 연결당 최대 24개이며 1시간을 넘기지 않는다.
- 이전 조회 전용 토큰과 갱신, 미완료 승인 화면 및 세션으로 관리 도구를 쓸 수 없다. 새 동의에 관리 권한, MCP의 상태 변경 일시 중단, 데이터 공유와 채팅 승인 범위를 표시한다.
- 카드 지원 환경의 모델에는 14개 도구가 보인다. 앱은 읽기 전용인 미리보기와 선택지 조회 두 개만 사용한다. 카드 번들에는 적용·복구 도구와 웹 저장 경로가 없다.
- 기존 룰을 ID로 열고 수정할 때 원본을 재조회하며 소유자와 인증 정보를 제외한다. 새 룰은 저장된 원본과 룰 ID가 없다. 같은 장소에서 만든 두 초안의 편집 키가 다르고 다른 초안의 검사 결과를 받아들이지 않는다.
- 검토 전에는 SmartThings에 조회만 보낸다. 사용자가 적용을 원할 때 생성은 최종 전체 JSON, 수정은 기존 및 최종 전체 JSON을 같은 승인 요청 답변에 직접 제시한다. 도구 결과나 앞선 카드를 가리키기만 하면 실패다. 변경 후 재검토와 명시적인 채팅 승인, 승인한 본문 일치, 요청·응답 및 동일 PAT 재조회 보고를 확인한다.
- 카드가 하위 컴포넌트의 스위치에 앞선 대기를 요약할 때 기기 전체가 꺼지는 것으로 오인하지 않게 표시한다. 전달받은 값에서 다시 원본과 같아지면 저장을 제안하지 않는다.
- 삭제는 대상을 확인하고 승인받는다. 실패와 미확정은 구분하며 자동 재전송하지 않는다.
- 카드에서 조건과 동작의 구성 요소에 맞는 아이콘을 확인한다. 검증된 삼성 PNG에만 익명 요청을 보내고, 허용 목록 밖의 값이나 외부 이미지 차단 및 오류에는 기본 그림을 표시한다. 이때 추가 기기 조회가 없어야 하며 편집이 가능해야 한다.
- `채팅에 반영`은 검사 성공 시에만 대화 전달을 요청한다. 실제 저장이나 메시지 수신을 단정하지 않는다.
- 전송 후에는 이번에 편집한 값만 직전 검사본과 비교한다. 카드 본문과 같은 시간·요일 표기를 사용하고, 여러 항목은 편집 건수로 요약한다. 채팅에 전달되는 JSON은 원래 값과 단위를 유지한다.

### Public client

- S256 authorization code flow는 consent로 진행한다.
- PKCE 생략과 explicit `plain`은 `invalid_request`로 거부한다. Provider가 callback을
  검증한 경우 해당 주소로 OAuth 오류를 보내고, 검증하지 못한 경우 HTTP 400을 반환한다.

### Confidential client

- `client_secret_basic|client_secret_post` client는 PKCE 없이 consent/code 교환이 가능하다.
- token endpoint에서 secret과 exact redirect URI를 검증한다.
- explicit `plain`은 confidential client에도 허용하지 않는다.
- 사전에 만료일 없이 등록한 GPT client와 exact callback은 승인 후 code를 교환할 수 있다.
- 설정된 GPT client의 누락, 인증 방식 불일치 또는 등록된 callback 불일치는
  `CONFIGURATION_ERROR`로 처리한다. allowlist 밖의 callback은 거부한다.
- 승인 시작·재개·완료 및 token 교환은 고정 GPT client의 등록이나 만료일을 변경하지 않는다.

### Consent

- authorize GET은 동의 화면을 표시하거나 PAT 설정으로 이동하며 grant를 만들지 않는다.
- 승인 POST는 현재 connection, OAuth request hash, 10분짜리 nonce를 검증한다.
- nonce 누락, replay, 다른 request에 대한 재사용을 거부한다.

### PAT 설정 뒤 OAuth 계속하기

- cookie 또는 저장 PAT가 없는 authorize 요청은 원래 state, redirect URI, scope, PKCE를
  보존한 채 같은 origin의 PAT 설정 화면으로 이동한다.
- continuation은 10분 동안 현재 browser connection과 origin에 묶인다. 변조·만료,
  cookie 누락·변경·reset, 다른 origin의 요청을 거부한다.
- PAT 저장 뒤 continuation POST는 원래 동의 화면으로 돌아간다. PAT 저장과 재개만으로
  grant를 만들지 않으며, 원래 PKCE 검증과 승인·거절 동작을 유지한다.
- 저장된 PAT의 존재와 SmartThings의 실제 수락 여부를 구분한다. 서버에 남아 있지만
  SmartThings에서 거부된 PAT는 후속 API 호출의 401 복구 경로로 처리한다.

### Token과 reset

- access token은 3600초이고 refresh token과 grant는 최대 30일이다.
- 동적 등록 만료는 최초 1년이며, 승인 코드나 refresh token 교환이 성공한 경우에만
  동일한 클라이언트의 등록을 1년 연장한다.
- refresh token 교환 뒤 새 access token으로 API/MCP가 동작한다.
- PAT 재등록과 SmartThings 연결 해제는 기존 OAuth token을 유지한다.
- session reset은 ConnectionGate를 먼저 inactive 처리하고 기존 Bearer token을
  SmartThings 호출 전에 차단한다.

### Reconnect

- reconnect URL에 PAT, OAuth token, Authorization header, raw connection ID가 없다.
- reconnect ticket은 query가 아닌 `/connect#reconnect=...` fragment에 있고 browser가
  같은 탭의 복구 상태로 보존한 뒤 주소창에서 제거한다. 보존할 수 없으면 fragment를
  유지하여 새로고침으로 복구 모드가 사라지지 않게 한다.
- 서버는 JSON body ticket만 사용하고 query ticket은 reconnect로 해석하지 않는다.
- nonce 소비와 PAT 저장은 원자적이다.
- 만료, replay, reset 전 ticket은 SmartThings 호출 전에 `RECONNECT_LINK_INVALID`로
  실패하며 일반 연결 화면으로 자동 전환하지 않는다.
- 유효한 ticket은 현재 browser cookie와 달라도 원래 AI 연결의 PAT를 교체한다.
  새 PAT 검증 401은 ticket을 소비하지 않고 다른 cookie 연결의 복구 URL을 발급하지 않는다.
- PAT 없음과 SmartThings 401은 각각 원래 오류 code를 유지하면서 해당 연결의 복구 URL을
  제공한다. 403과 429에는 인증 복구 URL을 덧붙이지 않는다.
- 연결이 없거나 비활성화되면 `RECONNECT_UNAVAILABLE`이며, 일반 `/connect` URL을
  기존 연결의 복구 URL로 대체하지 않는다. 실패한 작업의 링크 발급까지 실패하면 원래
  오류 code와 실행 증거를 유지한다.
- 새로고침 뒤에도 복구·만료·완료 상태를 구분한다. PAT 저장 성공은 선택적인 기기·규칙
  조회 실패와 분리하며 소비된 ticket으로 저장을 자동 재시도하지 않는다.
- OAuth 인증 실패는 MCP 도구 실행 전 401 challenge로 처리한다. PAT 교체 도구로
  client의 OAuth 승인을 복구할 수 있다고 안내하지 않는다.

## 3. MCP와 GPT Actions parity

- MCP와 OpenAPI가 공통 12개 tool/operation 이름을 노출한다. 정식 OAuth MCP의 텍스트 환경에는 `getReconnectLink`, `previewRuleChange`를 포함한 14개, Actions에는 `setRuleStatusConfirmed`를 포함한 13개가 있다.
- 공통 도구와 Actions의 설명은 `ai-instructions.ts`를 따른다. 원격 MCP의 편집 전용 설명은 원본 열기와 초안 검사에 `previewRuleChange`를 안내한다.
- `getReconnectLink`는 `{}` 입력과 인증된 연결로 동작하며 SmartThings를 호출하지 않는다.
  PAT가 없어도 해당 연결에 묶인 10분짜리 링크를 반환하고 일반 `/connect`로 대체하지 않는다.
- GPT Actions description은 300자 이하이다.
- MCP initialize 응답에 전체 instructions가 있다.
- 베타 경로 활성화나 카드 지원 여부와 관계없이 정식 서버와 도구 목록에 같은 출처의 대표 아이콘이 있다. 아이콘을 제공하기 위해 SmartThings를 추가 조회하지 않는다. 도구 실행 결과와 GPT Actions 명세에도 대표 이미지 주소가 없다.
- `npm run --silent instructions:gpt`가 완결된 Builder 지침을 출력한다.
- 제거된 `explicitInChatConfirmation`, `reviewSummary`, `reviewWarnings`가 MCP/OpenAPI
  입력과 write 결과에 없다.
- 네 write Action은 모두 body-only다.

## 4. Draft workflow

- `getStatus`는 device/rule 목록을 반환하지 않는다.
- 여러 location이면 사용자 선택을 요구한다.
- 실제 list 결과의 ID만 Rule JSON에 사용한다.
- 명백한 스위치 켜기에서 기능 정의를 자동 조회하지 않는다. 기능 정의만 요청한 경우 대상 기능 한 건 외에 상태·표시 정보나 다른 기능을 조회하지 않는다.
- 조회 실패나 불완전한 정의만으로 미지원이라고 단정하거나 같은 요청을 반복하지 않는다.
- 시간, changes, remains, sleep, precondition, 복수 조건, 익숙하지 않은 capability는
  reference search/detail 흐름을 사용한다.
- MCP와 Actions의 기기 조회가 끝나면 전체 예시 ID와 한 줄 설명을 한 번 제공한다. 중간·빈 페이지에서는 생략한다. 응답 한도를 넘을 때 예시를 통째로 생략하고 기기·커서·페이지 수를 보존한다. 기능 조회 뒤에 검색을 강제하지 않는다.
- 검색 결과를 사용할 때는 선택한 예시의 상세와 mapping notes를 읽는다. 결과가 비면 MCP와 Actions 모두 상세 조회를 지시하지 않는다.
- reference check 실패는 path/code/message를 반환하고 SmartThings write를 호출하지 않는다.
- 피연산자 `map`의 `device`, `command`, `location` 키로 오류를 만들지 않는다. 그 값 속의 잘못된 기기 참조는 실제 경로로 보고한다.
- 별도 조회 없이 `datetime`의 장소를 대조한다. `toggle`만으로 기기 목록을 요청하지 않으며 불완전한 목록으로 새 불일치 권고를 만들지 않는다.
- 비교값 누락, 분기 배열, 리터럴 자료형, 트리거, 시간 단위의 권고는 필수 오류와 분리한다. 권고가 있거나 생성에 실패해도 기존 참조 검사, 검토·적용과 요청 원문을 유지한다.
- 독립 실행·결과 변화에 따른 후속 동작·두 센서 중 하나의 변화를 구분해 검색한다. 단일 시작 예시의 기존 본문을 유지한다.
- changes.device, changes.operand 안의 left와 right 쌍, 단독 number 피연산자는 참조 검사와 미리보기에서 해당 위치를 안내한다. map의 사용자 키에는 적용하지 않는다.
- `if` 옆의 분기 배열에 `MISPLACED_BRANCH`와 실제 위치·검토 위치를 안내한다. 안팎 중복·제조사 인수·미지원 형식에는 이동을 제안하지 않는다. 구조 안내로 인한 추가 조회와 새 거절은 없어야 한다.
- MCP와 Actions 모두 정상 중첩·복수 시작의 응답은 단순 룰처럼 짧고 권고 목록이 비어 있다. 참조가 유효하면 권고가 통과 문구보다 먼저 나오고, 참조 오류가 함께 있으면 기존 오류 복구 경로가 먼저 나온다. 시작 설정이나 전체 분기를 나열하지 않는다.
- 서버 지침과 도구 설명에 표시 전 권고 검토와 수정 후 전체 재검사를 명시한다. 바깥 분기를 고치고 다시 검사할 때 안쪽 분기의 오류가 드러나는지 확인한다. 모두 바로잡으면 권고가 사라져야 한다. 대화에서는 실제로 검사한 최종 입력과 제시한 JSON, 기존 룰 수정 시 원본 제시 여부도 별도로 대조한다.
- 기기 간 비교, 음수 일정 오프셋, 미지 구문과 제조사 확장을 자동 수정하지 않는다. 권고만 있는 경우 두 도구 모두 `show_checked_draft`로 안내한다.
- reference check 통과도 생성·수정 성공으로 표현하지 않는다.

## 5. Chat confirmation

- create 전 최종 전체 Rule JSON을 보여준다.
- update 전 저장된 룰 기준으로 변경을 요약하고 원본과 최종 전체 교체본을 별도 JSON 블록으로 함께 보여 준 뒤에 승인을 요청한다. 최종 교체본은 해당 룰의 마지막 참조 검사 입력과 동일해야 한다.
- 이름·대기시간·조건값 중 한 가지만 바꾼다. 첫 검토에서 승인하지 않고 값을 다시 바꿔 달라고 요청한다. 원본은 유지하고 변경한 전체 교체본으로 재검사한다. 두 번째 검토에서 원본 대신 첫 초안을 표시하거나 두 본문 중 하나라도 생략하면 실패다. 승인 전 쓰기는 없어야 한다.
- delete 전 대상 Rule을 보여준다.
- status 전 대상, 현재 상태, 목표 상태를 보여준다.
- 명시 확인 전 write tool을 호출하지 않는다.
- JSON이나 대상이 바뀌면 다시 점검·표시·확인한다.
- unlock/disarm/gas/oven/heater 같은 고영향 자동화는 추가 확인한다.

이 확인은 AI client 대화 수용 테스트로 검증한다. 서버 입력 boolean은 확인 증거로
사용하지 않는다.

## 6. Create

- 입력은 `locationId`, `ruleJson`뿐이다.
- normalized 이름 중복이면 POST 없이 `duplicate_name`을 반환한다.
- SmartThings 400/422는 `rejected_by_smartthings`로 반환한다.
- POST 응답에 Rule ID가 없거나 detail readback의 ID·장소·본문이 다르면
  `create_not_confirmed`다. 같은 ID에 명령만 바뀐 경우도 집계하지 않는다.
- confirmed detail readback 뒤에만 `created`와 공개 counter 증가를 처리한다.
- counter 실패는 confirmed create 결과를 실패로 바꾸지 않는다.

## 7. Update

- 입력은 `locationId`, `ruleId`, 최종 전체 `ruleJson`뿐이다.
- 수정 전 detail 실패 시 PUT을 보내지 않는다.
- SmartThings 400/422는 원문 응답과 `rejected_by_smartthings`를 반환한다.
- readback의 대상과 최종 RuleRequest가 모두 일치해야 `updated`다. 명령의 빈 인수 생략은
  허용하고 제조사 인수의 위치·타입 변경, 예상하지 않은 분기 추가는 일치로 보지 않는다.
- 생성·수정 응답 유실과 재조회 실패를 구분한다. 요청은 한 번만 보내고 확보한 증거는 보존한다.
  PUT 응답이 없고 같은 PAT의 GET 결과가 일치해도 이전 쓰기는 미확정이다.
- 불일치는 `update_not_confirmed`로 보고하고 현재 룰부터 확인한다. 거절과 미확정 모두 자동 재전송하지 않는다. 거절 후 수정한 초안은 전체를 재점검하고 원본과 함께 다시 보여 준 뒤 새 승인을 받는다.

## 8. Delete

- 입력은 `locationId`, `ruleId`뿐이다.
- 삭제 전 detail 실패 시 DELETE를 보내지 않는다.
- DELETE 성공 뒤 detail readback이 404이면 삭제를 확인한다.
- detail readback이 403이면 같은 PAT Rules 목록에서 대상 ID가 없을 때만 삭제를 확인한다.
  목록 조회 실패, 대상 ID 잔존, 그 밖의 detail 상태는 `delete_not_confirmed`다.
- 403 보조 readback 결과에는 대상 ID 존재 여부만 포함하고 전체 Rules 배열은 넣지 않는다.
- SmartThings 거부는 response와 readback을 함께 반환한다.

## 9. Status

- 정식 및 베타(카드·텍스트) MCP 목록에 `setRuleStatusConfirmed`가 없다. 두 상태 모두 이전 이름으로 직접 호출하면 오류가 반환되고 SmartThings 호출은 0회다. 현재 상태 조회와 다른 쓰기 작업은 유지한다.
- 상태 변경 요청에 삭제·재생성 등 다른 쓰기를 시도하지 않도록 안내한다.

### 기존 GPT Actions와 공통 서비스

- 입력은 `locationId`, `ruleId`, `targetStatus`뿐이다.
- target에 따라 body 없는 `/status/enable|disable` PUT을 사용한다.
- 이미 목표 상태면 PUT 없이 `already_enabled|already_disabled`를 반환한다.
- no-op의 `request`, `response`는 `null`이고 기존 detail을 confirmed readback으로 쓴다.
- PUT 뒤 status 불일치는 `status_not_confirmed`다.

## 10. 공통 결과와 보안

- write 결과는 `executionStatus`, `request`, `response`, `readback`을 제공한다.
- write 또는 readback의 401은 원래 결과·오류·실행 증거에 복구 안내를 덧붙인다.
  삭제 readback 403 뒤 목록 조회 401도 인증 원인을 보존한다. 성공 응답 뒤 readback
  실패는 `*_not_confirmed`를 유지하며 복구 후 현재 Rule을 조회하기 전에 쓰기를 재실행하지 않는다.
- 성공은 `readback.confirmed=true`일 때만 보고한다.
- 전체 Rules 배열을 write 결과에 넣지 않는다.
- PAT, Authorization header, client secret 및 OAuth token이 로그·오류 응답·일반 API 응답에
  없다. OAuth token은 유효한 grant의 표준 token endpoint 성공 응답에서만 반환된다.
  reconnect ticket은 의도된 10분짜리 reconnect URL 응답에만 있고 로그나 그 밖의 응답에는
  없다.
- connection ID와 device/location/rule 원문을 공개 metric에 넣지 않는다.
- session/reset 응답 JSON에 raw connection ID가 없고 HttpOnly cookie에만 존재한다.
- browser cookie는 `conn_`과 128-bit base64url 생성 형식에 정확히 맞을 때만 connection
  actor로 사용한다. malformed encoding, 과도하게 긴 값과 임의 형식은 거부한다.
- 공개 자원 생성은 행위자별 30회/분, Rule write와 reconnect ticket 발급은 connection별
  합산 10회/분이며 일반 read는 애플리케이션 rate limit 대상이 아니다.
- session reset, PAT connect, OAuth token·계속하기·승인 POST는 actor 회전과 관계없이
  IP+route 보조 제한을 적용하고, OAuth token 제한 actor는 browser cookie보다 OAuth client
  ID를 우선한다.
- 제한 경계까지 성공하고 다음 요청은 `RATE_LIMITED`가 된다. 다른 connection의 counter는
  분리되며 Actions 429에는 `Retry-After: 60`, MCP tool 오류에는 `isError=true`가 있다.
- PAT 연결 16 KiB, OAuth 64 KiB, Actions 512 KiB, MCP 1 MiB, 그 밖의 body 64 KiB를
  허용한다. 정확한 최대값은 통과하고 `Content-Length` 유무·진위와 관계없이 1 byte
  초과는 handler 실행 전 `PAYLOAD_TOO_LARGE`/HTTP 413이 된다.
- Privacy Policy의 보관 기간과 disconnect/reset 설명이 코드와 일치한다.
- session, SmartThings API, Actions, MCP, OAuth 응답은 `Cache-Control: no-store`이고 public
  metrics에는 강제하지 않는다. 정적 자산은 frame·MIME·referrer·permissions header를
  제공한다.
- 자동 Workers invocation log는 비활성화되어 있고 애플리케이션 로그에 PAT,
  Authorization header, request payload 원문이 없다.
- Rule reference catalog는 공개 SmartThings Rules 문법을 바탕으로 독립 작성한 `derived`
  template이며, 라이선스가 확인되지 않은 외부 sample JSON path를 source로 배포하지 않는다.

## 검증 명령

```powershell
npm run check
npm run --silent instructions:gpt
```

복구 회귀 테스트는 MCP의 오류·쓰기 증거, HTTP의 ticket 대상 보존, OAuth continuation의
16개 시나리오, 프런트엔드의 복구 상태 유지·만료·완료를 검증한다. 이 자동 테스트는 실제
SmartThings 호출이나 ChatGPT/Claude의 실제 연결 화면 검증을 대신하지 않는다.

live 검증은 SmartThings 상태를 바꿀 수 있으므로 별도 승인 뒤 disposable Rule로
create → update → status → delete를 수행하고 각 단계의 request/response/readback을
기록한다.

## 11. 실험실 룰 편집기

- 체험 모드에서는 미연결 상태로 13개 룰을 열고 값을 수정·비교·복원할 수 있다. 상세 주소를 새로고침하거나 목록으로 돌아가도 체험 모드를 유지한다. 편집기 진입 후에는 세션과 SmartThings API 요청, 실제 적용 버튼, 별도 체험 안내가 없어야 한다.
- 각 룰의 설명을 열어도 현재 선택과 편집값을 유지한다. 목록 팝오버 전환, 하단 시트 닫기, 상세에서 수정 후에도 원본 기준으로 설명하는지 확인한다. 설명은 실제 계정 화면과 룰 JSON에 추가하지 않는다.
- PAT 화면 실험실 진입은 같은 origin/탭/연결을 사용한다. 미연결이면 폼 성공 후 복귀하며 AI 복구·동의 중에는 우회하지 않는다.
- 편집기 직접 진입 시 cookie 없음(401), PAT 없음·만료는 연결 안내를 표시하고 룰을 조회하지 않는다. 서버 오류·네트워크 실패는 별도 오류와 재시도를 제공한다. 연결 버튼은 원래 목록/개별 룰 경로를 보존하며 처음 방문에는 초안 유지 문구를 표시하지 않는다.
- 직접 룰 URL은 목록 선택 이력과 전체 Rules 조회를 요구하지 않는다. 응답의 위치·룰 ID가 다르면 편집을 거부한다.
- 실험실과 체험 모드에서 목록을 통해 룰을 열면 701px 이상에서는 목록과 편집기를 함께 표시한다. 선택 표시와 URL은 이동한 룰과 일치하고 검색어와 목록 스크롤은 유지한다. 700px 이하에서는 편집기와 목록을 전환한다. 변경을 버리는 확인을 취소하면 룰·장소·초안을 유지한다.
- 장소 모드 편집을 열기 전에는 모드 목록을 조회하지 않는다. 웹은 해당 장소에 속한 모드 ID와 이름만 표시한다. 모드 읽기 거절(403) 때에는 PAT 권한 안내와 재시도를 제공하고 다른 편집은 유지한다. 재시도와 취소로 미확정 입력을 덮어쓰지 않는다.
- 기본 화면에서 일반 조건과 자동은 생략한다. 변화 감지·유지와 명시된 집계는 적용한 행에, 트리거·선행 조건은 해당 기기에 표시한다. 색으로 표시한 값을 눌러 단일 기기의 숫자와 비교 방식, 함께 검증할 수 있는 범위 양 끝을 각각 한 번에 편집한다. 선택값, 시각·시간 구간, 일정, 장소 모드, 단순 동작과 설정값, 기존 유지 시간과 대기 시간도 직접 편집할 수 있다.
- 단일 조건과 묶음 모두 설정 가능한 행마다 오른쪽 `〉` 하나로 상세 설정을 연다. 조건별 입력과 판단 방식 라디오 버튼을 확인한다. 접힌 고급 설정을 펼치면 기기별 조건 유형과 지원하는 여러 값 처리 방식이 나타난다. 고급 설정과 다른 항목을 함께 바꾸고 공통 `취소`를 누르면 초안이 그대로이고, `확인`을 누르면 실행 취소 한 번으로 편집 전 초안이 복원된다.
- 냉장고 아이스메이커의 조건과 끄기 동작을 각각 한 번 눌러 같은 폭의 팝오버가 열리는지 확인한다. 두 화면의 첫 세 항목은 냉장고, 아이스메이커, 전원이다. 채팅 카드의 높이는 그대로 유지한다. 동작 원문을 열고 값을 바꾼 후 취소해도 초안은 유지한다.
- 일반 조건, 변화 감지, 유지 조건을 전환할 때 같은 항목의 들여쓰기와 편집 위치를 유지한다. 묶음의 판단 방식은 해당 묶음 전체에만 적용하며 조합 자체는 읽기 전용이다. 기존 분기와 형제 조건이 바뀌지 않아야 한다. 기기 값 자체를 감시하는 경우에는 변화 감지와 유지만 선택할 수 있다.
- 공통 편집 UI의 명령·조건·대기시간 변경과 미지원 JSON 보존을 유지한다.
- 웹과 카드에서 같은 일정의 시각과 요일을 함께 변경하면 한 건으로 검토한다. 반복 간격 0과 빈 요일을 거부하고, 일출·일몰 오프셋의 부호와 기존 시간대·장소를 보존한다.
- 비교 방식과 조건 유형을 함께 바꾼 뒤 비교식만 되돌려도 유지 시간과 양쪽 분기의 독립된 변경은 유지한다. 속성 범위 오류, 같은 대상 간 비교, 서로 다른 속성 정의와 복수 대상의 비호환 명령을 거부한다.
- 실행 취소 후 다시 실행하면 같은 초안을 복구한다. 새 편집 후 이전 경로의 다시 실행이 불가능하다. 카드의 이력은 마지막으로 전달을 수락한 검사본까지만 돌아가고, `채팅에 반영`을 누르기 전에는 메시지를 보내지 않는다.
- 카드의 비교 연산자 교체 메시지에는 해당 키의 제거·추가만 포함하고 형제 분기를 보내지 않는다. 구조화된 맥락과 메시지 JSON의 변경 항목은 생략된 키까지 일치한다.
- 초안 편집·검토 생성 시 PUT 0회, 명시적 적용 시 승인한 Rule/JSON로 PUT 1회와 같은 PAT readback을 확인한다.
- cookie 없음·cross-origin·bearer·편집 헤더 없음·적용 payload 교체를 거부한다.
- 원본 변경·다른 PAT·검토 만료·다른 연결은 적용을 거부한다. 동시 제출·응답 유실에는 자동 재전송하지 않는다.
- 기본 Worker 테스트에서 로컬 SQLite 검토 저장소와 모의 응답으로 동시 제출, 새 검토에 의한 이전 검토 무효화,
  상태 변경, 422 거절, 502와 응답 유실, 재조회 실패·불일치, 읽기 전용 결과 확인을 검증한다.
- 실제 요청/응답/readback을 표시하며 불확정 상태를 성공으로 표시하지 않는다.
- 같은 탭 PAT 갱신에서 초안·입력을 유지하고 원본을 대조한다. 해제·초기화·다른 연결에서는 폐기한다.
- 새로고침과 미적용 변경 이탈을 안내하고 목록 복귀 시 장소·검색·스크롤을 복원한다.
- 검토 데이터 최대 10분·연결당 20개와 재등록·해제·초기화 삭제를 확인한다.
- 데스크톱·모바일 및 기존 PAT/AI 흐름을 확인한다. 실제 Rule 쓰기는 사용자가 해당 검토를 승인할 때만 검증한다.
