import { env as runtime } from "cloudflare:workers";
import { createExecutionContext, waitOnExecutionContext, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EXTENSION_ID, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { OAuthProvider, getOAuthApi } from "@cloudflare/workers-oauth-provider";
import { oauthProviderOptions } from "../src/index";
import { sha256Base64Url } from "../src/crypto";
import { toolNames, mcpOnlyToolNames } from "../src/ai-instructions";
import { BETA_METADATA_PATH, BETA_PATH, BETA_SCOPE, CARD_ASSET, LEGACY_PREVIEW_SCOPE } from "../src/mcp-beta/config";
import { RESOURCE_URI } from "../src/mcp-beta/contract";
import { SMARTTHINGS_RULES_SCOPE } from "../src/oauth";
import { TokenStore } from "../src/token-store";
import type { Env } from "../src/types";
import { MemoryKV } from "./memory-kv";
import { approveOAuthRequest, connectionIdFromCookie, cookiePair, issueOAuthAccessToken,
  switchOnRuleJson, workerRequest } from "./test-helpers";

const resource = "http://localhost" + BETA_PATH;
const beta = { scope: BETA_SCOPE, resource };
const redirect = "https://client.example/return";
const version = "2025-11-25";
const init = {
  protocolVersion: version, clientInfo: { name: "test", version: "1" },
  capabilities: { extensions: { [EXTENSION_ID]: { mimeTypes: [RESOURCE_MIME_TYPE] } } }
};
let env: Env;
let cookie: string;
let connection: string;
let calls: string[];

beforeEach(async () => {
  const unlimited = { limit: async () => ({ success: true }) } as RateLimit;
  env = {
    MCP_BETA_ENABLED: "true", CONNECTION_GATE: runtime.CONNECTION_GATE,
    SMARTTHINGS_API_BASE: "https://fixtures.invalid/v1", ST_TOKEN_ENC_KEY: crypto.randomUUID(),
    APP_KV: new MemoryKV() as unknown as KVNamespace, OAUTH_KV: new MemoryKV() as unknown as KVNamespace,
    ASSETS: { fetch: async () => new Response("<html>web app shell</html>") } as unknown as Fetcher,
    PUBLIC_RESOURCE_RATE_LIMITER: unlimited, SIDE_EFFECT_RATE_LIMITER: unlimited
  };
  const session = await workerRequest("/api/session", { method: "POST" }, env);
  cookie = cookiePair(session.headers.get("set-cookie")!);
  connection = connectionIdFromCookie(cookie);
  await new TokenStore(env).savePat(connection, crypto.randomUUID());
  calls = [];
  vi.stubGlobal("fetch", async (input: RequestInfo, options?: RequestInit) => {
    const req = new Request(input, options);
    const url = new URL(req.url);
    calls.push(req.method + " " + url.pathname);
    if (req.method !== "GET" || url.origin !== "https://fixtures.invalid") throw Error("Unexpected request");
    const rule = { id: "rule", locationId: "home", ...switchOnRuleJson(), ownerId: "private-owner" };
    if (url.pathname === "/v1/locations") return Response.json({ items: [{ locationId: "home", name: "우리 집" }] });
    if (url.searchParams.get("locationId") !== "home") throw Error("Missing location");
    if (url.pathname === "/v1/rules") return Response.json({ items: [rule] });
    if (url.pathname === "/v1/rules/rule") return Response.json(rule);
    if (url.pathname === "/v1/devices") return Response.json({ items: [{
      deviceId: "dev-1", locationId: "home", label: "거실등",
      components: [{ id: "main", icon: "oneui/oic.d.light", capabilities: [{ id: "switch", version: 1 }] }]
    }] });
    throw Error("Unexpected path");
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

async function sameClient() {
  const registration = await workerRequest("/oauth/register", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ redirect_uris: [redirect], client_name: "shared host",
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      token_endpoint_auth_method: "client_secret_post" })
  }, env);
  const { client_id, client_secret } = await registration.json<{ client_id: string; client_secret: string }>();
  const url = (scope?: string, target?: string) => {
    const request = new URL("http://localhost/oauth/authorize");
    request.search = new URLSearchParams({ client_id, response_type: "code", redirect_uri: redirect,
      ...(scope ? { scope } : {}), ...(target ? { resource: target } : {}) }).toString();
    return request;
  };
  async function exchange(params: Record<string, string>) {
    return workerRequest("/oauth/token", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id, client_secret, ...params }).toString()
    }, env);
  }
  async function connect(scope?: string, target?: string) {
    const { authorized, consentBody } = await approveOAuthRequest(url(scope, target), cookie, env);
    const code = new URL(authorized.headers.get("location")!).searchParams.get("code")!;
    const response = await exchange({ grant_type: "authorization_code", code, redirect_uri: redirect });
    expect(response.status).toBe(200);
    return { consentBody, ...await response.json<{ access_token: string; refresh_token: string; scope: string }>() };
  }
  async function oldTokens() {
    // Simulate a genuine grant issued by the previous, read-only release.
    const legacy = { ...oauthProviderOptions, scopesSupported: [LEGACY_PREVIEW_SCOPE],
      tokenExchangeCallback: () => ({ accessTokenProps: { connectionId: connection, scopes: [LEGACY_PREVIEW_SCOPE] } })
    };
    const oauth = getOAuthApi(legacy, env);
    const request = await oauth.parseAuthRequest(new Request(url(LEGACY_PREVIEW_SCOPE, resource)));
    const { redirectTo } = await oauth.completeAuthorization({
      request, scope: [LEGACY_PREVIEW_SCOPE], userId: connection, metadata: {},
      props: { connectionId: connection, preview: true }, revokeExistingGrants: false
    });
    const code = new URL(redirectTo).searchParams.get("code")!;
    const ctx = createExecutionContext();
    const result = await new OAuthProvider<Env>(legacy).fetch(new Request("http://localhost/oauth/token", {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id, client_secret, grant_type: "authorization_code", redirect_uri: redirect, code })
    }), env, ctx);
    await waitOnExecutionContext(ctx);
    expect(result.status).toBe(200);
    return result.json<{ access_token: string; refresh_token: string }>();
  }
  return { url, connect, exchange, oldTokens };
}

