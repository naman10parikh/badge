// The run log's ok and error counts must cover every run, not only the 200 newest rows.

import { describe, it, expect, afterEach } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
let dir = "";
let child: ChildProcess | undefined;

async function freePort(): Promise<number> {
  const s = createServer();
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  const { port } = s.address() as AddressInfo;
  s.close();
  await once(s, "close");
  return port;
}

afterEach(() => {
  child?.kill();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("cockpit: run log totals", () => {
  it("counts errors older than the 200 newest runs", async () => {
    dir = mkdtempSync(join(tmpdir(), "badge-cockpit-"));
    cpSync(join(REPO, "cockpit", "server.mjs"), join(dir, "cockpit", "server.mjs"));
    mkdirSync(join(dir, "logs"));
    const lines = Array.from({ length: 250 }, (_, i) =>
      JSON.stringify({
        ts: new Date(Date.UTC(2026, 5, 13, 0, 0, i)).toISOString(),
        cmd: "classify",
        jtbd: 4,
        model: null,
        duration_ms: 1,
        outcome: i < 50 ? "error" : "ok",
      }),
    );
    writeFileSync(join(dir, "logs", "runs.jsonl"), lines.join("\n") + "\n");
    const port = await freePort();
    child = spawn(process.execPath, ["cockpit/server.mjs"], {
      cwd: dir,
      env: { ...process.env, BADGE_COCKPIT_PORT: String(port) },
      stdio: ["ignore", "pipe", "ignore"],
    });
    await once(child.stdout!, "data");
    const payload: unknown = await (await fetch(`http://127.0.0.1:${port}/api/runs`)).json();

    // Run the real page code over the real answer, with a stand-in for the DOM.
    const els: Record<string, { innerHTML: string; appendChild: () => void }> = {};
    const ctx = createContext({
      document: {
        addEventListener() {},
        querySelector: (sel: string) => (els[sel] ??= { innerHTML: "", appendChild() {} }),
        createElement: () => ({ innerHTML: "" }),
      },
      fetch: async () => ({ json: async () => payload }),
    });
    runInContext(readFileSync(join(REPO, "cockpit", "public", "app.js"), "utf8"), ctx);
    await (ctx as unknown as { loadRuns: () => Promise<void> }).loadRuns();

    const summary = els["#runs-summary"].innerHTML;
    expect(summary).toContain("<strong>250</strong> total runs");
    expect(summary).toContain("<strong>200</strong> ok");
    expect(summary).toContain("<strong>50</strong> error");
  }, 30_000);
});
