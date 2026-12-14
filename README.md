# SmartThings Rules Copilot

[한국어](#한국어) | [English](#english)

## 한국어

SmartThings Rules Copilot은 사용자의 SmartThings PAT로 Locations, Devices, Rules를
조회하고 ChatGPT·Claude의 Remote MCP 연결로 Rule을 초안·검토·관리할 수
있게 하는 Cloudflare 기반 오픈소스 웹앱입니다.

> 이 프로젝트는 Samsung 또는 SmartThings의 공식 제품이 아닌 커뮤니티 프로젝트이며,
> 현재 오픈 베타로 제공됩니다. 홈 자동화 변경은 실제 기기 동작에 영향을 줄 수 있으므로
> 최종 Rule과 대상을 확인한 뒤 사용하세요.

- 호스팅된 웹앱: <https://st-rules-copilot.woongts.workers.dev>
- 개인정보 처리방침: <https://st-rules-copilot.woongts.workers.dev/privacy.html>

### 바로 사용하기

1. [웹앱](https://st-rules-copilot.woongts.workers.dev)을 열고 안내에 따라 SmartThings PAT를
   등록합니다. PAT는 웹앱에만 입력하고 AI 채팅에는 붙여 넣지 마세요.
2. 웹앱의 ChatGPT 또는 Claude 연결 도움말을 따라 MCP 서버를 등록하고 OAuth로
   연결을 승인합니다. 두 서비스 모두 아래 서버 주소를 사용합니다.

   ```text
   https://st-rules-copilot.woongts.workers.dev/mcp
   ```

3. ChatGPT는 새 대화에서 @로 등록한 플러그인을 선택하세요. Claude는 새 대화에서 바로
   “연결 상태와 기기 목록을 확인해 줘”라고 요청할 수 있습니다.
4. 원하는 자동화를 설명한 뒤 AI가 보여주는 최종 Rule과 대상을 검토합니다.
   생성·수정·삭제는 같은 채팅에서 명시적으로 확인한 뒤 진행합니다.

PAT가 만료되면 기존 AI 연결이 안내하는 복구 링크에서 새 PAT를 등록하세요.
자세한 등록 순서는 [ChatGPT 연결 안내](docs/07_GPT_UX.md#mcp-사용자-흐름)와
[Claude 연결 안내](docs/06_CLAUDE_UX.md#연결-흐름)를 참고하세요.

기존 GPTs 방식의 연결은 GPTs 지원 종료일에 함께 종료됩니다.

### 주요 기능

- 웹앱에서 SmartThings PAT 연결, 해제, 초기화
- Locations, Devices, Rules 및 Rule 상세 조회
- Rule reference 검색과 초안 JSON의 location/device/component/capability 참조 점검
- Remote MCP로 12개 조회·관리 도구와 연결 복구용 `getReconnectLink` 제공
- 채팅 확인 기반 Rule 생성, 전체 교체 수정, 삭제
- MCP에서 룰 활성화·비활성화는 일시 중단했습니다. 현재 상태는 조회할 수 있습니다.
- 실제 SmartThings 요청·응답과 같은 PAT의 재조회 결과 보고
- GPT/Claude 연결 복구용 일회성 reconnect URL

저장된 PAT가 없거나 SmartThings에서 폐기되어 401이 반환되면 기존 AI 연결에 묶인
복구 링크를 안내합니다. MCP에서는 `getReconnectLink`로 새 링크를 직접 요청할 수도
있습니다. 복구 화면은 새로고침해도 대상을 유지하며, 잘못된 새 PAT는 같은 화면에서
다시 입력합니다. ChatGPT·Claude의 OAuth 인증 자체가 끊긴 경우에는 웹앱의 연결 복구
도움말에 따라 해당 서비스에서 다시 승인합니다.

### 안전 경계

- SmartThings Rules API는 PAT/user-principal token으로만 호출합니다.
- SmartApp token fallback은 지원하지 않습니다.
- PAT는 브라우저 저장소에 넣지 않고 서버의 연결별 Durable Object에 암호화해 최대
  24시간 보관합니다.
- PAT, Authorization header, client secret 및 OAuth token은 로그·오류 응답·일반 API
  응답에 노출하지 않습니다. OAuth token은 유효한 grant에 대한 표준 token endpoint 성공
  응답에서만 반환됩니다.
- 공식 GPT/Claude 지침은 최종 변경 내용과 대상을 보여주고 사용자의 명시적 확인을 받은 뒤
  Rule write 도구를 호출하도록 요구합니다. 서버는 외부 AI 채팅에서 실제 확인이 있었는지를
  독립적으로 검증하지 않습니다.
- write 성공은 같은 PAT의 `readback.confirmed=true`로 확인된 경우에만 확정합니다.

자세한 경계는 [보안·개인정보 문서](docs/08_SECURITY_AND_PRIVACY.md)와
[수용 조건](docs/10_ACCEPTANCE_TESTS.md)을 참고하세요.

### 기술 구조

```text
Vite + React + TypeScript
        │ static assets
        ▼
Cloudflare Worker + Hono
  ├─ Web/API
  ├─ OAuth Provider
  ├─ Remote MCP
  ├─ GPT Actions
  └─ SmartThings REST client
        │
        ├─ Durable Objects
        ├─ Workers KV
        └─ Workers Secrets
```

### 로컬 실행

Node.js 22.12 이상과 npm이 필요합니다.

```powershell
npm ci
Copy-Item worker/wrangler.example.jsonc worker/wrangler.jsonc
Copy-Item worker/.dev.vars.example worker/.dev.vars
```

`.dev.vars`에 로컬 개발용 암호화 키를 설정합니다. `npm run dev`는 로컬 Worker와
로컬 저장소를 사용하므로 `worker/wrangler.jsonc`의 KV placeholder는 그대로 두어도
됩니다. 이 두 파일은 Git에서 제외됩니다. 실제 Cloudflare 배포 준비는 다음 절을 따르세요.

```powershell
npm run check
npm run dev
```

`npm run check`는 Worker/frontend typecheck, Cloudflare Vitest 통합 테스트, frontend 연결 흐름 테스트,
Worker dry-run build, frontend production build를 실행합니다.

### 자신의 Cloudflare 계정에 배포

이 방식은 개인 서버나 VPS에 설치하는 self-hosting이 아닙니다. 자신의 Cloudflare 계정에
Worker, KV namespace, Durable Object를 배포하며 사용량, 할당량, 요금도 그 계정에
귀속됩니다. 먼저 위의 **로컬 실행** 준비를 완료하세요.

1. Cloudflare에 로그인하고 두 KV namespace를 만듭니다.

   ```powershell
   Push-Location worker
   npx wrangler login
   npx wrangler kv namespace create st-rules-copilot-app
   npx wrangler kv namespace create st-rules-copilot-oauth
   Pop-Location
   ```

   출력된 두 namespace ID를 기록합니다.

2. `worker/wrangler.jsonc`에서 `name`을 자신의 Worker 이름으로 바꾸고 `APP_KV`,
   `OAUTH_KV`의 placeholder를 방금 만든 namespace ID로 교체합니다. ChatGPT·Claude를
   MCP로 연결할 경우 `GPT_ACTIONS_CLIENT_ID`와 `GPT_ACTIONS_REDIRECT_URIS`는 비워 두어도 됩니다.
   Durable Object는 첫 배포 때 설정의 migration을 통해 생성됩니다.

3. Production 암호화 키를 Cloudflare secret으로 등록합니다. `.dev.vars`는 로컬 개발
   전용이며 Production에는 사용되지 않습니다. 아래 명령은 32-byte 난수를 화면에
   출력하지 않고 Wrangler에 바로 전달합니다.

   ```powershell
   Push-Location worker
   node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))" | npx wrangler secret put ST_TOKEN_ENC_KEY
   Pop-Location
   ```

   실제 secret과 resource ID가 든 파일은 커밋하지 마세요.

4. 저장소 루트에서 배포합니다.

   ```powershell
   npm run deploy:production
   ```

   이 명령은 전체 검사를 통과한 뒤 기본 Worker를 배포합니다. Wrangler가 출력한
   `workers.dev` 주소의 홈페이지와 `/privacy.html`을 확인하세요.

5. 사용할 AI 클라이언트를 연결합니다.

   - [Claude 플러그인](https://claude.ai/plugins)에서 추가 → 커스텀 커넥터 추가를 선택합니다.
     서버 URL에 `https://<worker-domain>/mcp`를 입력하고 [Claude 연결 안내](docs/06_CLAUDE_UX.md)를 따르세요.
   - [ChatGPT 플러그인](https://chatgpt.com/plugins)에서 추가 → 사용자 지정 MCP 서버 추가를 선택합니다.
     이름과 `https://<worker-domain>/mcp`를 입력하고 [ChatGPT 연결 안내](docs/07_GPT_UX.md)를 따르세요.

### 문서

- [문서 안내](docs/README.md)
- [Cloudflare 구조](docs/02_CLOUDFLARE_ARCHITECTURE.md)
- [SmartThings token과 Rules](docs/03_SMARTTHINGS_TOKEN_AND_RULES.md)
- [MCP와 GPT Actions 계약](docs/04_MCP_AND_ACTION_CONTRACTS.md)
- [Claude 연결 UX](docs/06_CLAUDE_UX.md)
- [ChatGPT 연결 UX](docs/07_GPT_UX.md)
- [보안·개인정보](docs/08_SECURITY_AND_PRIVACY.md)
- [수용 조건](docs/10_ACCEPTANCE_TESTS.md)

### 기여와 보안 제보

기여 절차는 [CONTRIBUTING.md](CONTRIBUTING.md)를 참고하세요. 취약점이나 인증정보 노출은
공개 Issue 대신 [SECURITY.md](SECURITY.md)의 비공개 제보 절차를 사용해 주세요.

### 라이선스

[MIT License](LICENSE)로 배포합니다. 포함된 제3자 아이콘과 상표의 별도 조건은
[Third-Party Notices](THIRD_PARTY_NOTICES.md)를 참고하세요.

---

## English

[한국어로 이동](#한국어)

SmartThings Rules Copilot is an open-source web app hosted on Cloudflare. It uses
your SmartThings Personal Access Token (PAT) to read Locations, Devices, and Rules,
and lets you draft, review, and manage Rules through a Remote MCP connection in
ChatGPT or Claude.

> This is a community project, not an official Samsung or SmartThings product.
> It is currently in open beta. Home automation changes can affect real devices;
> review the final Rule and its targets before confirming a change.

- Hosted app: <https://st-rules-copilot.woongts.workers.dev>
- Privacy policy: <https://st-rules-copilot.woongts.workers.dev/privacy.html>

### Get started

1. Open the [web app](https://st-rules-copilot.woongts.workers.dev) and follow its
   instructions to register your SmartThings PAT. Enter the PAT only in the web
   app, never in an AI chat.
2. Follow the app's ChatGPT or Claude connection guide to register the MCP server
   and authorize the connection with OAuth. Both clients use the same server URL:

   ```text
   https://st-rules-copilot.woongts.workers.dev/mcp
   ```

3. In ChatGPT, type @ in a new conversation and select your plugin. In Claude,
   start a new conversation. Ask the assistant to check your connection and list your devices.
4. Describe the automation you want, then review the final Rule and targets shown
   by the AI. Explicitly confirm in the same chat before creating, updating,
   or deleting a Rule.

When your PAT expires, use the recovery link provided by your existing AI
connection to register a new PAT. See the detailed
[ChatGPT guide](docs/07_GPT_UX.md#mcp-사용자-흐름) and
[Claude guide](docs/06_CLAUDE_UX.md#연결-흐름), currently in Korean.

The legacy GPTs connection will end when GPTs support ends.

### Features

- Connect, disconnect, and reset a SmartThings PAT through the web app
- Read Locations, Devices, Rules, and Rule details
- Search Rule references and check location/device/component/capability references
  in draft Rule JSON
- Use 12 read and management tools over Remote MCP, plus `getReconnectLink` for
  connection recovery
- Create, fully replace, and delete Rules after chat confirmation
- You can check current Rule status. Enabling and disabling Rules through MCP is temporarily paused.
- Inspect the actual SmartThings request, response, and readback using the same PAT
- Recover ChatGPT or Claude connections through a single-use reconnect URL

If the stored PAT is missing or SmartThings rejects it with HTTP 401, the tools
provide a recovery link bound to the existing AI connection. MCP clients can also
request a new link with `getReconnectLink`. The recovery page preserves its target
across refreshes and lets you retry an invalid replacement PAT. If the ChatGPT or
Claude OAuth authorization itself has expired, follow the app's recovery help to
authorize the connection again in that service.

### Safety and privacy

- The SmartThings Rules API is called only with a PAT/user-principal token.
- SmartApp token fallback is not supported.
- PATs are not stored in browser storage. They are encrypted in a per-connection
  Durable Object on the server and retained for at most 24 hours.
- PATs, Authorization headers, client secrets, and OAuth tokens are excluded from
  logs, error responses, and ordinary API responses. OAuth tokens are returned only
  by the standard token endpoint after a valid grant exchange.
- The official AI instructions require showing the final change and targets and
  obtaining explicit user confirmation before calling a Rule write tool. The server
  cannot independently verify that confirmation occurred in an external AI chat.
- A write is reported as confirmed only when a readback with the same PAT returns
  `readback.confirmed=true`.

See [Security and privacy](docs/08_SECURITY_AND_PRIVACY.md) and
[Acceptance criteria](docs/10_ACCEPTANCE_TESTS.md) for details, currently in Korean.

### Architecture

```text
Vite + React + TypeScript
        │ static assets
        ▼
Cloudflare Worker + Hono
  ├─ Web/API
  ├─ OAuth Provider
  ├─ Remote MCP
  ├─ GPT Actions
  └─ SmartThings REST client
        │
        ├─ Durable Objects
        ├─ Workers KV
        └─ Workers Secrets
```

### Run locally

Requires Node.js 22.12 or later and npm. The examples below use PowerShell.

```powershell
npm ci
Copy-Item worker/wrangler.example.jsonc worker/wrangler.jsonc
Copy-Item worker/.dev.vars.example worker/.dev.vars
```

Set a local development encryption key in `.dev.vars`. `npm run dev` uses a local
Worker and local storage, so the KV placeholders in `worker/wrangler.jsonc` can
remain unchanged. Both configuration files are ignored by Git. For a real
Cloudflare deployment, follow the next section.

```powershell
npm run check
npm run dev
```

`npm run check` runs Worker and frontend type checks, Cloudflare Vitest integration
tests, frontend connection-flow tests, the frontend production build, and a Worker
deployment dry run.

### Deploy to your own Cloudflare account

This deployment runs on Cloudflare rather than a personal server or VPS. The
Worker, KV namespaces, and Durable Object belong to your Cloudflare account,
including its usage, quotas, and billing. Complete the local setup above first.

1. Sign in to Cloudflare and create two KV namespaces:

   ```powershell
   Push-Location worker
   npx wrangler login
   npx wrangler kv namespace create st-rules-copilot-app
   npx wrangler kv namespace create st-rules-copilot-oauth
   Pop-Location
   ```

   Keep the two namespace IDs from the output.

2. In `worker/wrangler.jsonc`, set `name` to your Worker name and replace the
   `APP_KV` and `OAUTH_KV` placeholders with those namespace IDs. For ChatGPT and
   Claude MCP connections, leave `GPT_ACTIONS_CLIENT_ID` and
   `GPT_ACTIONS_REDIRECT_URIS` empty. The configured migration creates the Durable
   Object on the first deployment.

3. Register the production encryption key as a Cloudflare secret. `.dev.vars` is
   for local development only. This command sends 32 random bytes directly to
   Wrangler without printing the key:

   ```powershell
   Push-Location worker
   node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))" | npx wrangler secret put ST_TOKEN_ENC_KEY
   Pop-Location
   ```

   Do not commit files containing real secrets or resource IDs.

4. Deploy from the repository root:

   ```powershell
   npm run deploy:production
   ```

   This command runs the full checks, then deploys the default Worker. Verify the
   homepage and `/privacy.html` at the `workers.dev` URL printed by Wrangler.

5. Connect your AI client:

   - In [Claude Plugins](https://claude.ai/plugins), select Add → Add custom connector.
     Enter `https://<worker-domain>/mcp`, keep the detected OAuth settings, and approve the connection.
     See the [Claude connection guide](docs/06_CLAUDE_UX.md).
   - In [ChatGPT Plugins](https://chatgpt.com/plugins), select Add → Add custom MCP server.
     Enter a name and `https://<worker-domain>/mcp`. Keep OAuth selected, create the plugin,
     continue to the approval screen, then select the plugin with @ in a new conversation.
     See the [ChatGPT connection guide](docs/07_GPT_UX.md).

### Documentation

The detailed project documents are currently in Korean:

- [Documentation index](docs/README.md)
- [Cloudflare architecture](docs/02_CLOUDFLARE_ARCHITECTURE.md)
- [SmartThings tokens and Rules](docs/03_SMARTTHINGS_TOKEN_AND_RULES.md)
- [MCP and GPT Actions contracts](docs/04_MCP_AND_ACTION_CONTRACTS.md)
- [Claude connection guide](docs/06_CLAUDE_UX.md)
- [ChatGPT connection guide](docs/07_GPT_UX.md)
- [Security and privacy](docs/08_SECURITY_AND_PRIVACY.md)
- [Acceptance criteria](docs/10_ACCEPTANCE_TESTS.md)

### Contributing and security reports

See [CONTRIBUTING.md](CONTRIBUTING.md) for contribution guidelines. Report
vulnerabilities or exposed credentials privately using the process in
[SECURITY.md](SECURITY.md), rather than opening a public issue.

### License

Released under the [MIT License](LICENSE). See
[Third-Party Notices](THIRD_PARTY_NOTICES.md) for separate terms covering included
third-party icons and trademarks.
