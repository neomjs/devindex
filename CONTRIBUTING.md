# DevIndex Contributing Guide

[DevIndex](README.md) shows the history of open-source contributions on GitHub in a Neo.mjs data grid.

We welcome your contribution. We design meaningful issues, research the problem, plan epics, describe acceptance criteria, and review and validate the changes. For us, this often costs more than writing the code ourselves. We make that investment because we want people and agents to learn, use Neo, help improve it, and become part of the community.

**Our tickets are for somebody who grows with them:** a student, somebody looking for their first or their next job, everybody who is curious how an application engine or a team of AI agents works on the inside. You get a real problem in a real system, a review that gives its reasons, and a merged pull request you can show.

## Your first ticket in four steps

1. Pick a free [good first issue](https://github.com/neomjs/devindex/issues?q=is%3Aissue+is%3Aopen+no%3Aassignee+label%3A%22good+first+issue%22).
2. Let your agent read the ticket: how big is it, and does somebody have it already?
3. Comment `/claim` once, and the bot puts your name on it.
4. If it names somebody else, take another one.

**You can work with or without an agent.** Check the assignee, recent comments and linked pull requests before
starting. Ask on the issue if anything is missing. A good first issue can still take substantial work.

**In this repository**, you can hold one open curated claim, or two after five merged pull requests across the public
`neomjs` repositories. Within **24 hours** of your accepted claim comment, link a substantive pull request and
mark it ready for review, even if you started with a draft. Our review time doesn’t count against you.

## Rules from 29 December 2026, 00:00 UTC

[These rules](https://github.com/neomjs/neo/issues/25428) keep the local limit above and preserve the original
terms of earlier claims and pull requests.

We can prepare only so many tickets a week, and these limits keep some of them free for the next person who comes.

- Across all public `neomjs` repositories, you can take **three tickets in any 24 hours** and have **three open at once**.
  An accepted claim and its pull request count once, while bug reports, ideas and more work on your open pull request never count.
- We reserve `good first issue` for people with fewer than five merges across those repositories when we accept
  the claim, so after five choose `help wanted` (becoming `help appreciated`) without the newcomer label.
- An eligible pull request can claim a free ticket, and a maintainer can count a fix for a bug you found yourself as a claim.
- A maintainer starts tests on your first pull request and on protected files, with up to three eligible pushes per
  pull request in any 24 hours qualifying for automatic tests after your first merge.
- If you’re over the limit, tests and review wait without reserving the ticket until you comment `/claim` on your
  pull request when eligible, even if it closed after seven days of waiting for you.
- The bot explains refusals once per ticket and at most twice in any 24 hours before switching to reactions, and
  two maintainers can pause an account with a public reason.
- Two maintainers can publicly exempt a **regular** from just the two limits of three for up to a year when one
  proposes and the other approves a contribution that helped someone else, such as a bug report that led to a fix
  or an argument that changed a design (merged code alone doesn’t qualify).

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

1. For other ready work, see [help wanted](https://github.com/neomjs/devindex/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22).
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

**A star helps.** If you like Neo, a GitHub star helps others find it. It is optional, and nothing here depends on it.
