// src/cli/__tests__/init-src-dir.test.ts: a root app/ folder makes Next.js ignore src/app, so
// init must not add one to an app that lives in src/ and call it a success.

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initProvider, type InitResult } from "../init.js";

let target: string;

beforeEach(() => {
  target = mkdtempSync(join(tmpdir(), "badge-init-src-"));
});
afterEach(() => {
  rmSync(target, { recursive: true, force: true });
});

describe("init: an app that lives in src/", () => {
  it("refuses and writes nothing at the root", () => {
    mkdirSync(join(target, "src", "app"), { recursive: true });
    expect(() => initProvider({ provider: "clerk", target })).toThrow(/src\/app/);
    expect(existsSync(join(target, "app"))).toBe(false);
    expect(existsSync(join(target, "middleware.ts"))).toBe(false);
    expect(existsSync(join(target, "package.json"))).toBe(false);
  });

  it("still scaffolds when a root pages/ folder means Next.js already ignores src/pages", () => {
    mkdirSync(join(target, "pages"));
    mkdirSync(join(target, "src", "pages"), { recursive: true });
    const r = initProvider({ provider: "clerk", target }).data as InitResult;
    expect(r.scaffolded).toBe(true);
  });
});
