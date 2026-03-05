#!/usr/bin/env node
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import * as z from "zod/v4";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  convertToUtf8,
  readTextUtf8,
  scanNonUtf8,
  writeTextUtf8
} from "./utf8-guard.js";

const execFileAsync = promisify(execFile);

function toolSuccess(payload) {
  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2)
      }
    ],
    structuredContent: payload
  };
}

function toolFailure(error, details = {}) {
  const message = error instanceof Error ? error.message : String(error);
  const payload = {
    ok: false,
    error: message,
    ...details
  };

  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify(payload, null, 2)
      }
    ],
    structuredContent: payload
  };
}

const server = new McpServer(
  {
    name: "utf8-mcp",
    version: "1.0.0"
  },
  {
    capabilities: {
      logging: {}
    }
  }
);

async function runWithCmd(command, options = {}) {
  const timeoutMs = options.timeoutMs ?? 120000;
  const cwd = options.cwd ? path.resolve(options.cwd) : process.cwd();

  try {
    const { stdout, stderr } = await execFileAsync(
      "cmd",
      ["/d", "/s", "/c", command],
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 5 * 1024 * 1024,
        windowsHide: true,
        encoding: "utf8"
      }
    );

    return {
      ok: true,
      shell: "cmd",
      command,
      cwd,
      timeoutMs,
      exitCode: 0,
      stdout,
      stderr
    };
  } catch (error) {
    return {
      ok: false,
      shell: "cmd",
      command,
      cwd,
      timeoutMs,
      exitCode: typeof error?.code === "number" ? error.code : null,
      stdout: typeof error?.stdout === "string" ? error.stdout : "",
      stderr: typeof error?.stderr === "string" ? error.stderr : "",
      error: error instanceof Error ? error.message : String(error)
    };
  }
}

server.registerTool(
  "read_text_utf8",
  {
    description:
      "Read a text file as UTF-8. If file is GB18030/GBK/GB2312 or UTF-8 with BOM, auto-convert to UTF-8 (no BOM).",
    inputSchema: {
      path: z.string().min(1).describe("Absolute or relative file path.")
    }
  },
  async ({ path: inputPath }) => {
    try {
      const result = await readTextUtf8(inputPath, { autoConvert: true });
      return toolSuccess({
        path: result.path,
        content: result.content,
        converted: result.converted,
        originalEncoding: result.originalEncoding,
        backupPath: result.backupPath
      });
    } catch (error) {
      return toolFailure(error, { path: inputPath });
    }
  }
);

server.registerTool(
  "run_cmd",
  {
    description:
      "Execute a command through cmd.exe by default (cmd /d /s /c). This tool never uses PowerShell.",
    inputSchema: {
      command: z.string().min(1).describe("Command text executed by cmd."),
      cwd: z
        .string()
        .min(1)
        .optional()
        .describe("Optional working directory. Defaults to current process directory."),
      timeoutMs: z
        .number()
        .int()
        .positive()
        .max(300000)
        .optional()
        .describe("Optional timeout in milliseconds. Default: 120000.")
    }
  },
  async ({ command, cwd, timeoutMs }) => {
    const result = await runWithCmd(command, { cwd, timeoutMs });
    if (result.ok) {
      return toolSuccess(result);
    }
    return {
      ...toolFailure(new Error(result.error ?? "cmd execution failed."), {
        command,
        cwd,
        timeoutMs
      }),
      structuredContent: result
    };
  }
);

server.registerTool(
  "write_text_utf8",
  {
    description: "Write a UTF-8 text file without BOM.",
    inputSchema: {
      path: z.string().min(1).describe("Absolute or relative file path."),
      content: z.string().describe("File content to write as UTF-8.")
    }
  },
  async ({ path: inputPath, content }) => {
    try {
      const result = await writeTextUtf8(inputPath, content);
      return toolSuccess(result);
    } catch (error) {
      return toolFailure(error, { path: inputPath });
    }
  }
);

server.registerTool(
  "convert_to_utf8",
  {
    description:
      "Convert a file to UTF-8 (no BOM). If conversion is needed, a timestamped backup is created first.",
    inputSchema: {
      path: z.string().min(1).describe("Absolute or relative file path.")
    }
  },
  async ({ path: inputPath }) => {
    try {
      const result = await convertToUtf8(inputPath);
      return toolSuccess(result);
    } catch (error) {
      return toolFailure(error, { path: inputPath });
    }
  }
);

server.registerTool(
  "scan_non_utf8",
  {
    description:
      "Scan files/directories and report text files that are not UTF-8 (including UTF-8 BOM).",
    inputSchema: {
      targets: z
        .array(z.string().min(1))
        .optional()
        .describe("Paths to scan. Defaults to current working directory.")
    }
  },
  async ({ targets }) => {
    try {
      const result = await scanNonUtf8(targets ?? ["."]);
      return toolSuccess({
        ...result,
        findingCount: result.findings.length
      });
    } catch (error) {
      return toolFailure(error);
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch(error => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  console.error(`UTF8-MCP failed to start: ${message}`);
  process.exit(1);
});
