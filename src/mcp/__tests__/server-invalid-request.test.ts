// src/mcp/__tests__/server-invalid-request.test.ts — a non-object JSON line must not stop badge-mcp.

import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_TS = join(dirname(fileURLToPath(import.meta.url)), "..", "server.ts");

describe("badge-mcp invalid requests", () => {
  it.each(["null", '[{"jsonrpc":"2.0","id":1,"method":"tools/list"}]'])(
    "answers %s with -32600 and keeps serving",
    (line) => {
      const next = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" });
      const res = spawnSync(process.execPath, ["--import", "tsx/esm", SERVER_TS], {
        input: `${line}\n${next}\n`,
        encoding: "utf8",
      });
      expect(res.status).toBe(0);
      const replies = res.stdout
        .split("\n")
        .filter((l) => l.trim())
        .map((l) => JSON.parse(l) as { id: number | null; error?: { code: number }; result?: unknown });
      expect(replies).toHaveLength(2);
      expect(replies[0].error?.code).toBe(-32600);
      expect(replies[1].id).toBe(2);
      expect(replies[1].result).toBeTruthy();
    },
  );
});
