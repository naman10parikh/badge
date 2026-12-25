// src/cli/__tests__/sandbox-envs.test.ts: the E2B driver must hand the acceptance runner the names
// it reads, and enough time to finish. Runs a copy of the driver against a fake `e2b` package and a
// fake `git`, so nothing is booted or billed.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../../sandbox/run-in-sandbox.mjs", import.meta.url));

const FAKE_E2B = `
export const Sandbox = {
  async create(_template, opts) {
    const runs = [];
    return {
      sandboxId: "fake",
      files: { write: async () => {} },
      commands: { run: async (cmd, o) => { runs.push({ cmd, timeoutMs: o?.timeoutMs }); return { exitCode: 0 }; } },
      kill: async () => { console.log("SEEN " + JSON.stringify({ envs: opts.envs, runs })); },
    };
  },
};
`;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "badge-sandbox-envs-"));
  mkdirSync(join(dir, "sandbox"));
  mkdirSync(join(dir, "bin"));
  mkdirSync(join(dir, "node_modules", "e2b"), { recursive: true });
  copyFileSync(SCRIPT, join(dir, "sandbox", "run-in-sandbox.mjs"));
  writeFileSync(join(dir, "node_modules", "e2b", "package.json"), JSON.stringify({ name: "e2b", type: "module", exports: "./index.js" }));
  writeFileSync(join(dir, "node_modules", "e2b", "index.js"), FAKE_E2B);
  writeFileSync(join(dir, "bin", "git"), "#!/bin/sh\necho tar\n", { mode: 0o755 });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("sandbox driver --boot", () => {
  it("passes the runner's variable names and a timeout longer than the SDK default", () => {
    const r = spawnSync(process.execPath, [join(dir, "sandbox", "run-in-sandbox.mjs"), "--boot"], {
      cwd: dir,
      encoding: "utf8",
      env: {
        PATH: join(dir, "bin") + delimiter + (process.env.PATH ?? ""),
        E2B_API_KEY: "fake",
        CLERK_TEST_PUBLISHABLE_KEY: "fake-pub",
        CLERK_TEST_SECRET_KEY: "fake-sec",
        CLERK_TEST_USER_EMAIL: "fake-mail",
        CLERK_TEST_USER_PASSWORD: "fake-pass",
      },
    });
    const line = r.stdout.split("\n").find((l) => l.startsWith("SEEN "));
    expect(line).toBeDefined();
    const seen = JSON.parse(line!.slice(5));
    expect(seen.envs).toEqual({
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "fake-pub",
      CLERK_SECRET_KEY: "fake-sec",
      CLERK_TEST_USER_EMAIL: "fake-mail",
      CLERK_TEST_USER_PASSWORD: "fake-pass",
    });
    const acceptance = seen.runs.find((x: { cmd: string }) => x.cmd.includes("pnpm run acceptance"));
    expect(acceptance.timeoutMs).toBeGreaterThan(60_000);
    expect(r.status).toBe(0);
  });
});
