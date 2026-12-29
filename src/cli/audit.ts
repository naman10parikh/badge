// src/cli/audit.ts — `badge audit <path>` (B4a): run the pitfall checklist statically
// against auth/OAuth/MCP config or code. No live keys (Q7) — detects from the config text
// (PKCE method string, redirect-URI shape, alg list, account-linking flags, token
// in a URL or log). Flags { severity, rule, cve?, fix }. Grounded in KP A-J (the 2026-05-31 batch).
// Works offline (PLAN §9 chaos no-network). The seam the auth-lint hook (B6) shares.

import { readFileSync, statSync, readdirSync } from "node:fs";
import { join, resolve, relative, isAbsolute, sep } from "node:path";
import { BadgeError } from "./output.js";
import type { HandlerResult } from "./dispatch.js";

export type Severity = "critical" | "high" | "medium" | "low";
export type AuditKind = "mcp" | "scim" | "agent" | "saml";

export interface Finding {
  severity: Severity;
  /** the KP node id this finding maps to (citable). */
  rule: string;
  /** the CVE/GHSA id when one applies. */
  cve?: string;
  /** a one-line description of what was detected. */
  detected: string;
  /** the prescribed fix (from the brain's AVOID). */
  fix: string;
}

export interface AuditResult {
  path: string;
  kind: AuditKind | "general";
  findings: Finding[];
  /** true when zero findings — the clean path. */
  clean: boolean;
  /**
   * `.json` config files that could NOT be parsed. badge audits config text with regex
   * detectors (not a JSON parser — many targets are .ts code, Q7), so an unparseable
   * config yields zero findings; without this an auditor would falsely report "clean".
   * When non-empty, the audit is INCOMPLETE: the listed files were not actually inspected.
   */
  parseWarnings?: string[];
}

// A detector tests the (lowercased) config text for a pitfall signature and, on a hit,
// returns the Finding. Each maps to a KNOWN-PITFALLS node. Detectors are pure string/regex
// checks so audit stays offline + key-free (Q7). Order: most-severe class first.
interface Detector {
  test: (text: string, raw: string) => boolean;
  /** Read only the files that name this: a payment route that verifies its webhooks says nothing about SCIM. */
  near?: RegExp;
  finding: Finding;
}

// KP-B1: a setting about linking accounts, such as autoLink, accountLinking or link_accounts. Only such a
// setting can close the finding: magicLink, linkedIn, allowUnlinkingAll and disableSignUp say nothing about it.
const LINKING = "(?:(?:auto|account|implicit|identity)[\\s_-]?link|(?<!un|deep[_-]?)link(?:ing|[\\s_-]?(?:accounts?|on[\\s_-]?email)))[a-z_]*";
const LINKING_OFF = [
  // accountLinking: false · "autoLink": "disabled" · accountLinking: { enabled: false }
  new RegExp(`(?<!disabl[a-z_-]*)${LINKING}["']?\\s*[:=]\\s*(?:\\{[^{}]*\\benabled["']?\\s*[:=]\\s*)?["']?(?:false|disabled)`),
  // disableAutoLinking: true · autoLinkDisabled: true · "linking is disabled", but not disableAutoLinking: false
  new RegExp(`(?:disabl[a-z\\s_-]*${LINKING}|${LINKING}(?:[\\s-][a-z\\s-]*|["']?\\s*[:=][\\s"'{]*)?disabled)\\b(?!["']?\\s*[:=]\\s*["']?false)`),
];

