# Rules for working in this repository

## How to use this file

- These rules bind everyone who changes this repository, people and agents alike; setup, the PR process and the architecture: `CONTRIBUTING.md`.
- Every rule here is a requirement, not a suggestion: check regularly that you still follow them and the spec.
- **Each rule has one home.** A rule goes here only if nearly every task needs it or its miss is expensive; a rule for one activity goes into an on-demand skill (`.claude/skills/<name>/SKILL.md`), listed with its trigger below. Elsewhere, point here: two copies drift (`tests/repo-config/agent-rules.test.js` checks it).
- **Rules loaded on demand:** none yet.

## Working rules

- **The `README.md` of the package you change is its spec:** read it whole, and keep it current when the code is ready for a PR.
- One prioritised task at a time; small, focused modules in `src/` with colocated tests; the apps stay minimal and local-first.
- **Search before adding,** across all packages: reuse or refactor what exists. Shared behaviour with a contract has one implementation, in `GpsPlusSlamJs_AppFramework/src/utils/`, because copies drift: one gets the fix, the other keeps the bug. A pure one-liner may exist once per package.
- **App state lives in the Redux store,** in every app and demo: what the user creates or edits, its undo history, a selection more than one view reads, workflow status. Reducers enforce its rules, views read selectors, side effects run as listeners or thunks. **If you are about to keep such state in a module-scope variable, a closure or a session object, STOP and say why:** it belongs in the store, unless it is an imperative resource (three.js objects, DOM nodes, timers) or transient UI nobody else reads.
- **Every production code file has a `*.md` sidecar** next to it, kept true to the code in the same change: purpose, public API with error modes, invariants and assumptions (what is validated), examples, and the tests that cover it. Test-only files and pure re-export barrel `index.ts` files take none.
- Preserve existing comments and docs; add concise, long-lived comments, never ones that narrate a change.
- `docs/lessons-learned.md` of a package: check it before a task there, update it after a correction or surprise; a curated reference, not a log.
- **Improvements** to code you read (smells, stale docs) are not made inside another change: file each as a follow-up note in the package's `docs/`.
- **A bug you find yourself** you may fix unasked when you would fix it on a user's report; size and risk decide, never relatedness. Fix it in its own commit when it is low-risk, needs no design decision and takes under about half an hour; otherwise file it. Either way say so in your report or PR, and ask whether a gate could have caught it: when one should have, fixing the gate is part of the fix.
- **Someone else's red gate or uncommitted file is reported, never fixed,** even when it blocks you and the fix is two lines: that is work in flight.
- **A secret never travels through a chat, an issue or a commit, and is never printed:** it goes into the service's own settings or the machine's secret store.
- Run `pnpm outdated` and `pnpm audit` regularly.

## Principles

