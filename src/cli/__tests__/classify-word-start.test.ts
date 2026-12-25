// src/cli/__tests__/classify-word-start.test.ts: a P1-P4 signal must start at a word start.
// "React interface" and "extract invoices" both contain the letters "act in".

import { describe, it, expect } from "vitest";
import { classify, type Classification } from "../classify.js";

function problem(task: string): Classification["problem"] {
  return (classify(task).data as Classification).problem;
}

describe("classify: signals start at a word start", () => {
  it("does not read 'act in' inside another word", () => {
    expect(problem("an agent in our React interface calls my MCP server")).toBe("P1");
    expect(problem("agent calls my MCP server to extract invoices")).toBe("P1");
  });

  it("still reads a real 'act in' as P3", () => {
    expect(problem("let an agent act in a customer's calendar")).toBe("P3");
  });
});
