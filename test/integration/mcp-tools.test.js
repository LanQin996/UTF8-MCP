import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import iconv from "iconv-lite";
import { createMcpClient, parseToolPayload } from "../helpers/mcp-client.js";

async function makeTempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), "utf8-guard-integration-"));
}

test("server exposes required UTF-8 guard tools", async t => {
  const { client, close } = await createMcpClient();
  t.after(close);

  const tools = await client.listTools();
  const names = tools.tools.map(tool => tool.name).sort();

  assert.deepEqual(names, [
    "convert_to_utf8",
    "read_text_utf8",
    "run_cmd",
    "scan_non_utf8",
    "write_text_utf8"
  ]);
});

test("convert_to_utf8 converts gb18030 file through MCP tool call", async t => {
  const { client, close } = await createMcpClient();
  t.after(close);

  const tempDir = await makeTempDir();
  const filePath = path.join(tempDir, "legacy.txt");
  const sourceText = "\u4e2d\u6587-MCP";
  await fs.writeFile(filePath, iconv.encode(sourceText, "gb18030"));

  const toolResult = await client.callTool({
    name: "convert_to_utf8",
    arguments: {
      path: filePath
    }
  });

  const payload = parseToolPayload(toolResult);
  assert.notEqual(toolResult.isError, true);
  assert.equal(payload.converted, true);
  assert.equal(payload.fromEncoding, "gb18030");

  const content = await fs.readFile(filePath, "utf8");
  assert.equal(content, sourceText);
});

test("read_text_utf8 rejects binary files", async t => {
  const { client, close } = await createMcpClient();
  t.after(close);

  const tempDir = await makeTempDir();
  const filePath = path.join(tempDir, "bin.dat");
  await fs.writeFile(filePath, Buffer.from([0, 1, 2, 3, 4]));

  const toolResult = await client.callTool({
    name: "read_text_utf8",
    arguments: {
      path: filePath
    }
  });

  const payload = parseToolPayload(toolResult);
  assert.equal(toolResult.isError, true);
  assert.match(payload.error, /binary/i);
});

test("run_cmd executes with cmd syntax by default", async t => {
  const { client, close } = await createMcpClient();
  t.after(close);

  const toolResult = await client.callTool({
    name: "run_cmd",
    arguments: {
      command: "echo %CMDEXTVERSION%"
    }
  });

  const payload = parseToolPayload(toolResult);
  assert.notEqual(toolResult.isError, true);
  assert.equal(payload.shell, "cmd");
  assert.match(payload.stdout.trim(), /^\d+$/);
});
