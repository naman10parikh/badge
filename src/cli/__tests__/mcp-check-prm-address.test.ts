// src/cli/__tests__/mcp-check-prm-address.test.ts: the protected-resource document may be at the
// address the 401 header names, or at the well-known address with the MCP path after it (RFC 9728).

import { describe, it, expect } from "vitest";
import { createServer } from "node:http";
import { mcpCheck, type McpCheckResult } from "../mcp-check.js";

/** A server whose PRM is only at prmPath; every other address answers 401, with the header if one is given. */
async function withServer(
  prmPath: string,
  header: ((base: string) => string) | null,
  fn: (base: string) => Promise<void>,
): Promise<void> {
  const srv = createServer((req, res) => {
    const base = `http://${req.headers.host}`;
    if (req.url === prmPath) {
      res.end(JSON.stringify({ authorization_servers: [base] }));
    } else if (req.url === "/.well-known/oauth-authorization-server") {
      res.end('{"client_id_metadata_document_supported":true,"code_challenge_methods_supported":["S256"]}');
    } else {
      res.writeHead(401, header ? { "www-authenticate": header(base) } : {}).end();
    }
  });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const { port } = srv.address() as { port: number };
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    srv.close();
  }
}

describe("mcp-check: where the protected-resource metadata is", () => {
  it("finds it at the well-known address with the MCP path after it", async () => {
    await withServer("/.well-known/oauth-protected-resource/mcp", null, async (base) => {
      const r = (await mcpCheck(`${base}/mcp`)).data as McpCheckResult;
      expect(r.discovered.prm).toBe(true);
      expect(r.gaps).toEqual([]);
    });
  });

  it("follows the resource_metadata address in the 401 header", async () => {
    await withServer(
      "/meta/prm.json",
      (base) => `Bearer error="invalid_token", resource_metadata="${base}/meta/prm.json"`,
      async (base) => {
        const r = (await mcpCheck(`${base}/mcp`)).data as McpCheckResult;
        expect(r.discovered.prm).toBe(true);
        expect(r.gaps).toEqual([]);
      },
    );
  });

  it("refuses an internal address in the 401 header (KP-A4 SSRF)", async () => {
    await withServer(
      "/unused",
      () => 'Bearer resource_metadata="https://169.254.169.254/latest/meta-data/"',
      async (base) => {
        await expect(mcpCheck(`${base}/mcp`)).rejects.toThrow(/SSRF/);
      },
    );
  });
});
