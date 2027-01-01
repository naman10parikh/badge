# AGENTS.md — badge (the Auth employee)

> **For coding agents (Claude Code, the Energy hub, sibling employees) that call badge.**
> badge is a **tool-employee, not a product**: you reach it via **CLI + MCP**, plus a local cockpit for the
> chairman's eyes. The asset is `brain/` (judgment); the CLI/MCP/skills/cockpit are thin surfaces over it.
> Powered by Energy.

## What badge is

The Energy fleet's **auth** domain-expert. It owns **AuthN** (who is the principal), **AuthZ** (what may they
do), **SSO/SCIM** (enterprise federation + lifecycle), and **agent identity** (the 2026 battleground — agents as
a new principal type). It is fluent across two planes: **Plane 1** human CIAM ("the login box") and **Plane 2**
agent/MCP auth — and its reason to exist is Plane 2.

THE acceptance bar: `badge init --provider clerk` in a fresh `create-next-app` → Playwright completes a
sign-in→protected-route E2E with Clerk **test** keys, green ×3 in CI.

## Build, test and evaluate badge itself

To change badge itself, run `pnpm install`, `pnpm build`, `pnpm test`, then `pnpm run eval`. All four must pass before a change is done. CI also runs `pnpm exec playwright test cockpit`, which needs `pnpm exec playwright install chromium` once.

- Build again after every edit in `src/`. The CLI and the MCP server use `dist/` when it exists, and the evals only ever use `dist/`, so an old build hides your change.
- `pnpm run acceptance` is the full proof of `badge init`. It needs the network and Clerk test keys, and it fails without them.
- Every CLI command and eval run adds a line to `logs/runs.jsonl`, which git tracks. Expect it in `git status`. Never rewrite or delete its old lines. Stage files by name, so a commit holds only your change.
- A push to `main` reaches users at once, because `npx -y -p github:naman10parikh/badge` runs the default branch. A pushed `v*` tag publishes a GitHub release (`.github/workflows/release.yml`).

## Tool list — CLI (`badge`)

Every command emits structured output under `--json` (never parse a human TTY — OP O34). Exits 0 on success,
non-zero on error. `mcp-check` exits 0 even when it cannot reach the server or finds gaps, so check `reachable` and `gaps`.

Run it without cloning: `npx -y -p github:naman10parikh/badge badge <command>`. Inside a clone: `node bin/badge
<command>` (it runs the TypeScript source through tsx when `dist/` is not built).

| Command | What it does | Brain |
| --- | --- | --- |
| `badge init --provider <clerk\|betterauth\|workos\|stytch> [--target <dir>] [--json]` | Scaffold auth into a target app to a working sign-in→protected-route flow (THE acceptance test). Only `clerk` writes files. The other three exit 0 with `scaffolded: false`, so check that field. | EM JTBD-1 |
| `badge classify "<task>" [--json]` | Place the plane (1/2) + classify **P1/P2/P3/P4**, return the default tool + why. **badge's core verb.** | EM JTBD-4 |
| `badge advise --use-case <consumer\|b2b\|enterprise\|self-host> [--mau <n>] [--enterprise] [--json]` | A **decision** with $ breakpoints — not a feature table. `--enterprise` always adds the boring-enterprise-details checklist. | OP O5 |
| `badge audit <path> [--mcp\|--scim\|--agent\|--saml] [--json]` | Run the pitfall checklist (PKCE method, RFC-8707 audience bind, account-linking gate, redirect exactness, `alg=none`, token in a URL or log). Flags severity + the fix. | KP A–J |
| `badge saml-triage "<symptom>" [--json]` | Run the 7-step triage runbook (timestamps→cert→ACS→Issuer→Audience→sig-alg→Destination). | EM JTBD-7 |
| `badge migrate --from <provider> --to <provider> [--json]` | Emit the dual-validation-window plan + the four casualties (sessions, SSO, social links, custom claims). | EM JTBD-8 |
| `badge mcp-check <url> [--json]` | Read an MCP server's OAuth discovery documents (PRM, then ASM) and report gaps in registration, PKCE and signing algorithm against **2025-11-25**. It does not authorize, fetch a token or call tools/list. `audience_bound` is always `unverified`; use MCP Inspector for that. | OP O25 |
| `badge runs [--since <ts>] [--json]` | Aggregate `logs/runs.jsonl` (the observability view). | — |
| `badge --help \| --version` | Standard. | — |

