// src/cli/__tests__/saml-triage-redirect.test.ts: "signature failing, nothing changed on our
// side" means cert rotation, even when the symptom also mentions a redirect (KP-G1).

import { describe, it, expect } from "vitest";
import { samlTriage, type TriageResult } from "../saml-triage.js";

function cites(symptom: string): string[] {
  return (samlTriage(symptom).data as TriageResult).cites;
}

describe("saml-triage: a stray 'redirect'", () => {
  it("does not override the cert-rotation tell", () => {
    expect(cites("signature validation failing after the IdP redirect, nothing changed on our side")).toContain("KP-G1");
  });

  it("still routes a plain redirect problem, and a more specific signal still wins", () => {
    expect(cites("login loops on the redirect")).toContain("KP-G5");
    expect(cites("signature validation failing with sha-1 after the redirect, nothing changed on our side")).toContain("KP-G3");
  });
});
