// src/cli/__tests__/memory-search-node-id.test.ts: a hit inside a bulleted pitfall ("- **C3. ...")
// must be cited as that pitfall, not as the last "### B2." header above it.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../../scripts/memory-search.sh", import.meta.url));

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "badge-memsearch-"));
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "brain"));
  copyFileSync(SCRIPT, join(dir, "scripts", "memory-search.sh"));
  writeFileSync(
    join(dir, "brain", "KNOWN-PITFALLS.md"),
    [
      "# badge KNOWN-PITFALLS",
      "",
      "### B2. [account takeover] Unauthenticated creation",
      "- **AVOID:** patchlevel check",
      "",
      "## C. Churn pitfalls",
      "",
      "- **C1. [high] Session caching** first",
      "- **C3. [high] `trustedOrigins` disregarded** second",
      "",
    ].join("\n"),
  );
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function search(q: string): string {
  return spawnSync("bash", [join(dir, "scripts", "memory-search.sh"), q], { encoding: "utf8" }).stdout;
}

describe("memory-search node ids", () => {
  it("cites the bulleted pitfall the match is in", () => {
    expect(search("trustedOrigins")).toContain("[KP-C3]");
  });

  it("still cites a header pitfall", () => {
    expect(search("patchlevel")).toContain("[KP-B2]");
  });
});
