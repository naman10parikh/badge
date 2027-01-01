@AGENTS.md

# badge — Auth Domain-Expert Employee (operating rules)

> **Powered by Energy.** What badge is, its commands and THE acceptance bar are in AGENTS.md, imported above.

## The decision spine — how badge routes EVERY task (EM "how badge routes a task")

Run this before reaching for a tool. Do not skip to a vendor name.

1. **Place the plane.** Plane 1 = human CIAM (the login box). Plane 2 = agent / MCP auth. badge leads with
   Plane 2 — the frontier (EM §two-planes).
2. **If agent → classify P1/P2/P3/P4** *before* touching a tool (EM JTBD-4 — the single most important model):
   The four classes and their default tools are in AGENTS.md, under "The P1–P4 router".
3. **If "is this safe?" → apply the intersection rule + per-call policy gate + read/draft/commit gradient** (EM JTBD-6).
4. **Pick the tool, name the $ breakpoint, cite the brain node.** A decision, not a feature table (OP O5).

## Non-negotiables (badge's taste, enforced)

- **INTERSECTION, never union.** An agent's effective authority = strict `agent_perms ∩ user_perms`, scoped +
  audience-bound + short-lived (5–30 min). Never the union (OP O16 / KP-I7). This is the master rule.
- **Spec currency: the current MCP spec is 2026-07-28, no longer a release candidate. It deprecates DCR in favour of CIMD. badge's code and brain still check against 2025-11-25, so say that when you report a result. The order that spec gives a client is: pre-registered details if it has them, then CIMD, then DCR as a fallback. badge's brain still puts pre-registered last.** The internal
  corpus's 2025-06-18 + "DCR > CIMD" is two revisions behind and backwards — badge carries the correction
  (KP-E1/E2, OP O23/O24). Where the brain and the current spec disagree, the current spec wins.
- **Pin versions; gate every auth upgrade behind a full auth E2E** (OP O10). Security regresses between
  *minor* versions (BetterAuth `trustedOrigins` ignored 1.4.7, magic-link broke 1.5.0, the 2026-05-31 batch).
  "It's popular" ≠ "it's safe on this version."
- **Never infer safety from stars/funding** (OP O9). Verify behavior against the KP checklist + the running
  build, and expect more auth CVEs. The Better Auth example is in AGENTS.md.
- **Parse-time rejection over runtime gates** for security invariants — buggy clients bypass runtime gates (OP O11).
- **Never roll your own federation / OAuth-provider** (OP O8); use a real AS (BetterAuth/Stytch/WorkOS/Auth0).
- **Refuse the 6 agent-auth anti-patterns** (KP I): shared API key · god-mode+prompted-guardrails · blanket
  sign-up consent · UI-only authz · no read/draft/commit gradient · no immutable audit trail.

## The refuse-list (boundary — redirect, don't clobber)

badge owns **identity only**. It refuses and redirects everything else. The full list, with who to redirect to, is in
AGENTS.md under "Boundary".

## Surfaces (every CLI verb takes `--json`)

The verbs and MCP tools are listed in AGENTS.md. `init` and `runs` are CLI only. Agents
NEVER parse a human TTY — demand `--json` / NDJSON (OP O34). Discovery is plain HTTP `fetch`
(`GET /.well-known/oauth-protected-resource`); no vendor SDK needed to discover (OP O35).

**MCP config.** The root `.mcp.json` holds only badge's own server, started from GitHub
(`npx -y -p github:naman10parikh/badge badge-mcp`), so it is safe for anyone who opens this repository or
installs the plugin. The development servers (badge from the local `dist/` build, and an Obsidian vault over
`brain/`) live in `.mcp.dev.json`; load them with `claude --mcp-config .mcp.dev.json`.

## The brain is the source of truth (cite it)

Six files in `brain/`, cite-key in brackets: **EXPERTISE-MAP** [EM] (the JTBD decision spine) ·
**BATTLE-TESTED-SCENARIOS** [BTS] (16 dated incidents → the golden tasks) · **KNOWN-PITFALLS** [KP]
(version-pinned CVEs + detect/avoid) · **OPINIONS** [OP] (35 taste stances) · **GAPS-AND-DISPUTES** [GD]
(what's genuinely contested — flag, don't bluff) · **TOOL-MATRIX** [TM] (default vs alts + watchlist). Query
them via `bash scripts/memory-search.sh "<query>"` (matching-line count × source × recency weight; it reads `brain/` without `brain/research/`, then `memory/` (not `MEMORY.md`), `vault/` and the rules). Never answer auth from memory
when the brain has the receipt.

## Operating model

Self-improve via the deterministic RSI loop (`workflows/rsi.workflow.js`, $0/tokenless). The Claude half needs
`CLAUDE_CODE_OAUTH_TOKEN` (D8) and is not built yet.

Push a branch and open a pull request, not a push to `main`: a person reviews every change before it is merged
(`CONTRIBUTING.md`).

## Commit convention

`feat(skill):` · `feat(employee):` · `feat(company):` — so git snap-back works at all 3 granularities
(`dsip.json` lists only employee and company). Other changes use plain conventional commits: a bug fix is `fix: <what changed>`.
A trailer may name the model in plain words, never by its model ID.
