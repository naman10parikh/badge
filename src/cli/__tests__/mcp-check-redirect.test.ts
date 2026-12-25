// src/cli/__tests__/mcp-check-redirect.test.ts: mcp-check must run its SSRF gate on every
// redirect a remote server sends, not only on the address the user typed (KP-A4).

import { describe, it, expect } from "vitest";
import { createServer, type RequestListener } from "node:http";
import { mcpCheck, type McpCheckResult } from "../mcp-check.js";

async function withServer(handler: RequestListener, fn: (base: string) => Promise<void>): Promise<void> {
  const srv = createServer(handler);
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const { port } = srv.address() as { port: number };
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    srv.close();
  }
}

describe("mcp-check: redirects", () => {
  it("refuses a redirect to an internal address (KP-A4 SSRF)", async () => {
    await withServer(
      (req, res) => {
        if (req.url === "/.well-known/oauth-protected-resource") {
          res.writeHead(302, { location: "https://169.254.169.254/latest/meta-data/" }).end();
        } else {
          res.writeHead(401).end();
        }
      },
      async (base) => {
        await expect(mcpCheck(`${base}/mcp`)).rejects.toThrow(/SSRF/);
      },
    );
  });

  it("still follows an allowed redirect", async () => {
    await withServer(
      (req, res) => {
        if (req.url === "/.well-known/oauth-protected-resource") {
          res.writeHead(302, { location: "/prm.json" }).end();
        } else if (req.url === "/prm.json") {
          res.end("{}");
        } else {
          res.writeHead(401).end();
        }
      },
      async (base) => {
        const r = (await mcpCheck(`${base}/mcp`)).data as McpCheckResult;
        expect(r.discovered.prm).toBe(true);
      },
    );
  });
});
