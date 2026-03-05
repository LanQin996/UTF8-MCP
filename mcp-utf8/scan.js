#!/usr/bin/env node
import { scanNonUtf8 } from "./utf8-guard.js";

async function main() {
  const cliTargets = process.argv.slice(2);
  const targets = cliTargets.length > 0 ? cliTargets : ["."];

  const result = await scanNonUtf8(targets);
  if (result.findings.length === 0) {
    process.stdout.write("No non-UTF-8 text files found.\n");
    process.exit(0);
  }

  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  process.exit(1);
}

main().catch(error => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`scan:utf8 failed: ${message}\n`);
  process.exit(1);
});
