// src/dispatch/__tests__/route-llm-word.test.ts — "enrollment" is not an LLM.

import { describe, it, expect } from "vitest";
import { route } from "../route.js";

describe("dispatch route — the llm signal", () => {
  it("a provider question about enrollment stays with advise", () => {
    const r = route("which auth provider should we use for our course enrollment portal");
    expect(r.jtbd).toBe(2);
    expect(r.handler).toBe("advise");
    expect(r.problem).toBeNull();
  });

  it("a name that ends in LLM still counts as an agent task", () => {
    expect(route("which auth should we use in front of our LiteLLM gateway").handler).toBe("classify");
  });

  it("a real LLM task still goes to classify", () => {
    const r = route("which auth should we use so an LLM can call my server");
    expect(r.jtbd).toBe(4);
    expect(r.handler).toBe("classify");
  });
});
