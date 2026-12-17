# 04. MCP and GPT Action Contracts

## 계약 원칙

- 공통 12개 작업의 MCP tool 이름과 GPT Actions `operationId`는 동일하다.
  `getReconnectLink`와 `previewRuleChange`는 MCP 전용이다. `getRuleEditorOptions`는 카드만 사용한다.
- 룰을 비활성화한 뒤 다시 활성화하는 요청에서 HTTP 422가 발생해 두 MCP 경로의 상태 변경을 일시 중단했다.
  `ai-instructions.ts`의 `mcpRuleStatusChangesPaused`가 켜져 있으면 `setRuleStatusConfirmed`를 등록하지 않는다.
  이전 목록을 기억한 클라이언트가 직접 호출해도 SmartThings 요청은 발생하지 않는다.
  룰 목록과 상세의 상태 조회, 생성·수정·삭제, 기존 Actions의 상태 변경 계약은 유지한다.
- 같은 작업의 공통 입력은 MCP와 Actions에서 같은 의미와 service 결과를 사용한다.
  Actions 전용 `cursor`는 큰 응답을 나누는 전송 제어값이며 service 조회 의미를 바꾸지 않는다.
- 공통 Zod 입력 schema는 `worker/src/tool-contracts.ts`가 기준이다.
- 전체 AI 지침과 tool summary/description은 `worker/src/ai-instructions.ts`가 기준이다.
- MCP는 schema를 직접 사용하고 Actions OpenAPI는 같은 정의에서 request schema를 만든다.
- write는 한 번에 Rule 한 건만 처리한다.

## 인증

`/mcp`와 `/action/*`는 공식 OAuth Provider가 검증한 Bearer token을 사용한다. 웹앱 API는
HttpOnly connection cookie를 사용한다. 두 경로 모두 실제 SmartThings 호출 전에
ConnectionGate의 active 상태와 PAT를 확인한다.

정식 연결은 `smartthings:rules` 범위로 읽기와 관리 권한을 함께 표시한다.
client별 PKCE 정책은 `02_CLOUDFLARE_ARCHITECTURE.md`, 보안 경계는
`08_SECURITY_AND_PRIVACY.md`에서 설명한다.

### 대화형 룰 편집기

기존 `/mcp`에 연결하면 카드 지원 여부와 관계없이 `previewRuleChange`로 원본을 열고 초안을 검사할 수 있다. 기존 OAuth 범위와 GPT Actions의 operationId는 유지한다.

기존 베타 경로 `/mcp/beta`는 선택적으로 운영한다. 보호 리소스 메타데이터는 `/.well-known/oauth-protected-resource/mcp/beta`에서 제공한다. 베타 주소나 `smartthings:rules:beta` 범위를 지정해 별도 동의를 받는다. 브라우저 쿠키와 과거 조회 전용 승인은 이 경로의 접근 권한을 부여하지 않는다.

두 MCP 경로에서 `initialize`의 `serverInfo.icons`와 `tools/list`의 각 도구 `icons`에 같은 서버의 256×256 PNG를 제공한다. 빌드할 때 SVG 원본에서 PNG를 생성한다. 표시 여부는 클라이언트가 결정한다. 도구 실행 결과와 GPT Actions에는 이 아이콘 정보를 넣지 않는다.

