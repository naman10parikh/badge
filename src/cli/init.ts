// src/cli/init.ts — `badge init --provider clerk --target <dir>` (B3): scaffold auth into
// a target Next.js app to a working sign-in→protected-route flow (THE acceptance test).
// Clerk is the C1 bar (HS1); betterauth/workos/stytch are recognized targets but stubbed
// (smoke-only, not CI-gated). Idempotent: each file is written atomically (temp + rename)
// so a kill mid-init leaves either the old file intact or the fully-written new one —
// never a half-written/broken app (PLAN §9 chaos-a). Keys read from env, never hard-coded.

import { copyFileSync, mkdirSync, writeFileSync, renameSync, existsSync, readFileSync, rmSync, statSync, chmodSync } from "node:fs";
import { dirname, join } from "node:path";
import { BadgeError } from "./output.js";
import type { HandlerResult } from "./dispatch.js";
import { clerkTemplate, CLERK_NEXTJS_VERSION, type TemplateFile } from "./templates/clerk.js";

export type Provider = "clerk" | "betterauth" | "workos" | "stytch";

export interface InitResult {
  provider: Provider;
  target: string;
  /** the files written (target-relative). */
  written: string[];
  /** the dependency pinned into the target package.json, if any. */
  pinned: string | null;
  notes: string[];
  /** false for the stubbed providers (not the C1 acceptance bar). */
  scaffolded: boolean;
}

const KNOWN_PROVIDERS: Provider[] = ["clerk", "betterauth", "workos", "stytch"];

/** Atomically write a file: temp file in the same dir, then rename (POSIX-atomic). */
function atomicWrite(absPath: string, content: string): void {
  mkdirSync(dirname(absPath), { recursive: true });
  const tmp = `${absPath}.badge-tmp-${process.pid}`;
  try {
    // Keep the old file's mode, from the first byte: a private .env.local must stay private.
    const mode = existsSync(absPath) ? statSync(absPath).mode & 0o777 : undefined;
    writeFileSync(tmp, content, { encoding: "utf8", mode });
    if (mode !== undefined) chmodSync(tmp, mode); // the umask may have removed bits
    renameSync(tmp, absPath); // atomic: a kill before this leaves the old file; after, the new one.
  } catch (err) {
    // Clean up the temp file on failure so no .badge-tmp-* litter remains (chaos-a hygiene).
    try {
      if (existsSync(tmp)) rmSync(tmp);
    } catch {
      // best-effort cleanup; the original error is what matters.
    }
    throw new BadgeError(`failed to write ${absPath}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Pin @clerk/nextjs into the target's package.json (creates a minimal one if absent). */
function pinClerkDependency(target: string): { pinned: string; previous: string | undefined } {
  const pkgPath = join(target, "package.json");
  let pkg: { dependencies?: Record<string, string>; name?: string; [k: string]: unknown };
  if (existsSync(pkgPath)) {
    try {
      pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
    } catch {
      throw new BadgeError(`target package.json at ${pkgPath} is not valid JSON — fix it before scaffolding`);
    }
  } else {
    // No package.json yet (bare target) — create a minimal one so the pin has a home.
    pkg = { name: "badge-scaffolded-app", dependencies: {} };
  }
  pkg.dependencies = pkg.dependencies ?? {};
  // Idempotent: only set if missing or different, so re-running doesn't churn the file.
  const previous = pkg.dependencies["@clerk/nextjs"];
  if (previous !== CLERK_NEXTJS_VERSION) {
    pkg.dependencies["@clerk/nextjs"] = CLERK_NEXTJS_VERSION;
    atomicWrite(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
  }
  return { pinned: `@clerk/nextjs@${CLERK_NEXTJS_VERSION}`, previous };
}

const CLERK_KEYS = ["NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "CLERK_SECRET_KEY"];

/**
 * Matches every line of an env file that sets `name`; group 1 is the raw value. It must match all that
 * Next.js reads (dotenv): a byte order mark or other space may come first, and `NAME: value` counts too.
 */
function envLines(name: string): RegExp {
  return new RegExp(`^[^\\S\\r\\n]*(?:export[^\\S\\r\\n]+)?${name}(?:[^\\S\\r\\n]*=|:(?=\\s|$))(.*)$`, "gm");
}

/** True for a value that only shows where a key goes: init's own, or one with dots, as in .env.example. */
const isPlaceholder = (value: string): boolean => /REPLACE_ME|\.\.\.|…/.test(value);

/** The last raw value of `name` in an env file that is not blank or a placeholder, or "" when there is none. */
function envValue(text: string, name: string): string {
  const values = [...text.matchAll(envLines(name))].map((m) => m[1].trim());
  return values.filter((v) => !/^(["'`]?)\1\s*(?:#.*)?$/.test(v) && !isPlaceholder(v.replace(/\s#.*$/, ""))).at(-1) ?? "";
}

/** Resolve one Clerk key: the shell, then the target's .env.local, then a placeholder (never hard-code a real key). */
function resolveClerkKey(name: string, existing: string, placeholder: string): { value: string; source: string } {
  const shell = process.env[name]?.trim();
  if (shell && !isPlaceholder(shell)) {
    // In an env file a # cuts the value off, a quote is dropped and a line break starts another setting.
    if (/[\s#"'`\\]/.test(shell)) {
      throw new BadgeError(`${name} in your shell holds a space, a quote, a # or a backslash, which no Clerk key has. Nothing was written. Set it to the key alone, or unset it.`);
    }
    return { value: shell, source: "taken from the environment" };
  }
  const kept = envValue(existing, name);
  if (kept) return { value: kept, source: "kept from .env.local" };
  return { value: placeholder, source: "a placeholder" };
}

/** Put the scaffold's settings into an existing .env.local. Every other line stays as it was. */
function mergeEnvLocal(existing: string, scaffold: string): string {
  if (existing.trim() === "") return scaffold;
  let merged = existing;
  const missing: string[] = [];
  for (const line of scaffold.split("\n")) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line);
    if (!m) continue;
    const [, name, value] = m;
    // A route the user already set is theirs; only the two resolved keys may change a set value. The app
    // reads the last line that sets a key, so that is the line that must hold it.
    const last = [...existing.matchAll(envLines(name))].at(-1)?.[1].trim();
    if (CLERK_KEYS.includes(name) ? last === value : envValue(existing, name)) continue;
    if (envLines(name).test(merged)) merged = merged.replace(envLines(name), () => line);
    else missing.push(line);
  }
  if (missing.length === 0) return merged;
  return `${merged}${merged.endsWith("\n") ? "" : "\n"}${missing.join("\n")}\n`;
}