function rpc(access: string, method: string, params: unknown = {}, sid = "", path = BETA_PATH) {
  return workerRequest(path, {
    method: "POST",
    headers: { accept: "application/json, text/event-stream", "content-type": "application/json",
      authorization: "Bearer " + access, ...(sid ? { "mcp-session-id": sid, "mcp-protocol-version": version } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: method.startsWith("notifications/") ? undefined : 1, method, params })
  }, env);
}

async function discoveryResult(response: Response) {
  expect(response.status).toBe(200);
  const body = await response.text();
  const event = body.split(/\r?\n/).find(line => line.startsWith("data:"));
  return JSON.parse(event ? event.slice(5) : body).result;
}

it.each([true, false])("advertises the same editor tools and icons on both grants (card=%s)", async card => {
  const params = { ...init, capabilities: card ? init.capabilities : {} };
  const icons = [{ src: "http://localhost/st-rule-copilot-256.png", mimeType: "image/png", sizes: ["256x256"] }];
  for (const path of ["/mcp", BETA_PATH]) {
    const access = await issueOAuthAccessToken(cookie, env, path === BETA_PATH ? beta : undefined);
    const response = await rpc(access, "initialize", params, "", path);
    expect((await discoveryResult(response)).serverInfo.icons).toEqual(icons);
    const sid = response.headers.get("mcp-session-id") ?? "";
    expect(sid).toBeTruthy();
    expect((await rpc(access, "notifications/initialized", {}, sid, path)).status).toBe(202);
    const { tools } = await discoveryResult(await rpc(access, "tools/list", {}, sid, path));
    expect(tools).toHaveLength(card ? 15 : 14);
    expect(tools).toContainEqual(expect.objectContaining({ name: "previewRuleChange" }));
    for (const tool of tools) {
      expect(tool.icons, tool.name).toEqual(icons);
      expect(tool.inputSchema.type).toBe("object");
    }
    if (card) {
      expect(tools).toContainEqual(expect.objectContaining({
        name: "previewRuleChange", _meta: expect.objectContaining({
          ui: { resourceUri: RESOURCE_URI, visibility: ["model", "app"] }
        })
      }));
    }
    expect(calls).toEqual([]);
    const call = await rpc(access, "tools/call", { name: "getStatus", arguments: {} }, sid, path);
    const status = await discoveryResult(call);
    expect(status.structuredContent.connected).toBe(true);
    expect(JSON.stringify(status)).not.toContain("st-rule-copilot-256.png");
    expect(calls.splice(0)).toEqual(["GET /v1/locations"]);
  }
});

