// src/cli/__tests__/init-clerk-version-note.test.ts: init pins the Clerk version its templates
// need, and must say so when that replaces another version, which may be a downgrade.

import { describe, it, expect } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initProvider, type InitResult } from "../init.js";

describe("init: the app already has another @clerk/nextjs", () => {
  it("warns with the version it replaced, and only when it replaced one", () => {
    const target = mkdtempSync(join(tmpdir(), "badge-init-version-"));
    try {
      writeFileSync(join(target, "package.json"), JSON.stringify({ dependencies: { "@clerk/nextjs": "^7.0.0" } }));
      const first = initProvider({ provider: "clerk", target }).data as InitResult;
      expect(first.notes.join(" ")).toMatch(/had @clerk\/nextjs \^7\.0\.0 .*downgrade/);
      const second = initProvider({ provider: "clerk", target }).data as InitResult;
      expect(second.notes.join(" ")).not.toMatch(/downgrade/);
    } finally {
      rmSync(target, { recursive: true, force: true });
    }
  });
});
