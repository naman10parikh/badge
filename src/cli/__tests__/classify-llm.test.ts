// src/cli/__tests__/classify-llm.test.ts: "llm" inside another word is not an agent signal.

import { describe, expect, it } from "vitest";
import { classify, type Classification } from "../classify.js";

function plane(task: string): number {
  return (classify(task).data as Classification).plane;
}

describe("classify: the llm signal", () => {
  it.each(["MFA enrollment for our B2B customers", "login for an installment plan site"])(
    "keeps a human login task on plane 1: %s",
    (task) => {
      expect(plane(task)).toBe(1);
    },
  );

  it.each(["an LLM needs a login", "let LLMs call our API", "auth for a litellm proxy"])(
    "still sees a real one: %s",
    (task) => {
      expect(plane(task)).toBe(2);
    },
  );
});