const DETECTORS: Detector[] = [
  // KP-A2 — `plain` PKCE accepted / advertised (RFC 9700 §2.1.1 forbids plain).
  {
    test: (t) =>
      /code_challenge_method\s*[:=]\s*["']?plain/.test(t) ||
      /pkce[^\n]*plain/.test(t) ||
      /code_?challenge_?methods_?supported["']?\s*[:=]\s*\[[^\]]*\bplain\b/.test(t) ||
      /code_?challenge_?methods_?supported["']?\s*:\s*(?:-\s*["']?\w+["']?\s+)*-\s*["']?plain\b/.test(t) || // a YAML list
      /"plain"/.test(t) && /code_challenge/.test(t),
    finding: {
      severity: "high",
      rule: "KP-A2",
      cve: "GHSA-9h47-pqcx-hjr4",
      detected: "PKCE `plain` method accepted/advertised — a missing code_challenge_method silently downgrades to plain (RFC 9700 §2.1.1 forbids it).",
      fix: "Use a parse-time-rejecting provider (@better-auth/oauth-provider rejects `plain` at parse time, excludes `none`). Require S256; prefer parse-time rejection over a runtime gate (OP O11) — buggy clients bypass runtime gates.",
    },
  },
  // KP-A2 — `alg=none` advertised in the discovery doc → unsigned tokens.
  {
    test: (t) =>
      /alg["']?\s*[:=]\s*["']?none/.test(t) ||
      /id_token_signing_alg[^\n]*none/.test(t) ||
      /algorithms["']?\s*[:=]\s*\[[^\]]*["']none["']/.test(t) || // what a JWT library is told to accept
      /signing_alg_values_supported[^\]]*none/.test(t),
    finding: {
      severity: "high",
      rule: "KP-A2",
      cve: "GHSA-9h47-pqcx-hjr4",
      detected: "`alg=none` advertised in id_token_signing_alg_values_supported — an RP negotiating alg without pinning may accept unsigned tokens.",
      fix: "Exclude `none` from the discovery doc; pin to a real signing alg (RS256/ES256). Use @better-auth/oauth-provider (excludes none) and never trust the discovery doc to match runtime behavior.",
    },
  },
  // KP-F2 / A5 — wildcard or non-exact, non-HTTPS redirect_uri.
  {
    test: (t) =>
      /redirect_uri[^\n]*\*/.test(t) ||
      /redirect_uris?\s*[:=][^\n]*["']\*/.test(t) ||
      // A pretty-printed array puts each URI on its own line: look through to the closing bracket.
      /redirect_uris["']?\s*[:=]\s*\[[^\]]*["'](https?:\/\/)?[^"'\s]*\*/.test(t) ||
      /redirect_uris["']?\s*[:=]\s*\[[^\]]*["']http:\/\/(?!localhost|127\.0\.0\.1)/.test(t) ||
      /(redirect_uri|callback)[^\n]*http:\/\/(?!localhost|127\.0\.0\.1)/.test(t),
    finding: {
      severity: "medium",
      rule: "KP-F2",
      cve: "GHSA-86j7-9j95-vpqj",
      detected: "Wildcard or non-HTTPS redirect_uri — substring/wildcard matching enables open-redirect / stored XSS via `javascript:` URIs.",
      fix: "Exact-match, HTTPS-only redirect URIs everywhere (the MCP rule + the cross-vendor #2 footgun, KP-F2). Localhost is the only HTTP exception.",
    },
  },
  // KP-J2 / O14 — token in URL / query string / logged.
  {
    test: (t) =>
      /access_token=/.test(t) ||
      /token\s*[:=][^\n]*req\.query/.test(t) ||
      /(console\.log|logger)[^\n]*(access_token|refresh_token|assertion)/.test(t),
    finding: {
      severity: "high",
      rule: "KP-J2",
      detected: "Token in URL/query string or logged — XSS-readable / leaked in logs (the agent analog of JWT-in-localStorage).",
      fix: "Authorization header only (agent) / HTTP-only cookie (web). Never log tokens or assertions; never put a token in a URL (OP O14/O31, J2).",
    },
  },
  // KP-A1 — RFC 8707: resource only at /token, not /authorize (audience-binding hole).
  {
    test: (t) =>
      (/resource/.test(t) && /\/token/.test(t) && !/\/authorize\b/.test(t)) || // "/authorized-apps" is not /authorize.
      /better-auth\/oauth-provider[^\n]*1\.[0-6]\./.test(t) ||
      /oauth-provider["']?\s*[:=]?\s*["']?\^?1\.6\./.test(t),
    finding: {
      severity: "high",
      rule: "KP-A1",
      cve: "GHSA-p2fr-6hmx-4528",
      detected: "RFC 8707 audience-binding gap — `resource` honored only at /token (not /authorize), or @better-auth/oauth-provider on the unpatched 1.4.8–<1.7.0 line.",
      fix: "Require `resource=` on BOTH /authorize AND /token; bind audience to the canonical URI on the auth code AND refresh row; upgrade to 1.7.0 (the stable 1.6.x line was NOT patched). Test the bind — never assume it.",
    },
  },
  // KP-B1 — nOAuth-class implicit account-linking on email match alone. Only fires when
  // auto-linking appears ENABLED: an explicit `false` / "disabled" / "require...verification"
  // means the footgun is already closed (the clean-fixture case), so don't flag it.
  {
    test: (t) => {
      // Closed if linking is explicitly false (`autolink...": false`) or described as disabled.
      const linkingDisabled = LINKING_OFF.some((re) => re.test(t));
      // An explicit `true` wins: another link setting, or another file in the folder, does not close it.
      // `disableAutoLinking: true` is not such a `true`.
      const linkingEnabled =
        /(?<!disabl[a-z_-]*)auto.?link(?![a-z_-]*disabl)[a-z_]*["']?\s*[:=]\s*(true|"true")/.test(t);
      if (linkingDisabled && !linkingEnabled) return false;
      return (
        /auto.?link/.test(t) ||
        (/email.?match/.test(t) && /link/.test(t)) ||
        (/emailandpassword/.test(t) && /(oauth|social|google|github)/.test(t))
      );
    },
    finding: {
      severity: "high",
      rule: "KP-B1",
      cve: "GHSA-g38m-r43w-p2q7",
      detected: "Possible nOAuth-class pre-account-hijacking — OAuth identity auto-linked to a local row on email match. `requireEmailVerification` does NOT mitigate (link-time flip promotes the attacker's row).",
      fix: "NEVER auto-link an OAuth identity to a local account on email match alone. Require local-side verification OR disable implicit linking entirely (KP-B1; nOAuth 2023 / Sign-in-with-Apple 2020).",
    },
  },
];

// Kind-specific extra detectors (only run when --mcp/--scim/--agent/--saml is passed).
const KIND_DETECTORS: Record<AuditKind, Detector[]> = {
  mcp: [
    {
      // KP-E1 — targeting the stale 2025-06-18 spec instead of 2025-11-25.
      test: (t) => /2025-06-18/.test(t) && !/2025-11-25/.test(t),
      finding: {
        severity: "medium",
        rule: "KP-E1",
        detected: "Targets the stale MCP spec revision 2025-06-18. The current spec is 2026-07-28; badge's own checks still target 2025-11-25.",
        fix: "Implement to the current 2026-07-28 spec, which deprecates DCR in favour of CIMD. It builds on 2025-11-25 (CIMD recommended over DCR per SEP-991, OIDC discovery, incremental-scope step-up). badge does not check what is new in 2026-07-28, so check that against the spec itself (OP O23/O24).",
      },
    },
    {
      // KP-E2 — DCR preferred over CIMD (the order is now backwards).
      test: (t) => /dcr/.test(t) && !/cimd/.test(t),
      finding: {
        severity: "low",
        rule: "KP-E2",
        detected: "Registration defaults to DCR with no CIMD — SEP-991 made CIMD the recommended mechanism (the 'DCR > CIMD' order is backwards).",
        fix: "Prefer CIMD > DCR > pre-registered: client_id = an HTTPS URL to a hosted JSON metadata doc; no DB write, no unbounded DCR table (OP O24).",
      },
    },
  ],
  scim: [
    {
      // KP-H1 — unsigned SCIM events processed.
      near: /scim/i,
      test: (t) => /scim/.test(t) && // "assign", "design" and "sign-in" are not a signature check.
        !/signature|verify(?![\s_-]?(?:e-?mail|password|phone|otp))|hmac|(?<!as|de|re)sign(?:ed|ing)(?![\s_-]?in)|\bsign\b(?![\s_-]?(?:in|up|out|on)\b)/.test(t),
      finding: {
        severity: "high",
        rule: "KP-H1",
        detected: "SCIM events processed without visible signature verification — an attacker can provision/deprovision arbitrary users.",
        fix: "Validate webhook signatures before processing; reject any event that fails verification; process events in order (WorkOS ordered Events API is the reference — KP-H1/H2, OP O28).",
      },
    },
  ],
  agent: [
    {
      // KP-I7 — union instead of intersection (the master agent-auth rule).
      test: (t) => /union/.test(t) && /(perm|scope|authority)/.test(t),
      finding: {
        severity: "critical",
        rule: "KP-I7",
        detected: "Agent authority computed as a UNION of agent+user permissions — the master agent-auth anti-pattern.",
        fix: "Enforce the strict INTERSECTION: agent_perms ∩ user_perms, scoped + audience-bound + short-lived (5-30 min); policy gate before EVERY tool call (OP O16/O17).",
      },
    },
    {
      // KP-I2 — god mode + prompted guardrail.
      test: (t) =>
        (/admin|root|god.?mode/.test(t) && /(prompt|system.?prompt|instruction)/.test(t) && /(guard|don't|do not|never)/.test(t)),
      finding: {
        severity: "critical",
        rule: "KP-I2",
        detected: "'God mode with prompted guardrails' — root creds + a system-prompt 'don't delete' guard. A fundamental security failure (LLMs are easily manipulated via indirect injection).",
        fix: "Enforce limits cryptographically (scoped/audience-bound tokens), not in the prompt. Read/draft/commit gradient; irreversible actions → out-of-band human approval (CIBA) (OP O17/O18, KP-I2/I5).",
      },
    },
  ],
  saml: [
    {
      // KP-G7 — raw assertion logging.
      test: (t) => /(log|console)[^\n]*(assertion|saml.?response)/.test(t),
      finding: {
        severity: "medium",
        rule: "KP-G7",
        detected: "Raw SAML assertion logging — now a compliance liability, not a debug aid (2025's 'just log the full response' is a 2026 audit finding).",
        fix: "Structured logging + redaction only; never log raw assertions or tokens (OP O31).",
      },
    },
    {
      // KP-G1 — hard-coded signing cert fingerprint.
      test: (t) => /(fingerprint|cert|x509)[^\n]*[:=]/.test(t) && /(["'][A-Fa-f0-9:]{20,})/.test(t),
      finding: {
        severity: "high",
        rule: "KP-G1",
        detected: "Hard-coded signing-cert fingerprint — silent cert rotation (esp. weekends) is the #1 cause of production SSO outages; a stale cached fingerprint rejects ALL responses.",
        fix: "Auto-refresh IdP metadata on a schedule; alarm on cert expiry T-14d; never hard-code fingerprints (OP O29).",
      },
    },
  ],
};

/** Other people's code, and built text that nobody wrote by hand. A dot alone is no sign of it: Next.js serves src/app/.well-known. */
const BUILT = new Set(
  "node_modules .next .nuxt .svelte-kit .output .vercel .netlify .turbo .cache .parcel-cache .angular .astro .docusaurus .expo .wrangler .serverless .terraform .gradle .nx .yarn .pnpm-store .venv .tox .mypy_cache .pytest_cache .ruff_cache".split(" "),
);

/** A `.json` file is a parse-warning if it does not parse as JSON (auditor saw text it could not inspect). */
function jsonParseWarning(name: string, content: string): string | null {
  if (!name.toLowerCase().endsWith(".json")) return null;
  try {
    JSON.parse(content);
    return null;
  } catch {
    return name;
  }
}

/**
 * Read the target path's text (file → its content; dir → all readable files, each with its path)
 * AND collect any `.json` files that failed to parse (so a malformed config is never silently
 * reported "clean" — the auditor must surface what it could not inspect).
 */
function readTarget(path: string): { files: TextFile[]; parseWarnings: string[] } {
  // Path confinement (KP-A4-adjacent / OP O9): audit a config/code path INSIDE the project
  // you are working in — never an arbitrary host file. Without this, `badge audit /etc/passwd`
  // (or `../../..` over the cockpit) reads outside the repo and emits a false `clean:true`
  // ("inferring safety without inspecting" — OP O9). Resolve against cwd and reject escapes.
  const root = resolve(process.cwd());
  const target = resolve(root, path);
  const rel = relative(root, target);
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new BadgeError(
      `refusing to audit "${path}" — path is outside the project root (${root}). audit inspects config/code in the current project only (OP O9 / KP-A4).`,
    );
  }
  let st;
  try {
    st = statSync(target);
  } catch {
    throw new BadgeError(`cannot read "${path}" — no such file or directory`);
  }
  const parseWarnings: string[] = [];
  if (st.isFile()) {
    const content = readFileSync(target, "utf8");
    const w = jsonParseWarning(path, content);
    if (w) parseWarnings.push(w);
    return { files: [{ path, text: content }], parseWarnings };
  }
  // Directory: readable files, at any depth: app/api/auth/[...all]/route.ts is four folders down.
  const files: TextFile[] = [];
  const walk = (dir: string): void => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      parseWarnings.push(relative(target, dir) || path); // not inspected, so the audit cannot be called clean
      return;
    }
    for (const entry of entries) {
      if (BUILT.has(entry.name) || entry.name.startsWith(".git")) continue;
      const p = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(p);
      } else if (entry.isFile()) {
        try {
          const content = readFileSync(p, "utf8");
          files.push({ path: relative(target, p), text: `# ${entry.name}\n${content}` });
          const w = jsonParseWarning(entry.name, content);
          if (w) parseWarnings.push(w);
        } catch {
          parseWarnings.push(relative(target, p)); // unreadable (permission): not fatal, but not clean either
        }
      }
    }
  };
  walk(target);
  return { files, parseWarnings };
}

interface TextFile {
  path: string;
  text: string;
}

/** These describe a setting and never are one: "TODO: set accountLinking: false" in a README turns nothing off. */
const PROSE = /\.(?:mdx?|markdown|txt|rst|adoc)$|(?:^|[/\\])(?:licen[cs]e|notice|changelog|package\.json|[^/\\]*[.-]lock(?:\.\w+|b)?)$/i;
const HASH_COMMENTS = /(?:^|[/\\])(?:\.env[^/\\]*|dockerfile|makefile)$|\.(?:ya?ml|toml|ini|cfg|conf|properties|env|sh|bash|zsh|py|rb|tf)$/i;

/** The text without its comments. Strings stay as they are, and so does the // of an address. */
function withoutComments({ path, text }: TextFile): string {
  if (HASH_COMMENTS.test(path)) return text.replace(/("(?:\\.|[^"\\\n])*"|'[^'\n]*')|(?<!\S)#.*/g, "$1");
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(
      /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(?<!:)\/\/.*|\/\*[\s\S]*?\*\/|(?<!\S)#\s.*/g,
      "$1",
    );
}

/** The code of each app, without comments and prose. A folder with its own package.json is an app: a safe one next door turns nothing off here. */
function codeOfEachApp(files: TextFile[]): TextFile[][] {
  const roots = files.filter((f) => /(?:^|[/\\])package\.json$/.test(f.path)).map((f) => f.path.slice(0, -"package.json".length));
  const apps = new Map<string, TextFile[]>();
  for (const file of files) {
    if (PROSE.test(file.path)) continue;
    const root = roots.filter((r) => file.path.startsWith(r)).sort((a, b) => b.length - a.length)[0] ?? "";
    apps.set(root, [...(apps.get(root) ?? []), { path: file.path, text: withoutComments(file) }]);
  }
  return [...apps.values()];
}

/**
 * Audit a config/code path against the pitfall checklist.
 * @param opts path (required) + optional kind (mcp|scim|agent|saml) to enable extra detectors.
 */
export function audit(opts: { path: string; kind?: AuditKind }): HandlerResult {
  if (!opts.path.trim()) throw new BadgeError("empty path: pass the file or folder to audit");
  const { files, parseWarnings } = readTarget(opts.path);
  // TypeScript code spells the OAuth names in camelCase; the detectors match the snake_case names.
  // A setting counts only when a literal follows it, and assigning a token is not a token in a URL.
  const joined = (parts: TextFile[]): string =>
    parts.map((f) => f.text).join("\n\n")
      .toLowerCase()
      .replace(/codechallengemethod(?=["']?\s*[:=]\s*["'])/g, "code_challenge_method")
      .replace(/redirecturi(?=s?["']?\s*[:=]\s*["'[])/g, "redirect_uri")
      .replace(/(access|refresh)token(?!\s*=)/g, "$1_token");

  const detectors = [...DETECTORS, ...(opts.kind ? KIND_DETECTORS[opts.kind] : [])];
  const findings: Finding[] = [];
  // What is commented out, or only written about, turns nothing off. So each problem is also looked for in the code alone.
  const sets = [files, ...codeOfEachApp(files)];
  const texts = sets.map(joined);
  for (const d of detectors) {
    const near = d.near;
    const found = sets.some((parts, i) => {
      const text = near ? joined(parts.filter((f) => near.test(f.text))) : texts[i]!;
      return d.test(text, text);
    });
    if (found) findings.push(d.finding);
  }

  const result: AuditResult = {
    path: opts.path,
    kind: opts.kind ?? "general",
    findings,
    // `clean` means "audited and no pitfalls" — only true when there were NO unparseable
    // configs. An unparseable .json was not actually inspected, so it cannot be called clean.
    clean: findings.length === 0 && parseWarnings.length === 0,
    ...(parseWarnings.length > 0 ? { parseWarnings } : {}),
  };
  // The CLI verb itself exits 0 (the audit RAN successfully); the findings are in the data.
  // The auth-lint hook (B6) is what exits non-zero on a violation to gate staged code.
  return { data: result, human: renderHuman(result) };
}

function renderHuman(r: AuditResult): string[] {
  const warn = r.parseWarnings ?? [];
  if (r.clean) {
    return [`audit: ${r.path} (${r.kind})`, "", "✓ no pitfalls detected against the KP checklist."];
  }
  const lines: string[] = [];
  if (r.findings.length > 0) {
    lines.push(`audit: ${r.path} (${r.kind}) — ${r.findings.length} finding(s)`, "");
    for (const f of r.findings) {
      lines.push(`[${f.severity.toUpperCase()}] ${f.rule}${f.cve ? ` (${f.cve})` : ""}`);
      lines.push(`  detected: ${f.detected}`);
      lines.push(`  fix:      ${f.fix}`, "");
    }
  } else {
    lines.push(`audit: ${r.path} (${r.kind}) — no pitfalls detected`, "");
  }
  if (warn.length > 0) {
    lines.push(
      `⚠ INCOMPLETE audit — could not read or parse ${warn.length} file(s): ${warn.join(", ")}.`,
      "  badge audits config TEXT, not parsed JSON; a file it cannot read or parse was NOT inspected.",
      "  Fix the JSON and re-run, or audit the source file — do NOT treat this as clean.",
      "",
    );
  }
  return lines;
}
