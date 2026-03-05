import fs from "node:fs/promises";
import path from "node:path";
import iconv from "iconv-lite";

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const UTF8_DECODER = new TextDecoder("utf-8");
const UTF8_FATAL_DECODER = new TextDecoder("utf-8", { fatal: true });
const DEFAULT_SCAN_TARGET = ".";

export const DEFAULT_IGNORED_DIRECTORIES = new Set([
  ".git",
  ".hg",
  ".svn",
  ".idea",
  ".vscode",
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage"
]);

export function resolveUserPath(inputPath, baseDir = process.cwd()) {
  if (typeof inputPath !== "string" || inputPath.trim() === "") {
    throw new Error("Path must be a non-empty string.");
  }
  return path.resolve(baseDir, inputPath);
}

export function hasUtf8Bom(buffer) {
  return buffer.length >= 3 && buffer.subarray(0, 3).equals(UTF8_BOM);
}

export function stripUtf8Bom(text) {
  if (typeof text !== "string") {
    return text;
  }
  return text.replace(/^\uFEFF/, "");
}

export function isValidUtf8(buffer) {
  try {
    UTF8_FATAL_DECODER.decode(buffer);
    return true;
  } catch {
    return false;
  }
}

export function isLikelyBinary(buffer) {
  if (!(buffer instanceof Buffer)) {
    throw new Error("isLikelyBinary expects a Buffer.");
  }

  const sampleSize = Math.min(buffer.length, 4096);
  if (sampleSize === 0) {
    return false;
  }

  let suspiciousControlBytes = 0;

  for (let index = 0; index < sampleSize; index += 1) {
    const byte = buffer[index];
    if (byte === 0) {
      return true;
    }

    const isControl = byte < 7 || (byte > 13 && byte < 32) || byte === 127;
    if (isControl) {
      suspiciousControlBytes += 1;
    }
  }

  return suspiciousControlBytes / sampleSize > 0.3;
}

export function analyzeBufferEncoding(buffer) {
  if (!(buffer instanceof Buffer)) {
    throw new Error("analyzeBufferEncoding expects a Buffer.");
  }

  if (buffer.length === 0) {
    return {
      isUtf8: true,
      hasBom: false,
      encoding: "utf-8"
    };
  }

  const bom = hasUtf8Bom(buffer);
  const contentBuffer = bom ? buffer.subarray(3) : buffer;
  const utf8 = isValidUtf8(contentBuffer);

  if (utf8) {
    return {
      isUtf8: true,
      hasBom: bom,
      encoding: bom ? "utf-8-bom" : "utf-8"
    };
  }

  return {
    isUtf8: false,
    hasBom: false,
    encoding: "gb18030"
  };
}

export function decodeTextBuffer(buffer, analysis = analyzeBufferEncoding(buffer)) {
  if (analysis.isUtf8) {
    const contentBuffer = analysis.hasBom ? buffer.subarray(3) : buffer;
    return stripUtf8Bom(UTF8_DECODER.decode(contentBuffer));
  }

  return stripUtf8Bom(iconv.decode(buffer, "gb18030"));
}

function backupSuffix() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

export async function createBackup(filePath) {
  const backupPath = `${filePath}.bak.${backupSuffix()}`;
  await fs.copyFile(filePath, backupPath);
  return backupPath;
}

async function assertRegularFile(filePath) {
  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch (error) {
    throw new Error(`Cannot access file: ${filePath}. ${error.message}`);
  }

  if (!stat.isFile()) {
    throw new Error(`Path is not a regular file: ${filePath}`);
  }
}

