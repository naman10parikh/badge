// Nothing from outside may use the cockpit: another website's page gets no answer, and text never becomes code.

import { afterAll, beforeAll, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
let dir = "";
let port = 0;
let child: ChildProcess;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "badge-cockpit-"));
  cpSync(join(REPO, "cockpit"), join(dir, "cockpit"), { recursive: true });
  const spare = createServer().listen(0, "127.0.0.1");
  await once(spare, "listening");
  port = (spare.address() as AddressInfo).port;
  spare.close();
  await once(spare, "close");
  const env = { ...process.env, BADGE_COCKPIT_PORT: String(port) };
  child = spawn(process.execPath, ["cockpit/server.mjs"], { cwd: dir, env, stdio: ["ignore", "pipe", "ignore"] });
  await once(child.stdout!, "data");
}, 30_000);

afterAll(() => {
  child?.kill();
  rmSync(dir, { recursive: true, force: true });
});

/** node:http sends Host and Origin as written; fetch would not. */
function status(method: string, path: string, headers: Record<string, string>): Promise<number | undefined> {
  return new Promise((resolve, reject) => {
    request({ host: "127.0.0.1", port, method, path, headers: { host: `localhost:${port}`, ...headers } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on("error", reject).end();
  });
}

it("refuses another website's requests, and still opens its page from a link", async () => {
  const foreign: Record<string, string>[] = [
    { origin: "https://evil.example" },
    { origin: "null" },
    { origin: "http://localhost:3000" }, // a page on another port of this Mac
    { "sec-fetch-site": "cross-site" },
    { "sec-fetch-site": "same-site" },
  ];
  for (const headers of foreign) {
    expect(await status("GET", "/api/brain/list", headers), JSON.stringify(headers)).toBe(403);
    expect(await status("GET", "//x/api/brain/list", headers), JSON.stringify(headers)).toBe(403);
    expect(await status("POST", "/", headers), JSON.stringify(headers)).toBe(403);
    expect(await status("GET", "/", headers), JSON.stringify(headers)).toBe(200);
  }
  expect(await status("GET", "/", { host: "evil.example" })).toBe(403);

  const own = { origin: `http://localhost:${port}`, "sec-fetch-site": "same-origin" };
  const local: Record<string, string>[] = [own, { "sec-fetch-site": "none" }, {}, { host: "[::1]:7788" }];
  for (const headers of local) {
    expect(await status("GET", "/api/brain/list", headers), JSON.stringify(headers)).toBe(200);
  }
  expect(await status("POST", "/", own)).toBe(405);
}, 30_000);

// ---- the page's own code, run without a browser

let seed = 20261228;
/** A whole number from 0 to n - 1 (mulberry32). */
function int(n: number): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
}
const PIECES = [
  "<img src=x onerror=alert(1)>", "<script>", "</script>", "<svg onload=alert(1)>", '" onclick="alert(1)', "' onclick='alert(1)",
  "[a](javascript:alert)", "[a](JavaScript:alert)", "[a]( javascript:alert)", "[a](data:text/html,x)", "[a](vbscript:x)",
  "[a](https://a.example/'\"<b>)", "[a](#top)", "&lt;b&gt;", "&#39;", "[", "](", ")", "(", "`", "```", "*", "**", "|", "| - |", "---", "> ",
  "- ", "1. ", "# ", "\n", "\n", "\n\n", " ", "a", "é", "👧", "\u{2028}", "\0", "\\",
];
const text = (): string => Array.from({ length: 1 + int(12) }, () => PIECES[int(PIECES.length)]).join("");

it("shows any text as text: only the page's own tags, and only safe links", async () => {
  const body = { innerHTML: "" };
  let state: unknown;
  const page = createContext({
    document: { addEventListener() {}, querySelector: () => body, querySelectorAll: () => [] },
    fetch: async () => ({ json: async () => ({ ok: true, present: true, state }) }),
  });
  runInContext(readFileSync(join(REPO, "cockpit", "public", "app.js"), "utf8"), page);
  const OWN = new RegExp(
    [
      "</?(?:h[1-3]|p|pre|code|strong|em|blockquote|ul|ol|li|table|thead|tbody|tr|th|td|div|span|a)>|<[hb]r/>",
      '<(?:div|p|span) class="[\\w -]+">',
      '<a href="(?:https?://|mailto:|[/#])[^"]*" target="_blank" rel="noopener noreferrer">',
    ].join("|"),
    "gi",
  );
  for (let i = 0; i < 1200; i++) {
    const note = text();
    expect(page.renderMarkdown(note).replace(OWN, ""), JSON.stringify(note)).not.toMatch(/[<>"']/);
    const value = text();
    const all = (...names: string[]) => Object.fromEntries(names.map((name) => [name, value]));
    state = {
      ...all("mode", "ts"),
      gate: all("golden_pass", "golden_required", "golden_fail", "f1_threshold"),
      f1: { ...all("macro_f1", "accuracy", "rows"), per_class: { [value]: all("f1", "precision", "recall") } },
      golden: [{ id: value }],
    };
    await page.loadEvals();
    expect(body.innerHTML.replace(OWN, ""), JSON.stringify(value)).not.toMatch(/[<>"']/);
  }
  expect(page.renderMarkdown("[a](https://a.example) [b](javascript:x)")).toBe(
    '<p><a href="https://a.example" target="_blank" rel="noopener noreferrer">a</a> [b](javascript:x)</p>',
  );
});
