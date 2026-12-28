// src/cli/__tests__/audit-scim.test.ts: "assign" and "sign-in" are not a signature check (KP-H1).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audit, type AuditResult } from "../audit.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "badge-audit-scim-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

function rules(text: string): string[] {
  writeFileSync(join(dir, "scim.ts"), text);
  return (audit({ path: "scim.ts", kind: "scim" }).data as AuditResult).findings.map((f) => f.rule);
}

describe("audit --scim: unsigned events (KP-H1)", () => {
  it.each([
    "export const onScimEvent = (e, user) => save(Object.assign(user, e.data));\n",
    "// after sign-in, the user is assigned a role\nexport const onScimEvent = (e) => save(e.data);\n",
    "export const onScimEvent = (e) => save(e.data);\nexport const onSignUp = (u) => verifyEmail(u);\n",
  ])("flags a handler with no signature check: %s", (text) => {
    expect(rules(text)).toContain("KP-H1");
  });

  it.each([
    "export const onScimEvent = (e) => verify(e) && save(e.data);\n",
    "export const onScimEvent = (e) => check(e, webhookSigningSecret) && save(e.data);\n",
  ])("stays quiet when there is one: %s", (text) => {
    expect(rules(text)).not.toContain("KP-H1");
  });
});