it("keeps previewRuleChange across card discovery, text sessions and one-shot calls without enabling beta", async () => {
  delete env.MCP_BETA_ENABLED;
  const access = await issueOAuthAccessToken(cookie, env);
  const standard = (method: string, params: unknown = {}, sid = "") => rpc(access, method, params, sid, "/mcp");
  const opened = await standard("initialize", init);
  const icons = [{ src: "http://localhost/st-rule-copilot-256.png", mimeType: "image/png", sizes: ["256x256"] }];
  expect((await discoveryResult(opened)).serverInfo).toEqual({ name: "smartthings-rules-copilot", version: "0.1.0", icons });
  const sid = opened.headers.get("mcp-session-id")!;
  expect(sid).toBeTruthy();
  expect((await standard("notifications/initialized", {}, sid)).status).toBe(202);
  const { tools } = await discoveryResult(await standard("tools/list", {}, sid));
  for (const tool of tools) expect(tool.icons).toEqual(icons);
  const names = tools.map((tool: { name: string }) => tool.name);
  expect(names).toHaveLength(15);
  expect(names).toEqual(expect.arrayContaining(["previewRuleChange", "getRuleEditorOptions", "createRuleConfirmed"]));
  expect(names).not.toContain("setRuleStatusConfirmed");
  const open = { name: "previewRuleChange", arguments: { locationId: "home", ruleId: "rule" } };
  const original = await discoveryResult(await standard("tools/call", open, sid));
  expect(original.structuredContent.check).toMatchObject({ basis: "original", referencesOk: true });
  const deviceIcons = "rules-copilot/device-icons";
  expect(original._meta?.[deviceIcons]).toEqual([[0, 0, "oneui/oic.d.light"]]);
  expect(JSON.stringify(original.structuredContent)).not.toContain("oneui/");

  const textSession = await standard("initialize", { ...init, capabilities: {} });
  const textId = textSession.headers.get("mcp-session-id")!;
  expect(textId).toBeTruthy();
  expect((await standard("tools/list", {}, textId)).status).toBe(400);
  expect((await standard("notifications/initialized", {}, textId)).status).toBe(202);
  for (const id of [textId, ""]) {
    const list = await discoveryResult(await standard("tools/list", {}, id));
    expect(list.tools.map((tool: { name: string }) => tool.name)).toEqual(names.filter((name: string) => name !== "getRuleEditorOptions"));
    const start = calls.length;
    const result = await discoveryResult(await standard("tools/call", open, id));
    expect(calls.slice(start)).toEqual(["GET /v1/locations", "GET /v1/rules/rule", "GET /v1/devices"]);
    expect(result._meta?.[deviceIcons]).toEqual(original._meta[deviceIcons]);
    expect(result.structuredContent).toEqual(original.structuredContent);
    expect(JSON.stringify(result.content)).not.toContain("oneui/");
    expect(result.content[0].text).toContain("```json");
  }
  calls.length = 0;
  expect((await standard("tools/call", open, crypto.randomUUID())).status).toBe(404);
  expect((await standard("tools/call", open, "invalid")).status).toBe(404);
  expect((await standard("resources/read", { uri: RESOURCE_URI })).status).toBe(400);
  expect(calls).toEqual([]);
});

it("separates editor sessions even for the same PAT connection across both OAuth grants", async () => {
  const regular = await issueOAuthAccessToken(cookie, env);
  const other = await issueOAuthAccessToken(cookie, env, beta);
  const sid = (await rpc(regular, "initialize", init, "", "/mcp")).headers.get("mcp-session-id")!;
  const otherSid = (await rpc(other, "initialize", init)).headers.get("mcp-session-id")!;
  expect(sid && otherSid).toBeTruthy();
  expect((await rpc(other, "ping", {}, sid)).status).toBe(404);
  expect((await rpc(regular, "ping", {}, otherSid, "/mcp")).status).toBe(404);
});

it("stays closed by default, including its metadata, internal HTML and consent", async () => {
  const client = await sameClient();
  delete env.MCP_BETA_ENABLED;
  for (const path of [BETA_PATH, BETA_METADATA_PATH, CARD_ASSET]) {
    const r = await workerRequest(path, undefined, env);
    expect(r.status).toBe(404);
    expect(r.headers.get("cache-control")).toBe("no-store");
  }
  expect((await workerRequest(client.url(BETA_SCOPE, resource), { headers: { cookie } }, env)).status).toBe(400);
  expect(await (await workerRequest("/.well-known/oauth-authorization-server", undefined, env)).json())
    .toMatchObject({ scopes_supported: [SMARTTHINGS_RULES_SCOPE] });
});

