// src/cli/__tests__/audit-camel-case.test.ts: the detectors must also read the camelCase OAuth names.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audit, type AuditResult } from "../audit.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "badge-audit-camel-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

function rules(text: string): string[] {
  writeFileSync(join(dir, "auth.ts"), text);
  return (audit({ path: "auth.ts" }).data as AuditResult).findings.map((f) => f.rule);
}

describe("audit: camelCase OAuth names", () => {
  it.each([
    ["KP-J2", "console.log(accessToken);\n"],
    ["KP-A2", 'export const client = { codeChallengeMethod: "plain" };\n'],
    ["KP-F2", 'export const client = { redirectUris: ["http://app.example.com/cb"] };\n'],
  ])("flags %s", (rule, text) => {
    expect(rules(text)).toContain(rule);
  });

  it("stays quiet on safe camelCase code", () => {
    const text = [
      "/** redirectUri is matched exactly */",
      'export const client = { codeChallengeMethod: "S256", redirectUris: ["https://app.example.com/cb"] };',
      "const accessToken=await exchange();",
      "",
    ].join("\n");
    expect(rules(text)).toEqual([]);
  });
});

describe("audit: single quotes, the usual style in TypeScript (KP-A2)", () => {
  it.each([
    "export const metadata = { code_challenge_methods_supported: ['plain', 'S256'] };\n",
    "const claims = verify(token, key, { algorithms: ['RS256', 'none'] });\n",
  ])("flags %s", (text) => {
    expect(rules(text)).toContain("KP-A2");
  });

  it("stays quiet on the safe values", () => {
    expect(rules("const a = { code_challenge_methods_supported: ['S256'] };\nverify(t, k, { algorithms: ['RS256'] });\n")).toEqual([]);
  });
});
