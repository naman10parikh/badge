// src/cli/__tests__/mcp-check-issuer-path.test.ts: for an issuer with a path, the well-known part goes
// between the host and the path (RFC 8414 section 3.1).

import { describe, it, expect } from "vitest";
import { createServer } from "node:http";
import { mcpCheck, type McpCheckResult } from "../mcp-check.js";

describe("mcp-check: an issuer with a path", () => {
  it("reads the metadata at /.well-known/oauth-authorization-server/<path>", async () => {
    const srv = createServer((req, res) => {
      if (req.url?.startsWith("/.well-known/oauth-protected-resource")) {
        res.end(JSON.stringify({ authorization_servers: [`http://${req.headers.host}/tenant1`] }));
      } else if (req.url === "/.well-known/oauth-authorization-server/tenant1") {
        res.end('{"client_id_metadata_document_supported":true,"code_challenge_methods_supported":["S256"]}');
      } else {
        res.writeHead(401).end();
      }
    });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const { port } = srv.address() as { port: number };
    try {
      const r = (await mcpCheck(`http://127.0.0.1:${port}/mcp`)).data as McpCheckResult;
      expect(r.discovered.asm).toBe(true);
      expect(r.registration).toBe("cimd");
      expect(r.gaps).toEqual([]);
    } finally {
      srv.close();
    }
  });
});