/** Copy a file that init is about to change to a free .badge-bak name. Returns that name, or null if there is nothing to keep. */
function backUp(target: string, path: string, content: string): string | null {
  const absPath = join(target, path);
  if (!existsSync(absPath) || readFileSync(absPath, "utf8") === content) return null;
  let backup = `${path}.badge-bak`;
  for (let n = 2; existsSync(join(target, backup)); n++) backup = `${path}.badge-bak-${n}`;
  copyFileSync(absPath, join(target, backup));
  return backup;
}

function scaffoldClerk(target: string): InitResult {
  // Next.js ignores src/app and src/pages once app/ exists at the root, so scaffolding there would
  // switch off the user's whole app. Stop before writing anything. A root app/ or pages/ means
  // Next.js already ignores the src folders, so there is nothing to switch off.
  const inSrc = ["app", "pages"].find((d) => existsSync(join(target, "src", d)));
  if (inSrc && !["app", "pages"].some((d) => existsSync(join(target, d)))) {
    throw new BadgeError(
      `${target} keeps its app in src/${inSrc}, but init writes app/ at the root, which makes Next.js ignore src/${inSrc}. Nothing was written. Run init on an app without a src folder and copy the files across.`,
    );
  }
  const envPath = join(target, ".env.local");
  const existingEnv = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  // init writes the whole file back as UTF-8, so text that is not UTF-8 would be lost.
  if (/[\0\u{fffd}]/u.test(existingEnv)) {
    throw new BadgeError(`${envPath} is not saved as UTF-8, so its values cannot be read safely. Nothing was written. Save it as UTF-8 and run init again.`);
  }
  const pk = resolveClerkKey(CLERK_KEYS[0], existingEnv, "pk_test_REPLACE_ME_provision_at_dashboard.clerk.com");
  const sk = resolveClerkKey(CLERK_KEYS[1], existingEnv, "sk_test_REPLACE_ME_provision_at_dashboard.clerk.com");
  const files: TemplateFile[] = clerkTemplate({ publishableKey: pk.value, secretKey: sk.value });

  // Pin first: a package.json that does not parse must stop init before any file is replaced.
  const { pinned, previous } = pinClerkDependency(target);

  const written: string[] = [];
  const backups: string[] = [];
  for (const f of files) {
    if (f.path === ".env.local") {
      // Merged, not backed up: a copy would be a second file that holds the secret key.
      atomicWrite(envPath, mergeEnvLocal(existingEnv, f.content));
    } else {
      const backup = backUp(target, f.path, f.content);
      if (backup) backups.push(backup);
      atomicWrite(join(target, f.path), f.content);
    }
    written.push(f.path);
  }

  const notes = [
    "middleware.ts protects /dashboard explicitly — Clerk Core 3 clerkMiddleware() protects NOTHING by default (KP-D2).",
    "auth() is async in Core 3 and is awaited in app/dashboard/page.tsx (KP-D2).",
    `@clerk/nextjs pinned to ${CLERK_NEXTJS_VERSION} — bump deliberately, gated behind the acceptance E2E (OP O10, Risk #1).`,
    ...(previous && previous !== CLERK_NEXTJS_VERSION
      ? [`WARNING: package.json had @clerk/nextjs ${previous} and now has ${CLERK_NEXTJS_VERSION}. If yours was newer, this is a downgrade: check your own Clerk code before you install.`]
      : []),
    `Clerk keys in .env.local: ${CLERK_KEYS[0]} is ${pk.source}, ${CLERK_KEYS[1]} is ${sk.source}.`,
    ...([pk, sk].some((k) => k.source === "a placeholder")
      ? ["Replace each placeholder with a Clerk test key (PLAN §8) before the sign-in E2E."]
      : []),
    ...(backups.length > 0 ? [`Files that were different were replaced. The old copies are kept: ${backups.join(", ")}.`] : []),
  ];

  return { provider: "clerk", target, written, pinned, notes, scaffolded: true };
}

