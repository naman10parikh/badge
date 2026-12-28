// src/cli/__tests__/audit-linking.test.ts: an unrelated "link" setting must not close KP-B1.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audit, type AuditResult } from "../audit.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "badge-audit-linking-"));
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

describe("audit: account linking (KP-B1)", () => {
  it.each([
    "export const auth = { autoLink: true, magicLink: false };\n",
    "export const auth = { emailAndPassword: { on: true }, social: { google: {} }, magicLink: false };\n",
    "export const auth = { emailAndPassword: { on: true }, social: { google: {}, linkedIn: false } };\n",
    "export const auth = { emailAndPassword: { on: true, disableSignUp: false }, social: { google: {} } };\n",
    "export const auth = { emailAndPassword: { on: true }, social: { google: {} }, deepLink: false };\n",
    "export const auth = { emailAndPassword: { on: true }, social: { google: {} }, disableImplicitLinking: false };\n",
    "export const auth = { emailAndPassword: { on: true }, social: { google: {} }, accountLinking: { enabled: true, allowUnlinkingAll: false } };\n",
  ])("flags open linking next to an unrelated setting that is off: %s", (text) => {
    expect(rules(text)).toContain("KP-B1");
  });

  it.each([
    "export const auth = { autoLink: false, magicLink: true };\n",
    "export const auth = { disableAutoLinking: true };\n",
    "export const auth = { autoLinkDisabled: true };\n",
    "export const auth = { emailAndPassword: { on: true }, social: { google: {} }, accountLinking: { enabled: false } };\n",
  ])("stays quiet when auto-linking is off: %s", (text) => {
    expect(rules(text)).not.toContain("KP-B1");
  });
});
