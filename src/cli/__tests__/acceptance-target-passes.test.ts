// With --target, every pass must get a folder that create-next-app accepts: it refuses one whose name has a capital
// letter, and one that an earlier pass has filled.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "badge-target-"));
  mkdirSync(join(root, "repo", "acceptance", "e2e"), { recursive: true });
  mkdirSync(join(root, "bin"));
  // A copy, so the run log is written here and not in the real logs/ folder.
  for (const f of ["run.mjs", "e2e/protected-route.spec.ts"]) {
    copyFileSync(join(REPO, "acceptance", f), join(root, "repo", "acceptance", f));
  }
  // Like create-next-app: refuse a name with a capital letter and a folder that holds files, else make the folder.
  const npx =
    '#!/bin/sh\ncase "$(basename "$2")" in *[ABCDEFGHIJKLMNOPQRSTUVWXYZ]*) exit 1;; esac\n' +
    '[ -z "$(ls -A "$2" 2>/dev/null)" ] || exit 1\nmkdir -p "$2"\n';
  writeFileSync(join(root, "bin", "npx"), npx, { mode: 0o755 });
  for (const f of ["node", "pnpm"]) writeFileSync(join(root, "bin", f), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("acceptance runner with --target", () => {
  it.each(["kept", "Kept"])("gives each of three passes its own folder inside %s, and keeps them", (name) => {
    const args = [join(root, "repo", "acceptance", "run.mjs"), "--runs", "3", "--target", join(root, name)];
    const r = spawnSync(process.execPath, args, {
      encoding: "utf8",
      env: {
        PATH: `${join(root, "bin")}:/usr/bin:/bin`,
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: "x",
        CLERK_SECRET_KEY: "x",
        CLERK_TEST_USER_EMAIL: "x",
        CLERK_TEST_USER_PASSWORD: "x",
      },
    });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(readdirSync(join(root, name))).toHaveLength(3);
  });
});
