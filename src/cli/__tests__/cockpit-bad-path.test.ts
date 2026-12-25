// A path the URL parser refuses must get an answer, and the cockpit must stay up after it.

import { describe, it, expect, afterEach } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { get } from "node:http";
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

function status(port: number, path: string): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    get({ host: "127.0.0.1", port, path }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on("error", reject);
  });
}

afterEach(() => {
  child?.kill();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

describe("cockpit: a path the URL parser refuses", () => {
  it("answers 400 for // and keeps serving", async () => {
    dir = mkdtempSync(join(tmpdir(), "badge-cockpit-"));
    cpSync(join(REPO, "cockpit", "server.mjs"), join(dir, "cockpit", "server.mjs"));
    const port = await freePort();
    child = spawn(process.execPath, ["cockpit/server.mjs"], {
      cwd: dir,
      env: { ...process.env, BADGE_COCKPIT_PORT: String(port) },
      stdio: ["ignore", "pipe", "ignore"],
    });
    await once(child.stdout!, "data");

    expect(await status(port, "//")).toBe(400);
    expect(await status(port, "/api/brain/list")).toBe(200);
  }, 30_000);
});
