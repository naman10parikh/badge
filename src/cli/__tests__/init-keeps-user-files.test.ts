// src/cli/__tests__/init-keeps-user-files.test.ts: init must not lose what the target app
// already holds, and must say truthfully where each Clerk key came from.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initProvider, type InitResult } from "../init.js";

const PK = "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY";
const SK = "CLERK_SECRET_KEY";

let target: string;

const init = (): InitResult => initProvider({ provider: "clerk", target }).data as InitResult;
const read = (path: string): string => readFileSync(join(target, path), "utf8");

beforeEach(() => {
  target = mkdtempSync(join(tmpdir(), "badge-init-keep-"));
  vi.stubEnv(PK, "");
  vi.stubEnv(SK, "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(target, { recursive: true, force: true });
});

describe("init: an app that already has files", () => {
  it("keeps other values and the keys in .env.local when the shell has none", () => {
    const mine = `# mine\nDATABASE_URL=postgres://localhost/app\n${PK}=pk_mine\n${SK}="sk_mine"`;
    writeFileSync(join(target, ".env.local"), mine);
    const notes = init().notes.join(" ");
    const env = read(".env.local");
    expect(env.startsWith(`${mine}\n`)).toBe(true);
    expect(env).toContain("NEXT_PUBLIC_CLERK_SIGN_IN_URL=/sign-in");
    expect(env).not.toContain("REPLACE_ME");
    expect(notes).toContain(`${SK} is kept from .env.local`);
    init();
    expect(read(".env.local")).toBe(env);
  });

  it("puts a shell key in place of the old one, and fills a blank one", () => {
    vi.stubEnv(PK, "pk_new");
    writeFileSync(join(target, ".env.local"), `${PK}=pk_old\n${SK}=\nOTHER=1\n`);
    init();
    const env = read(".env.local");
    expect(env).toContain(`${PK}=pk_new\n${SK}=sk_test_REPLACE_ME`);
    expect(env).toContain("\nOTHER=1\n");
    expect(env).not.toContain("pk_old");
  });

  it.each([
    ["a byte order mark before it", `\u{feff}${SK}=sk_mine\n`],
    ["a colon after its name", `${SK}: sk_mine\n`],
    ["a blank line for it further down", `${SK}=sk_mine\n${SK}=\n`],
    ["a placeholder for it further down", `${SK}=sk_mine\n${SK}=sk_test_REPLACE_ME\n`],
  ])("keeps a key that has %s: no later line hides it", (_, mine) => {
    writeFileSync(join(target, ".env.local"), mine);
    expect(init().notes.join(" ")).toContain(`${SK} is kept from .env.local`);
    // The app reads the last line that sets a name.
    expect(read(".env.local").split("\n").filter((l) => l.includes(SK)).at(-1)).toMatch(/sk_mine$/);
  });

  it("never writes a blank key, and names the source of each key", () => {
    vi.stubEnv(PK, "pk_shell");
    const notes = init().notes.join(" ");
    expect(read(".env.local")).toMatch(/^CLERK_SECRET_KEY=sk_test_REPLACE_ME/m);
    expect(notes).toContain(`${PK} is taken from the environment`);
    expect(notes).toContain(`${SK} is a placeholder`);
  });

  it("takes a value from .env.example, such as sk_test_..., for a placeholder", () => {
    vi.stubEnv(PK, "pk_test_...");
    writeFileSync(join(target, ".env.local"), `${SK}=sk_test_...\n`);
    const notes = init().notes.join(" ");
    expect(notes).toContain(`${PK} is a placeholder, ${SK} is a placeholder`);
    expect(read(".env.local")).not.toContain("_test_...");
  });

  it.each(["sk_mine#1", '"sk_mine"', "sk_mine\nADMIN=1", "sk mine"])("refuses the shell key %j, which the app would read as something else", (value) => {
    vi.stubEnv(SK, value);
    writeFileSync(join(target, ".env.local"), "OTHER=1\n");
    expect(init).toThrow(/CLERK_SECRET_KEY in your shell .* Nothing was written/);
    expect(read(".env.local")).toBe("OTHER=1\n");
    expect(existsSync(join(target, "package.json"))).toBe(false);
  });

  it.each([
    ["UTF-16", Buffer.from(`${SK}=sk_mine\n`, "utf16le")],
    ["Latin-1", Buffer.from("DB_PASSWORD=caf\xe9\n", "latin1")],
  ])("leaves a %s .env.local as it is and says so", (_, bytes) => {
    writeFileSync(join(target, ".env.local"), bytes);
    expect(init).toThrow(/not saved as UTF-8.*Nothing was written/);
    expect(readFileSync(join(target, ".env.local")).equals(bytes)).toBe(true);
  });

  it("keeps a copy of each file it replaces, and never writes over an older copy", () => {
    writeFileSync(join(target, "middleware.ts"), "// first\n");
    expect(init().notes.join(" ")).toContain("middleware.ts.badge-bak");
    expect(read("middleware.ts.badge-bak")).toBe("// first\n");
    init();
    expect(existsSync(join(target, "middleware.ts.badge-bak-2"))).toBe(false);
    writeFileSync(join(target, "middleware.ts"), "// second\n");
    init();
    expect(read("middleware.ts.badge-bak")).toBe("// first\n");
    expect(read("middleware.ts.badge-bak-2")).toBe("// second\n");
  });
});