## Tool list — MCP (`badge` stdio server)

Start it with `npx -y -p github:naman10parikh/badge badge-mcp` (the `badge-mcp` bin, stdio, no keys needed). The
root `.mcp.json` wires exactly that command; `.mcp.dev.json` runs the local build (`node dist/mcp/server.js`).
`tools/list` returns:

- `badge_classify({ task }) → { plane, problem: "P1|P2|P3|P4" | null, default_tool, alternatives, rationale, cites }`
- `badge_advise({ useCase, mau?, enterprise? }) → { recommendation, breakpoints, checklist, reliability_note }`
- `badge_audit({ path, kind?: "mcp|scim|agent|saml" }) → { clean, findings:[{ severity, rule, cve?, detected, fix }], parseWarnings? }`. `path` must be inside the folder the server was started in. `parseWarnings` lists JSON files that did not parse, and files and folders that could not be read; the audit is then incomplete.
- `badge_saml_triage({ symptom }) → { steps, most_likely_cause, fix }`
- `badge_migrate({ from, to }) → { plan, casualties, window }`
- `badge_mcp_check({ url }) → { reachable, discovered, registration, pkce_method, audience_bound, gaps, next }`
- (resources) `badge://brain/{file}` — the 6 brain files exposed as readable MCP resources.

## The P1–P4 router (quick reference — badge's single most important model)

Before reaching for a vendor name: **place the plane**, then if it's an agent, **classify the P**.

- **P1** Agent → **MY** MCP server (needs a scoped token to call my server) → default **Stytch Connected Apps**
  (alts: BetterAuth OAuth-2.1-Provider, raw MCP OAuth). DCR is **opt-in** in Stytch (KP-E3).
- **P2** Agent identity **bootstrap** + human ownership (the agent has no identity; register + a human vouches) →
  default **WorkOS `auth.md`**.
- **P3** Agent → **THIRD-PARTY** SaaS on a user's behalf (act in the user's Google/Slack without holding creds) →
  default **Auth0 Token Vault + CIBA**.
- **P4** Capability-scoped autonomous agents, **self-host** → default **BetterAuth `agent-auth`** (UNSTABLE, v2 in
  flight — GD-G).

The master rule for every "can the agent do X": effective authority = the strict **INTERSECTION** of agent and
user permissions, never the union (OP O16). Route every tool call through a policy gate; enforce a read/draft/commit
gradient (OP O17/O18). The current MCP spec is **2026-07-28**; badge's checks still target **2025-11-25**. **CIMD > DCR** (the internal corpus's 2025-06-18 / DCR>CIMD
is two revisions behind — KP-E1/E2).

## Boundary — what badge does NOT own (refuse + redirect)

- ❌ **Payments / billing identity** (Stripe customer, entitlement, subscription state) → **penny**. badge issues
  the *identity*; penny moves the *money*.
- ❌ **Frontend / UI of the login box** (component styling, layout, design system) → **pixel**. badge wires the
  auth; pixel makes it pretty.
- ❌ **Database schema for the users table** beyond the auth-owned columns → **acorn**. badge's stance is "keep
  your own users table" (OP O2); acorn designs it.
- ❌ **Deploy / CI of the app** → **rocket**. ❌ **Backend API business logic** → **turbo**.
- ❌ **Earning loops / agent P&L** → **helios**. badge issues the identity; helios spends the money.
- ❌ **Generic secrets vault** (Doppler/Vault rotation) → C2 / future **hush**. badge reads secrets from the environment, not `.env`.
- ❌ **Non-TS/JS framework-native auth depth** (Laravel/Rails/Django ship auth in the box — OP O6). badge *says so*
  but has no implementation depth there.

