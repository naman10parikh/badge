// An expired or rotated signing certificate is KP-G1, not clock skew.

import { describe, it, expect } from "vitest";
import { samlTriage, type TriageResult } from "../saml-triage.js";

const run = (symptom: string): TriageResult => samlTriage(symptom).data as TriageResult;

describe("saml-triage: the symptom names the certificate", () => {
  it.each([
    "The IdP signing certificate expired last night and SSO is down",
    "SSO is down, the cert has expired",
    "SSO is down because of an expired signing certificate",
    "the IdP rotated its signing certificate and the SHA-256 fingerprint no longer matches",
  ])("%s: certificate cause", (symptom) => {
    expect(run(symptom).cites).toContain("KP-G1");
  });

  it("an expired assertion is still clock skew", () => {
    expect(run("the assertion looks expired on slow networks").cites).toContain("KP-G4");
  });
});