it("assigns separate discovery documents and challenges even with a browser cookie", async () => {
  const denied = await workerRequest(BETA_PATH, { headers: { cookie } }, env);
  expect(denied.status).toBe(401);
  expect(denied.headers.get("www-authenticate")).toContain(BETA_METADATA_PATH);
  expect(await (await workerRequest(BETA_METADATA_PATH, undefined, env)).json())
    .toMatchObject({ resource, scopes_supported: [BETA_SCOPE] });
  expect(await (await workerRequest("/.well-known/oauth-protected-resource/mcp", undefined, env)).json())
    .toMatchObject({ resource: "http://localhost/mcp", scopes_supported: [SMARTTHINGS_RULES_SCOPE] });
  expect(await (await workerRequest("/.well-known/oauth-authorization-server", undefined, env)).json())
    .toMatchObject({ scopes_supported: [SMARTTHINGS_RULES_SCOPE, BETA_SCOPE] });
  expect((await workerRequest(CARD_ASSET, undefined, env)).status).toBe(404);
  const openapi = await (await workerRequest("/action/openapi.json", undefined, env)).text();
  expect(openapi).toContain(SMARTTHINGS_RULES_SCOPE);
  expect(openapi).not.toMatch(/smartthings:rules:(?:preview|beta)|previewRuleChange|getRuleEditorOptions|st-rule-copilot-256\.png/);
});

it("rejects mixed grants, foreign resources and ambiguous audiences", async () => {
  const { url } = await sameClient();
  const mixed = url(BETA_SCOPE, resource);
  mixed.searchParams.append("resource", "http://localhost/mcp");
  for (const request of [mixed, url(LEGACY_PREVIEW_SCOPE), url(LEGACY_PREVIEW_SCOPE, resource), url(BETA_SCOPE + " " + SMARTTHINGS_RULES_SCOPE, resource),
    url(SMARTTHINGS_RULES_SCOPE, resource), url(BETA_SCOPE, "http://localhost/mcp"),
    url(BETA_SCOPE, "https://other.invalid/mcp/beta")]) {
    expect((await workerRequest(request, { headers: { cookie } }, env)).status).toBe(400);
  }
});

it("cannot upgrade a legacy consent, access token, refresh grant or pending presentation session", async () => {
  const { url, oldTokens, exchange, connect } = await sameClient();
  const old = await oldTokens();
  const gate = env.CONNECTION_GATE.getByName(connection);
  const oldConsent = url(undefined, resource);
  const csrf = crypto.randomUUID();
  const now = Date.now();
  expect(await gate.createOAuthConsentNonce(csrf, await sha256Base64Url(oldConsent.search), now + 60_000, now)).toBe(true);
  oldConsent.pathname = "/oauth/authorize/approve";
  expect((await workerRequest(oldConsent, {
    method: "POST", headers: { cookie, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrf_token: csrf, decision: "approve" })
  }, env)).status).toBe(403);
  expect((await rpc(old.access_token, "initialize", init)).status).toBe(401);
  const refresh = { grant_type: "refresh_token", refresh_token: old.refresh_token };
  const rejected = await exchange(refresh);
  expect(rejected.status).toBe(400);
  expect(await rejected.json()).toMatchObject({ error: "invalid_grant" });
  expect((await exchange({ ...refresh, scope: BETA_SCOPE })).status).toBe(400);
  const sid = crypto.randomUUID();
  const digest = await sha256Base64Url(sid);
  expect(await gate.createBetaSession(digest, true)).toBe(true);
  await gate.betaSession(digest, "ready");
  const fresh = await connect(BETA_SCOPE, resource);
  expect((await rpc(fresh.access_token, "tools/list", {}, sid)).status).toBe(404);
  expect(calls).toEqual([]);
});

