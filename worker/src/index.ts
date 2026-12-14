import {
  getOAuthApi,
  OAuthError,
  OAuthProvider,
  type OAuthProviderOptions,
  type TokenExchangeCallbackOptions
} from "@cloudflare/workers-oauth-provider";
import { Hono } from "hono";
import { z } from "zod";
import { buildSessionCookie, readConnectionId } from "./cookies";
import { AppError, isPatRecoveryError, toErrorBody } from "./errors";
import { randomId } from "./crypto";
import { actionApp } from "./action";
import { BETA_METADATA_PATH, BETA_PATH, BETA_SCOPE, LEGACY_PREVIEW_SCOPE } from "./mcp-beta/config";
import { handleMcpBetaRequest, handleMcpRequest } from "./mcp";
import { oauthApp, SMARTTHINGS_RULES_SCOPE } from "./oauth";
import { DYNAMIC_CLIENT_REGISTRATION_TTL_SECONDS } from "./oauth-config";
import { readReconnectTicket } from "./reconnect-ticket-store";
import {
  getRuleReference,
  referenceFiltersFromUrl,
  searchRuleReferences
} from "./rule-references";
import { SmartThingsService } from "./service";
import { maybeConnection, patRecoveryErrorBody, readJson } from "./http-utils";
import { applyRequestGuards } from "./request-security";
import { editorApp } from "./editor/routes";
import type { Env, OAuthAccessProps } from "./types";

export { ConnectionGate } from "./connection-gate";
export { RuleReviews } from "./editor/review-store";

const connectSchema = z.object({
  pat: z.string().trim().min(12),
  reconnectTicket: z.string().trim().min(1).optional()
});

const rulesQuerySchema = z.object({
  locationId: z.string().trim().min(1)
});

const devicesQuerySchema = z.object({
  locationId: z.string().trim().min(1).optional()
});

export const app = new Hono<{ Bindings: Env }>();
app.route("/api/editor", editorApp);

app.route("/action", actionApp);
app.route("/oauth", oauthApp);

app.all(BETA_PATH, c => handleMcpBetaRequest(c.req.raw, c.env));

app.all("/mcp", async (c) => {
  const connectionId = await maybeConnection(c.req.raw, c.env);
  if (!connectionId) {
    return oauthRequiredResponse(c.req.raw);
  }

  return handleMcpRequest(c.req.raw, c.env, c.executionCtx as ExecutionContext<unknown>);
});

app.post("/api/session", (c) => {
  ensureConnection(c.req.raw, (cookie) =>
    c.header("Set-Cookie", cookie)
  );
  return c.json({ ok: true });
});

app.post("/api/session/reset", async (c) => {
  const existing = readConnectionId(c.req.header("Cookie") ?? undefined);
  if (existing) {
    const service = new SmartThingsService(c.env);
    await service.resetConnection(existing);
    await revokeOAuthGrants(c.env, existing);
  }

  const connectionId = randomId("conn");
  c.header("Set-Cookie", buildSessionCookie(connectionId, c.req.url));
  return c.json({ ok: true, connected: false });
});

app.post("/api/smartthings/connect", async (c) => {
  const body = connectSchema.safeParse(await readJson(c.req.raw));
  if (!body.success) {
    throw new AppError(
      "INVALID_REQUEST",
      400,
      "SmartThings PAT를 입력한 뒤 다시 시도하세요."
    );
  }

  const reconnectTicket = body.data.reconnectTicket ?? "";
  const ticketConnection = reconnectTicket
    ? await readReconnectTicket(reconnectTicket, c.env)
    : null;

  const service = new SmartThingsService(c.env);
  if (ticketConnection) {
    const summary = await service.reconnect(
      ticketConnection.connectionId,
      ticketConnection.nonce,
      body.data.pat
    );
    c.header(
      "Set-Cookie",
      buildSessionCookie(ticketConnection.connectionId, c.req.url)
    );
    return c.json({ ok: true, ...summary });
  }

  const { connectionId } = ensureConnection(c.req.raw, (cookie) =>
    c.header("Set-Cookie", cookie)
  );
  const summary = await service.connect(connectionId, body.data.pat);
  return c.json({ ok: true, ...summary });
});

