// src/cli/__tests__/init-bad-package-json.test.ts: init must check package.json before it
// replaces any file in the target app.

import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initProvider } from "../init.js";

describe("init: package.json that does not parse", () => {
  it("fails before it touches any file", () => {
    const target = mkdtempSync(join(tmpdir(), "badge-init-badpkg-"));
    try {
      writeFileSync(join(target, "package.json"), "<<<<<<< HEAD\n{}\n");
      writeFileSync(join(target, "middleware.ts"), "// my own middleware\n");
      expect(() => initProvider({ provider: "clerk", target })).toThrow(/not valid JSON/);
      expect(readFileSync(join(target, "middleware.ts"), "utf8")).toBe("// my own middleware\n");
      expect(existsSync(join(target, ".env.local"))).toBe(false);
    } finally {
      rmSync(target, { recursive: true, force: true });
    }
  });
});
