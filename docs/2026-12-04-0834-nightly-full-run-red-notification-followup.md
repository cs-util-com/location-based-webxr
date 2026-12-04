# A red nightly full run notifies nobody

- What happens today: `.github/workflows/nightly-full.yml` dispatches
  `ci.yml` with the full set on `main` and ends. The dispatched run's actor is
  the Actions bot, so GitHub sends its result to no person. The dispatch job's
  summary names the run (or, when gh names none, the list of dispatched runs
  on `main`), so a reader who looks finds it; nobody is told to look.
- Why it matters: the per-PR tier runs only the tests tagged `@pr`, so an
  untagged test that breaks on `main` shows only in this run. Unread, it stays
  red until a `full-ci` run before some later merge trips over it.

## Options for a real notification (none built)

- An issue opened on failure:
  - A small workflow on `workflow_run` of `ci.yml` (`types: [completed]`),
    whose one job runs only when the run was a `workflow_dispatch` on `main`
    with conclusion `failure`, and opens an issue with `gh issue create`
    (or comments on the open one with a fixed title, so a red week is one
    issue, not seven).
  - Cost: `issues: write` for that one job; a few seconds of runner time per
    nightly run. GitHub notifies the repository's watchers and any assignee
    or `@` mention in the issue, so the reach is set in the issue text.
  - Risk: `workflow_run` runs the workflow file of the default branch, so a
    change to it is first tried after its merge, on the next red run.
- A mail:
  - The same trigger, with a step that sends mail through an SMTP service.
  - Cost: an SMTP account and its credentials as repository secrets, a
    third-party action or a hand-written `curl` call, and one more place where
    a credential can leak or expire silently.
- Let the nightly job wait for its run:
  - The dispatch job follows the run to its end and fails when it fails. For
    a scheduled workflow GitHub mails the person who last changed its cron
    line.
  - Cost: a runner held for the whole full set (about an hour) out of the
    shared concurrent jobs, a job limit raised to match, and a notice that
    reaches one person chosen by who last edited a line, not by who should
    act.

## Suggested order

- The issue first: no secret, no held runner, and the issue doubles as the
  record of which nights were red.