app.get("/api/smartthings/status", async (c) => {
  const { connectionId } = ensureConnection(c.req.raw, (cookie) =>
    c.header("Set-Cookie", cookie)
  );
  const service = new SmartThingsService(c.env);
  const status = await service.status(connectionId);
  return c.json({ ok: true, ...status });
});

app.get("/api/smartthings/locations", async (c) => {
  const { connectionId } = ensureConnection(c.req.raw, (cookie) =>
    c.header("Set-Cookie", cookie)
  );
  const service = new SmartThingsService(c.env);
  const locations = await service.listLocations(connectionId);
  return c.json({ ok: true, locations });
});

app.get("/api/smartthings/devices", async (c) => {
  const { connectionId } = ensureConnection(c.req.raw, (cookie) =>
    c.header("Set-Cookie", cookie)
  );
  const query = devicesQuerySchema.safeParse({
    locationId: c.req.query("locationId") || undefined
  });
  if (!query.success) {
    throw new AppError("INVALID_REQUEST", 400, "기기 목록 요청이 올바르지 않습니다.");
  }

  const service = new SmartThingsService(c.env);
  const devices = await service.listDevices(connectionId, query.data.locationId);
  return c.json({ ok: true, devices });
});

app.get("/api/smartthings/rules", async (c) => {
  const { connectionId } = ensureConnection(c.req.raw, (cookie) =>
    c.header("Set-Cookie", cookie)
  );
  const query = rulesQuerySchema.safeParse({
    locationId: c.req.query("locationId")
  });
  if (!query.success) {
    throw new AppError("INVALID_REQUEST", 400, "locationId를 선택하세요.");
  }

  const service = new SmartThingsService(c.env);
  const rules = await service.listRules(connectionId, query.data.locationId);
  return c.json({ ok: true, rules });
});

app.get("/api/smartthings/rules/:ruleId", async (c) => {
  const { connectionId } = ensureConnection(c.req.raw, (cookie) =>
    c.header("Set-Cookie", cookie)
  );
  const query = rulesQuerySchema.safeParse({
    locationId: c.req.query("locationId")
  });
  const ruleId = c.req.param("ruleId").trim();
  if (!query.success || !ruleId) {
    throw new AppError("INVALID_REQUEST", 400, "locationId와 ruleId를 선택하세요.");
  }

  const service = new SmartThingsService(c.env);
  const rule = await service.getRuleDetail(connectionId, query.data.locationId, ruleId);
  return c.json({ ok: true, rule });
});

app.get("/api/rule-references", (c) => {
  const references = searchRuleReferences(referenceFiltersFromUrl(c.req.url));
  return c.json({
    ok: true,
    references
  });
});

app.get("/api/rule-references/:referenceId", (c) => {
  const reference = getRuleReference(c.req.param("referenceId"));
  if (!reference) {
    throw new AppError(
      "NOT_FOUND",
      404,
      "요청한 Rule 예시 참조를 찾을 수 없습니다."
    );
  }

  return c.json({
    ok: true,
    reference
  });
});

app.get("/api/public/metrics", async (c) => {
  const rulesCreated = await c.env.APP_KV.get("metrics:rules_created:total");
  return c.json({
    ok: true,
    rulesCreated: rulesCreated && /^\d+$/u.test(rulesCreated) ? Number(rulesCreated) : 0
  });
});

app.delete("/api/smartthings/token", async (c) => {
  const { connectionId } = ensureConnection(c.req.raw, (cookie) =>
    c.header("Set-Cookie", cookie)
  );
  const service = new SmartThingsService(c.env);
  await service.deletePat(connectionId);
  return c.json({ ok: true });
});

app.notFound((c) =>
  c.json(
    {
      ok: false,
      code: "NOT_FOUND",
      messageForUser: "요청한 API를 찾을 수 없습니다."
    },
    404
  )
);

