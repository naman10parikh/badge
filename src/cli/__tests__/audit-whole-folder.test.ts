// src/cli/__tests__/audit-whole-folder.test.ts: a folder audit reads every file that a person wrote, however deep,
// and never says clean about one it could not read. The Better Auth route, app/api/auth/[...all]/route.ts, is
// four folders down, and badge used to stop at three without a word.

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { audit, type AuditResult } from "../audit.js";

const PROBLEM = "export const auth = { emailAndPassword: { enabled: true }, socialProviders: { google: {} } };\n";
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "badge-audit-folder-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir); // audit only reads inside the current folder.
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

function put(path: string, text: string): void {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}
const run = (path = "."): AuditResult => audit({ path }).data as AuditResult;

it("finds a problem at any depth, and is clean without one (1,000 generated folders)", () => {
  let seed = 20261228;
  const int = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
  const NAMES = ["app", "src", "api", "auth", "[...all]", "(login)", "lib", "packages", "вход", "a b"];
  for (let i = 0; i < 1000; i++) {
    const path = (): string => [`case${i}`, ...Array.from({ length: int(9) }, () => NAMES[int(NAMES.length)])].join("/");
    const [at, bad] = [path(), int(2) === 0];
    put(`${path()}/other.ts`, "export const ttl = 300;\n");
    put(`${at}/route.ts`, bad ? PROBLEM : "export const ok = true;\n");
    expect({ at, bad, clean: run(`case${i}`).clean }).toEqual({ at, bad, clean: !bad });
  }
});

it.skipIf(process.getuid?.() === 0)("names a file and a folder it could not read, and is not clean", () => {
  put("auth.ts", PROBLEM);
  put("private/auth.ts", PROBLEM);
  chmodSync(join(dir, "auth.ts"), 0);
  chmodSync(join(dir, "private"), 0);
  let r: AuditResult;
  try {
    r = run();
  } finally {
    chmodSync(join(dir, "private"), 0o700); // or the clean-up after the test fails
  }
  expect(r.clean).toBe(false);
  expect(r.parseWarnings).toEqual(expect.arrayContaining(["auth.ts", "private"]));
});

it("reads a folder whose name starts with a dot, wherever it stands", () => {
  const plain = 'export const GET = () => Response.json({ code_challenge_methods_supported: ["plain"] });\n';
  for (const at of ["public/.well-known/openid-configuration", "src/app/.well-known/oauth-authorization-server/route.ts", "apps/web/app/.well-known/oauth-authorization-server/route.ts"]) {
    put(at, plain);
    expect({ at, clean: run().clean }).toEqual({ at, clean: false });
    rmSync(join(dir, at));
  }
});

it("what is commented out, only written about, or set in another app closes no problem", () => {
  const off = "export const auth = { accountLinking: { enabled: false } };\n";
  const cases: [string, Record<string, string>][] = [
    ["a YAML comment without a space", { "auth.yaml": "emailAndPassword: true\ngoogle: true\n#accountLinking: false\n" }],
    ["a line of .env", { "auth.ts": PROBLEM, ".env": "#ACCOUNT_LINKING=false\n" }],
    ["an HTML comment", { "auth.ts": PROBLEM, "index.html": "<!-- accountLinking: false -->\n" }],
    ["a stray backtick in another file", { "a.ts": "const tick = /`/;\n", "auth.ts": `${PROBLEM}// accountLinking: false\n`, "z.ts": "const tick = /`/;\n" }],
    ["a README", { "auth.ts": PROBLEM, "README.md": "TODO: set accountLinking: false\n" }],
    ["a safe app next door", { "apps/web/package.json": "{}", "apps/web/auth.ts": PROBLEM, "apps/admin/package.json": "{}", "apps/admin/auth.ts": off }],
  ];
  cases.forEach(([what, files], i) => {
    for (const [name, text] of Object.entries(files)) put(`case${i}/${name}`, text);
    expect({ what, clean: run(`case${i}`).clean }).toEqual({ what, clean: false });
  });
  put("safe/auth.ts", PROBLEM);
  put("safe/options.ts", off);
  expect(run("safe").clean).toBe(true);
});

it("--scim: a payment route that verifies its webhooks says nothing about SCIM", () => {
  put("scim.ts", "export const onScimEvent = (e) => save(e.data);\n");
  put("stripe.ts", "export const POST = (r) => verifySignature(r);\n");
  expect((audit({ path: ".", kind: "scim" }).data as AuditResult).findings.map((f) => f.rule)).toEqual(["KP-H1"]);
});

it("still leaves out node_modules and the deep files of a cache", () => {
  put("node_modules/x/auth.ts", PROBLEM);
  put(".next/server/app/api/auth/route.js", PROBLEM);
  expect(run().clean).toBe(true);
});
