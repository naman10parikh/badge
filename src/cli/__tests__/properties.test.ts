// src/cli/__tests__/properties.test.ts: rules that must hold for every input, each tried on at least
// 1,000 generated ones. The generator is seeded, so a failure repeats, and it prints the input.

import { afterEach, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { audit, type AuditKind, type AuditResult } from "../audit.js";
import { initProvider } from "../init.js";
import { mcpCheck } from "../mcp-check.js";

// The disk and the name server are in memory: thousands of real files would take seconds.
const disk = vi.hoisted(() => new Map<string, string>());
const dns = vi.hoisted(() => new Map([["localhost", ["::1", "127.0.0.1"]]]));
vi.mock("node:dns/promises", () => ({ lookup: async (h: string) => (dns.get(h) ?? [h]).map((address) => ({ address })) }));
vi.mock("node:fs", () => ({
  existsSync: (p: string) => disk.has(p),
  readFileSync: (p: string) => disk.get(p),
  writeFileSync: (p: string, text: string) => void disk.set(p, text),
  renameSync: (from: string, to: string) => void (disk.set(to, disk.get(from) ?? ""), disk.delete(from)),
  statSync: () => ({ mode: 0o600, isFile: () => true }),
  ...Object.fromEntries(["mkdirSync", "chmodSync", "copyFileSync", "rmSync", "readdirSync"].map((n) => [n, () => undefined])),
}));
afterEach(() => void (vi.unstubAllGlobals(), vi.unstubAllEnvs()));

let seed = 20261227;
/** A whole number from 0 to n - 1 (mulberry32). */
function int(n: number): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
}
const pick = <T,>(list: readonly T[]): T => list[int(list.length)];
const some = <T,>(list: readonly T[], most: number): T[] => Array.from({ length: int(most + 1) }, () => pick(list));
const shuffle = <T,>(list: T[]): T[] => list.map((v) => ({ v, k: int(1e9) })).sort((a, b) => a.k - b.k).map(({ v }) => v);

it("mcp-check never asks an internal address, however it is written and whoever names it (KP-A4)", async () => {
  const FIRST = "93.184.216.34"; // the public server the user means
  const hex = (n: number): string => n.toString(16);
  const ways: ((o: number[]) => string)[] = [
    (o) => o.join("."),
    (o) => String(o.reduce((sum, n) => sum * 256 + n)),
    (o) => `0x${o.map((n) => hex(n).padStart(2, "0")).join("")}`,
    (o) => `0${o[0].toString(8)}.0x${hex(o[1])}.${o[2] * 256 + o[3]}`,
    (o) => `[::ffff:${o.join(".")}]`,
    (o) => `[0:0:0:0:0:FFFF:${hex(o[0] * 256 + o[1])}:${hex(o[2] * 256 + o[3])}]`,
    (o) => `[64:ff9b::${o.join(".")}]`, // NAT64, how an IPv6-only network reaches an IPv4 address
    (o) => `[::ffff:0:${o.join(".")}]`,
    (o) => `[::${o.join(".")}]`,
    (o) => `[2002:${hex(o[0] * 256 + o[1])}:${hex(o[2] * 256 + o[3])}::${hex(int(65536))}]`, // 6to4
  ];
  const v6 = (first: number): string => `[${hex(first)}:${hex(int(65536))}::${hex(int(65536))}]`;
  for (let i = 0; i < 1300; i++) {
    const via = pick(["typed", "dns", "header", "redirect", "document"]); // who names the address
    const [b, c, d] = [int(256), int(256), int(256)];
    const v4 = pick([[10, b, c, d], [172, 16 + (b % 16), c, d], [192, 168, c, d], [169, 254, c, d], [100, 64 + (b % 64), c, d], [0, b, c, d], [192, 0, 0, d]]);
    const loopback = ["typed", "dns"].includes(via) ? [] : [pick(ways)([127, b, c, d]), "[::1]", "localhost"]; // fair only when typed
    const isPublic = int(5) === 0; // a public address must still be asked
    const host = isPublic
      ? pick([pick(ways)([11 + int(88), b, c, d]), v6(0x2000 + int(4096))])
      : pick([pick(ways)(v4), pick(ways)(v4), v6(0xfe80 + int(64)), v6(0xfc00 + int(512)), "[::]", "[64:ff9b:1::a00:1]", ...loopback]);
    const [url, real] = [`https://${host}/x`, new URL(`https://${host}`).hostname];
    dns.set("name.example", shuffle([FIRST, real.replace(/[[\]]/g, "")]));
    const asked = new Set<string>();
    vi.stubGlobal("fetch", async (to: string) => {
      asked.add(new URL(to).hostname);
      if (via === "redirect" && !to.startsWith(url)) return new Response(null, { status: pick([301, 302, 303, 307, 308]), headers: { location: url } });
      if (via === "document") return Response.json({ authorization_servers: [url] });
      return new Response("{}", { status: 401, headers: via === "header" ? { "www-authenticate": `Bearer resource_metadata="${url}"` } : {} });
    });
    const typed = via === "typed" ? url : `https://${via === "dns" ? "name.example" : FIRST}/mcp`;
    const refused = await mcpCheck(typed).then(() => false, (e: Error) => /^refusing to fetch/.test(e.message));
    expect({ host, via, refused, asked: asked.has(via === "dns" ? "name.example" : real) }).toEqual({ host, via, refused: !isPublic, asked: isPublic });
  }
});

