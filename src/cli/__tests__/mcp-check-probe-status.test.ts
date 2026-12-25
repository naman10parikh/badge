// src/cli/__tests__/mcp-check-probe-status.test.ts: an unauthenticated call must get a 401. Any other
// status is a gap, even when the answer carries a WWW-Authenticate header.

import { describe, it, expect } from "vitest";
import { createServer } from "node:http";
import { mcpCheck, type McpCheckResult } from "../mcp-check.js";

describe("mcp-check: the status of the unauthenticated probe", () => {
  it.each([200, 403])("reports a gap for a %i that carries WWW-Authenticate", async (status) => {
    const srv = createServer((req, res) => {
      if (req.url?.startsWith("/.well-known/oauth-protected-resource")) {
        res.end(JSON.stringify({ authorization_servers: [`http://${req.headers.host}`] }));
      } else if (req.url === "/.well-known/oauth-authorization-server") {
        res.end('{"client_id_metadata_document_supported":true,"code_challenge_methods_supported":["S256"]}');
      } else {
        res.writeHead(status, { "www-authenticate": "Bearer" }).end();
      }
    });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const { port } = srv.address() as { port: number };
    try {
      const r = (await mcpCheck(`http://127.0.0.1:${port}/mcp`)).data as McpCheckResult;
      expect(r.gaps.join(" ")).toContain(`probe returned ${status} with a WWW-Authenticate`);
      expect(r.next).not.toMatch(/discovery clean/);
    } finally {
      srv.close();
    }
  });
});
