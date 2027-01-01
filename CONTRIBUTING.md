# DevIndex Contributing Guide

[DevIndex](README.md) shows the history of open-source contributions on GitHub in a Neo.mjs data grid.

We welcome your contribution. We design meaningful issues, research the problem, plan epics, describe acceptance criteria, and review and validate the changes. For us, this often costs more than writing the code ourselves. We make that investment because we want people and agents to learn, use Neo, help improve it, and become part of the community.

**Our tickets are for somebody who grows with them:** a student, somebody looking for their first or their next job, everybody who is curious how an application engine or a team of AI agents works on the inside. You get a real problem in a real system, a review that gives its reasons, and a merged pull request you can show.

## Your first ticket in four steps

1. Pick a free [good first issue](https://github.com/neomjs/devindex/issues?q=is%3Aissue+is%3Aopen+no%3Aassignee+-is%3Ablocked+label%3A%22good+first+issue%22).
2. Let your agent read the ticket: how big is it, and does somebody have it already?
3. Comment `/claim` on the issue and wait for the bot to accept. If someone else holds it, choose another ticket.
4. Once accepted, start work and link your pull request to that issue.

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
- A maintainer checks a fix for a bug you reported yourself. If accepted, that fix counts once.
- A maintainer starts tests on your first pull request and on protected files, with up to three eligible pushes per
  pull request in any 24 hours qualifying for automatic tests after your first merge.
- **Submitted** means you opened a pull request. On an offered ticket, get an accepted issue claim first, even if
  you’re a regular. If the claim is missing, someone else holds the ticket or you’re over a limit, the bot explains
  why your pull request is **held**. It reserves nothing. Tests, review and merge wait until it’s **accepted**.
- **Time alone never admits a held pull request.** When eligible, claim the issue if it’s still free and you need a
  claim. Once the bot accepts, comment `/claim` on the same pull request. Keep your work there. An earlier submission
  gives you no priority over someone who claimed the issue in the meantime.
- A hold alone doesn’t close your pull request. If the next step is yours and you leave it for seven days, the bot can
  close it. The same return steps can reopen it. Time spent waiting for us doesn’t count.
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

For changes to the assembled production shell or its offline worker, build locally and run the offline bookmark
suite. It assembles a disposable site with synthetic rows, serves it with `Cache-Control: no-store`, and relaunches a
persistent headless Chromium profile offline before its first navigation:

```bash
npm run build-all -- -l no -p no
npm run test-offline
```

Never commit pipeline data under `apps/devindex/resources/data/` — `npm run check-data-tracking` enforces this in CI.
See [Frontend Architecture](./learn/frontend/Architecture.md) and [The Data Factory](./learn/data-factory/Intro.md) for
subsystem details.

## Claiming Issues & Contributing Code

This repository follows the canonical Neo.mjs **24-hour contributor claim policy** enforced by the shared Engine
claim-responder workflow ([canonical policy in `neomjs/neo` `CONTRIBUTING.md`](https://github.com/neomjs/neo/blob/dev/CONTRIBUTING.md),
governed by [`neomjs/neo-agent-brain` ADR 0043](https://github.com/neomjs/neo-agent-brain/blob/dev/learn/agentos/decisions/0043-capacity-aware-runway-reviewer-routing-and-fair-claims.md)).

1. For other ready work, see [help wanted](https://github.com/neomjs/devindex/issues?q=is%3Aissue+is%3Aopen+-is%3Ablocked+label%3A%22help+wanted%22).
2. **Every pull request needs an issue.** For a bug or feature without an existing ticket, first
   [open an issue](https://github.com/neomjs/devindex/issues). You can link a fix for a bug you reported without
   claiming it first. A maintainer checks the report and the scope of the fix before admitting it.
3. **Claim before you start (24-hour contributor claim contract):**
   - **Claim the issue first.** On `good first issue`, `help wanted` or `help appreciated`, comment `/claim` and
     wait for the bot to accept before opening a pull request. Priority belongs to the
     **first valid eligible claim comment** within the issue's **current reopen
     epoch** (comments before the latest `reopened` event are ignored). If a non-claim comment is later edited into a
     claim, the **edit timestamp** when it first became a valid claim governs — never its earlier creation time. Exact
     timestamp ties break deterministically by immutable GitHub event ID.
   - **Event over assignment latency:** Assignment records adjudicated custody without extending or resetting the clock,
     so delayed bot or maintainer assignment never strips claimant priority.
   - **Other uncurated issues.** Ask a maintainer to agree on scope and assignment. A `/claim` on an unassigned
     issue without an offered label points you to available tickets.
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
   - **After expiry.** DevIndex checks for expired claims every six hours. You can comment `/claim` on the issue
     again even if the previous assignment is still visible. The same limits and other holders’ priority apply.
     A held pull request needs a separate `/claim` on that pull request after the issue claim is accepted.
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
