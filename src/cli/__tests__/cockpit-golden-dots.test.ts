// src/cli/__tests__/cockpit-golden-dots.test.ts: the cockpit must draw each golden task from the
// `golden` list that eval/run.mjs writes, not guess all 14 from one count.

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

const APP = readFileSync(new URL("../../../cockpit/public/app.js", import.meta.url), "utf8");

describe("cockpit eval view", () => {
  it("shows a failed golden task as failed even when the CI subset is green", async () => {
    const state = {
      mode: "ci",
      pass: true,
      gate: { golden_required: 1, golden_pass: 1, golden_fail: 0 },
      f1: {},
      golden: [
        { id: "G1", pass: true },
        { id: "G8", pass: false },
      ],
    };
    const body = { innerHTML: "" };
    const ctx = createContext({
      document: { addEventListener() {}, querySelector: () => body, querySelectorAll: () => [] },
      fetch: async () => ({ json: async () => ({ ok: true, present: true, state }) }),
    });
    runInContext(APP, ctx);
    await runInContext("loadEvals()", ctx);
    expect(body.innerHTML).toContain('<span class="gdot pass"></span>G1</div>');
    expect(body.innerHTML).toContain('<span class="gdot fail"></span>G8</div>');
  });
});
