// src/cli/__tests__/audit-json.test.ts: audit must catch pitfalls in normally formatted JSON
// (quoted keys, one array item per line), not only in one-line or bare-code form.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audit, type AuditResult } from "../audit.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "badge-audit-json-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir); // audit only reads inside the current folder.
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

function run(config: unknown): AuditResult {
  writeFileSync(join(dir, "auth.json"), JSON.stringify(config, null, 2));
  return audit({ path: "auth.json" }).data as AuditResult;
}

describe("audit: pretty-printed JSON", () => {
  it("flags alg none under a quoted key (KP-A2)", () => {
    const r = run({ jwt: { alg: "none" } });
    expect(r.clean).toBe(false);
    expect(r.findings.map((f) => f.rule)).toContain("KP-A2");
  });

  it.each(["http://app.example.com/cb", "https://*.example.com/cb"])("flags redirect URI %s on its own line (KP-F2)", (uri) => {
    const r = run({ redirect_uris: ["https://ok.example.com/cb", uri] });
    expect(r.clean).toBe(false);
    expect(r.findings.map((f) => f.rule)).toContain("KP-F2");
  });

  it("keeps exact HTTPS and localhost redirect URIs clean", () => {
    const r = run({ jwt: { alg: "RS256" }, redirect_uris: ["https://ok.example.com/cb", "http://localhost:3000/cb"] });
    expect(r.clean).toBe(true);
  });
});
