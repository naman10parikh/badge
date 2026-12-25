// src/obs/__tests__/rsi-delta.test.ts — a watchlist delta must survive a failed flag write.
//
// Runs a copy of the RSI engine in a temp folder with fetch stubbed, so there is no network
// and the real brain/ is never touched.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

let root: string;

function runEngine(): number | null {
  const res = spawnSync(
    process.execPath,
    ["--import", pathToFileURL(join(root, "stub-fetch.mjs")).href, join(root, "workflows", "rsi.workflow.js")],
    { cwd: root, encoding: "utf8" },
  );
  return res.status;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "badge-rsi-"));
  mkdirSync(join(root, "workflows", "lib"), { recursive: true });
  mkdirSync(join(root, "brain"));
  writeFileSync(join(root, "package.json"), '{"type":"module"}\n');
  writeFileSync(join(root, "stub-fetch.mjs"), 'globalThis.fetch = async () => new Response("changed");\n');
  writeFileSync(join(root, "brain", "TOOL-MATRIX.md"), "Clerk WorkOS BetterAuth Stytch Auth0\n");
  for (const f of ["rsi.workflow.js", join("lib", "snapshot.mjs")]) {
    copyFileSync(join(REPO_ROOT, "workflows", f), join(root, "workflows", f));
  }
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("RSI watchlist delta", () => {
  it("a failed flag write fails the run and is retried on the next one", () => {
    const orgMemory = join(root, "brain", "ORG_MEMORY.md");
    mkdirSync(orgMemory); // a folder at this path makes the append fail on every platform.

    expect(runEngine()).toBe(1);
    expect(existsSync(join(root, "workflows", ".watchlist-snapshot.json"))).toBe(false);

    rmSync(orgMemory, { recursive: true });
    expect(runEngine()).toBe(0);
    expect(readFileSync(orgMemory, "utf8")).toContain("clerk-changelog");
    expect(existsSync(join(root, "workflows", ".watchlist-snapshot.json"))).toBe(true);
  });
});
