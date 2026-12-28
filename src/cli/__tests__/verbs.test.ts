// src/cli/__tests__/verbs.test.ts — unit tests for the 5 reasoning verbs (B4):
// audit / saml-triage / advise / migrate / mcp-check. Each is checked against the
// golden-task answer in brain/BATTLE-TESTED-SCENARIOS.md (graded against the Resolution
// text — no self-grading). audit + saml-triage + advise + migrate are pure brain logic;
// mcp-check's offline-graceful path is the only network-adjacent case (tested via an
// unreachable URL — no real network needed).

import { describe, it, expect } from "vitest";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { audit, type AuditResult } from "../audit.js";
import { samlTriage, type TriageResult } from "../saml-triage.js";
import { advise, type Advice } from "../advise.js";
import { migrate, type MigrationPlan } from "../migrate.js";
import { mcpCheck, type McpCheckResult } from "../mcp-check.js";
import { BadgeError } from "../output.js";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const FIXTURES = join(REPO_ROOT, "eval", "fixtures");

describe("audit — the pitfall checklist (KP A-J)", () => {
  it("G2/BTS-6: flags KP-A2 (alg=none + plain PKCE) on the legacy fixture", () => {
    const r = audit({ path: join(FIXTURES, "plain-pkce") }).data as AuditResult;
    expect(r.clean).toBe(false);
    expect(r.findings.some((f) => f.rule === "KP-A2")).toBe(true);
    expect(r.findings.some((f) => f.cve === "GHSA-9h47-pqcx-hjr4")).toBe(true);
  });

  it("clean config produces zero findings (no false positives)", () => {
    const r = audit({ path: join(FIXTURES, "clean") }).data as AuditResult;
    expect(r.clean).toBe(true);
    expect(r.findings.length).toBe(0);
  });

  it("KP-E1: names 2026-07-28 as the current MCP spec, not a release candidate", () => {
    const r = audit({ path: join(FIXTURES, "stale-mcp-spec"), kind: "mcp" }).data as AuditResult;
    const e1 = r.findings.find((f) => f.rule === "KP-E1");
    expect(e1?.detected).toContain("current spec is 2026-07-28");
    expect(`${e1?.detected} ${e1?.fix}`).not.toMatch(/\bRC\b|latest stable/i);
  });

  it("an empty path throws instead of auditing the current folder", () => {
    expect(() => audit({ path: "" })).toThrow(/empty path/);
  });

  it("missing path throws BadgeError (chaos: corrupt input)", () => {
    expect(() => audit({ path: join(FIXTURES, "does-not-exist-xyz") })).toThrow(BadgeError);
  });

  // SECURITY (council MAJOR #2, 2026-06-13): audit confines targets to the project root.
  // Before the fix `badge audit /etc/passwd` read a host file and falsely reported clean:true
  // ("infer safety without inspecting" — OP O9). Out-of-root paths must be REFUSED, not read.
  it("refuses an absolute path OUTSIDE the project root (no false clean:true) — KP-A4/OP O9", () => {
    expect(() => audit({ path: "/etc/passwd" })).toThrow(BadgeError);
    expect(() => audit({ path: "/etc/passwd" })).toThrow(/outside the project root/);
  });

  it("refuses a `..` traversal that escapes the project root — KP-A4/OP O9", () => {
    expect(() => audit({ path: "../../../../etc/hosts" })).toThrow(/outside the project root/);
  });

  it("still audits an in-repo fixture by relative AND absolute path (no false positive)", () => {
    const rel = audit({ path: "eval/fixtures/clean" }).data as AuditResult;
    expect(rel.clean).toBe(true);
    const abs = audit({ path: join(FIXTURES, "clean") }).data as AuditResult;
    expect(abs.clean).toBe(true);
  });
});

describe("saml-triage — the 7-step runbook (EM JTBD-7)", () => {
  it("G5/BTS-9: 'nothing changed our side' + sig failing → cert rotation #1", () => {
    const r = samlTriage("SSO broke this morning, signature validation failing, nothing changed our side").data as TriageResult;
    expect(r.steps.length).toBe(7);
    expect(r.most_likely_cause.toLowerCase()).toMatch(/rotation/);
    expect(r.fix.toLowerCase()).toMatch(/metadata/);
  });

  it("G6/BTS-10: only-admins + truncated assertion → group-bloat → POST truncation", () => {
    const r = samlTriage("SSO fails only for our admins; the assertion looks truncated").data as TriageResult;
    expect(r.most_likely_cause.toLowerCase()).toMatch(/bloat|truncat/);
    expect(r.fix.toLowerCase()).toMatch(/filter group claims/);
  });

  it("emits the runbook in frequency order (cert is step 2, the #1 default cause)", () => {
    const r = samlTriage("login fails").data as TriageResult;
    expect(r.steps[0].n).toBe(1);
    expect(r.steps[1].check.toLowerCase()).toMatch(/cert/);
  });

  it("empty symptom throws BadgeError", () => {
    expect(() => samlTriage("")).toThrow(/empty symptom/);
  });
});

