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

it("still leaves out node_modules and the deep files of a cache", () => {
  put("node_modules/x/auth.ts", PROBLEM);
  put(".next/server/app/api/auth/route.js", PROBLEM);
  expect(run().clean).toBe(true);
});
