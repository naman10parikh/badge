// src/cli/__tests__/init-file-mode.test.ts: init replaces files by rename, which must not make
// a private .env.local readable by other users.

import { describe, it, expect } from "vitest";
import { chmodSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initProvider } from "../init.js";

describe("init: file modes", () => {
  it.skipIf(process.platform === "win32")("keeps 0600 on an existing .env.local", () => {
    const target = mkdtempSync(join(tmpdir(), "badge-init-mode-"));
    try {
      const env = join(target, ".env.local");
      writeFileSync(env, "OTHER=1\n");
      chmodSync(env, 0o600);
      initProvider({ provider: "clerk", target });
      expect(statSync(env).mode & 0o777).toBe(0o600);
    } finally {
      rmSync(target, { recursive: true, force: true });
    }
  });
});
