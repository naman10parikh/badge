// A live RSI run that reached none of its sources must not report success.
// Runs a copy of the engine in a temp folder with a stubbed fetch. No network.

import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

/** Run the engine live with the given fetch body; returns the exit code and the logged outcome. */
function runLive(fetchBody: string): { status: number | null; outcome: string } {
  const dir = mkdtempSync(join(tmpdir(), "badge-rsi-down-"));
  try {
    mkdirSync(join(dir, "workflows", "lib"), { recursive: true });
    mkdirSync(join(dir, "brain"));
    for (const f of ["rsi.workflow.js", join("lib", "snapshot.mjs")]) {
      cpSync(join(REPO_ROOT, "workflows", f), join(dir, "workflows", f));
    }
    writeFileSync(join(dir, "package.json"), '{ "type": "module" }\n');
    writeFileSync(join(dir, "brain", "TOOL-MATRIX.md"), "Clerk WorkOS BetterAuth Stytch Auth0\n");
    writeFileSync(join(dir, "brain", "ORG_MEMORY.md"), "# memory\n");
    const stub = join(dir, "stub.mjs");
    writeFileSync(stub, `globalThis.fetch = async (url) => { ${fetchBody} };\n`);
    const res = spawnSync(
      process.execPath,
      ["--import", pathToFileURL(stub).href, join(dir, "workflows", "rsi.workflow.js")],
      { cwd: dir, encoding: "utf8" },
    );
    const log = readFileSync(join(dir, "logs", "runs.jsonl"), "utf8").trim();
    return { status: res.status, outcome: JSON.parse(log).outcome };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("rsi.workflow.js with sources down", () => {
  it("reports an error when no source could be reached", () => {
    expect(runLive('throw new Error("offline");')).toEqual({ status: 1, outcome: "error" });
  });

  it("still reports ok when only one source is down", () => {
    const body = 'if (String(url).includes("clerk.com")) throw new Error("down"); return new Response("v1");';
    expect(runLive(body)).toEqual({ status: 0, outcome: "ok" });
  });
});
