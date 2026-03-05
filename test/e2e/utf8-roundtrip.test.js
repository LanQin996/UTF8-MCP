import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import iconv from "iconv-lite";
import { createMcpClient, parseToolPayload } from "../helpers/mcp-client.js";

const UTF8_FATAL_DECODER = new TextDecoder("utf-8", { fatal: true });

async function makeTempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), "utf8-guard-e2e-"));
}

test("read -> write -> read keeps file as UTF-8 without BOM", async t => {
  const { client, close } = await createMcpClient();
  t.after(close);

  const tempDir = await makeTempDir();
  const filePath = path.join(tempDir, "roundtrip.txt");
  const originalText = "\u4e2d\u6587\u6587\u4ef6\u5185\u5bb9";
  await fs.writeFile(filePath, iconv.encode(originalText, "gb18030"));

  const firstReadResult = await client.callTool({
    name: "read_text_utf8",
    arguments: {
      path: filePath
    }
  });
  const firstReadPayload = parseToolPayload(firstReadResult);
  assert.notEqual(firstReadResult.isError, true);
  assert.equal(firstReadPayload.converted, true);
  assert.equal(firstReadPayload.content, originalText);

  const editedText = `${originalText}\nupdated-by-e2e`;
  const writeResult = await client.callTool({
    name: "write_text_utf8",
    arguments: {
      path: filePath,
      content: editedText
    }
  });
  assert.notEqual(writeResult.isError, true);

  const secondReadResult = await client.callTool({
    name: "read_text_utf8",
    arguments: {
      path: filePath
    }
  });
  const secondReadPayload = parseToolPayload(secondReadResult);
  assert.notEqual(secondReadResult.isError, true);
  assert.equal(secondReadPayload.converted, false);
  assert.equal(secondReadPayload.originalEncoding, "utf-8");
  assert.equal(secondReadPayload.content, editedText);

  const rawBytes = await fs.readFile(filePath);
  assert.equal(rawBytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])), false);
  assert.equal(UTF8_FATAL_DECODER.decode(rawBytes), editedText);
});
