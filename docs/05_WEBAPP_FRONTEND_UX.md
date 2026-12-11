# 05. Web App Frontend UX

## 역할

웹앱은 SmartThings PAT 연결과 상태 확인, Claude/GPT 진입 안내를 담당한다.
실험실에서는 기존 공식 Rules API Rule을 편집하고 사용자가 검토 후 적용할 수 있다.
AI 도구의 생성·수정·삭제·활성·비활성 확인은 기존처럼 채팅에서 처리한다.
과거 proposal 승인 화면은 복원하지 않는다.

## 라우트

```text
/             연결 상태와 PAT/AI 사용 화면
/connect      일반 연결 또는 reconnect ticket 처리
/about        서비스 소개
/labs/rules   실험실 룰 목록
/labs/rules/:locationId/:ruleId  특정 룰 독립 편집
/privacy.html 한·영 개인정보 처리방침
```

그 밖의 SPA 경로는 `/`로 이동한다.

## 기본 화면

연결되지 않은 상태:

- 서비스 설명과 오픈 베타 표시
- SmartThings PAT 발급 페이지 링크
- PAT 입력과 원문 표시 전환
- 연결 확인 버튼
- PAT를 AI 채팅에 붙여 넣지 말라는 경고
- GPT/Claude 진입과 Claude 설정 안내

연결된 상태:

- 연결 활성, PAT 만료 예상 시각
- Locations, Devices, Rules 요약
- Location 선택과 Rule 목록·상세 read-only 표시
- 새로고침
- SmartThings 연결 해제
- 연결 초기화

서버 연결을 확인하기 전에는 브라우저의 이전 화면 값만으로 연결됐다고 표시하지 않는다.

## 연결과 reconnect

일반 연결은 현재 browser connection에 PAT를 저장한다. `/connect#reconnect=...`는 일반
cookie가 아니라 ticket이 가리키는 기존 Claude/GPT connection에 PAT를 다시 저장하고
현재 browser cookie도 같은 connection으로 맞춘다. browser는 복구·승인 정보를 탭의
sessionStorage에 최대 10분간 보관한 뒤 fragment를 주소창에서 제거한다. 저장소가
차단되면 새로고침 복구를 위해 fragment를 유지한다. PAT는 저장하지 않으며 reconnect
ticket은 JSON body로만 서버에 전송한다.
구형 `?reconnect=...` query는 처리하지 않는다.

reconnect ticket이 만료·재사용·reset된 경우 PAT를 저장하지 않고 새 연결 절차를
안내한다.

## AI 진입 영역

기존 AI 사용 카드의 배치와 스타일을 유지하며 ChatGPT·Claude 각각 서비스 열기와
연결 방법 버튼을 제공한다. ChatGPT 열기는 서비스 홈 이동이며 설치 완료를 뜻하지 않는다.
ChatGPT 도움말은 Plugins → ＋ → Add custom MCP server부터 이름·Server URL 입력,
OAuth 선택, 주의사항 확인, 플러그인 생성·승인·설치, 대화에서 @로 선택하는 순서로 안내한다.
기존 GPT 링크는 제공하지 않으며 사용자 화면에는 지원 종료 안내 한 줄만 남긴다.
PAT 등록 성공만으로 AI 연결 완료를 표시하지 않는다.

두 도움말은 현재 origin의 `/mcp` URL과 복사 버튼을 제공한다. 키보드 초점 유지,
Escape 닫기와 초점 복귀를 지원한다. Claude 연결 방법은 다음 절차를 보여준다.

```text
1. Claude > Customize > Connectors > Add custom connector
2. Connector URL에 https://<current-origin>/mcp 입력
3. 연결과 OAuth 동의 완료
```

지원 기능 pill은 연결 상태, Locations, Devices, Rules 조회, 생성, 수정, 삭제,
켜기/끄기의 짧은 설명만 제공한다.

## 연결 삭제의 차이

### SmartThings 연결 해제

- 암호화 PAT와 실험실 검토 데이터 삭제, 이 탭의 편집 초안 폐기
- 현재 browser connection과 AI OAuth grant 유지
- PAT를 다시 등록하면 기존 Claude/GPT 승인을 재사용 가능

### 연결 초기화

