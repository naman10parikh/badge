// src/dispatch/__tests__/route-oauth-metadata.test.ts — OAuth metadata is not a SAML outage.

import { describe, it, expect } from "vitest";
import { route } from "../route.js";

describe("dispatch route — OAuth metadata vs SAML metadata", () => {
  it("an MCP server check that names protected resource metadata goes to mcp-check", () => {
    const r = route("check my MCP server's protected resource metadata");
    expect(r.jtbd).toBe(5);
    expect(r.handler).toBe("mcp-check");
  });

  it("an agent task that names authorization server metadata goes to classify", () => {
    const r = route("agent calls my MCP server and reads the authorization server metadata");
    expect(r.jtbd).toBe(4);
    expect(r.handler).toBe("classify");
  });

  it.each(["check my MCP server's OAuth metadata", "check my MCP server's metadata"])("'%s' goes to mcp-check", (task) => {
    expect(route(task).handler).toBe("mcp-check");
  });

  it("SAML metadata still goes to saml-triage", () => {
    expect(route("the metadata refresh failed and nobody can sign in").handler).toBe("saml-triage");
  });
});