| 사용자 작업 | 편집기에서 사용하는 도구와 계약 |
| --- | --- |
| 연결·기기·문법 조회 | `getStatus`, `getReconnectLink`, `listDevices`, `inspectCapabilityContext`, `getRuleReference`, `searchRuleReferences`를 재사용한다. |
| 대상 선택 | `listLocations`와 `listRules`는 장소와 룰의 이름·ID 및 룰 상태를 제공한다. `getRuleDetail`은 장소·룰 ID, 상태와 조회 전용 필드를 제외한 본문 `ruleJson`을 제공한다. |
| 기존 룰 열기·수정 | `previewRuleChange`에 `locationId`와 `ruleId`를 보내면 원본으로 연다. 수정할 때만 전체 교체 본문 `ruleJson`을 포함한다. 카드 호환을 위해 항상 원본 `original`과 표시할 `checked`를 포함한다. ID로만 열면 `check.basis`가 `original`이며 수정안 검사로 인정하지 않는다. 제출한 본문이 원본과 같으면 `unchanged`로 알려 저장을 제안하지 않는다. 두 경우 텍스트에는 원본 한 부만 담는다. |
| 새 룰 작성 | 같은 도구에 `locationId`, `newRule: true`, `ruleJson`을 보낸다. `original`은 null이며 후속 편집에는 받은 `target.draftKey`를 보낸다. 이 키가 있으면 `newRule`은 생략할 수 있다. 이 키는 대화에서 새 초안을 구분하며 서버에 보관하지 않는다. `ruleId`와 동시 사용은 거절한다. |
| 참조 검사 | 미리보기 응답에 관련 기기와 참조 오류·권고를 포함한다. 실제 실행 여부는 확인할 수 없다. `checkRuleJsonReferences`는 별도로 주어진 JSON의 진단에 쓴다. 바뀌지 않은 초안은 다시 검사하지 않는다. |
| 카드 편집 | 앱 전용 `getRuleEditorOptions`에 장소와 `ruleId` 또는 `draftKey`를 보낸다. `kind`에 따라 기기 목록이나 선택한 컴포넌트의 기능 하나를 조회한다. |
| 적용 | 모델 전용 `createRuleConfirmed`, `updateRuleConfirmed`, `deleteRuleConfirmed`에 정식과 같은 채팅 승인·실행 보고 절차가 적용된다. 도구 출력이 숨겨질 수 있어 승인 요청 답변에 전체 JSON을 직접 표시한다. 생성은 최종본, 수정은 원본과 최종본을 순서대로 보여 준다. 편집 키나 승인 플래그를 쓰기 도구에 보내지 않는다. |

