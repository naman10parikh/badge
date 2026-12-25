// src/cli/__tests__/mcp-check-loopback.test.ts: loopback is allowed only when the user typed it.
// A public server must not be able to send mcp-check to a service on the user's machine (KP-A4).

import { describe, it, expect, vi, afterEach } from "vitest";
import { mcpCheck } from "../mcp-check.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("mcp-check: loopback named by a remote server", () => {
  it("refuses a public server's redirect to 127.0.0.1 and never fetches it (KP-A4 SSRF)", async () => {
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (input: string) => {
      seen.push(input);
      if (input.endsWith("/.well-known/oauth-protected-resource")) {
        return new Response(null, { status: 302, headers: { location: "http://127.0.0.1:9/admin" } });
      }
      return new Response("{}", { status: 401 });
    });
    await expect(mcpCheck("https://93.184.216.34/mcp")).rejects.toThrow(/SSRF/);
    expect(seen.some((u) => u.includes("127.0.0.1"))).toBe(false);
  });
});