export async function readTextUtf8(pathInput, options = {}) {
  const {
    baseDir = process.cwd(),
    autoConvert = true
  } = options;

  const filePath = resolveUserPath(pathInput, baseDir);
  await assertRegularFile(filePath);

  const buffer = await fs.readFile(filePath);
  if (isLikelyBinary(buffer)) {
    throw new Error(`Refusing to read binary file: ${filePath}`);
  }

  const analysis = analyzeBufferEncoding(buffer);
  const content = decodeTextBuffer(buffer, analysis);

  let converted = false;
  let backupPath;

  if (autoConvert && (!analysis.isUtf8 || analysis.hasBom)) {
    backupPath = await createBackup(filePath);
    await fs.writeFile(filePath, content, { encoding: "utf8" });
    converted = true;
  }

  return {
    path: filePath,
    content,
    converted,
    originalEncoding: analysis.encoding,
    backupPath
  };
}

export async function writeTextUtf8(pathInput, content, options = {}) {
  const { baseDir = process.cwd() } = options;
  if (typeof content !== "string") {
    throw new Error("Content must be a string.");
  }

  const filePath = resolveUserPath(pathInput, baseDir);
  await fs.mkdir(path.dirname(filePath), { recursive: true });

  const normalizedContent = stripUtf8Bom(content);
  await fs.writeFile(filePath, normalizedContent, { encoding: "utf8" });

  return {
    path: filePath,
    bytesWritten: Buffer.byteLength(normalizedContent, "utf8")
  };
}

export async function convertToUtf8(pathInput, options = {}) {
  const result = await readTextUtf8(pathInput, {
    baseDir: options.baseDir,
    autoConvert: true
  });

  return {
    path: result.path,
    converted: result.converted,
    fromEncoding: result.originalEncoding,
    backupPath: result.backupPath
  };
}

async function collectFiles(rootPath, ignoredDirectories) {
  const discovered = [];
  const stack = [rootPath];

  while (stack.length > 0) {
    const current = stack.pop();
    const entries = await fs.readdir(current, { withFileTypes: true });

    for (const entry of entries) {
      const entryPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!ignoredDirectories.has(entry.name)) {
          stack.push(entryPath);
        }
        continue;
      }

      if (entry.isFile()) {
        discovered.push(entryPath);
      }
    }
  }

  return discovered;
}

async function analyzeFileForScan(filePath) {
  try {
    const buffer = await fs.readFile(filePath);

    if (isLikelyBinary(buffer)) {
      return {
        skip: true
      };
    }

    const analysis = analyzeBufferEncoding(buffer);
    if (!analysis.isUtf8 || analysis.hasBom) {
      return {
        finding: {
          path: filePath,
          fromEncoding: analysis.encoding,
          reason: analysis.hasBom ? "utf8_bom" : "non_utf8"
        }
      };
    }

    return {
      ok: true
    };
  } catch (error) {
    return {
      finding: {
        path: filePath,
        reason: "read_error",
        error: error.message
      }
    };
  }
}

export async function scanNonUtf8(targetInputs = [], options = {}) {
  const baseDir = options.baseDir ?? process.cwd();
  const ignoredDirectories = new Set(DEFAULT_IGNORED_DIRECTORIES);
  for (const name of options.ignoredDirectories ?? []) {
    ignoredDirectories.add(name);
  }

  const normalizedTargets = Array.isArray(targetInputs) ? targetInputs : [targetInputs];
  const effectiveTargets = normalizedTargets.length > 0 ? normalizedTargets : [DEFAULT_SCAN_TARGET];

  const files = [];
  const findings = [];

  for (const targetInput of effectiveTargets) {
    const resolvedTarget = resolveUserPath(targetInput, baseDir);
    let stat;
    try {
      stat = await fs.stat(resolvedTarget);
    } catch (error) {
      findings.push({
        path: resolvedTarget,
        reason: "missing_target",
        error: error.message
      });
      continue;
    }

    if (stat.isDirectory()) {
      const directoryFiles = await collectFiles(resolvedTarget, ignoredDirectories);
      files.push(...directoryFiles);
      continue;
    }

    if (stat.isFile()) {
      files.push(resolvedTarget);
    }
  }

  for (const filePath of files) {
    const result = await analyzeFileForScan(filePath);
    if (result.finding) {
      findings.push(result.finding);
    }
  }

  return {
    baseDir: path.resolve(baseDir),
    scannedFiles: files.length,
    findings
  };
}