app.onError(async (error, c) => {
  // A submitted PAT is still being validated. A recovery ticket may target a
  // different connection from the browser cookie, so never issue a replacement
  // link from that cookie when the submitted PAT is rejected.
  const canOfferPatRecovery =
    isPatRecoveryError(error) &&
    c.req.path !== "/api/smartthings/connect" &&
    !c.req.path.startsWith("/oauth/");
  const body = canOfferPatRecovery
    ? await patRecoveryErrorBody(
        error,
        c.req.raw,
        c.env,
        await maybeConnection(c.req.raw, c.env)
      )
    : toErrorBody(error);

  const status = error instanceof AppError ? error.status : 500;
  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store"
  });
  if (error instanceof AppError && error.code === "RATE_LIMITED") {
    headers.set("Retry-After", "60");
  }
  return new Response(JSON.stringify(body), {
    status,
    headers
  });
});

function ensureConnection(
  request: Request,
  setCookie: (cookie: string) => void
): { connectionId: string } {
  const existing = readConnectionId(request.headers.get("Cookie") ?? undefined);
  if (existing) {
    return { connectionId: existing };
  }

  const connectionId = randomId("conn");
  setCookie(buildSessionCookie(connectionId, request.url));
  return { connectionId };
}

const protectedApiRoutes = [
  "/mcp",
  "/action/status",
  "/action/locations",
  "/action/devices",
  "/action/rules",
  "/action/capabilities/inspect-context"
];

const publicHandler = {
  fetch(request, env, ctx) {
    return app.fetch(request, env, ctx);
  }
} satisfies Pick<Required<ExportedHandler<Env>>, "fetch">;

const oauthApiHandler = {
  fetch(request, env, ctx) {
    const props = oauthAccessProps(ctx.props);
    if (!props || props.scopes.includes(LEGACY_PREVIEW_SCOPE)) {
      return oauthAccessDenied(request, "invalid_token");
    }
    const beta = new URL(request.url).pathname === BETA_PATH;
    if (beta ? props.scopes.length !== 1 || props.scopes[0] !== BETA_SCOPE
      : !props.scopes.includes(SMARTTHINGS_RULES_SCOPE) || props.scopes.includes(BETA_SCOPE)) {
      return oauthAccessDenied(request, "insufficient_scope");
    }

    const authenticatedEnv = Object.create(env) as Env;
    authenticatedEnv.AUTHENTICATED_CONNECTION_ID = props.connectionId;
    authenticatedEnv.AUTHENTICATED_SCOPES = props.scopes;
    return app.fetch(request, authenticatedEnv, ctx);
  }
} satisfies Pick<Required<ExportedHandler<Env>>, "fetch">;

