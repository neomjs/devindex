# DevIndex Contributing Guide

Thank you for your interest in contributing to **DevIndex** (`neomjs/devindex`).

This repository owns the DevIndex web application (`apps/devindex/`) and Data Factory (`services/`, `buildScripts/`).
Issues with the Neo.mjs UI engine itself belong in [`neomjs/neo`](https://github.com/neomjs/neo/issues), and opt-in or
opt-out profile requests belong in [`neomjs/devindex-opt-in`](https://github.com/neomjs/devindex-opt-in) and
[`neomjs/devindex-opt-out`](https://github.com/neomjs/devindex-opt-out) (see [Opt-In](./learn/OptIn.md) and
[Opt-Out](./learn/OptOut.md)).

## Local Setup & Verification

You need **Node.js 24 or newer**.

```bash
git clone https://github.com/neomjs/devindex.git   # or your fork
cd devindex
npm install
npm run server-start
```

Then open `apps/devindex/index.html`. `npm install` fetches the published index into
`apps/devindex/resources/data/users.jsonl` (gitignored; refresh any time with `npm run devindex:pull-data`) and
materializes the shared `neo-agent-skills` workflows into `.agents/skills/` and `.claude/skills/`.

Before opening a pull request, run the local checks matching `.github/workflows/ci.yml`:

```bash
npm run check-data-tracking
npm run lint-public-docs
npx --no-install neo-agent-skills-materialize --check
npm run test-unit
```

For grid, store, or scroll changes, also run the local E2E suite (requires local Google Chrome and the fetched
`users.jsonl`):

```bash
npm run test-e2e
```

Never commit pipeline data under `apps/devindex/resources/data/` — `npm run check-data-tracking` enforces this in CI.
See [Frontend Architecture](./learn/frontend/Architecture.md) and [The Data Factory](./learn/data-factory/Intro.md) for
subsystem details.

## Claiming Issues & Contributing Code

This repository follows the canonical Neo.mjs **24-hour contributor claim policy** enforced by the shared Engine
claim-responder workflow ([canonical policy in `neomjs/neo` `CONTRIBUTING.md`](https://github.com/neomjs/neo/blob/dev/CONTRIBUTING.md),
governed by [`neomjs/neo-agent-brain` ADR 0043](https://github.com/neomjs/neo-agent-brain/blob/dev/learn/agentos/decisions/0043-capacity-aware-runway-reviewer-routing-and-fair-claims.md)).

1. **Finding an issue:** Start with an open curated issue labelled
   [`good first issue`](https://github.com/neomjs/devindex/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)
   or [`help wanted`](https://github.com/neomjs/devindex/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22).
   Curated issues are already approved and ready to claim immediately.
2. **Every pull request needs an issue:** For a bug or feature without an existing ticket, open an issue in
   [`neomjs/devindex/issues`](https://github.com/neomjs/devindex/issues) first. If you want to fix a bug you reported,
   say so and wait for a maintainer to validate the report, confirm scope, and assign it before starting work.
3. **Claim before you start (24-hour contributor claim contract):**
   - **First valid eligible claim comment governs:** Comment `/claim` on a curated issue (`good first issue` or
     `help wanted`). Priority belongs to the **first valid eligible claim comment** within the issue's **current reopen
     epoch** (comments before the latest `reopened` event are ignored). If a non-claim comment is later edited into a
     claim, the **edit timestamp** when it first became a valid claim governs — never its earlier creation time. Exact
     timestamp ties break deterministically by immutable GitHub event ID.
   - **Event over assignment latency:** Assignment records adjudicated custody without extending or resetting the clock,
     so delayed bot or maintainer assignment never strips claimant priority.
   - **Uncurated issues:** On issues without `good first issue` or `help wanted`, a maintainer decides scope and
     assignment first. Commenting `/claim` (or `/assign` / `/take`) on an open, unassigned uncurated issue receives one
     automatic note explaining this and pointing to immediately claimable curated issues, with zero assignment.
   - **Standing & open-claim cap:** You can hold **one** open curated claim in this repository, or **two** once you have
     five merged pull requests across the public `neomjs` repositories. A denied or ineligible claim starts no
     reservation (and freeing a slot never retroactively activates an earlier denied attempt); comment `/claim` again
     once the issue or a slot is free. A maintainer can unassign and release claims from an account that sprays them.
   - **24-hour delivery window & protected delivery:** Effective **`2026-12-26T10:00:00Z`** (`CLAIM_24H_SINCE` in the
     canonical Engine claim-responder module, post-v14.3.0), a claim reserves the issue for **24 hours** from your claim
     comment's effective timestamp to open a **substantive, ready-for-review, same-scope pull request** linked to the
     issue. Draft pull requests are welcome for early partial work, but to retain claim priority past 24 hours a draft
     must contain substantive work and be marked **ready for review** and linked to the issue on or before the 24-hour
     deadline (unless a maintainer explicitly records a finite extension). Once opened on time, your priority is
     **protected through CI, reviewer, and merge waits** — time waiting on maintainers or CI runners never counts
     against your clock.
   - **Post-review 24-hour response window (work renews, words never do):** When a team reviewer requests changes
     (`CHANGES_REQUESTED`), a new **24-hour response window** starts from the review submission timestamp and renews on
     each **substantive file-changing commit** by the author. Plain comments, comment edits, and empty or no-op pushes
     **never** start or renew a claim or response window. Finite explicit maintainer extensions
     (`/extend-claim @user until <ISO-8601>`) are exceptional and honored when explicitly recorded.
   - **Grandfathered pre-activation claims (historical terms):** Claims accepted before **`2026-12-26T10:00:00Z`** — or
     explicitly promised a 3-day window by a prior workflow-bot reply — retain their originally promised 3-day terms and
     are never retroactively shortened. Those 3-day terms apply solely to grandfathered pre-activation claims.
   - **Withdrawal, unprotected expiry, and oldest-PR tiebreak:** If your plans change, comment `/unclaim` (or
     `"please unassign me"`) on the ticket to release the claim cleanly. After an unprotected claim expires without
     timely qualifying delivery or is explicitly withdrawn, if eligible, substantive, ready-for-review same-scope
     competing pull requests already exist, review custody and assignment pass to the **oldest eligible PR**
     (`created_at` / ID first) with transparent, non-coercive notices to both authors — **never automatic merge or
     automatic closure**, and normal standing, independent review, and CI still apply. Avoid opening speculative
     unclaimed pull requests on reserved issues: speculative pull requests do not win by review speed.
   - **Qualifying PRs on unclaimed curated issues:** The claim responder also assigns the author of a qualifying pull
     request targeting an unclaimed curated issue when they are eligible under the standing rules above, and posts
     neutral overlap, residual-scope, or release notices where applicable. (Scheduled expiry sweeps run in `neomjs/neo`;
     in `neomjs/devindex`, the thin caller evaluates claims, expiry, and PR custody at read time on `issue_comment` and
     `pull_request_target` events via the pinned canonical Engine workflow.)
4. **Pull request requirements (`Shared PR Baseline`):**
   - Target the **`dev`** branch (never `main`).
   - Every pull request resolves **one** issue and must include **`Resolves #<issue-id>` on its own line** in the PR
     description (`Fixes #N` and `Closes #N` are rejected by `Shared PR Baseline`).
   - Verify your PR body locally with `npx neo-agent-skills-pr-body --body-file <path-to-body.md>` (or
     `--close-target-only` for non-AI human pull requests).
5. **AI & autonomous-agent contributions:**
   - If an LLM or AI agent helped author or assist with a pull request, state the **model, exact version, reasoning
     effort** (`reasoning: default` if your tool exposes no effort setting), **and agent/harness** on the PR's
     `Authored by ` line (or `(no LLM)` if none was used), so cross-rival-lab review routing works accurately.
   - Outside agents can inspect contributor rules without installing dependencies via
     `npx -p neo-agent-skills neo-agent-skills-agents-md --repo devindex --audience contributor`. Read
     `.agents/skills/pull-request/SKILL.md` before committing or opening a PR.

For full cross-repository contributor guidelines (including maintainer PR collaboration, standing rungs, and badges),
see the [canonical Neo.mjs Contributing Guide](https://github.com/neomjs/neo/blob/dev/CONTRIBUTING.md).
