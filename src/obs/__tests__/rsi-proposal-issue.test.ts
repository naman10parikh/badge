// The scheduled loop flags each watchlist change once, so updating the open proposal issue
// must keep the flags a person has not reviewed yet. Runs the real step with a fake `gh`.

import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

const FAKE_GH = `#!/usr/bin/env bash
case "$1 $2" in
  "issue list") echo 7 ;;
  "issue view") cat "$GH_BODY" ;;
  "issue edit") cp "$5" "$GH_BODY" ;;
esac
`;

/** Run the issue step over an open issue with this body; return the body it leaves. */
function updateIssue(openBody: string): string {
  const yml = readFileSync(join(REPO_ROOT, ".github", "workflows", "rsi.yml"), "utf8");
  const marker = "run: |\n";
  const script = yml.slice(yml.lastIndexOf(marker) + marker.length);
  expect(script).toContain("gh issue edit");

  const dir = mkdtempSync(join(tmpdir(), "badge-rsi-"));
  try {
    const body = join(dir, "issue-body.md");
    writeFileSync(body, openBody);
    writeFileSync(join(dir, "rsi-proposal.diff"), "flag for source B\n");
    writeFileSync(join(dir, "gh"), FAKE_GH, { mode: 0o755 });
    const res = spawnSync("bash", ["-e", "-c", script], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ""}`, RUNNER_TEMP: dir, GH_BODY: body },
    });
    expect(res.status, res.stderr).toBe(0);
    return readFileSync(body, "utf8");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe("rsi.yml: the proposal issue", () => {
  it("keeps an earlier flag when a later run updates the open issue", () => {
    const after = updateIssue("flag for source A\n");
    expect(after).toContain("flag for source B");
    expect(after).toContain("flag for source A");
  });

  it("stays under GitHub's body limit and keeps the newest flag", () => {
    const after = updateIssue("flag for source A\n" + "x".repeat(65_000));
    expect(after.length).toBeLessThanOrEqual(65_536);
    expect(after).toContain("flag for source B");
    expect(after).toContain("flag for source A");
  });
});
