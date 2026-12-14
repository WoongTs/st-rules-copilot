import { AppError, toErrorBody } from "../errors";
import { requireExistingConnection } from "../http-utils";
import { SmartThingsService } from "../service";
import type { Env } from "../types";

/** Only the same-origin web editor can request modes, using its browser connection. */
export async function editorModes(request: Request, env: Env): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  const origin = request.headers.get("Origin");
  if (request.method !== "GET" || env.AUTHENTICATED_CONNECTION_ID || request.headers.has("Authorization") ||
      request.headers.get("Sec-Fetch-Site") === "cross-site" ||
      (origin !== null && origin !== new URL(env.APP_BASE_URL || request.url).origin)) {
    return Response.json({ ok: false, code: "FORBIDDEN", messageForUser: "편집기 요청을 확인할 수 없습니다." },
      { status: 403, headers });
  }
  try {
    const connection = await requireExistingConnection(request, env);
    const query = new URL(request.url).searchParams;
    const locationId = query.get("locationId");
    if (!locationId || [...query.keys()].length !== 1) throw new AppError("INVALID_REQUEST", 400, "장소를 선택하세요.");
    const modes = await new SmartThingsService(env).listLocationModes(connection, locationId);
    return Response.json({ ok: true, locationId, modes }, { headers });
  } catch (error) {
    const body = toErrorBody(error);
    if (body.code === "SMARTTHINGS_PERMISSION_DENIED") {
      body.messageForUser = "장소 모드를 조회할 권한이 없습니다. PAT의 장소와 모드 읽기 권한을 확인하세요.";
    }
    return Response.json(body, { status: error instanceof AppError ? error.status : 500, headers });
  }
}
