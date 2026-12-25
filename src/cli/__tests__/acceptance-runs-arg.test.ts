// src/cli/__tests__/acceptance-runs-arg.test.ts: a --runs value that is not a number must fail,
// never report PASS after zero passes. Runs a copy of the script in a temp folder, so the real
// logs/runs.jsonl is not touched.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../../acceptance/run.mjs", import.meta.url));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "badge-runs-arg-"));
  mkdirSync(join(dir, "acceptance"));
  mkdirSync(join(dir, "bin"));
  copyFileSync(SCRIPT, join(dir, "acceptance", "run.mjs"));
  // Stand-ins so the tool check passes and nothing real is ever started.
  for (const bin of ["npx", "pnpm"]) writeFileSync(join(dir, "bin", bin), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("acceptance --runs", () => {
  it.each([[["--runs", "three", "--json"]], [["--runs", "--json"]]])("fails on %j", (args) => {
    const r = spawnSync(process.execPath, [join(dir, "acceptance", "run.mjs"), ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: join(dir, "bin") + delimiter + (process.env.PATH ?? ""),
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "fake",
        CLERK_SECRET_KEY: "fake",
        CLERK_TEST_USER_EMAIL: "fake",
        CLERK_TEST_USER_PASSWORD: "fake",
      },
    });
    expect(r.status).toBe(1);
    const out = JSON.parse(r.stdout);
    expect(out.ok).toBe(false);
    expect(out.reason).toMatch(/--runs/);
  });
});