초기화에서 MCP Apps HTML을 지원하면 카드 리소스와 15개 도구를 제공한다. [MCP Apps 도구 표시 규칙](https://github.com/modelcontextprotocol/ext-apps/blob/main/specification/2026-01-26/apps.mdx#visibility)에 따라 모델에는 앱 전용 선택지 조회를 제외한 14개가 보인다. 카드는 미리보기와 선택지 조회만 요청한다. 카드를 지원하지 않는 환경은 같은 14개 도구로 텍스트 검토를 진행한다.

OAuth 클라이언트는 초기화 응답의 `Mcp-Session-Id`를 이후 요청에 보낸다. 세션 만료·종료·연결 불일치로 404를 받으면 다시 초기화한다. 기존 `/mcp`의 세션 없는 OAuth 단일 요청은 `tools/list`, `tools/call`, `ping`에 한해 텍스트 모드를 이용한다. 전달된 세션이 유효하지 않으면 단일 요청으로 전환하지 않는다.

호스트가 텍스트 호출 결과를 카드로 표시할 수 있으므로 `previewRuleChange`는 카드 세션, 텍스트 세션, 세션 없는 정식 호출 모두에서 기기 아이콘을 제공한다. 미리보기와 카드 전용 기기 선택 응답은 기존 기기 조회에서 확인한 아이콘 키만 `_meta["rules-copilot/device-icons"]`에 담는다. 각 항목은 응답의 기기 배열 인덱스, 구성 요소 배열 인덱스, 고정 목록의 아이콘 키 순서다. 키가 없거나 호스트가 생략하면 기본 그림을 쓴다. 모델용 텍스트, `structuredContent`, `checked-rule-edit`와 GPT Actions에는 이 표시 정보를 추가하지 않는다.

카드에서 `채팅에 반영`을 누르면 검사한 변경 내역을 `checked-rule-edit`로 대화에 전달한다. 호스트가 입력창에 메시지를 남기면 사용자가 전송한다. 사용자가 반영을 요청하면 동일한 대화에서 생성은 최종 전체 JSON, 수정은 원본과 최종 전체 JSON을 함께 보여 주고 명시적인 후속 승인을 받는다. 대상이나 본문이 바뀌면 새로 검토한다. 카드 편집이나 메시지 전송만으로 적용하지 않는다. 성공 여부는 동일 PAT 재조회로 확인한다.

### MCP 및 Actions의 PAT 복구 오류

저장 PAT가 없거나 만료된 경우는 `SMARTTHINGS_PAT_EXPIRED`, 저장 PAT로 호출한
SmartThings가 401을 반환한 경우는 `SMARTTHINGS_AUTH_FAILED`를 유지한다. MCP 조회·쓰기
콜백과 Actions 오류 응답은 원래 오류에 `messageForUser`와, 발급할 수 있으면 현재 AI
연결에 묶인 `reconnectUrl`을 제공한다. 403이나 429를 PAT 만료로 바꾸지 않는다.

- 복구 URL은 `/connect#reconnect=...`이며 10분짜리 일회성 ticket을 포함한다.
- 연결이 없거나 reset으로 비활성화되어 링크를 만들 수 없으면
  `RECONNECT_UNAVAILABLE`을 사용한다. 일반 `/connect` URL을 복구 링크처럼 반환하지 않는다.
- 이미 실패한 작업에 링크를 덧붙이는 중 발급이 실패하면 원래 오류 code와 실행 증거를
  유지하고 링크를 제공할 수 없는 이유를 안내한다.
- 잘못되었거나 만료·소비된 ticket의 제출은 `RECONNECT_LINK_INVALID`로 거부한다.
- `/api/smartthings/connect`의 새 PAT 검증 401은 입력 중인 ticket을 유지한다. 브라우저
  cookie가 다른 연결을 가리킬 수 있으므로 그 cookie의 복구 URL로 전환하지 않는다.

AI는 반환된 URL을 그대로 보여주고 PAT를 채팅으로 요청하지 않는다. MCP 서버 호출 전에
client의 OAuth 인증이 실패하면 client의 연결 절차를 다시 진행해야 한다. PAT 복구 URL은
그 OAuth 인증을 대신하지 않는다.

## 공통 도구 목록

| 이름 | 역할 | 변경 여부 |
| --- | --- | --- |
| `getStatus` | 연결 상태와 위치 수 | Read-only |
| `listLocations` | Locations 목록 | Read-only |
| `listDevices` | 기기·component·capability 목록 | Read-only |
| `listRules` | Location의 Rules 요약 | Read-only |
| `getRuleDetail` | 기존 Rule 전체 상세 | Read-only |
| `inspectCapabilityContext` | capability definition/status/presentation | Read-only |
| `searchRuleReferences` | Rule reference 후보 검색 | Read-only |
| `getRuleReference` | placeholder JSON과 mapping notes | Read-only |
| `checkRuleJsonReferences` | 초안 참조 점검 | Read-only |
| `createRuleConfirmed` | Rule 생성 | Write |
| `updateRuleConfirmed` | Rule 전체 교체 수정 | Write |
| `deleteRuleConfirmed` | Rule 삭제 | Write |

### MCP 전용 복구 도구

`getReconnectLink`는 빈 객체 `{}`를 입력받아 인증된 AI 연결의 PAT 교체 링크를 반환한다.
SmartThings를 호출하지 않으므로 PAT가 이미 삭제되었거나 거부된 상태에서도 새 링크를
요청할 수 있다. 성공 결과는 `ok`, `messageForUser`, `reconnectUrl`,
`expiresInSeconds: 600`을 포함한다. annotation은 `readOnlyHint=true`,
`destructiveHint=false`, `idempotentHint=false`, `openWorldHint=false`다. 링크 발급은
기존 connection별 발급 제한을 따른다.

MCP write 도구는 `readOnlyHint=false`, `destructiveHint=true`,
`idempotentHint=false`, `openWorldHint=true` annotation을 유지한다. annotation은 client
표시용 힌트이며 사용자 확인을 대신하지 않는다.

## GPT Actions endpoints

| Method | Path | operationId |
| --- | --- | --- |
| GET | `/action/status` | `getStatus` |
| GET | `/action/locations` | `listLocations` |
| GET | `/action/devices` | `listDevices` |
| GET | `/action/rules` | `listRules` |
| GET | `/action/rules/{ruleId}` | `getRuleDetail` |
| POST | `/action/capabilities/inspect-context` | `inspectCapabilityContext` |
| GET | `/action/rule-references` | `searchRuleReferences` |
| GET | `/action/rule-references/{referenceId}` | `getRuleReference` |
| POST | `/action/rules/check-json-references` | `checkRuleJsonReferences` |
| POST | `/action/rules/create` | `createRuleConfirmed` |
| POST | `/action/rules/update` | `updateRuleConfirmed` |
| POST | `/action/rules/delete` | `deleteRuleConfirmed` |
| POST | `/action/rules/set-status` | `setRuleStatusConfirmed` |

OpenAPI document는 `GET /action/openapi.json`에서 제공한다. write는 식별자와 JSON을
request body 하나로 받으며 구형 path/query 혼합 route를 OpenAPI에 노출하지 않는다.

### 기기 목록 출력과 Actions 페이지네이션

MCP와 Actions의 AI용 기기 목록은 `deviceId`, `label`, 선택적 `roomName`, component별
`componentId`와 capability ID만 반환한다. SmartThings 응답에서 읽은 capability version은
내부 capability 조회에 계속 사용하지만, 반복 데이터인 `capabilityVersions`는 AI 응답에서
제외한다.

- MCP `listDevices`는 축약된 전체 기기 목록을 한 번에 반환한다.
- Actions `listDevices`는 선택적 정수 `cursor`를 받으며, 응답에 `totalCount`, `hasMore`,
  선택적 `nextCursor`를 포함한다.
- Actions의 각 최종 JSON 응답은 90,000자 이내가 되도록 `deviceId` 순서로 동적 분할한다.
- `hasMore=true`이면 GPT는 사용자에게 중간 목록을 표시하거나 묻지 않고 `nextCursor`로
  즉시 다음 페이지를 호출한다. `hasMore=false`가 된 뒤 하나의 목록처럼 응답한다.
- 각 Actions 호출은 현재 SmartThings 전체 목록을 다시 읽는다. 별도 cache나 cursor 상태는
  저장하지 않으며, 조회 도중 목록 변경에 따른 offset 경합은 MVP 범위에서 허용한다.

공개 route `/action/devices`와 `operationId` `listDevices`는 유지한다. 축약된 기기 한 건이
단독으로도 응답 예산을 넘으면 같은 cursor를 반복하지 않고 오류로 종료한다.

## 예시 검색과 초안 점검

- 문 열림과 움직임이 각자 시작하는 예시, 첫 명령의 결과를 다른 동작이 이어받는 예시, 두 센서 중 한쪽의 값이 변하는 예시를 구분한다. 연쇄 실행 예시에서 두 번째 분기는 수동으로 밝기를 바꿔도 실행될 수 있다.
- 기기 참조를 변화 조건에 바로 넣은 경우, 값 하나를 받을 자리에 비교식을 넣은 경우, 숫자 피연산자에 잘못된 키를 쓴 경우에는 위치와 함께 수정 방법을 권고한다. 본문과 참조 검사 판정은 유지한다.

- 새 룰을 작성할 때는 `listDevices`의 `guidance.instructions`에서 전체 예시의 ID와 한 줄 설명을 보고 필요한 항목만 `getRuleReference`로 읽는다. 기기가 없거나 조회가 끝나지 않았으면 목록을 넣지 않는다. Actions는 기기 페이지를 먼저 결정하고 마지막 응답이 90,000자 이내일 때만 전체 예시 목록을 덧붙인다.
- 예시 목록이 없거나 사용자가 검색을 요청하면 기존 검색을 쓸 수 있다. 기존 룰은 원본과 대상이 충분하면 기기를 다시 조회하지 않는다. 수정한 교체본 전체도 표시 전에 검사한다.

- `searchRuleReferences` 결과가 비었으면 상세 조회 도구를 지정하지 않는다. 결과를 사용할 때는 선택한 ID로 `getRuleReference`의 상세와 작성 지침을 읽는다.
- 명령·속성·값이 불명확할 때만 확인된 대상에 대해 `inspectCapabilityContext`를 호출한다. 정의만 필요하면 `include`에 `{"definition":true,"deviceStatus":false,"presentation":false}`를 보낸다. 기존 결과를 재사용하고 일부 조회 실패를 기기 미지원으로 해석하지 않는다.
- `checkRuleJsonReferences`의 `ok`는 도구 실행 여부, `referencesOk`는 필수 참조 오류가 없는지를 나타낸다. 필수 오류는 `errors`의 위치와 사유로 확인한다. 초안을 고치면 전체를 다시 검사한다.
- 서버 지침과 도구 설명은 참조 검사 통과 후에도 권고를 검토하도록 안내한다. AI는 명확한 실수를 직접 고치고 전체를 재검사한다. 새 권고가 생기면 다시 살펴본다. 의도한 분기와 확장 필드를 보존하고 변경이 없는 본문은 재검사하지 않는다. 마지막으로 검사한 전체 JSON을 그대로 제시한다. 기존 룰을 수정할 때는 조회한 원본도 보여 준다.
- 도구는 정상 중첩이나 여러 `Always`에 대해 흐름 요약을 만들지 않는다. `if` 바깥에 붙은 `then`·`else` 배열은 소속이 명확할 때만 `MISPLACED_BRANCH` 권고에 현재 위치와 후보 위치를 함께 표시한다. 서버는 자동으로 옮기지 않는다.
- 권고는 기존 `content`와 `guidance.instructions`에 표시한다. 참조 오류가 있으면 복구 안내가 우선이다. 참조가 유효하면 권고를 통과 문구보다 앞에 표시하고 `show_checked_draft`를 유지한다. 권고가 없으면 `guidance.instructions`는 빈 배열이다. 점검 결과는 사용자 승인이나 실제 저장·실행을 보장하지 않는다.

## Write 입력

| 도구 | 필드 |
| --- | --- |
| `createRuleConfirmed` | `locationId`, `ruleJson` |
| `updateRuleConfirmed` | `locationId`, `ruleId`, `ruleJson` |
| `deleteRuleConfirmed` | `locationId`, `ruleId` |
| `setRuleStatusConfirmed` (현재 Actions 전용) | `locationId`, `ruleId`, `targetStatus` |

`ruleJson`은 `name`과 하나 이상의 `actions`를 가진 최종 전체 SmartThings
`RuleRequest`다. `targetStatus`는 `Enabled | Disabled`다.

다음 필드는 계약에 포함하지 않는다.

```text
explicitInChatConfirmation
reviewSummary
reviewWarnings
```

AI는 최종 변경을 표시하고 같은 채팅에서 명시적으로 승인받은 뒤에만 쓰기 도구를 호출한다.

기존 룰 수정은 저장된 원본을 기준으로 바뀐 점을 짧게 설명하고, 한 검토 화면에
`원본`과 `수정본` 전체를 순서대로 별도 JSON 블록에 표시한다. 원본은
`getRuleDetail`로 읽은 기존 룰이다. 수정본은 응답 전용 필드를 제외하고
마지막으로 참조 검사한 전체 교체본과 동일해야 한다. 두 본문을 제시한 후 승인을 요청한다.
이름만 바꾸거나 승인 전에 값을 다시 고쳐도 새 교체본을 검사하고 저장된 원본과 함께
다시 제시한다. 이전 초안을 원본으로 사용하지 않는다. 수정 요청이나 추가 요청은 승인이 아니다.
이 절차는 AI 지침으로 제공하며 서버가 대화 표시 여부를 검증하지는 않는다.

## 공통 Write 결과

MCP `structuredContent`와 Actions JSON은 같은 의미를 반환한다.

```json
{
  "ok": true,
  "executionStatus": "updated",
  "before": {},
  "request": {
    "method": "PUT",
    "path": "/rules/rule-id",
    "query": { "locationId": "location-id" },
    "body": {}
  },
  "response": { "status": 200, "body": {} },
  "readback": { "confirmed": true, "status": 200, "body": {} }
}
```

- `before`: update/delete/status의 실행 전 Rule 상세. 해당하지 않으면 생략될 수 있다.
- `request`: 실제 SmartThings 변경 요청. 요청하지 않았으면 `null`.
- `response`: 실제 SmartThings 원문 응답. 요청을 보내지 않았거나 응답을 받지 못했으면 `null`.
- `readback`: 같은 PAT의 한 번의 결과 확인. 수행하지 못했으면 `null`.
- `error`: 실패 이유와 안정적인 code/message.
- `guidance`: 사용자가 실제 다음 행동을 해야 하는 예외에만 선택적으로 제공.
- `messageForUser`, `reconnectUrl`: write 또는 readback의 인증 실패에 대한 선택적 복구 안내.

write 응답이 401이거나 성공 응답 뒤 readback에서 인증에 실패해도 기존 `executionStatus`,
`before`, `request`, `response`, `readback`, `error`를 보존한다. 삭제 readback의 403 뒤
보조 목록 조회에서 인증에 실패한 경우는 기존 readback에 `error`를 덧붙인다. 복구 안내가
있다는 이유로 변경이 실행되지 않았다고 단정하지 않는다. 다시 연결한 뒤 현재 Rule부터
조회하며 변경 요청을 자동으로 재실행하지 않는다.

정상 write 성공은 `readback.confirmed=true`가 필요하다. MCP `content`에는 짧은 사용자
요약을, `structuredContent`에는 위 구조와 내부 flow hint를 둔다.

연결별 write/reconnect 발급 제한을 넘으면 SmartThings 요청 전에 `RATE_LIMITED`를
반환한다. Actions는 HTTP 429와 `Retry-After: 60`을, MCP tool은 `isError=true`와
`structuredContent.code=RATE_LIMITED`를 사용한다. Action 본문이 512 KiB, MCP 본문이
1 MiB를 넘으면 tool 실행 전에 HTTP 413으로 거부한다. tool 이름, operationId, write
입력 schema는 이 보호 계층 때문에 바뀌지 않는다.

## 실행 상태

성공·no-op:

```text
created
updated
deleted
enabled
disabled
already_enabled
already_disabled
```

실행 중단·불확정:

```text
duplicate_name
rejected_by_smartthings
create_not_confirmed
update_not_confirmed
delete_not_confirmed
status_not_confirmed
```

`not_confirmed`는 SmartThings에 요청한 변경 결과를 확정할 수 없다는 뜻이다.
생성·수정 응답 유실, HTTP 408·5xx와 재조회 실패를 포함한다. 응답 유실 뒤에
현재 룰이 일치해도 이전 요청의 성공으로 단정하지 않는다.

## 작업별 readback

- 생성 시 POST 응답에서 확인한 ID, 수정 시 요청한 ID로 같은 PAT의 상세를 한 번 읽는다.
  ID와 최종 `RuleRequest`가 모두 일치해야 성공이다. 응답의 장소가 다르면 미확정이다.
  명령의 빈 `arguments` 배열 생략과 알려진 응답 전용 필드는 [비교 규칙](03_SMARTTHINGS_TOKEN_AND_RULES.md)에 따라 처리한다.
  생성 응답에서 ID를 확보하지 못하면 이름으로 대상을 추측하지 않는다.
- Delete: detail readback이 404여야 한다.
- Status: detail의 `status`가 target과 같아야 한다.
- Status no-op: PUT 없이 최초 detail을 confirmed readback으로 사용한다.

write service는 참조 점검을 반복하지 않는다. AI가 점검한 초안을 보여 주고 같은 대화에서 승인받은 후 실행한다.
저장이 거절되면 먼저 상태, 요청·응답, 재조회 결과를 알린다. 수정이 필요하면 전체 초안을 재점검하고
기존 룰과 최종 교체본을 다시 보여 준 뒤 새로 승인받는다. 결과가 불확실할 때는 현재 상태부터 조회하고 자동으로 재전송하지 않는다.

## AI 지침 표면

`worker/src/ai-instructions.ts`는 다음을 함께 생성한다.

- MCP `initialize.instructions`
- `npm run --silent instructions:gpt` 출력
- MCP tool description
- OpenAPI operation summary/description
- 반복되는 runtime guidance

문서나 GPT/Claude별 파일에 전체 전문을 복사하지 않는다. 테스트는 도구 이름,
MCP/OpenAPI description 일치, GPT Actions의 300자 제한, reference search/detail 순서를
고정한다.
