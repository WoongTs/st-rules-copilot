import { z } from "zod";
import { mcpServerInstructions, mcpOnlyToolNames, mcpOnlyToolDescriptions } from "./ai-instructions";
import {
  capabilityContextResultParts,
  connectedStatusResultParts,
  createRuleExecutionResultParts,
  deleteRuleExecutionResultParts,
  deviceListResultParts,
  locationResultParts,
  referenceCheckResultParts,
  ruleDetailResultParts,
  ruleReferenceDetailResultParts,
  ruleReferenceSearchResultParts,
  rulesListResultParts,
  setRuleStatusExecutionResultParts,
  updateRuleExecutionResultParts,
  type FlowToolNames
} from "./flow-guidance";
import { inspectCapabilityContextInputSchema } from "./capability-context";
import { AppError } from "./errors";
import { compactDevicesForAi } from "./device-output";
import { maybeConnection, reconnectUrlForConnection, patRecoveryErrorBody, withRuleWriteRecovery } from "./http-utils";
import { RECONNECT_TICKET_TTL_SECONDS } from "./reconnect-ticket-store";
import { getRuleReference, searchRuleReferences } from "./rule-references";
import { SmartThingsService } from "./service";
import {
  editorDetailSchema,
  editorDiagnosticSchema,
  editorId,
  editorRulesSchema,
  createRuleConfirmedSchema,
  deleteRuleConfirmedSchema,
  locationIdSchema,
  mcpRuleStatusChangesPaused,
  optionalLocationIdSchema,
  ruleIdSchema,
  ruleJsonReferenceCheckSchema,
  setRuleStatusConfirmedSchema,
  toolDescriptions,
  toolNames,
  updateRuleConfirmedSchema
} from "./tool-contracts";
import type { Env, ToolGuidance } from "./types";
import { TOOL_NAME as previewToolName } from "./mcp-beta/contract";
import { originalBody } from "./mcp-beta/source";
import { PreviewError, validBody } from "./mcp-beta/preview";
import type { McpServer as McpServerInstance } from "@modelcontextprotocol/sdk/server/mcp.js";

type McpServerConstructor = new (
  ...args: ConstructorParameters<
    typeof import("@modelcontextprotocol/sdk/server/mcp.js").McpServer
  >
) => McpServerInstance;

const mcpToolNames: FlowToolNames = {
  listLocations: toolNames.listLocations,
  listDevices: toolNames.listDevices,
  inspectCapabilityContext: toolNames.inspectCapabilityContext,
  searchRuleReferences: toolNames.searchRuleReferences,
  getRuleReference: toolNames.getRuleReference,
  checkRuleJsonReferences: toolNames.checkRuleJsonReferences
};

const readOnlyAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true
};

const destructiveAnnotations = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: true
};

// The optional legacy endpoint still requires its own OAuth grant.
export async function handleMcpBetaRequest(request: Request, env: Env): Promise<Response> {
  if (env.MCP_BETA_ENABLED !== "true") return new Response(null, { status: 404 });
  const { handleEditorSession } = await import("./mcp-beta/handler");
  return handleEditorSession(request, env);
}

export async function handleMcpRequest(
  request: Request,
  env: Env,
  ctx: ExecutionContext
): Promise<Response> {
  const { handleEditorSession, wantsEditorSession } = await import("./mcp-beta/handler");
  if (await wantsEditorSession(request)) return handleEditorSession(request, env);

  const [{ createMcpHandler }, { McpServer }] = await Promise.all([
    import("agents/mcp"),
    import("@modelcontextprotocol/sdk/server/mcp.js")
  ]);
  const connectionId = await maybeConnection(request, env);
  const server = createServer(McpServer, env, request, connectionId);
  return createMcpHandler(server)(request, env, ctx);
}

function createServer(
  McpServer: McpServerConstructor,
  env: Env,
  request: Request,
  connectionId: string | null
): McpServerInstance {
  const server = new McpServer({
    name: "smartthings-rules-copilot",
    version: "0.1.0"
  }, {
    instructions: mcpServerInstructions,
    maxToolInputElements: 10000
  });

  registerCopilotTools(server, env, request, connectionId);
  return server;
}