export const oauthProviderOptions = {
  apiRoute: protectedApiRoutes,
  apiHandler: oauthApiHandler,
  defaultHandler: publicHandler,
  authorizeEndpoint: "/oauth/authorize",
  tokenEndpoint: "/oauth/token",
  clientRegistrationEndpoint: "/oauth/register",
  scopesSupported: [SMARTTHINGS_RULES_SCOPE],
  accessTokenTTL: 60 * 60,
  refreshTokenTTL: 30 * 24 * 60 * 60,
  clientRegistrationTTL: DYNAMIC_CLIENT_REGISTRATION_TTL_SECONDS,
  allowImplicitFlow: false,
  allowPlainPKCE: false,
  allowTokenExchangeGrant: false,
  clientIdMetadataDocumentEnabled: true,
  disallowPublicClientRegistration: false,
  resourceMetadata: {
    scopes_supported: [SMARTTHINGS_RULES_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "SmartThings Rules Copilot"
  },
  tokenExchangeCallback(options) {
    return tokenPropsForExchange(options);
  },
  onError() {
    // OAuth errors may contain client-controlled values. Keep production logs secret-free.
  }
} satisfies OAuthProviderOptions<Env>;

export const oauthProvider = new OAuthProvider<Env>(oauthProviderOptions);

const betaProvider = new OAuthProvider<Env>({
  ...oauthProviderOptions,
  scopesSupported: [SMARTTHINGS_RULES_SCOPE, BETA_SCOPE],
  resourceMetadata: {
    ...oauthProviderOptions.resourceMetadata,
    scopes_supported: [BETA_SCOPE],
    resource_name: "SmartThings Rules Copilot · Beta"
  }
});

export const worker: ExportedHandler<Env> = {
  async fetch(request, env, ctx) {
    const guarded = await applyRequestGuards(request, env);
    if (guarded.response) {
      return withSensitiveResponseHeaders(request, guarded.response);
    }
    const guardedRequest = guarded.request;
    const path = new URL(guardedRequest.url).pathname;
    const beta = path === BETA_PATH || path === BETA_METADATA_PATH;
    const enabled = env.MCP_BETA_ENABLED === "true";
    // Never expose the internal static HTML, including when beta is enabled.
    if ((beta && !enabled) || path.startsWith(BETA_PATH + "/") || path.startsWith(BETA_METADATA_PATH + "/")) {
      return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
    }
    if (beta || (enabled && path === "/.well-known/oauth-authorization-server")) {
      const response = await betaProvider.fetch(guardedRequest, env, ctx);
      return withSensitiveResponseHeaders(guardedRequest, response);
    }

    if (
      hasBrowserConnection(guardedRequest) &&
      !guardedRequest.headers.has("authorization") &&
      isProtectedApiPath(new URL(guardedRequest.url).pathname)
    ) {
      const response = await app.fetch(guardedRequest, env, ctx);
      return withSensitiveResponseHeaders(guardedRequest, response);
    }
    const isTokenExchange =
      guardedRequest.method === "POST" &&
      new URL(guardedRequest.url).pathname === oauthProviderOptions.tokenEndpoint;
    const response = isTokenExchange
      ? await exchangeOAuthToken(guardedRequest, env, ctx)
      : await oauthProvider.fetch(guardedRequest, env, ctx);
    return withSensitiveResponseHeaders(guardedRequest, response);
  }
};

function withSensitiveResponseHeaders(request: Request, response: Response): Response {
  const pathname = new URL(request.url).pathname;
  const sensitive =
    pathname === "/api/session" ||
    pathname === "/api/session/reset" ||
    pathname.startsWith("/api/smartthings/") ||
    pathname === BETA_METADATA_PATH ||
    pathname === "/mcp" ||
    pathname.startsWith("/mcp/") ||
    pathname === "/action" ||
    pathname.startsWith("/action/") ||
    pathname === "/oauth" ||
    pathname.startsWith("/oauth/");

  if (!sensitive || response.headers.get("Cache-Control") === "no-store") {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

async function exchangeOAuthToken(
  request: Request,
  env: Env,
  ctx: ExecutionContext
): Promise<Response> {
  let authenticatedClientId: string | undefined;
  // Read the client identity from the provider once the grant and client are validated.
  const provider = new OAuthProvider<Env>({
    ...oauthProviderOptions,
    tokenExchangeCallback(options) {
      const result = tokenPropsForExchange(options, env.MCP_BETA_ENABLED === "true");
      if (options.grantType === "authorization_code" || options.grantType === "refresh_token") {
        authenticatedClientId = options.clientId;
      }
      return result;
    }
  });
  const response = await provider.fetch(request, env, ctx);
  if (
    response.ok &&
    authenticatedClientId &&
    authenticatedClientId !== env.GPT_ACTIONS_CLIENT_ID?.trim() &&
    !authenticatedClientId.startsWith("https://")
  ) {
    const oauth = getOAuthApi(oauthProviderOptions, env);
    ctx.waitUntil(
      oauth.updateClient(authenticatedClientId, {}).catch(() => {
        console.warn("OAuth dynamic client registration renewal failed.");
      })
    );
  }

  return normalizeOAuthTokenType(response);
}

async function normalizeOAuthTokenType(response: Response): Promise<Response> {
  if (!response.ok || !response.headers.get("Content-Type")?.includes("application/json")) {
    return response;
  }

  let body: unknown;
  try {
    body = await response.clone().json();
  } catch {
    return response;
  }
  if (
    typeof body !== "object" ||
    body === null ||
    (body as { token_type?: unknown }).token_type !== "bearer"
  ) {
    return response;
  }

  const headers = new Headers(response.headers);
  headers.delete("Content-Length");
  return new Response(
    JSON.stringify({
      ...body,
      token_type: "Bearer"
    }),
    {
      status: response.status,
      statusText: response.statusText,
      headers
    }
  );
}

function tokenPropsForExchange(
  options: TokenExchangeCallbackOptions,
  betaEnabled = false
): { accessTokenProps: OAuthAccessProps } {
  const connectionId = connectionIdFromGrantProps(options.props);
  const grant = options.props as { preview?: boolean; beta?: boolean } | null;
  const beta = grant?.beta === true;
  if (!connectionId || grant?.preview === true || (beta && !betaEnabled)) {
    throw new OAuthError("invalid_grant", {
      description: "The authorization grant is unavailable."
    });
  }
  if (options.requestedScope.includes(LEGACY_PREVIEW_SCOPE) ||
      beta !== options.requestedScope.includes(BETA_SCOPE) ||
      (beta && options.requestedScope.some(scope => scope !== BETA_SCOPE))) {
    throw new OAuthError("invalid_scope", {
      description: "The requested scope does not match the connector."
    });
  }
  return {
    accessTokenProps: {
      connectionId,
      scopes: [...new Set(options.requestedScope)]
    }
  };
}

function connectionIdFromGrantProps(value: unknown): string | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const connectionId = (value as { connectionId?: unknown }).connectionId;
  return typeof connectionId === "string" && connectionId ? connectionId : null;
}

function oauthAccessProps(value: unknown): OAuthAccessProps | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const candidate = value as { connectionId?: unknown; scopes?: unknown };
  if (
    typeof candidate.connectionId !== "string" ||
    !candidate.connectionId ||
    !Array.isArray(candidate.scopes) ||
    candidate.scopes.some((scope) => typeof scope !== "string")
  ) {
    return null;
  }
  return {
    connectionId: candidate.connectionId,
    scopes: candidate.scopes
  };
}

async function revokeOAuthGrants(env: Env, connectionId: string): Promise<void> {
  const oauth = env.OAUTH_PROVIDER;
  if (!oauth) {
    return;
  }

  try {
    let cursor: string | undefined;
    do {
      const page = await oauth.listUserGrants(connectionId, {
        limit: 50,
        ...(cursor ? { cursor } : {})
      });
      await Promise.all(
        page.items.map((grant) => oauth.revokeGrant(grant.id, connectionId))
      );
      cursor = page.cursor;
    } while (cursor);
  } catch {
    // ConnectionGate is already inactive. OAuth KV revocation is defense in depth.
  }
}

function isProtectedApiPath(pathname: string): boolean {
  return protectedApiRoutes.some((route) => pathname.startsWith(route));
}

function hasBrowserConnection(request: Request): boolean {
  return Boolean(readConnectionId(request.headers.get("Cookie") ?? undefined));
}

function oauthRequiredResponse(request: Request): Response {
  const metadataUrl = `${new URL(request.url).origin}/.well-known/oauth-protected-resource/mcp`;
  return new Response(
    JSON.stringify({
      ok: false,
      code: "OAUTH_REQUIRED",
      messageForUser: "OAuth 연결이 필요합니다."
    }),
    {
      status: 401,
      headers: {
        "Content-Type": "application/json",
        "WWW-Authenticate": `Bearer resource_metadata="${metadataUrl}"`
      }
    }
  );
}

function oauthAccessDenied(
  request: Request,
  error: "invalid_token" | "insufficient_scope"
): Response {
  const metadataUrl = `${new URL(request.url).origin}/.well-known/oauth-protected-resource${new URL(request.url).pathname}`;
  const status = error === "invalid_token" ? 401 : 403;
  return new Response(
    JSON.stringify({
      ok: false,
      code: error === "invalid_token" ? "OAUTH_REQUIRED" : "OAUTH_INSUFFICIENT_SCOPE",
      messageForUser: error === "invalid_token"
        ? "OAuth 연결이 필요합니다."
        : "요청한 OAuth 권한이 부족합니다."
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json",
        "WWW-Authenticate": `Bearer resource_metadata="${metadataUrl}", error="${error}", scope="${new URL(request.url).pathname === BETA_PATH ? BETA_SCOPE : SMARTTHINGS_RULES_SCOPE}"`
      }
    }
  );
}

export default worker;
