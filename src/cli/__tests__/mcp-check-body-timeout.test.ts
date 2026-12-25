// src/cli/__tests__/mcp-check-body-timeout.test.ts: the 5 second limit must cover the response
// body too, or a server that stalls after its headers hangs the check.

import { describe, it, expect } from "vitest";
import { createServer } from "node:http";
import { mcpCheck, type McpCheckResult } from "../mcp-check.js";

describe("mcp-check: a body that never ends", () => {
  it("gives up on the body and still returns a report", async () => {
    const srv = createServer((req, res) => {
      if (req.url === "/.well-known/oauth-protected-resource") {
        res.writeHead(200, { "content-type": "application/json" });
        res.write("{"); // and never end()
      } else if (req.url === "/.well-known/oauth-authorization-server") {
        res.writeHead(404).end();
      } else {
        res.writeHead(401).end();
      }
    });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const { port } = srv.address() as { port: number };
    try {
      const r = (await mcpCheck(`http://127.0.0.1:${port}/mcp`)).data as McpCheckResult;
      expect(r.reachable).toBe(true);
      expect(r.gaps.length).toBeGreaterThan(0);
    } finally {
      srv.closeAllConnections();
      srv.close();
    }
  }, 15_000);
});