it("keeps grants independent on one installation, including reapproval and refresh", async () => {
  const { connect, exchange } = await sameClient();
  const stable = await connect(SMARTTHINGS_RULES_SCOPE);
  const preview = await connect(undefined, resource);
  expect(preview.scope).toBe(BETA_SCOPE);
  expect(preview.consentBody).toContain("베타 조회 및 관리");
  expect(preview.consentBody).toContain("생성·수정·삭제");
  expect(preview.consentBody).toContain("룰 활성화·비활성화를 일시 중단");
  expect(preview.consentBody).toContain("실제 승인 여부");
  expect(preview.consentBody).not.toContain("미리보기 전용");
  expect((await rpc(stable.access_token, "initialize", init, "", "/mcp")).ok).toBe(true);
  expect((await rpc(stable.access_token, "initialize", init)).status).toBe(403);
  expect([401, 403]).toContain((await rpc(preview.access_token, "initialize", init, "", "/mcp")).status);
  for (const path of ["/action/status", "/action/rules/update"]) {
    expect([401, 403]).toContain((await workerRequest(path, {
      method: path.endsWith("update") ? "POST" : "GET",
      headers: { cookie, authorization: "Bearer " + preview.access_token }
    }, env)).status);
  }
  const replacement = await connect(BETA_SCOPE);
  expect((await rpc(preview.access_token, "initialize", init)).status).toBe(401);
  await connect(SMARTTHINGS_RULES_SCOPE);
  const params = { grant_type: "refresh_token", refresh_token: replacement.refresh_token };
  const refreshed = await exchange(params);
  expect(refreshed.ok).toBe(true);
  const result = await refreshed.json<{ access_token: string; scope: string }>();
  expect(result.scope).toBe(BETA_SCOPE);
  expect((await rpc(result.access_token, "initialize", init)).status).toBe(200);
  expect([401, 403]).toContain((await rpc(result.access_token, "initialize", init, "", "/mcp")).status);
  expect(calls).toEqual([]);
});

it("cannot expand the beta grant on refresh or renew it with the beta feature off", async () => {
  const { connect, exchange } = await sameClient();
  const preview = await connect(BETA_SCOPE, resource);
  const params = { grant_type: "refresh_token", refresh_token: preview.refresh_token };
  const wider = await exchange({ ...params, scope: SMARTTHINGS_RULES_SCOPE });
  expect(wider.status).toBe(400);
  expect(await wider.json()).toMatchObject({ error: "invalid_scope" });
  env.MCP_BETA_ENABLED = "false";
  const paused = await exchange(params);
  expect(paused.status).toBe(400);
  expect(await paused.json()).toMatchObject({ error: "invalid_grant" });
});

it.each([true, false])("blocks cached status calls without a SmartThings request (card=%s)", async card => {
  const access = await issueOAuthAccessToken(cookie, env, beta);
  const opened = await rpc(access, "initialize", { ...init, capabilities: card ? init.capabilities : {} });
  const sid = opened.headers.get("mcp-session-id")!;
  expect((await opened.json<{ result: { instructions: string } }>()).result.instructions)
    .toContain("activation and deactivation are temporarily unavailable");
  expect((await rpc(access, "notifications/initialized", {}, sid)).status).toBe(202);
  const list = await rpc(access, "tools/list", {}, sid);
  const { result } = await list.json<{ result: { tools: Array<{ name: string }> } }>();
  expect(result.tools.map(t => t.name)).not.toContain(toolNames.setRuleStatusConfirmed);
  for (const targetStatus of ["Enabled", "Disabled"]) {
    const response = await rpc(access, "tools/call", {
      name: toolNames.setRuleStatusConfirmed, arguments: { locationId: "home", ruleId: "rule", targetStatus }
    }, sid);
    expect(await response.json()).toMatchObject({ result: { isError: true } });
  }
  expect(calls).toEqual([]);
});

