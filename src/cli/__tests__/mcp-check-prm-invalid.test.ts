// src/cli/__tests__/mcp-check-prm-invalid.test.ts: a 200 that is not a PRM document is a gap,
// not a clean discovery.

import { describe, it, expect } from "vitest";
import { createServer } from "node:http";
import { mcpCheck, type McpCheckResult } from "../mcp-check.js";

describe("mcp-check: protected-resource metadata that is not JSON", () => {
  it("reports a gap when the PRM address returns a web page", async () => {
    const srv = createServer((req, res) => {
      if (req.url === "/.well-known/oauth-protected-resource") {
        res.end("<!doctype html><title>app</title>");
      } else if (req.url === "/.well-known/oauth-authorization-server") {
        res.end('{"client_id_metadata_document_supported":true,"code_challenge_methods_supported":["S256"]}');
      } else {
        res.writeHead(401).end();
      }
    });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const { port } = srv.address() as { port: number };
    try {
      const r = (await mcpCheck(`http://127.0.0.1:${port}/mcp`)).data as McpCheckResult;
      expect(r.discovered.prm).toBe(false);
      expect(r.gaps.join(" ")).toMatch(/protected-resource metadata/);
      expect(r.next).not.toMatch(/discovery clean/);
    } finally {
      srv.close();
    }
  });
});