describe("advise — a DECISION with $ breakpoints (OP O5)", () => {
  it("enterprise: emits a $ figure + the re-verify caveat + SCIM stance", () => {
    const a = advise({ useCase: "enterprise", mau: 100000 }).data as Advice;
    expect(a.breakpoints.length).toBeGreaterThan(0);
    expect(a.breakpoints.some((b) => /\$/.test(b.cost))).toBe(true);
    expect(a.caveat).toMatch(/re-verify/i);
    expect(a.reliability_note.toLowerCase()).toMatch(/scim|deprovision/);
  });

  it("consumer: recommends Clerk and names the BetterAuth $ delta", () => {
    const a = advise({ useCase: "consumer" }).data as Advice;
    expect(a.recommendation).toMatch(/Clerk/);
    expect(a.breakpoints.some((b) => /2,025/.test(b.cost))).toBe(true);
  });

  it("--enterprise flag forces the boring-enterprise checklist on for any use-case", () => {
    const a = advise({ useCase: "consumer", enterprise: true }).data as Advice;
    expect(a.checklist.length).toBeGreaterThan(0);
    expect(a.checklist.join(" ").toLowerCase()).toMatch(/maintainer bus-factor/);
  });

  it("unknown use-case throws BadgeError", () => {
    expect(() => advise({ useCase: "banana" })).toThrow(/unknown use-case/);
  });
});

describe("migrate — dual-validation window + four casualties (OP O32/O33)", () => {
  it("G7/BTS-4: Clerk→BetterAuth names all four casualties + the dual-validation window", () => {
    const m = migrate({ from: "clerk", to: "betterauth" }).data as MigrationPlan;
    expect(m.casualties.length).toBe(4);
    expect(m.window.toLowerCase()).toMatch(/dual validation|1-2 weeks/);
    expect(m.plan.join(" ").toLowerCase()).toMatch(/never.*big-bang|gradually/);
    expect(m.notes.join(" ")).toMatch(/Val Town|BTS-4/);
  });

  it("G11/BTS-16: Auth0→WorkOS flags the hash-export gate + the $ math", () => {
    const m = migrate({ from: "auth0", to: "workos" }).data as MigrationPlan;
    expect(m.notes.join(" ").toLowerCase()).toMatch(/hash.?export.*gated|gated.*support/);
    expect(m.notes.join(" ")).toMatch(/125|Okta tax/);
  });

  it("same from/to throws BadgeError", () => {
    expect(() => migrate({ from: "clerk", to: "clerk" })).toThrow(/same provider/);
  });
});

describe("mcp-check — discovery dance, offline-graceful (EM JTBD-5)", () => {
  it("unreachable URL degrades to reachable:false with a clear message, no crash", async () => {
    const r = (await mcpCheck("https://badge-nonexistent-test-host.invalid/mcp")).data as McpCheckResult;
    expect(r.reachable).toBe(false);
    expect(r.gaps[0].toLowerCase()).toMatch(/offline|reach|timeout|dns/);
  });

  it("non-HTTPS (non-localhost) URL throws BadgeError", async () => {
    await expect(mcpCheck("http://example.com/mcp")).rejects.toThrow(/HTTPS/);
  });

  it("malformed URL throws BadgeError", async () => {
    await expect(mcpCheck("not a url")).rejects.toThrow(/invalid URL/);
  });

  // SECURITY (council BLOCKER #1, 2026-06-13): mcp-check is the one network-touching verb and
  // the brain's own KP-A4 says block internal/link-local/metadata ranges on a metadata fetch.
  // Before the fix it would fetch 169.254.169.254 (cloud metadata) — an SSRF primitive. These
  // targets must be REFUSED before any network touch (RFC 1918 / link-local / metadata).
  it("refuses cloud-metadata IP 169.254.169.254 before any fetch — KP-A4 SSRF", async () => {
    await expect(mcpCheck("https://169.254.169.254/")).rejects.toThrow(/SSRF|internal|link-local/i);
  });

  it("refuses RFC-1918 private ranges (10/8, 172.16/12, 192.168/16) — KP-A4 SSRF", async () => {
    await expect(mcpCheck("https://10.0.0.5/mcp")).rejects.toThrow(/SSRF|internal/i);
    await expect(mcpCheck("https://172.16.0.1/mcp")).rejects.toThrow(/SSRF|internal/i);
    await expect(mcpCheck("https://192.168.1.1/mcp")).rejects.toThrow(/SSRF|internal/i);
  });

  it("refuses the metadata hostname and IPv4-mapped-IPv6 metadata literal — KP-A4 SSRF", async () => {
    await expect(mcpCheck("https://metadata.google.internal/computeMetadata/v1/")).rejects.toThrow(/metadata|SSRF/i);
    await expect(mcpCheck("https://[::ffff:169.254.169.254]/")).rejects.toThrow(/SSRF|internal/i);
  });

  it("refuses every link-local IPv6 address, and an internal IPv4 address behind NAT64 — KP-A4 SSRF", async () => {
    await expect(mcpCheck("https://[fe94:817a::6143]/")).rejects.toThrow(/SSRF/);
    await expect(mcpCheck("https://[64:ff9b::169.254.169.254]/")).rejects.toThrow(/SSRF/);
    await expect(mcpCheck("https://[2002:a9fe:a9fe::1]/")).rejects.toThrow(/SSRF/); // 6to4
    await expect(mcpCheck("https://[::169.254.169.254]/")).rejects.toThrow(/SSRF/); // IPv4-compatible
  });

  it("refuses an internal authorization server named by the remote document (KP-A4 SSRF)", async () => {
    const srv = createServer((_req, res) => res.end('{"authorization_servers":["https://169.254.169.254"]}'));
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const { port } = srv.address() as { port: number };
    await expect(mcpCheck(`http://127.0.0.1:${port}/mcp`)).rejects.toThrow(/SSRF/);
    srv.close();
  });

  it("still ALLOWS localhost (the documented dev exception) — not SSRF-blocked", async () => {
    // Unreachable local port → offline-graceful result, NOT an SSRF rejection.
    const r = (await mcpCheck("http://localhost:59999/mcp")).data as McpCheckResult;
    expect(r.reachable).toBe(false);
    expect(r.gaps[0].toLowerCase()).toMatch(/offline|reach|timeout|dns/);
  });
});
