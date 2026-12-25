// A search script that fails or is cut off must not be reported as a finished search.

import { describe, it, expect, afterEach } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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

describe("cockpit: a failed brain search", () => {
  it("says it failed or was cut off, and still reports a search with no hit as fine", async () => {
    dir = mkdtempSync(join(tmpdir(), "badge-cockpit-"));
    mkdirSync(join(dir, "cockpit"));
    mkdirSync(join(dir, "scripts"));
    // The real server, with a shorter time limit so the cut-off case runs quickly.
    const server = readFileSync(join(REPO, "cockpit", "server.mjs"), "utf8");
    writeFileSync(join(dir, "cockpit", "server.mjs"), server.replace("20_000", "3_000"));
    writeFileSync(
      join(dir, "scripts", "memory-search.sh"),
      [
        'if [ "$1" = nohit ]; then echo "No results found for: nohit"; exit 0; fi',
        'if [ "$1" = slow ]; then echo "[1] brain/FIRST.md"; exec sleep 25; fi',
        "exit 1",
        "",
      ].join("\n"),
    );
    const port = await freePort();
    child = spawn(process.execPath, ["cockpit/server.mjs"], {
      cwd: dir,
      env: { ...process.env, BADGE_COCKPIT_PORT: String(port) },
      stdio: ["ignore", "pipe", "ignore"],
    });
    await once(child.stdout!, "data");
    const search = async (q: string) =>
      (await (await fetch(`http://127.0.0.1:${port}/api/search?q=${q}`)).json()) as {
        ok: boolean;
        text?: string;
        error?: string;
      };

    const failed = await search("pkce");
    expect(failed.ok).toBe(false);
    expect(failed.error).toMatch(/search failed/);

    const cut = await search("slow");
    expect(cut.ok).toBe(false);
    expect(cut.error).toMatch(/not complete/);
    expect(cut.error).toContain("brain/FIRST.md");

    expect(await search("nohit")).toEqual({ ok: true, text: "No results found for: nohit" });
  }, 40_000);
});
