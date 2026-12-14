import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { renderAssistantInstructions } from "../ai-instructions";
import { registerCopilotTools } from "../mcp";
import { AppError, isPatRecoveryError } from "../errors";
import type { Env } from "../types";
import { BETA_PATH, CARD_ASSET } from "./config";
import { failureMessage } from "./contract";
import { PreviewError } from "./preview";
import { editGuidance, registerRulePreview } from "./register";
import { workerPreviewSource } from "./source";

async function readCard(assets: Fetcher, origin: string): Promise<string> {
  try {
    // New request: never forward the client's credentials to the asset binding.
    const resource = await assets.fetch(new URL(CARD_ASSET, origin));
    if (resource.status === 200) {
      const html = await resource.text();
      if (html.startsWith("<!doctype html>") && html.includes("<title>룰 변경 미리보기</title>") &&
          new TextEncoder().encode(html).byteLength <= 2 * 1024 * 1024) return html;
    }
  } catch {
    // An asset failure must not reveal upstream errors or serve the web app shell.
  }
  throw new Error("편집 카드를 열 수 없습니다. 대화에서 변경 내역을 확인하세요.");
}

async function safeRead<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof PreviewError) throw error;
    const reason = isPatRecoveryError(error) ? "connection" :
      error instanceof AppError && error.status === 429 ? "limited" : "unavailable";
    throw new PreviewError(failureMessage[reason], reason);
  }
}

export function createEditorServer(env: Env, connectionId: string, request: Request, card: boolean) {
  const info = new URL(request.url).pathname === BETA_PATH
    ? { name: "rules-copilot-beta", version: "0.2.0" }
    : { name: "smartthings-rules-copilot", version: "0.1.0" };
  const server = new McpServer(info, {
    instructions: renderAssistantInstructions("mcp", { card, editGuidance }),
    capabilities: { tools: {}, ...(card ? { resources: {} } : {}) },
    maxToolInputElements: 10000
  });

  registerCopilotTools(server, env, request, connectionId, "editor");
  const source = workerPreviewSource(env, connectionId, card);
  registerRulePreview(server, {
    preview: input => safeRead(() => source.preview(input)),
    options: input => safeRead(() => source.options(input))
  }, card, () => readCard(env.ASSETS, new URL(request.url).origin), "beta");
  return server;
}
