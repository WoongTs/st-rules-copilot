import { McpServer, type McpServerOptions } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { Icon, Tool } from "@modelcontextprotocol/sdk/types.js";
import { mcpIcons } from "../tool-contracts";
import { BETA_PATH } from "./config";

export class CopilotServer extends McpServer {
  private readonly toolIcons: Icon[];

  constructor(request: Request, options: McpServerOptions) {
    const url = new URL(request.url);
    const info = url.pathname === BETA_PATH
      ? { name: "rules-copilot-beta", version: "0.2.0" }
      : { name: "smartthings-rules-copilot", version: "0.1.0" };
    const icons = mcpIcons(url);
    super({ ...info, icons }, options);
    this.toolIcons = icons;
  }

  override connect(transport: Transport) {
    const icons = this.toolIcons;
    // SDK 1.x registerTool omits Tool.icons. Decorate the SDK's list before
    // JSON/SSE encoding on this request's transport. Tool calls use content.
    const send = transport.send.bind(transport);
    transport.send = (message, options) => {
      if ("result" in message && Array.isArray(message.result.tools)) {
        const tools = message.result.tools.map((tool: Tool) => ({ icons, ...tool }));
        return send({ ...message, result: { ...message.result, tools } }, options);
      }
      return send(message, options);
    };
    return super.connect(transport);
  }
}
