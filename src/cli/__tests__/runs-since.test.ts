// src/cli/__tests__/runs-since.test.ts: --since is a moment in time, not a string prefix.
// The log is a fixed three-line stand-in, because other tests add lines to the real one.

import { describe, it, expect, vi } from "vitest";
import { runsView, type RunsSummary } from "../runs.js";

vi.mock("node:fs", () => {
  const log = ["2026-06-13T07:36:14.000Z", "2026-06-13T07:36:15.571Z", "2026-06-13T08:00:00.000Z"]
    .map((ts) => JSON.stringify({ ts, cmd: "classify", jtbd: 4, model: null, duration_ms: 1, outcome: "ok" }))
    .join("\n");
  const readFileSync = (): string => log;
  return { readFileSync, default: { readFileSync } };
});

const total = (since: string): number => (runsView({ since }).data as RunsSummary).total;

describe("runs --since", () => {
  it("counts the same runs for one moment, whatever zone it is written in", () => {
    expect(total("2026-06-13T07:36:15Z")).toBe(2);
    expect(total("2026-06-13T13:06:15+05:30")).toBe(2);
    expect(total("2026-06-13T07:36:15")).toBe(2);
    expect(total("2026-06-13")).toBe(3);
  });

  it("refuses a value that is not an ISO timestamp", () => {
    for (const since of ["yesterday", "5", "2026-06-13 07:36:15", "2026-13-45"]) {
      expect(() => runsView({ since })).toThrow(/not an ISO timestamp/);
    }
  });
});