## What NOT to do (calling badge wrong)

- **Don't ask badge for Stripe / billing.** That's penny. No command refuses it: `classify` answers a billing question with login providers.
- **Don't infer auth-library safety from stars / funding / popularity** (OP O9). Better Auth — 300K+ weekly
  downloads, YC, $5M — shipped an unauth API-key CVE *and* a coordinated 2026-05-31 OAuth/SSO/MCP/SCIM advisory
  batch. `badge audit` only matches text against the checklist and runs nothing, so test the running build yourself.
- **Don't compute an agent's authority as the union** of agent+user perms. badge enforces the intersection.
- **Don't expect a hosted endpoint.** For C1 badge's MCP server is **stdio-local** and the CLI is a local bin
  (`node bin/badge …`); discovery against external MCP servers is plain HTTP `fetch` (no browser needed).
- **Don't read exit code 0 from `badge audit` as safe.** It exits 0 even with findings, so check `clean`. A folder audit skips `node_modules`, links, names that start with `.git`, and the folders of build tools (`.next`, `.turbo`, `.venv` and the others in `BUILT`, `src/cli/audit.ts`), and it does not say so. Audit those by name.
- **Don't treat a missing-document gap from `mcp-check` as final.** For the protected-resource document it uses the address in the `WWW-Authenticate` header, or the two standard addresses when the header names none. For the authorization-server document it tries one fixed address and does not read OpenID Connect discovery, so a document published elsewhere is still reported as not reachable.
- **Don't run `badge init --provider clerk` over uncommitted work.** It replaces `middleware.ts`, `app/layout.tsx`, `app/page.tsx` and the sign-in and dashboard pages without asking, and keeps each different old file next to the new one as `<file>.badge-bak`. It adds its settings to `.env.local` and keeps your other values. It also edits `package.json` to pin `@clerk/nextjs`. Without `--target` it writes to the current folder.
- **Don't ask badge to roll its own OAuth/OIDC/SAML provider** (OP O8). It scaffolds/audits a real AS; it never
  hand-rolls federation.

## Where the harness is

The harness for working on this repository is in `.claude/`. badge's own skills, the ones it ships, are in `skills/`.

- **Rules:** `.claude/rules/core.md` loads in every chat. The other rules load only for matching files.
- **Skills and sub-agents:** `.claude/skills/` and `.claude/agents/`. The plugin ships only the two `badge-*` agents.
- **Hooks:** `.claude/settings.json` wires the scripts in `.claude/hooks/`. `auth-lint.js` refuses any edit whose new text holds a banned auth pattern, such as plain PKCE, `alg=none` or a token in a URL. It also refuses tests, fixtures, docs and the detector lines in `src/cli/audit.ts`. Keep each edit small so it leaves those lines out. If the change needs one, report it as blocked.
- Smaller models: set `claudeMdExcludes` to `[]` in `.claude/settings.json` to load `.claude/rules/steps/`. Keep the file valid JSON, because the hooks are wired in it.

## Where to read more

- **Brain (the judgment):** `brain/EXPERTISE-MAP.md` (the JTBD decision spine) · `brain/BATTLE-TESTED-SCENARIOS.md`
  (16 named incidents) · `brain/KNOWN-PITFALLS.md` (version-pinned CVEs + DETECT/AVOID) · `brain/OPINIONS.md` (35
  taste stances) · `brain/GAPS-AND-DISPUTES.md` · `brain/TOOL-MATRIX.md` (default vs alts).
- **Operating rules:** `CLAUDE.md` (the decision spine + non-negotiables).
- **Skills:** `skills/auth-provider-selection` · `skills/agent-auth-classifier` · `skills/mcp-oauth-audit` ·
  `skills/saml-sso-triage` (+ `skills/auth-migration-planner`).
- **Machine map:** `llms.txt` (repo root). **A2A card:** `.well-known/agent.json`.
