// The cockpit must show the cause and fix that saml-triage picked for the symptom.
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";
import { samlTriage } from "../saml-triage.js";

const page = createContext({ document: { addEventListener() {} } });
runInContext(readFileSync(new URL("../../../cockpit/public/app.js", import.meta.url), "utf8"), page);

it("shows the most likely cause and its fix", () => {
  const html = page.renderAnswer("saml-triage", samlTriage("SSO fails only for admins").data);
  expect(html).toContain("Group-membership assertion bloat");
  expect(html).toContain("Filter group claims at the IdP");
});
