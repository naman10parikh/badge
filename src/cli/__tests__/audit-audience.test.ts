// src/cli/__tests__/audit-audience.test.ts: "/authorized-apps" is not the /authorize endpoint (KP-A1).

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audit, type AuditResult } from "../audit.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "badge-audit-audience-"));
  vi.spyOn(process, "cwd").mockReturnValue(dir);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

it.each([
  ["/authorized-apps", true],
  ["/authorize", false],
])("audit: a token endpoint that takes a resource, next to %s (KP-A1)", (path, flagged) => {
  writeFileSync(join(dir, "server.ts"), `app.post("/token", (req) => issue(req.body.resource));\napp.get("${path}", show);\n`);
  const rules = (audit({ path: "server.ts" }).data as AuditResult).findings.map((f) => f.rule);
  expect(rules.includes("KP-A1")).toBe(flagged);
});