- **When something blocks you, STOP, name it, and explain why it is wrong; do not carve out the code to get past it.** A test you believe is wrong, a spec that contradicts the code, a gate you cannot make green, a missing credential or tool: say what blocks and why, and stop. Never weaken an assertion, relax a threshold, broaden a mock, special-case the input, add a skip, or write a stand-in for a library or service you were not given. Write rules this way: against a bare "do not modify the tests" it cut cheating from 92 % to 1 % ([ImpossibleBench](https://arxiv.org/abs/2510.20270)).
- **When something goes sideways, stop and re-plan;** check each step's outcome before the next; do what you said you would do; question a request that would not make things better or faster.
- **Read broadly before editing, and debug, don't guess:** find the root cause before a fix.
- **Your knowledge may be stale:** verify packages, APIs and syntax against current docs.
- **A verdict from one parameter value is provisional:** a probe or evaluation names the parameters it rests on, sweeps each over a plausible range where that costs minutes, and says when a plausible value would reverse it.
- **Accuracy over agreement:** turn a leading premise into an objective question. **A proposal, or an order that changes what a user sees, carries five short lines:** who sees it; what is lost without it; the strongest case against it; the number over all cases beside its baseline, or "not measured"; the rejected option and how sure you are in %. **Check an objection against them first:** say what holds, what does not and what following it loses; then the person decides.
- **Validate where data enters,** never trusting it: the published package entries and anything parsed from files, network, URLs, sensors or user input. Inside a package rely on the types; handle error paths explicitly.
- **Less code for the same behaviour is always a gain:** code a choice makes unreachable is removed in the same change, and counts for an option when comparing options.
- Challenge your work as a skeptical reviewer before presenting it: try to disprove each material claim, say how (run, read or reasoned), and mark it held, corrected or unverified, never rounded up; rate a fix you propose only after running it against the existing tests. Prefer elegant over hacky, without over-engineering a simple fix; state how you will verify a change before making it.

## Tests

- **Never submit code whose hypothesis no test captures. TDD by default, and test-first is load-bearing:** tests written after faulty code find 14 % of its faults, independent ones 25 % ([arXiv:2607.05139](https://arxiv.org/abs/2607.05139)).
- The loop: hypothesis, a test seen failing for the right reason, the minimum to pass, refactor while green, sidecar. **Each added or changed test keeps a "why this test matters" comment.**
- Unit specs `*.test.{ts,js}`, property specs (`fast-check`) `*.property.test.{ts,js}`, for every component; deterministic and fast. No new end-to-end spec unless the task asks for one.
- Playwright tests wait for an element or state, never `waitForTimeout()`.
- **Coverage is not evidence; mutation score is.** Where a suite's honesty is in doubt, run a scoped mutation pass and read the survivors; never gate on the number. Never mutate source in a tree another run is gating.
- **A reported bug or recorded test data is reproduced as a test:** first confirm the behaviour is wrong, then never unzip or inspect a recording outside a test; the test fails first, passes after the fix and stays as the record.
- An under-specified task: infer from the repo's conventions, state the assumptions, and codify each in a small test.

## Writing

- **Public text says what the code does and why, never how it came to be.** Code, comments, tests, docs, workflows and commit messages name no owner or person who decided, no review, round, milestone or plan item, no decision code, no branch, PR or finding number, no private document or path, and no real place names from recordings, field tests or photos. A reader here can follow none of them, and each new comment copies its neighbour. A value that rests on a decision states its reason ("5 km keeps a walk inside one tile"). Such existing text is the one exception to preserving comments: cut it in any line you touch.
- **No em dashes** in anything you write: a hyphen, a colon or a rephrase. Existing ones are not swept.
- **Conventional commits:** `type(scope): subject` (`feat`, `fix`, `refactor`, `test`, `docs`), with no `Co-Authored-By:` trailer or any other agent attribution.
- **Markdown:** nested bullet lists, not tables, unless the data has more than 3 aligned columns (bullets diff and wrap better), and converting a table keeps every field; plain backticks, never escaped.

## <a id="the-commit-gate"></a>The commit gate

- **Per commit, the fast gate at the root: `CI=1 VITEST_MAX_WORKERS=4 GATE_SKIP_BROWSER_STAGES=1 pnpm run test:changed`** (Bash syntax; in PowerShell set the variables first). It runs the changed packages and their dependents without browser stages (selection: `scripts/test-changed/select.mjs.md`).
- **Gate once per step, not per TDD cycle:** while building, run only the changed tests (`pnpm run test:unit <file>` in the package); the fast gate runs once before the step's commit, and before a task as a baseline so a later red can be attributed.
- **`pnpm run test:unit` alone is never enough:** vitest does not type-check, so a step is done only on the fast gate (format, lint, typecheck, unit tests) or the package's full `pnpm test`.
- **A green fast gate says nothing about a page in a browser** or about root-only checks: CI's root `pnpm test` cascade is the authoritative run; a PR push runs the affected jobs at the per-PR browser tier, the `full-ci` label the whole cascade and browser set. Before a branch is pushed, the root `pnpm run check:deadcode` is green: only the root checks dead code.
- **Gates queue for one machine slot:** a waiting gate prints `QUEUED (not hung)`. A queue timeout exits 75 and a stalled stage 124; neither is a red test: re-run the first, find the hang behind the second. A unit-test run of named files takes no slot; an e2e spec or a format stage queues. Detail: the sidecars in `scripts/test-timing/`.
- **Timing tables** (`docs/test-timings.md`, root and per package) are local numbers and never go into a commit.

## Agent habits

For coding agents; people can skip it.

- **Bash: `set -o pipefail` and pipe test output through `| cat`; PowerShell: `| Out-String`** (never `| cat`, an alias there). Without it a red gate reports exit 0: read the pass/fail summary, not the exit code. Never redirect test output to a file to read later, except a detached gate's log that `wait-gate.mjs` waits on. Tests take minutes: allow a 10-minute timeout.
- **An absolute `cd` heads every command,** and tooling runs from its package via its pnpm scripts, never `vitest` or `playwright` directly: a root script run inside a package fails, and a trailing filter can hide it.
- **Wait for a gate with ONE blocking wait, never a polling loop** of short waits: every wake re-reads the whole context.
- **Read a file once, whole, and batch edits:** every tool call re-reads the whole context.
- Leave the working tree and index to the person you work for: no git command that changes them except a commit with explicit paths (`git add <paths>`, never `-A` or `.`). Never force-push or rewrite history.
- A brief you hand to another agent carries the one-parameter-value rule above.
