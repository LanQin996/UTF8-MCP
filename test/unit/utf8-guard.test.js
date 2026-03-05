import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import iconv from "iconv-lite";
import {
  analyzeBufferEncoding,
  hasUtf8Bom,
  isLikelyBinary,
  readTextUtf8,
  scanNonUtf8
} from "../../mcp-utf8/utf8-guard.js";

const UTF8_FATAL_DECODER = new TextDecoder("utf-8", { fatal: true });

async function makeTempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), "utf8-guard-unit-"));
}

test("analyzeBufferEncoding identifies utf-8, utf-8 BOM, and gb18030", () => {
  const utf8 = Buffer.from("plain-utf8-\u4e2d\u6587", "utf8");
  const utf8Bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), utf8]);
  const gb = iconv.encode("\u4e2d\u6587", "gb18030");

  const utf8Analysis = analyzeBufferEncoding(utf8);
  const utf8BomAnalysis = analyzeBufferEncoding(utf8Bom);
  const gbAnalysis = analyzeBufferEncoding(gb);

  assert.equal(utf8Analysis.encoding, "utf-8");
  assert.equal(utf8Analysis.isUtf8, true);
  assert.equal(utf8BomAnalysis.encoding, "utf-8-bom");
  assert.equal(utf8BomAnalysis.hasBom, true);
  assert.equal(gbAnalysis.encoding, "gb18030");
  assert.equal(gbAnalysis.isUtf8, false);
});

test("readTextUtf8 auto-converts gb18030 and writes backup", async () => {
  const tempDir = await makeTempDir();
  const filePath = path.join(tempDir, "gb-file.txt");
  const gbContent = "\u4f60\u597d\uff0cUTF8";
  await fs.writeFile(filePath, iconv.encode(gbContent, "gb18030"));

  const result = await readTextUtf8(filePath, { autoConvert: true });

  assert.equal(result.converted, true);
  assert.equal(result.originalEncoding, "gb18030");
  assert.equal(result.content, gbContent);
  assert.equal(typeof result.backupPath, "string");

  const saved = await fs.readFile(filePath);
  assert.equal(hasUtf8Bom(saved), false);
  assert.equal(UTF8_FATAL_DECODER.decode(saved), gbContent);
  await fs.access(result.backupPath);
});

test("scanNonUtf8 reports gb18030 and utf-8 BOM files", async () => {
  const tempDir = await makeTempDir();
  const utf8Path = path.join(tempDir, "ok-utf8.txt");
  const gbPath = path.join(tempDir, "legacy-gb.txt");
  const bomPath = path.join(tempDir, "utf8-bom.txt");

  await fs.writeFile(utf8Path, "all-good", "utf8");
  await fs.writeFile(gbPath, iconv.encode("\u4e2d\u6587", "gb18030"));
  await fs.writeFile(
    bomPath,
    Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("with-bom", "utf8")])
  );

  const scan = await scanNonUtf8([tempDir]);
  const reasons = new Set(scan.findings.map(item => item.reason));

  assert.equal(scan.scannedFiles >= 3, true);
  assert.equal(reasons.has("non_utf8"), true);
  assert.equal(reasons.has("utf8_bom"), true);
});

test("isLikelyBinary detects null-byte payloads", () => {
  const binaryBuffer = Buffer.from([0, 1, 2, 3, 4, 5, 6]);
  const textBuffer = Buffer.from("normal-text-file", "utf8");

  assert.equal(isLikelyBinary(binaryBuffer), true);
  assert.equal(isLikelyBinary(textBuffer), false);
});