export function registerCopilotTools(
  server: McpServerInstance,
  env: Env,
  request: Request,
  connectionId: string | null,
  profile: "stable" | "editor" = "stable"
) {
  const editor = profile === "editor";
  // MCP Apps hosts enforce visibility. Only the two read-only tools registered
  // separately by registerRulePreview are exposed to the card.
  const modelOnly = editor ? { _meta: { ui: { visibility: ["model"] } } } : {};
  const guarded = <Args extends unknown[]>(
    callback: (...args: Args) => Promise<McpToolResult>
  ) => async (...args: Args): Promise<McpToolResult> => {
    try {
      return await callback(...args);
    } catch (error) {
      if (editor && error instanceof PreviewError) {
        return { ...toolResult(error.message, { ok: false }), isError: true };
      }
      if (error instanceof AppError) {
        return appErrorToolResult(error, request, env, connectionId);
      }
      throw error;
    }
  };

  server.registerTool(
    toolNames.getStatus,
    {
      ...modelOnly,
      description: toolDescriptions.getStatus,
      inputSchema: {},
      annotations: readOnlyAnnotations
    },
    guarded(async () => {
      if (!connectionId) {
        return patExpiredToolResult(request, env, connectionId);
      }

      const service = new SmartThingsService(env);
      const status = await service.status(connectionId);
      if (!status.connected) {
        return patExpiredToolResult(request, env, connectionId);
      }

      const parts = connectedStatusResultParts(mcpToolNames);
      return toolResult(parts.text, {
        ok: true,
        ...status,
        ...(parts.guidance ? { guidance: parts.guidance } : {}),
        connected: true
      });
    })
  );

  server.registerTool(
    mcpOnlyToolNames.getReconnectLink,
    {
      ...modelOnly,
      description: mcpOnlyToolDescriptions.getReconnectLink,
      inputSchema: {},
      annotations: { ...readOnlyAnnotations, idempotentHint: false, openWorldHint: false }
    },
    guarded(async () => {
      const reconnectUrl = await reconnectUrlForConnection(
        request,
        env,
        requireConnection(connectionId)
      );
      const messageForUser = "이 AI 연결에 새 PAT를 저장하는 링크입니다. 10분 안에 웹에서 입력한 뒤 대화로 돌아오세요.";
      return toolResult(`${messageForUser}\n${reconnectUrl}`, {
        ok: true,
        messageForUser,
        reconnectUrl,
        expiresInSeconds: RECONNECT_TICKET_TTL_SECONDS
      });
    })
  );

  server.registerTool(
    toolNames.listLocations,
    {
      ...modelOnly,
      description: editor ? "현재 연결에서 장소를 찾습니다. 여러 장소 중 대상이 모호하면 먼저 물어보세요." : toolDescriptions.listLocations,
      inputSchema: {},
      annotations: readOnlyAnnotations
    },
    guarded(async () => {
      const service = new SmartThingsService(env);
      const locations = await service.listLocations(requireConnection(connectionId));
      if (editor) return toolResult("장소 목록", { locations });
      const parts = locationResultParts(locations, mcpToolNames);
      return toolResult(parts.text, {
        ok: true,
        ...(parts.guidance ? { guidance: parts.guidance } : {}),
        locations
      });
    })
  );

  server.registerTool(
    toolNames.listDevices,
    {
      ...modelOnly,
      description: toolDescriptions.listDevices,
      inputSchema: {
        locationId: optionalLocationIdSchema
      },
      annotations: readOnlyAnnotations
    },
    guarded(async ({ locationId }: { locationId?: string }) => {
      const service = new SmartThingsService(env);
      const devices = await service.listDevices(requireConnection(connectionId), locationId);
      const devicesForAi = compactDevicesForAi(devices);
      const parts = deviceListResultParts(devicesForAi.length > 0);
      return toolResult(`${devices.length}개 기기를 찾았습니다. ${parts.text}`, {
        ok: true,
        ...(parts.guidance ? { guidance: parts.guidance } : {}),
        devices: devicesForAi
      });
    })
  );

  server.registerTool(
    toolNames.listRules,
    {
      ...modelOnly,
      description: toolDescriptions.listRules,
      inputSchema: editor ? editorRulesSchema : { locationId: locationIdSchema },
      annotations: readOnlyAnnotations
    },
    guarded(async ({ locationId }: { locationId: string }) => {
      const service = new SmartThingsService(env);
      const rules = await service.listRules(requireConnection(connectionId), locationId);
      if (editor) return toolResult("룰 목록", {
        rules: rules.map(({ id, name, status }) => ({ ruleId: id, name, status }))
      });
      const parts = rulesListResultParts();
      return toolResult(`${rules.length}개 Rule을 찾았습니다. ${parts.text}`, {
        ok: true,
        ...(parts.guidance ? { guidance: parts.guidance } : {}),
        rules
      });
    })
  );

  server.registerTool(
    toolNames.inspectCapabilityContext,
    {
      ...modelOnly,
      description: toolDescriptions.inspectCapabilityContext,
      inputSchema: {
        locationId: inspectCapabilityContextInputSchema.shape.locationId.describe(
          "SmartThings location ID returned by listLocations."
        ),
        targets: inspectCapabilityContextInputSchema.shape.targets.describe(
          "Confirmed device/component/capability targets. Maximum 10."
        ),
        include: inspectCapabilityContextInputSchema.shape.include.describe(
          "Optional include flags. Defaults to definition=true, deviceStatus=true, presentation=false."
        ),
        presentationMode:
          inspectCapabilityContextInputSchema.shape.presentationMode.describe(
            "none or automationOnly. Default is none; presentation=true defaults to automationOnly."
          )
      },
      annotations: readOnlyAnnotations
    },
    guarded(async (input: unknown) => {
      const parsed = inspectCapabilityContextInputSchema.parse(input);
      const service = new SmartThingsService(env);
      const result = await service.inspectCapabilityContext(
        requireConnection(connectionId),
        parsed
      );
      const parts = capabilityContextResultParts(result.contexts.some(item => item.warnings.length > 0));
      return toolResult(parts.text, {
        ok: true,
        contexts: result.contexts,
        ...(parts.guidance ? { guidance: parts.guidance } : {})
      });
    })
  );

  server.registerTool(
    toolNames.getRuleDetail,
    {
      ...modelOnly,
      description: editor ? "기존 룰의 원본과 현재 상태를 읽습니다. 단순히 열 때는 previewRuleChange에 장소와 룰 ID만 보내세요." : toolDescriptions.getRuleDetail,
      inputSchema: editor ? editorDetailSchema : {
        locationId: locationIdSchema,
        ruleId: ruleIdSchema
      },
      annotations: readOnlyAnnotations
    },
    guarded(async ({ locationId, ruleId }: { locationId: string; ruleId: string }) => {
      const service = new SmartThingsService(env);
      const rule = await service.getRuleDetail(
        requireConnection(connectionId),
        locationId,
        ruleId
      );
      if (editor) {
        const { original, status } = originalBody(rule);
        return toolResult("저장된 룰", { locationId, ruleId, status, ruleJson: original });
      }
      const parts = ruleDetailResultParts(rule.name);
      return toolResult(parts.text, {
        ok: true,
        ...(parts.guidance ? { guidance: parts.guidance } : {}),
        rule
      });
    })
  );

  server.registerTool(
    toolNames.checkRuleJsonReferences,
    {
      ...modelOnly,
      description: editor ? "제공된 JSON의 참조만 별도로 진단할 때 사용합니다. 새 룰이나 수정안은 previewRuleChange에서 이미 검사합니다." : toolDescriptions.checkRuleJsonReferences,
      inputSchema: editor ? editorDiagnosticSchema : ruleJsonReferenceCheckSchema.shape,
      annotations: readOnlyAnnotations
    },
    guarded(async (input: {
      locationId: string;
      ruleJson: { name: string; actions: Record<string, unknown>[] } & Record<string, unknown>;
    }) => {
      const service = new SmartThingsService(env);
      const check = await service.checkRuleJsonReferences(
        requireConnection(connectionId),
        input
      );
      const parts = referenceCheckResultParts(check.referencesOk, mcpToolNames, check.advice,
        editor ? "diagnostic" : "review");
      return toolResult(parts.text, {
        ok: true,
        referencesOk: check.referencesOk,
        errors: check.errors,
        ...(parts.guidance ? { guidance: parts.guidance } : {})
      });
    })
  );

  server.registerTool(
    toolNames.createRuleConfirmed,
    {
      ...modelOnly,
      description: toolDescriptions.createRuleConfirmed,
      inputSchema: editor ? z.strictObject({
        locationId: editorId,
        ruleJson: createRuleConfirmedSchema.shape.ruleJson.extend({ name: z.string() }).refine(validBody)
      }) : {
        locationId: createRuleConfirmedSchema.shape.locationId,
        ruleJson: createRuleConfirmedSchema.shape.ruleJson
      },
      annotations: destructiveAnnotations
    },
    guarded(async (input: z.infer<typeof createRuleConfirmedSchema>) => {
      const service = new SmartThingsService(env);
      const result = await withRuleWriteRecovery(
        await service.createRuleChatConfirmed(requireConnection(connectionId), input),
        request,
        env,
        connectionId
      );
      const parts = createRuleExecutionResultParts(result.executionStatus);
      const response = toolResult(
        [parts.text, result.messageForUser].filter(Boolean).join("\n\n"),
        { ...result }
      );
      return result.ok ? response : { ...response, isError: true };
    })
  );

  server.registerTool(
    toolNames.updateRuleConfirmed,
    {
      ...modelOnly,
      description: toolDescriptions.updateRuleConfirmed,
      inputSchema: editor ? z.strictObject({
        locationId: editorId, ruleId: editorId,
        ruleJson: updateRuleConfirmedSchema.shape.ruleJson.extend({ name: z.string() }).refine(validBody)
      }) : {
        locationId: updateRuleConfirmedSchema.shape.locationId,
        ruleId: updateRuleConfirmedSchema.shape.ruleId,
        ruleJson: updateRuleConfirmedSchema.shape.ruleJson
      },
      annotations: destructiveAnnotations
    },
    guarded(async (input: z.infer<typeof updateRuleConfirmedSchema>) => {
      const service = new SmartThingsService(env);
      const result = await withRuleWriteRecovery(
        await service.updateRuleChatConfirmed(requireConnection(connectionId), input),
        request,
        env,
        connectionId
      );
      const parts = updateRuleExecutionResultParts(result.executionStatus);
      const response = toolResult(
        [parts.text, result.messageForUser].filter(Boolean).join("\n\n"),
        { ...result }
      );
      return result.ok ? response : { ...response, isError: true };
    })
  );

  server.registerTool(
    toolNames.deleteRuleConfirmed,
    {
      ...modelOnly,
      description: toolDescriptions.deleteRuleConfirmed,
      inputSchema: editor ? z.strictObject({
        locationId: editorId, ruleId: editorId
      }) : {
        locationId: deleteRuleConfirmedSchema.shape.locationId,
        ruleId: deleteRuleConfirmedSchema.shape.ruleId
      },
      annotations: destructiveAnnotations
    },
    guarded(async (input: z.infer<typeof deleteRuleConfirmedSchema>) => {
      const service = new SmartThingsService(env);
      const result = await withRuleWriteRecovery(
        await service.deleteRuleChatConfirmed(requireConnection(connectionId), input),
        request,
        env,
        connectionId
      );
      const parts = deleteRuleExecutionResultParts(result.executionStatus);
      const response = toolResult(
        [parts.text, result.messageForUser].filter(Boolean).join("\n\n"),
        { ...result }
      );
      return result.ok ? response : { ...response, isError: true };
    })
  );

  // Omit registration so cached clients cannot invoke the tool by name either.
  if (!mcpRuleStatusChangesPaused) {
    server.registerTool(
      toolNames.setRuleStatusConfirmed,
      {
        ...modelOnly,
        description: toolDescriptions.setRuleStatusConfirmed,
        inputSchema: editor ? z.strictObject({
          locationId: editorId, ruleId: editorId,
          targetStatus: setRuleStatusConfirmedSchema.shape.targetStatus
        }) : {
          locationId: setRuleStatusConfirmedSchema.shape.locationId,
          ruleId: setRuleStatusConfirmedSchema.shape.ruleId,
          targetStatus: setRuleStatusConfirmedSchema.shape.targetStatus
        },
        annotations: destructiveAnnotations
      },
      guarded(async (input: z.infer<typeof setRuleStatusConfirmedSchema>) => {
        const service = new SmartThingsService(env);
        const result = await withRuleWriteRecovery(
          await service.setRuleStatusChatConfirmed(requireConnection(connectionId), input),
          request,
          env,
          connectionId
        );
        const parts = setRuleStatusExecutionResultParts(result.executionStatus);
        const response = toolResult(
          [parts.text, result.messageForUser].filter(Boolean).join("\n\n"),
          { ...result }
        );
        return result.ok ? response : { ...response, isError: true };
      })
    );
  }

  server.registerTool(
    toolNames.searchRuleReferences,
    {
      ...modelOnly,
      description: toolDescriptions.searchRuleReferences,
      inputSchema: {
        query: z.string().trim().min(1).optional(),
        constructs: z.array(z.string().trim().min(1)).optional(),
        triggerCapabilities: z.array(z.string().trim().min(1)).optional(),
        actionCapabilities: z.array(z.string().trim().min(1)).optional(),
        conditions: z.array(z.string().trim().min(1)).optional(),
        operands: z.array(z.string().trim().min(1)).optional(),
        commands: z.array(z.string().trim().min(1)).optional(),
        tags: z.array(z.string().trim().min(1)).optional(),
        limit: z.number().int().min(1).max(10).optional()
      },
      annotations: { ...readOnlyAnnotations, openWorldHint: false }
    },
    guarded(async (filters: {
      query?: string;
      constructs?: string[];
      triggerCapabilities?: string[];
      actionCapabilities?: string[];
      conditions?: string[];
      operands?: string[];
      commands?: string[];
      tags?: string[];
      limit?: number;
    }) => {
      const references = searchRuleReferences(filters);
      const parts = ruleReferenceSearchResultParts(references.length);
      return toolResult(parts.text, {
        ok: true,
        ...(parts.guidance ? { guidance: parts.guidance } : {}),
        references
      });
    })
  );

  server.registerTool(
    toolNames.getRuleReference,
    {
      ...modelOnly,
      description: toolDescriptions.getRuleReference,
      inputSchema: { referenceId: z.string().trim().min(1) },
      annotations: { ...readOnlyAnnotations, openWorldHint: false }
    },
    guarded(async ({ referenceId }: { referenceId: string }) => {
      const reference = getRuleReference(referenceId);
      if (!reference) {
        return {
          ...toolResult("요청한 Rule 예시 참조를 찾을 수 없습니다.", {
            ok: false,
            code: "NOT_FOUND"
          }),
          isError: true
        };
      }

      const parts = ruleReferenceDetailResultParts();
      return toolResult(parts.text, {
        ok: true,
        ...(parts.guidance ? { guidance: parts.guidance } : {}),
        reference
      });
    })
  );

  function toolResult(text: string, structuredContent: Record<string, unknown>) {
    if (editor && typeof structuredContent.executionStatus === "string") {
      // The model sees this at the point where the evidence is available.
      const report = structuredContent.request
        ? "결과를 보고할 때 executionStatus와 동일 PAT 재조회 결과를 설명하고, 아래 request와 response 두 객체를 생략 없이 JSON 코드 블록으로 사용자에게 보여 주세요."
        : "실제 변경 요청을 보내지 않은 이유와 조회 결과를 사용자에게 알려 주세요.";
      text += "\n" + report;
      if (String(structuredContent.executionStatus).endsWith("_not_confirmed")) {
        const status = (part: unknown) => part && typeof part === "object" && "status" in part &&
          typeof part.status === "number" ? "HTTP " + part.status : "응답 없음";
        text += `\n쓰기 응답 ${status(structuredContent.response)} · 같은 PAT 재조회 ${status(structuredContent.readback)} · 결과 미확정`;
        text += "\n첫 문장에서 이 요청의 결과가 미확정임을 알리세요. 추가 조회로 확인한 현재 값은 따로 설명하고 자동으로 재전송하지 마세요.";
      }
    }
    if (editor && structuredContent.guidance) {
      structuredContent = { ...structuredContent,
        guidance: editorGuidance(structuredContent.guidance as ToolGuidance) };
    }
    return serializedResult(text, structuredContent);
  }
}