it("offers the regular chat tools with a read-only card, opens by ID and never serves an SPA fallback", async () => {
  const access = await issueOAuthAccessToken(cookie, env, beta);
  const opened = await rpc(access, "initialize", init);
  const sid = opened.headers.get("mcp-session-id")!;
  expect(sid).toBeTruthy();
  const run = (method: string, params: unknown = {}) => rpc(access, method, params, sid);
  expect((await run("tools/list")).status).toBe(400);
  expect((await run("notifications/initialized")).status).toBe(202);
  expect((await run("notifications/initialized")).status).toBe(400);
  const { result } = await (await run("tools/list")).json<{ result: { tools: Array<{ name: string }> } }>();
  expect(result.tools.map(t => t.name).sort()).toEqual(
    [...Object.values(toolNames).filter(name => name !== toolNames.setRuleStatusConfirmed),
      ...Object.values(mcpOnlyToolNames), "previewRuleChange", "getRuleEditorOptions"].sort());
  const asset = await (await run("resources/read", { uri: RESOURCE_URI })).text();
  expect(asset).toContain("error");
  expect(asset).not.toContain("web app shell");
  const call = async (name: string, args: object) => {
    const response = await run("tools/call", { name, arguments: args });
    const data = await response.json<{ result: { structuredContent: Record<string, unknown> } }>();
    expect(JSON.stringify(data)).not.toContain("private-owner");
    return data.result.structuredContent;
  };
  const target = { locationId: "home", ruleId: "rule" };
  expect(await call("listLocations", {})).toMatchObject({ locations: [{ locationId: "home" }] });
  expect(await call("listRules", { locationId: "home" })).toMatchObject({ rules: [{ ruleId: "rule" }] });
  expect(await call("getRuleDetail", target)).toMatchObject({ ...target, ruleJson: switchOnRuleJson() });
  const original = await call("previewRuleChange", target);
  expect(original).toMatchObject({ original: switchOnRuleJson(), checked: switchOnRuleJson(),
    check: { basis: "original", referencesOk: true } });
  const ruleJson = { ...switchOnRuleJson(), name: "저녁 조명" };
  expect(await call("previewRuleChange", { ...target, ruleJson })).toMatchObject({
    original: switchOnRuleJson(), checked: ruleJson, check: { referencesOk: true }
  });
  expect(calls).toEqual(["GET /v1/locations", "GET /v1/rules", "GET /v1/rules/rule",
    "GET /v1/locations", "GET /v1/rules/rule", "GET /v1/devices",
    "GET /v1/locations", "GET /v1/rules/rule", "GET /v1/devices"]);
  calls.length = 0;
  const create = { locationId: "home", newRule: true, ruleJson };
  const first = await call("previewRuleChange", create);
  expect(first).toMatchObject({ original: null, checked: ruleJson, check: { referencesOk: true } });
  expect(first.target).toEqual({ locationId: "home", locationName: "우리 집", draftKey: expect.any(String) });
  const { draftKey } = first.target as { draftKey: string };
  expect((await call("previewRuleChange", create)).target).not.toEqual(first.target);
  const revised = { ...ruleJson, name: "거실 조명" };
  expect(await call("previewRuleChange", { locationId: "home", draftKey, ruleJson: revised })).toMatchObject({
    target: first.target, original: null, checked: revised
  });
  expect(await call("getRuleEditorOptions", { locationId: "home", draftKey, kind: "devices" }))
    .toMatchObject({ target: { locationId: "home", draftKey }, devices: [{ deviceId: "dev-1" }] });
  expect(calls).toEqual(Array(4).fill(["GET /v1/locations", "GET /v1/devices"]).flat());
  calls.length = 0;
  for (const args of [{ ...target, draftKey }, { ...create, ruleId: "rule" }, { ...create, draftKey: "invalid" },
    { locationId: "home", newRule: true }, { locationId: "home", ruleJson }, { ...target, ruleJson: null }]) {
    expect(await call("previewRuleChange", args)).toBeUndefined();
  }
  expect(calls).toEqual([]);
});

it("bounds display state per connection and drops it when the connection is reset", async () => {
  const gate = env.CONNECTION_GATE.getByName(connection);
  for (let i = 0; i < 25; i++) await gate.createBetaSession("digest-" + i, i % 2 === 0);
  expect(await gate.betaSession("digest-0", "read")).toBeNull();
  expect(await gate.betaSession("digest-1", "read")).toEqual({ card: false, ready: false });
  await gate.reset();
  expect(await gate.betaSession("digest-1", "read")).toBeNull();
  expect(await gate.createBetaSession("unexpected", true)).toBe(false);
});

it("rejects expired presentation sessions immediately and clears them on the shared alarm", async () => {
  const gate = env.CONNECTION_GATE.getByName(connection);
  await gate.createBetaSession("expired", true);
  const ttl = await runInDurableObject(gate, async (_, state) => {
    const { expires_at } = state.storage.sql.exec<{ expires_at: number }>(
      "SELECT expires_at FROM beta_mcp_sessions"
    ).one();
    state.storage.sql.exec("UPDATE beta_mcp_sessions SET expires_at = ?", Date.now() - 1);
    return expires_at - Date.now();
  });
  expect(ttl).toBeGreaterThan(3_590_000);
  expect(ttl).toBeLessThanOrEqual(3_600_000);
  expect(await gate.betaSession("expired", "read")).toBeNull();
  await runDurableObjectAlarm(gate);
  expect(await runInDurableObject(gate, async (_, state) =>
    state.storage.sql.exec("SELECT digest FROM beta_mcp_sessions").toArray().length)).toBe(0);
  expect(!!await gate.getPatEnvelope()).toBe(true);
});
