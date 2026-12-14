# 07. ChatGPT UX

## 전략

웹앱의 기본 안내는 ChatGPT MCP 연결을 기준으로 한다. 기존 Custom GPT + GPT Actions
계약은 유지하지만 사용자 화면에서는 기존 GPT 링크를 제거하고 지원 종료 안내 한 줄만 제공한다.
MCP Apps를 지원하면 [대화형 룰 편집기](#대화형-룰-편집기)를 사용할 수 있다.

## MCP 사용자 흐름

1. 웹앱에서 PAT를 등록하고 ChatGPT 연결 방법을 확인한다.
2. [ChatGPT 플러그인](https://chatgpt.com/plugins)에서 **추가 → 사용자 지정 MCP 서버 추가**를 선택한다.
3. 웹앱에 표시한 연결 이름과 주소를 사용한다. 기본은 SmartThings Rules Copilot과 현재 origin의 `/mcp`다.
4. 인증은 기본값인 OAuth로 둔다. ChatGPT 설정이나 대화에 PAT를 입력하지 않는다.
5. 주의사항을 읽고 체크한 뒤 **플러그인으로 생성**을 누른다. 다음 화면에서 등록한 이름이 표시된 **계속** 버튼을 누른다.
6. Rules Copilot에서 요청자가 ChatGPT인지와 권한을 확인한 뒤 **연결 승인**을 누른다. PAT가 없으면 `/connect`에서 등록 후 이어간다.
7. 새 대화에서 @를 입력하고 플러그인 목록에서 등록한 이름을 선택해 연결 상태와 기기 목록을 조회한다.
8. 실제 기기·Rule을 조회해 초안을 검토하고 같은 채팅에서 명시 확인한 뒤 변경한다.
9. 도구의 request/response/readback으로 결과를 확인한다.

웹의 PAT 연결 상태는 ChatGPT 연결 성공을 보장하지 않는다. ChatGPT 열기는 서비스 홈
이동이며 공개 설치 링크나 게시 완료를 뜻하지 않는다.

사용자 화면의 기존 GPTs 안내는 다음 한 줄로 제한한다.

> 기존 GPTs 방식의 연결은 GPTs 지원 종료일에 함께 종료됩니다.

구체적인 날짜를 추정하지 않는다. 아래 GPT Builder와 고정 OAuth 설정은 유지 중인
기존 Actions 계약의 운영 참고이며, MCP 사용자에게 요구하는 등록 절차가 아니다.

## GPT Builder 설정

기본 정보 예시:

```text
Name: SmartThings Rules Copilot
Description: SmartThings 위치, 기기, Rules를 읽고 Rule 초안과 JSON 작성 및
채팅 확인 기반 관리를 돕습니다.
```

권장 capability:

- Canvas: 켜기
- Web browsing, image generation, code interpreter: 기본적으로 끄기
- Knowledge file: 1차 버전에서는 사용하지 않음

### Instructions

GPT Builder Instructions를 문서에 복사하지 않는다. 다음 명령의 전체 출력을 사용한다.

```powershell
npm run --silent instructions:gpt
```

이 출력은 `worker/src/ai-instructions.ts`의 공통 원본에서 생성된다. Builder는 자동으로
동기화되지 않으므로 지침 변경을 배포할 때 출력 전체를 다시 붙여 넣고 실제 GPT 설정을
검증한다.

### Actions

OpenAPI schema:

```text
GET https://<worker-domain>/action/openapi.json
```

노출되는 13개 `operationId`와 입력은 `04_MCP_AND_ACTION_CONTRACTS.md`를 따른다.
MCP/OpenAPI summary와 description은 같은 catalog에서 생성되고 테스트로 일치를
확인한다.

## OAuth

GPT Actions는 고정 confidential OAuth client를 사용한다.

```text
Action authorize
→ PAT/browser connection 확인
→ consent POST
→ authorization code
→ client secret으로 token 교환
→ Bearer Action 호출
```

현재 GPT Actions authorize 요청은 PKCE challenge를 보내지 않으므로 서버는
`client_secret_basic` 또는 `client_secret_post`로 인증하는 confidential client에만
PKCE 생략을 허용한다. public client는 S256이 필수이고 explicit `plain`은 항상
거부한다.

client secret은 문서나 저장소에 기록하지 않는다. 고정 GPT client는 공식 OAuth Provider
`createClient` helper로 만료일 없이 사전 등록하고 `client_secret_post`를 사용한다.
Worker는 승인 시작·재개·완료 시 배포 설정의 client ID와 exact callback이 등록과
일치하는지 검사한다. 등록 누락이나 불일치는 `CONFIGURATION_ERROR`로 처리한다.

1. confidential client를 사전 등록하고 client ID와 secret을 Builder에 입력한다.
2. 저장 후 Builder에 표시되는 `chat.openai.com`과 `chatgpt.com` callback을 확인한다.
3. callback이 바뀌었다면 운영자가 기존 등록의 callback만 갱신한다. 공식 `updateClient`
   helper를 `clientRegistrationTTL: undefined`로 구성해 기존 secret과 무기한 등록을 유지한다.
4. 등록과 동일한 client ID와 callback을 Worker 변수에 반영해 배포한다.
5. 새 사용자 OAuth 승인과 Action 조회를 검증한다.

## 응답 원칙

- 실제 조회로 얻지 않은 location/device/rule ID를 추측하지 않는다.
- `listDevices`가 `hasMore=true`를 반환하면 중간 목록을 설명하지 않고 `nextCursor`로 즉시
  연속 조회한다. `hasMore=false` 이후에만 전체 조회 결과로 사용자에게 응답한다.
- reference check 결과는 “1차 참조 점검을 통과한 초안”으로 표현한다.
- 생성·수정·삭제 전 정확한 최종 내용을 보여준다. MCP에서 룰 활성화·비활성화는 일시 중단했다. 현재 상태는 조회할 수 있다. 기존 Actions의 상태 변경은 대상과 현재·목표 상태를 먼저 보여 준다.
- write schema에 없는 confirmation boolean이나 review metadata를 추가하지 않는다.
- 성공은 `executionStatus`와 `readback.confirmed=true`를 함께 확인한다.
- PAT, OAuth token, Authorization header를 채팅에 요구하지 않는다.

## 공유와 웹앱 연결

웹앱은 ChatGPT 홈과 Plugins 연결 안내를 제공한다. 기존 GPT 진입 링크와
`VITE_GPT_DESTINATION_URL`을 통한 링크 변경은 사용하지 않는다. 실제 GPT 운영 상태는
private 상태 문서에서 관리한다.

## 공개 전 체크

- HTTPS Action domain과 OpenAPI schema
- OAuth authorize/token/client 설정
- 실제 `getStatus` Action 호출
- Privacy Policy URL
- 공유 범위와 웹앱 링크
- Instructions 최신 출력 반영
- 사용자 데이터 삭제 방법
- 확인 전 write가 호출되지 않는 대표 대화

## 대화형 룰 편집기

[대화형 룰 편집기](04_MCP_AND_ACTION_CONTRACTS.md#대화형-룰-편집기)는 기존 `/mcp` 연결에서 제공하는 실험실 기능이다. GPT Actions의 동작은 그대로 유지한다.

지원 호스트에는 새 룰과 기존 룰을 같은 카드로 표시한다. 그 외 클라이언트는 대화에서 초안을 검토한다. **채팅에 반영**을 누르면 참조를 검사하고 변경한 항목을 대화에 보낸다. 입력창에 메시지가 남으면 사용자가 전송한다. 이때는 실제 룰이 바뀌지 않는다. 카드 버전이 갱신되지 않으면 도구 목록을 새로 고친 뒤 새 카드를 요청한다.

저장하려면 최종 JSON을 채팅에서 확인하고 명시적으로 승인한다. 수정할 때는 원본과 수정본을 함께 확인한다. 그 사이 본문이 바뀌면 변경한 내용으로 다시 검토한다.
