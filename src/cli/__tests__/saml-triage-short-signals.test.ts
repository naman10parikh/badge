// "clock", "ttl" and "acs" are signals as words, never inside "o'clock", "little" or "Macs".

import { describe, it, expect } from "vitest";
import { samlTriage, type TriageResult } from "../saml-triage.js";

const cites = (symptom: string): string[] => (samlTriage(symptom).data as TriageResult).cites;

describe("saml-triage: short signals", () => {
  it.each([
    "signature validation started failing at 9 o'clock, nothing changed on our side",
    "signature validation fails after a little while, nothing changed on our side",
    "signature validation failing on Macs and PCs, nothing changed on our side",
  ])("%s: certificate rotation", (symptom) => {
    expect(cites(symptom)).toContain("KP-G1");
  });

  it("the real words still match", () => {
    expect(cites("server clock is off")).toContain("KP-G4");
    expect(cites("AuthnRequest TTL too short")).toContain("KP-G4");
    expect(cites("wrong acs_url")).toContain("KP-G5");
  });
});