// Redirect internal drafting hints only. Never rewrite Rule JSON or execution evidence.
function editorGuidance(guidance: ToolGuidance): ToolGuidance {
  const check = toolNames.checkRuleJsonReferences;
  return {
    ...guidance,
    instructions: guidance.instructions?.map(line => line.replaceAll(check, previewToolName)),
    ...(guidance.next?.tool === check ? { next: { ...guidance.next, tool: previewToolName } } : {})
  };
}

function serializedResult(text: string, structuredContent: Record<string, unknown>) {
  return {
    content: [
      {
        type: "text" as const,
        text: `${text}\n\nstructuredContent:\n${JSON.stringify(structuredContent)}`
      }
    ],
    structuredContent
  };
}

type McpToolResult = ReturnType<typeof serializedResult> & { isError?: boolean };

async function patExpiredToolResult(
  request: Request,
  env: Env,
  connectionId: string | null
): Promise<McpToolResult> {
  return appErrorToolResult(
    new AppError(
      "SMARTTHINGS_PAT_EXPIRED",
      401,
      "SmartThings 연결이 만료되었습니다. 웹앱에서 PAT를 다시 연결하세요."
    ),
    request,
    env,
    connectionId
  );
}

async function appErrorToolResult(
  error: AppError,
  request: Request,
  env: Env,
  connectionId: string | null
): Promise<McpToolResult> {
  const body = await patRecoveryErrorBody(error, request, env, connectionId);
  return {
    ...serializedResult(body.messageForUser, { ...body }),
    isError: true
  };
}

function requireConnection(connectionId: string | null): string {
  if (!connectionId) {
    throw new AppError(
      "RECONNECT_UNAVAILABLE",
      401,
      "AI 연결을 확인할 수 없습니다. ChatGPT 또는 Claude의 연결 메뉴에서 다시 연결하세요."
    );
  }

  return connectionId;
}