- 기존 ConnectionGate를 inactive 처리
- PAT, reconnect nonce, AI OAuth grant 폐기
- 기존 cookie 제거 후 새 connection ID 발급

공용 PC 사용자는 연결 해제가 아니라 연결 초기화를 사용하도록 안내한다.

## 실패 UX

### PAT 없음 또는 만료

```text
SmartThings 연결이 필요합니다.
연결 페이지에서 PAT를 다시 등록한 뒤 AI 채팅에서 요청을 재시도하세요.
```

reconnect URL을 제공하되 PAT, raw connection ID, OAuth token을 URL에 넣지 않는다.

### 위치 또는 기기 모호

사용 가능한 이름을 나열하고 사용자가 location/device/component를 선택하게 한다.
서버나 UI가 device ID를 추측하지 않는다.

### SmartThings write 거부 또는 불확정

`executionStatus`, SmartThings 응답, readback을 표시한다. JSON을 수정해야 하면 AI가
다시 점검하고 최종 JSON을 보여준 뒤 새 확인을 받도록 안내한다.

## 브라우저 저장소

허용:

- HttpOnly `st_rule_copilot` connection cookie
- 테마처럼 비민감한 UI 설정

금지:

- PAT
- OAuth access/refresh token
- Authorization header
- reconnect ticket의 장기 저장

`/api/session`과 reset 응답 JSON에는 raw connection ID를 포함하지 않는다. 식별자는
HttpOnly cookie에만 유지한다.

## 디자인 원칙

- 모바일에서도 PAT 연결과 삭제 경계가 먼저 보이게 한다.
- MCP, OAuth, Durable Object 같은 용어는 설정 도움말 이상으로 노출하지 않는다.
- 경고는 사용자가 행동해야 하는 위치에 짧게 둔다.
- 실험실의 명시적 검토·적용 외의 일반 조회·편집은 실제 저장으로 표시하지 않는다.

## 실험실 편집기

- 연결 후 스마트싱스 상태 요약 카드 바로 위의 `실험실 - Rules GUI 편집기`에서 같은 탭으로 진입한다. 실험실 플라스크 아이콘과 제목 옆에 `열기` 버튼을 두어 진입 영역을 간결하게 유지한다. 현재 선택 장소를 전달하며 PAT를 재입력하지 않는다. 미연결 화면에서도 같은 진입 영역을 제공한다.
- 미연결이면 기존 입력 폼으로 안내하고 성공 후 의도한 편집 경로로 돌아간다. AI reconnect/OAuth continuation 처리 중에는 해당 흐름이 우선한다.
- 편집기 URL에 직접 들어온 경우에도 cookie/PAT 없음·만료는 오류가 아닌 `SmartThings를 연결해 주세요` 안내와 연결 버튼을 표시한다. 실제 통신·서버 오류는 `연결 상태 확인 실패`와 재시도로 구분하며, 초안 유지 안내는 탭에 초안이 있을 때만 표시한다.
- 직접 룰 주소는 전체 룰 목록 조회 없이 해당 상세를 연다. 장소·기기 이름은 보조 조회하며 기능 정의는 편집하는 지점에서만 요청한다.
- 기존 세로 흐름·분기·시간표·값 팝오버·아이콘을 공통 컴포넌트로 재사용한다. 단일 룰 화면에는 전체 목록이 없다.
- 초안과 입력값은 탭 메모리에만 둔다. 새로고침·탭 닫기에 소멸 안내를 제공하며 서버 저장된 초안으로 표현하지 않는다.
- 연결 만료 후 같은 탭에서 PAT를 갱신하면 원본을 재조회·대조한다. 다른 연결 또는 명시적 해제·초기화는 이전 초안과 검토 ID를 폐기한다.
- `변경 검토 후 적용`에서 대상·변경 요약·기존/최종 전체 JSON을 제공한다. 사용자가 `적용`을 누를 때만 검토 ID로 서버 저장을 요청한다.
- 결과 복구용 불투명 검토 ID만 sessionStorage에 보관한다. 서버 기한은 10분이며 PAT·Rule 본문을 브라우저 저장소에 넣지 않는다.
- 기존 룰 수정만 지원한다. 생성·삭제·상태 변경, 기존 하단 룰 목록의 편집 버튼, 채팅 GUI는 이번 범위에 포함하지 않는다.
