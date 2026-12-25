// The cockpit must show that an audit was incomplete, as the CLI does.
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const page = createContext({ document: { addEventListener() {} } });
runInContext(readFileSync(new URL("../../../cockpit/public/app.js", import.meta.url), "utf8"), page);

it("names the config files an audit could not parse", () => {
  const html = page.renderAnswer("audit", {
    path: "config",
    kind: "general",
    findings: [],
    clean: false,
    parseWarnings: ["oauth.json"],
  });
  expect(html).toContain("Incomplete audit");
  expect(html).toContain("oauth.json");
});

it("adds no warning to a clean audit", () => {
  const html = page.renderAnswer("audit", { path: "config", kind: "general", findings: [], clean: true });
  expect(html).not.toContain("Incomplete audit");
});
