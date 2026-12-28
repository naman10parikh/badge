// src/mcp/__tests__/server-invalid-request.test.ts — no single JSON line may stop badge-mcp, and a
// message without an id gets no answer.

import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER_TS = join(dirname(fileURLToPath(import.meta.url)), "..", "server.ts");

interface Reply {
  id: number | null;
  error?: { code: number };
  result?: unknown;
}

/** Send the lines and then a tools/list with id 2 to a fresh server, and return every reply. */
function send(...lines: string[]): Reply[] {
  const next = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const res = spawnSync(process.execPath, ["--import", "tsx/esm", SERVER_TS], {
    input: `${[...lines, next].join("\n")}\n`,
    encoding: "utf8",
  });
  expect(res.status).toBe(0);
  return res.stdout
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Reply);
}

describe("badge-mcp invalid requests", () => {
  it.each(["null", "5", '"text"', '[{"jsonrpc":"2.0","id":1,"method":"tools/list"}]'])(
    "answers %s with -32600 and keeps serving",
    (line) => {
      const replies = send(line);
      expect(replies).toHaveLength(2);
      expect(replies[0]).toMatchObject({ id: null, error: { code: -32600 } });
      expect(replies[1].id).toBe(2);
      expect(replies[1].result).toBeTruthy();
    },
  );

  it("answers a method, tool name or uri that is not text with -32600 and keeps serving", () => {
    const replies = send(
      '{"jsonrpc":"2.0","id":11,"method":{"toString":null}}',
      '{"jsonrpc":"2.0","id":12,"method":"tools/call","params":{"name":{"toString":null}}}',
      '{"jsonrpc":"2.0","id":13,"method":"resources/read","params":{"uri":{"toString":null}}}',
    );
    for (const id of [11, 12, 13]) expect(replies.find((r) => r.id === id)?.error?.code).toBe(-32600);
    expect(replies.find((r) => r.id === 2)?.result).toBeTruthy();
  });

  it("answers a request whose text holds a line separator, as it is", () => {
    const name = ["one", "two", "three"].join(String.fromCharCode(0x2028, 0x2029));
    const replies = send(JSON.stringify({ jsonrpc: "2.0", id: 14, method: "tools/call", params: { name } }));
    expect(replies.map((r) => r.id).sort()).toEqual([14, 2]);
  });

  it("gives a message without an id no answer, whatever its method", () => {
    const replies = send(
      '{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":1}}',
      '{"jsonrpc":"2.0","method":"tools/list"}',
      '{"jsonrpc":"2.0","method":"tools/call","params":{"name":"badge_nope"}}',
    );
    expect(replies.map((r) => r.id)).toEqual([2]);
  });
});