/** Stub for the non-Clerk providers — recognized targets, but not the C1 acceptance bar (HS1). */
function scaffoldStub(provider: Provider, target: string): InitResult {
  return {
    provider,
    target,
    written: [],
    pinned: null,
    notes: [
      `${provider} is a recognized init target but NOT the C1 acceptance bar — Clerk-only is CI-gated (HS1, PLAN §14).`,
      `badge reasons about ${provider} from the brain (see badge advise / badge classify); a full ${provider} scaffold is a post-C1 add.`,
    ],
    scaffolded: false,
  };
}

/**
 * Scaffold auth into a target app.
 * @param opts provider (required) + target dir (defaults to cwd at the CLI layer).
 */
export function initProvider(opts: { provider: string; target: string }): HandlerResult {
  const provider = opts.provider.toLowerCase() as Provider;
  if (!KNOWN_PROVIDERS.includes(provider)) {
    // PLAN §9 chaos-b: bad provider → clear message + non-zero exit, no crash.
    throw new BadgeError(`unknown provider "${opts.provider}" — expected one of: ${KNOWN_PROVIDERS.join(" | ")}`);
  }
  const target = opts.target;
  // Ensure the target dir exists (init can scaffold into a fresh create-next-app or a bare dir).
  mkdirSync(target, { recursive: true });

  const result = provider === "clerk" ? scaffoldClerk(target) : scaffoldStub(provider, target);
  return { data: result, human: renderHuman(result) };
}

function renderHuman(r: InitResult): string[] {
  const lines = [
    `init:        ${r.provider} → ${r.target}`,
    `scaffolded:  ${r.scaffolded}`,
  ];
  if (r.written.length > 0) {
    lines.push("", "files written:");
    lines.push(...r.written.map((w) => `  + ${w}`));
  }
  if (r.pinned) lines.push("", `pinned:      ${r.pinned}`);
  lines.push("", "notes:");
  lines.push(...r.notes.map((n) => `  - ${n}`));
  return lines;
}
