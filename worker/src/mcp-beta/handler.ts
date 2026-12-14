import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { InitializeRequestSchema, InitializedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { sha256Base64Url } from "../crypto";
import type { Env } from "../types";
import { SMARTTHINGS_RULES_SCOPE } from "../oauth";
import { BETA_PATH, BETA_SCOPE } from "./config";
import { supportsCard } from "./register";
import { createEditorServer } from "./server";

// Keep standard clients without MCP Apps on their existing stateless transport.
export async function wantsEditorSession(request: Request): Promise<boolean> {
  if (request.headers.has("mcp-session-id")) return true;
  if (request.method !== "POST") return false;
  const body = await request.clone().json<{ method?: string }>().catch(() => null);
  if (body?.method !== "initialize") return false;
  const init = InitializeRequestSchema.safeParse(body);
  return init.success && supportsCard(init.data.params.capabilities);
}

function reject(status: number) {
  return new Response(null, { status });
}

// A fresh SDK transport for each HTTP request. Only the presentation handshake
// lives across isolates, scoped to the OAuth connection, never to a browser cookie.
export async function handleEditorSession(request: Request, env: Env): Promise<Response> {
  const connection = env.AUTHENTICATED_CONNECTION_ID;
  const { origin, pathname } = new URL(request.url);
  const scope = pathname === BETA_PATH ? BETA_SCOPE : SMARTTHINGS_RULES_SCOPE;
  if (!connection || env.AUTHENTICATED_SCOPES?.length !== 1 || env.AUTHENTICATED_SCOPES[0] !== scope) {
    return reject(401);
  }
  const sessionDigest = (id: string) => sha256Base64Url(scope + ":" + id);
  if (request.headers.has("origin") && request.headers.get("origin") !== origin) return reject(403);
  if (request.method !== "POST" && request.method !== "DELETE") {
    return new Response(null, { status: 405, headers: { Allow: "POST, DELETE" } });
  }
  const gate = env.CONNECTION_GATE.getByName(connection);
  const sid = request.headers.get("mcp-session-id");
  if (sid !== null && !/^[0-9a-f-]{36}$/.test(sid)) return reject(404);
  const digest = sid ? await sessionDigest(sid) : null;
  if (request.method === "DELETE") {
    if (!digest) return reject(400);
    return await gate.betaSession(digest, "close") ? new Response(null, { status: 204 }) : reject(404);
  }

  const body = await request.json<Record<string, unknown>>().catch(() => null);
  if (!body || body.jsonrpc !== "2.0" || typeof body.method !== "string" || Array.isArray(body)) return reject(400);
  const init = body.method === "initialize";
  const ready = body.method === "notifications/initialized";
  let card = false;
  if (init) {
    const parsed = InitializeRequestSchema.safeParse(body);
    if (!parsed.success || digest || !("id" in body)) return reject(400);
    card = supportsCard(parsed.data.params.capabilities);
  } else {
    if (!digest) return reject(400);
    if (ready && ("id" in body || !InitializedNotificationSchema.safeParse(body).success)) return reject(400);
    const session = await gate.betaSession(digest, "read");
    if (!session) return reject(404);
    if (ready ? session.ready : !session.ready && body.method !== "ping") return reject(400);
    card = session.card;
  }

  // Pass only protocol headers. The SDK requires no token, cookie or query string.
  const headers = new Headers();
  for (const name of ["accept", "content-type", "mcp-protocol-version"]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const protocolRequest = new Request(origin + pathname, { method: "POST", headers });
  const server = createEditorServer(env, connection, protocolRequest, card);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined, enableJsonResponse: true
  });
  try {
    await server.connect(transport);
    const response = await transport.handleRequest(protocolRequest, { parsedBody: body });
    if (!response.ok) return response;
    if (init) {
      if (response.status !== 200 || !(await response.clone().json<{ result?: unknown }>()).result) return response;
      const id = crypto.randomUUID();
      if (!await gate.createBetaSession(await sessionDigest(id), card)) return reject(401);
      response.headers.set("mcp-session-id", id);
    } else if (ready && digest) {
      const session = await gate.betaSession(digest, "ready");
      if (!session || session.ready) return reject(400);
    }
    return response;
  } finally {
    await server.close();
  }
}
