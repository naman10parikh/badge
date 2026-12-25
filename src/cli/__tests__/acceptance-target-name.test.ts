// The acceptance runner must give create-next-app a folder name that is a valid npm name.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "badge-runner-"));
  mkdirSync(join(root, "repo", "acceptance", "e2e"), { recursive: true });
  mkdirSync(join(root, "bin"));
  mkdirSync(join(root, "tmp"));
  // A copy, so the run log is written here and not in the real logs/ folder.
  for (const f of ["run.mjs", "e2e/protected-route.spec.ts"]) {
    copyFileSync(join(REPO, "acceptance", f), join(root, "repo", "acceptance", f));
  }
  // Like create-next-app: refuse a folder name with a capital letter, else make the folder.
  const npx =
    '#!/bin/sh\ncase "$(basename "$2")" in *[ABCDEFGHIJKLMNOPQRSTUVWXYZ]*) exit 1;; esac\nmkdir -p "$2"\n';
  writeFileSync(join(root, "bin", "npx"), npx, { mode: 0o755 });
  for (const f of ["node", "pnpm"]) writeFileSync(join(root, "bin", f), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("acceptance runner target folder", () => {
  it("uses a lower-case app folder and leaves nothing behind", () => {
    const r = spawnSync(process.execPath, [join(root, "repo", "acceptance", "run.mjs"), "--runs", "5"], {
      encoding: "utf8",
      env: {
        PATH: `${join(root, "bin")}:/usr/bin:/bin`,
        TMPDIR: join(root, "tmp"),
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "x",
        CLERK_SECRET_KEY: "x",
        CLERK_TEST_USER_EMAIL: "x",
        CLERK_TEST_USER_PASSWORD: "x",
      },
    });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(readdirSync(join(root, "tmp"))).toEqual([]);
  });
});
