import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

export async function createMcpClient(cwd = process.cwd()) {
  const serverPath = path.resolve(cwd, "mcp-utf8/server.js");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath],
    cwd,
    stderr: "pipe"
  });

  const client = new Client(
    {
      name: "utf8-guard-test-client",
      version: "1.0.0"
    },
    {
      capabilities: {}
    }
  );

  await client.connect(transport);

  return {
    client,
    transport,
    async close() {
      try {
        await client.close();
      } catch {
        // no-op
      }

      try {
        await transport.close();
      } catch {
        // no-op
      }
    }
  };
}

export function parseToolPayload(toolResult) {
  if (toolResult && typeof toolResult === "object") {
    if (
      "structuredContent" in toolResult &&
      toolResult.structuredContent &&
      typeof toolResult.structuredContent === "object"
    ) {
      return toolResult.structuredContent;
    }

    if ("toolResult" in toolResult && toolResult.toolResult && typeof toolResult.toolResult === "object") {
      return toolResult.toolResult;
    }

    const textItem = Array.isArray(toolResult.content)
      ? toolResult.content.find(item => item && item.type === "text")
      : undefined;
    if (textItem && typeof textItem.text === "string" && textItem.text.trim().startsWith("{")) {
      return JSON.parse(textItem.text);
    }
  }

  throw new Error("Tool result does not include a structured JSON payload.");
}
