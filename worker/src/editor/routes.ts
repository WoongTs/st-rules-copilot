import { Hono } from "hono";
import { SmartThingsService } from "../service";
import { requireExistingConnection } from "../http-utils";
import { AppError, toErrorBody } from "../errors";
import { inspectCapabilityContextInputSchema, normalizeCapabilityContext } from "../capability-context";
import { enforceSideEffectRateLimit } from "../request-security";
import { TokenStore } from "../token-store";
import { sha256Base64Url } from "../crypto";
import type { Env } from "../types";
import { editorModes } from "./modes";

export const editorApp = new Hono<{ Bindings: Env }>();
editorApp.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  // Human-operated browser path only. OAuth/model access cannot approve GUI reviews.
  if (c.req.header("Authorization") || c.env.AUTHENTICATED_CONNECTION_ID || c.req.header("Sec-Fetch-Site") === "cross-site")
    return denied(403);
  if (!c.env.RULE_REVIEWS) return denied(404);
  await next();
});
editorApp.get("/session", async c => {
  const connection = await requireExistingConnection(c.req.raw,c.env);
  const identity = await c.env.CONNECTION_GATE.getByName(connection).editorIdentity();
  const pat = await new TokenStore(c.env).getPat(connection);
  return c.json({ok:true, scope:identity, connected:!!pat, expiresAt:pat?.expiresAt,
    credential:pat ? await sha256Base64Url(identity + pat.expiresAt) : null});
});
editorApp.get("/devices", c => editorInventory(c.req.raw,c.env));
editorApp.get("/modes", c => editorModes(c.req.raw,c.env));
editorApp.get("/rules", c => editorInventory(c.req.raw,c.env));
editorApp.get("/capability-context", c => capabilityContext(c.req.raw,c.env));
editorApp.post("/reviews", c => reviewRequest(c.req.raw,c.env));
editorApp.get("/reviews/:id", c => reviewRequest(c.req.raw,c.env));
editorApp.post("/reviews/:id/apply", c => reviewRequest(c.req.raw,c.env));
async function editorInventory(request: Request, env: Env): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  try {
    const connection = await requireExistingConnection(request, env);
    const url = new URL(request.url);
    const locationId = url.searchParams.get("locationId");
    if (!locationId || !/^[\w-]+$/.test(locationId)) throw new AppError("INVALID_REQUEST", 400, "위치를 선택하세요.");
    const service = new SmartThingsService(env);
    return url.pathname.endsWith("/devices")
      ? Response.json({ ok: true, devices: await service.listDevices(connection, locationId, true) }, { headers })
      : Response.json({ ok: true, rules: await service.listRules(connection, locationId, true) }, { headers });
  } catch (error) {
    return Response.json(toErrorBody(error), { status: error instanceof AppError ? error.status : 500, headers });
  }
}

async function reviewRequest(request: Request, env: Env): Promise<Response> {
  const headers = { "Cache-Control":"no-store" };
  try {
    const connection = await requireExistingConnection(request,env);
    const url = new URL(request.url);
    if (request.method === "POST" && (request.headers.get("Origin") !== new URL(env.APP_BASE_URL || request.url).origin ||
      request.headers.get("X-Editor-Intent") !== "review-rule" ||
      request.headers.get("Content-Type")?.split(";")[0] !== "application/json")) return denied(403);
    const id = url.pathname.split("/")[4];
    const operation = !id ? "prepare" : request.method === "POST" ? "apply" : "status";
    let payload: unknown = { id };
    if (request.method === "POST") {
      const reader = request.body?.getReader();
      if (!reader) throw new AppError("INVALID_REQUEST",400,"요청 본문이 필요합니다.");
      const parts: Uint8Array[] = []; let size = 0;
      for (;;) { const {done,value}=await reader.read(); if(done) break; size+=value.byteLength;
        if(size>512*1024) { await reader.cancel(); throw new AppError("PAYLOAD_TOO_LARGE",413,"검토할 Rule이 너무 큽니다."); } parts.push(value); }
      const bytes=new Uint8Array(size); let offset=0; for(const part of parts) {bytes.set(part,offset);offset+=part.length;}
      let body: unknown; try { body=JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new AppError("INVALID_REQUEST",400,"JSON 요청을 확인하세요."); }
      if (operation === "prepare") payload=body;
      else if (!body || typeof body!=="object" || Array.isArray(body) || Object.keys(body).length) throw new AppError("INVALID_REQUEST",400,"검토 뒤 적용할 JSON을 변경할 수 없습니다.");
    }
    if (operation === "prepare") await enforceSideEffectRateLimit(env, connection);
    const result=await env.RULE_REVIEWS!.getByName(connection).handle(connection,operation,payload);
    return new Response(result.json,{status:result.status,headers:{...headers,"Content-Type":"application/json"}});
  } catch(error) {
    return Response.json(toErrorBody(error),{status:error instanceof AppError?error.status:500,headers});
  }
}

async function capabilityContext(request: Request, env: Env): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  try {
    const connection = await requireExistingConnection(request, env);
    const query = new URL(request.url).searchParams;
    const version = query.get("capabilityVersion");
    const metadata = query.get("statusOnly") !== "true";
    const input = inspectCapabilityContextInputSchema.safeParse({
      locationId: query.get("locationId"),
      targets: [{ deviceId: query.get("deviceId"), componentId: query.get("componentId"),
        capabilityId: query.get("capabilityId"), capabilityVersion: version === null ? undefined : Number(version) }],
      include: { definition: metadata, presentation: false, deviceStatus: !metadata }
    });
    if (!input.success) throw new AppError("INVALID_REQUEST", 400, "기기와 기능 정보를 확인하세요.");
    const service = new SmartThingsService(env);
    const inspect = (include: {definition:boolean;presentation:boolean;deviceStatus:boolean}) =>
      service.inspectCapabilityContext(connection,{...input.data,include},{requireDeviceVersion:true});
    const result = await inspect(input.data.include! as {definition:boolean;presentation:boolean;deviceStatus:boolean});
    const context = result.contexts[0];
    // Conditions need only their attribute schema. Argument-free commands need no presentation/status.
    if (metadata && query.get("purpose") !== "condition" && context.definition &&
      context.normalized.commandArgumentSchemas.some(c => c.arguments.length > 0)) {
      const presentation = (await inspect({definition:false,presentation:true,deviceStatus:false})).contexts[0];
      context.presentation = presentation.presentation;
      context.warnings.push(...presentation.warnings);
      const normalized = normalizeCapabilityContext(context.definition,null,context.presentation);
      if (normalized.normalized.presentationRefs.some(ref => ref.surface === "automation.actions" && ref.supportedValues)) {
        const status = (await inspect({definition:false,presentation:false,deviceStatus:true})).contexts[0];
        context.deviceStatus = status.deviceStatus;
        context.warnings.push(...status.warnings);
      }
      context.normalized = normalizeCapabilityContext(context.definition,context.deviceStatus,context.presentation).normalized;
    }
    return Response.json({ ok: true, context }, { headers });
  } catch (error) {
    return Response.json(toErrorBody(error), { headers, status: error instanceof AppError ? error.status : 500 });
  }
}

function denied(status: 403 | 404): Response {
  return Response.json({ ok:false, code:status===403?"FORBIDDEN":"NOT_FOUND", messageForUser:"편집기 요청을 확인할 수 없습니다." }, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}