it("init: the app then reads the shell's key, else the file's, else a placeholder, and every other value as before", () => {
  const [KEYS, ROUTE] = [["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY"], "NEXT_PUBLIC_CLERK_SIGN_IN_URL"];
  const LINE = /^\s*(?:export\s+)?([\w.-]+)(?:\s*=\s*?|:\s+?)(\s*'(?:\\'|[^'])*'|\s*"(?:\\"|[^"])*"|\s*`(?:\\`|[^`])*`|[^#\r\n]+)?\s*(?:#.*)?$/gm;
  /** Every setting in order, as dotenv, the parser in Next.js, reads it. The last one of a name wins. */
  const settings = (text: string): string[][] =>
    [...text.replace(/\r\n?/g, "\n").matchAll(LINE)].map((m) => [m[1], (m[2] ?? "").trim().replace(/^(['"`])([\s\S]*)\1$/, "$2")]);
  const forms = ["N=V", "  N = V ", 'export N="V"', "\tN='V' # note", "N: V", "N=`V`"];
  const others = ["DB=postgres://u:p@h/db?x=1", 'PEM="-----BEGIN\nab+/=\n-----END"', "HELLO=привет 🙂", "MY_CLERK_SECRET_KEY=mine", "CLERK_SECRET_KEY_OLD=old", "# CLERK_SECRET_KEY=off", "", "EMPTY=", `LONG=${"x".repeat(3000)}`, `${ROUTE}=/login`];
  for (let i = 0; i < 1000; i++) {
    const shell = KEYS.map(() => pick([undefined, "", "  ", "x_test_...", `key_shell${int(1e6)}`]));
    const mine = KEYS.flatMap((n) => some(["", "x_REPLACE_ME", "x_test_...", `key_${int(1e9)}`, `key_${int(1e9)}`], 3).map((v) => pick(forms).replace("N", n).replace("V", v)));
    const whole = pick(["", "\u{feff}"]) + shuffle([...mine, ...some(others, 4)]).join(pick(["\n", "\r\n"])) + pick(["", "\n"]);
    const before = int(8) === 0 ? whole.slice(0, int(whole.length)) : whole; // one in eight is cut off
    const file = before.replace("\u{feff}", "<BOM>"); // for the message
    disk.clear();
    disk.set("app/.env.local", before);
    KEYS.forEach((n, k) => vi.stubEnv(n, shell[k]));
    initProvider({ provider: "clerk", target: "app" });
    const [was, after] = [settings(before), disk.get("app/.env.local") ?? ""];
    const want = Object.fromEntries(was);
    if (!want[ROUTE]) delete want[ROUTE]; // init may fill a blank route
    KEYS.forEach((n, k) => {
      const kept = was.filter(([name, v]) => name === n && v !== "" && !/REPLACE_ME|\.\.\./.test(v)).at(-1)?.[1];
      want[n] = shell[k]?.replace("x_test_...", "").trim() || kept || `${k ? "sk" : "pk"}_test_REPLACE_ME_provision_at_dashboard.clerk.com`;
    });
    expect({ file, shell, app: Object.fromEntries(settings(after)) }).toMatchObject({ file, shell, app: want });
  }
});

it("audit: a comment turns no problem off, also when the setting in it would", () => {
  const problems: { rule: string; kind?: AuditKind; on: string[]; off: string[] }[] = [
    { rule: "KP-B1", on: ["emailAndPassword: { enabled: true }", "socialProviders: { google: {} }"], off: ["accountLinking: { enabled: false }", "disableImplicitLinking: true", "TODO: linking is disabled", "it's autoLink: false"] },
    { rule: "KP-H1", kind: "scim", on: ["onScimEvent: (e) => save(e.data)"], off: ["check: verifySignature(e)", "TODO: verify the hmac", "don't forget the signature"] },
    { rule: "KP-A1", on: ["post: ['/token', (req) => issue(req.body.resource)]"], off: ["get: ['/authorize', login]", "see /authorize"] },
    { rule: "KP-E1", kind: "mcp", on: ["protocolVersion: '2025-06-18'"], off: ["move to 2025-11-25"] },
  ];
  const plain = ["home: 'https://example.com/a'", "glob: 'src/**/*.ts'", "name: \"it's // mine\"", "text: `a /* b`", "ttl: 300"];
  for (let i = 0; i < 1200; i++) {
    const { rule, kind, on, off } = pick(problems);
    const [note, yaml] = [pick(off), int(4) === 0];
    const comment = yaml ? pick([`# ${note}`, `  # ${note}`]) : pick([`// ${note}`, `  // ${note}`, `/* ${note} */`, `/**\n * ${note}\n */`]);
    const body = shuffle([...on, ...some(plain, 3)]).flatMap((line) => (int(3) === 0 ? [comment, `${line},`] : [`${line}, ${yaml || int(2) ? "" : `// ${note}`}`]));
    const text = `export const auth = {\n${[...body, comment].join(pick(["\n", "\r\n"]))}\n};\n`;
    disk.set(resolve("auth.ts"), text);
    expect({ text, rules: (audit({ path: "auth.ts", kind }).data as AuditResult).findings.map((f) => f.rule) }).toMatchObject({ rules: expect.arrayContaining([rule]) });
  }
});

it("audit: a problem is reported until it is turned off, whatever else the file says", () => {
  const linkingOff = ["accountLinking: false", "account: { accountLinking: { enabled: false } }", "accountLinking: 'disabled'", "accountLinking: { disabled: true }", "disableImplicitLinking: true", "disable_implicit_linking: true", "autoLink: false"];
  const problems: { rule: string; kind?: AuditKind; on: string[]; off: string[] }[] = [
    { rule: "KP-B1", on: ["emailAndPassword: { enabled: true }", "socialProviders: { google: {} }"], off: linkingOff },
    { rule: "KP-B1", on: ["emailAndPassword: {}, github: {}", "accountLinking: { enabled: true, allowUnlinkingAll: false, updateUserInfoOnLink: false }"], off: ["disableImplicitLinking: true"] },
    { rule: "KP-H1", kind: "scim", on: ["onScimEvent: (e) => save(e.data)"], off: ["check: verifySignature", "secret: webhookSigningSecret", "hmac: true"] },
    { rule: "KP-A1", on: ["post: ['/token', (req) => issue(req.body.resource)]"], off: ["get: ['/authorize', (req) => login(req.query.resource)]"] },
  ];
  const unrelated = ["disableSignUp: false", "disabledPaths: ['/x']", "session: { disableSessionRefresh: true }", "magicLink: { disableSignUp: true }", "linkedIn: { disableSignUp: true }", "magicLink: false", "deepLink: false", "nav: <Link disabled />", "disableImplicitLinking: false", "rateLimit: { enabled: false }", "apps: '/authorized-apps'", "onSignUp: (u) => verifyEmail(u)", "title: 'Sign in 🙂 вход'", "max: -1", "ttl: 1e21", "ratio: 0.5", "size: NaN", `note: '${"x".repeat(3000)}'`, ""];
  for (let i = 0; i < 1500; i++) {
    const [{ rule, kind, on, off }, isOff] = [pick(problems), int(2) === 0];
    const plain = `export const auth = {${shuffle([...on, ...some(unrelated, 6), ...(isOff ? [pick(off)] : [])]).join(pick([", ", ",\n  ", ",\r\n\t"]))}};`;
    const text = pick([plain, plain.toUpperCase(), plain.replace(/\b(\w+): /g, '"$1": ')]);
    disk.set(resolve("auth.ts"), text);
    const found = (audit({ path: "auth.ts", kind }).data as AuditResult).findings.some((f) => f.rule === rule);
    expect({ text, rule, found }).toEqual({ text, rule, found: !isOff });
  }
});
