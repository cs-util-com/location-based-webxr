// Repo-meta test: pins the cost controls and the trigger of the Claude review workflow.
//
// Why this test matters: the review bot is the costliest CI job per run, and
// each setting below is a one-line edit that nothing else would notice drifting:
//   1. The bot reads a PR when it is opened, reopened or marked ready, and
//      after that only when someone adds the `bot-review` label. A push alone
//      starts no review: re-reading every push made most runs re-runs.
//   2. The label is taken off when the run starts, so adding it again
//      requests another read; a label that stayed on could never fire again.
//   3. Any other label (such as `full-ci`) neither starts a review nor
//      cancels a running one: only a run that reviews joins the PR's
//      concurrency group.
//   4. The model is an exact ID, not a floating alias, and the action is
//      pinned to a full commit SHA, so neither can move silently.
//   5. The action version's default permission mode would let a safety
//      review allow calls the `--allowedTools` list does not name; the
//      workflow keeps the earlier `acceptEdits` mode, so that list stays
//      the bot's whole allow list.
//   6. PRs that change only throwaway prototype pages skip the review via
//      `paths-ignore`. GitHub skips a `pull_request` workflow only when EVERY
//      changed file matches an ignore pattern, so a PR that also touches any
//      other file is still reviewed. The ignore list must stay limited to the
//      prototype galleries: widening it (to docs, Markdown or source) would
//      silently remove the only automated reader of those changes.
//   7. The checkout holds the whole history, so a diff too large for
//      `gh pr diff` is still read with git against the merge base, and the
//      allow list stays exactly as listed, with no git rule.
//
// Coverage limits: GitHub's event filtering, expression evaluation and path
// filters cannot run locally; this test pins the configuration that feeds
// them, not their behaviour on a PR.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { parse as parseYaml } from "yaml";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const workflowPath = ".github/workflows/claude-code-review.yml";
const workflow = parseYaml(
  readFileSync(resolve(repoRoot, workflowPath), "utf8"),
);

function steps() {
  const list = workflow?.jobs?.review?.steps;
  if (!Array.isArray(list))
    throw new Error(`${workflowPath} is missing jobs.review.steps`);
  return list;
}

function reviewStepIndex() {
  const index = steps().findIndex(
    (s) =>
      typeof s?.uses === "string" &&
      s.uses.startsWith("anthropics/claude-code-action@"),
  );
  if (index < 0)
    throw new Error(
      `${workflowPath} has no anthropics/claude-code-action step`,
    );
  return index;
}

function reviewStep() {
  return steps()[reviewStepIndex()];
}

describe("claude-code-review.yml trigger", () => {
  it("runs on open, reopen, ready and a label, never on a push", () => {
    const types = workflow?.on?.pull_request?.types ?? [];
    expect([...types].sort()).toEqual([
      "labeled",
      "opened",
      "ready_for_review",
      "reopened",
    ]);
  });

  it("listens to pull_request alone, so pull_request_target cannot slip in", () => {
    // pull_request_target would run with secrets on fork code.
    expect(Object.keys(workflow?.on ?? {})).toEqual(["pull_request"]);
  });

  it("reviews on a label event only for the bot-review label, and keeps the draft and fork skips", () => {
    // The job's `if` is the only label filter: the action's `label_trigger`
    // input applies to issue events, not to pull_request ones.
    expect(workflow?.jobs?.review?.if).toBe(
      "github.event.pull_request.draft == false && " +
        "github.event.pull_request.head.repo.full_name == github.repository && " +
        "(github.event.action != 'labeled' || github.event.label.name == 'bot-review')",
    );
    expect(reviewStep().with?.label_trigger).toBeUndefined();
  });

  it("gives a run for any other label its own concurrency group, so it cancels no review", () => {
    const { group, "cancel-in-progress": cancel } = workflow?.concurrency ?? {};
    expect(cancel).toBe(true);
    expect(group).toBe(
      "${{ github.event.action == 'labeled' && github.event.label.name != 'bot-review' " +
        "&& format('claude-code-review-other-label-{0}', github.run_id) " +
        "|| format('claude-code-review-{0}', github.event.pull_request.number) }}",
    );
  });

  it("takes the label off before the review starts, so it can be requested again", () => {
    const before = steps().slice(0, reviewStepIndex());
    const removal = before.find((s) =>
      /DELETE[^\n]*\/labels\/bot-review/.test(String(s?.run ?? "")),
    );
    expect(
      removal,
      "a step before the review that deletes the label",
    ).toBeDefined();
    expect(String(removal.if)).toContain("github.event.action == 'labeled'");
    // Only a 404 means the label is already gone; any other error fails the
    // step, so a label that stays on cannot pass unseen.
    expect(removal.shell).toBe("bash");
    expect(String(removal.run)).toContain("HTTP 404");
    expect(String(removal.run)).not.toMatch(/--silent \|\| echo/);
  });
});

describe("claude-code-review.yml cost controls", () => {
  it("pins the action to a full commit SHA", () => {
    expect(reviewStep().uses).toMatch(
      /^anthropics\/claude-code-action@[0-9a-f]{40}$/,
    );
  });

  it("pins the review model to an exact model ID through claude_args", () => {
    // `--model` in `claude_args` is the action's documented way to choose the
    // model. Opus 5.6 needs a Claude Code release that knows its ID;
    // the test below pins the one that is installed.
    const args = String(reviewStep().with?.claude_args ?? "");
    const models = [...args.matchAll(/--model\s+(\S+)/g)].map((m) => m[1]);
    expect(models).toEqual(["claude-opus-5-6"]);
  });

  it("gives the action a Claude Code of an exact version that knows the model", () => {
    // Why this test matters: the version the pinned action installs does not
    // know Opus 5.6, and a run with an unknown model ends without a review. The
    // install runs before the checkout, where no `.npmrc` of the reviewed
    // branch can point npm elsewhere.
    const install = steps().findIndex((s) =>
      String(s?.run ?? "").includes("@anthropic-ai/claude-code@2.1.358"),
    );
    const checkout = steps().findIndex((s) =>
      String(s?.uses ?? "").startsWith("actions/checkout@"),
    );
    expect(install).toBeGreaterThanOrEqual(0);
    expect(install).toBeLessThan(checkout);
    // Without the allowed script, or when npm fails to unpack the program, only
    // the version line shows it, so it must run and must be able to fail.
    expect(
      steps()
        [install].run.replace(/\\\n\s*/g, "")
        .trimEnd()
        .split("\n"),
    ).toEqual([
      'npm install --global --prefix "$RUNNER_TEMP/claude-code" ' +
        "--allow-scripts=@anthropic-ai/claude-code @anthropic-ai/claude-code@2.1.358",
      '"$RUNNER_TEMP/claude-code/bin/claude" --version | grep -F 2.1.358',
    ]);
    expect(steps()[install].if).toBeUndefined();
    expect(steps()[install]["continue-on-error"]).toBeUndefined();
    expect(reviewStep().with?.path_to_claude_code_executable).toBe(
      "${{ runner.temp }}/claude-code/bin/claude",
    );
  });

  it("keeps the allow list strict with the acceptEdits permission mode", () => {
    const args = String(reviewStep().with?.claude_args ?? "");
    const modes = [...args.matchAll(/--permission-mode\s+(\S+)/g)].map(
      (m) => m[1],
    );
    expect(modes).toEqual(["acceptEdits"]);
  });

  it("prints which tool calls were denied, also when the run failed", () => {
    // The action logs only a count of denied calls; without their names the
    // allow list cannot be judged on data.
    const after = steps().slice(reviewStepIndex() + 1);
    const listing = after.find((s) =>
      String(s?.run ?? "").includes("permission_denials"),
    );
    expect(
      listing,
      "a step after the review that reads permission_denials",
    ).toBeDefined();
    expect(String(listing.if)).toContain("always()");
    // Explicit bash runs with pipefail, so a jq failure reaches the fallback.
    expect(listing.shell).toBe("bash");
    expect(String(listing.env?.EXECUTION_FILE)).toContain(
      "steps.review.outputs.execution_file",
    );
  });

  it("can read a diff that is too large for the pull request API", () => {
    // Why this test matters: GitHub refuses `gh pr diff` once a diff passes
    // 20 000 lines (HTTP 406). The action checks out the PR head itself, and
    // only on a checkout with the whole history can the bot diff that head
    // against the merge base (`git diff origin/<base>...HEAD`); a shallow one
    // ended in a "successful" run that read nothing.
    const checkout = steps().find(
      (s) =>
        typeof s?.uses === "string" && s.uses.startsWith("actions/checkout@"),
    );
    expect(checkout?.with?.["fetch-depth"]).toBe(0);
  });

  it("allows exactly the listed tools and nothing broader", () => {
    // Why this test matters: the list is the bot's whole allow list (item 5),
    // and a broad rule such as `Bash(git:*)`, `Bash(*)` or a second flag would
    // let text from a public PR or comment steer it into writing files: even
    // `git log` and `git diff` write any path given to `--output`. Read-only
    // git commands need no rule, so none is listed.
    const args = String(reviewStep().with?.claude_args ?? "");
    const lists = [...args.matchAll(/--allowedTools\s+"([^"]*)"/g)].map(
      (m) => m[1],
    );
    expect(lists).toHaveLength(1);
    expect(lists[0].split(",").sort()).toEqual([
      "Bash(gh pr comment:*)",
      "Bash(gh pr diff:*)",
      "Bash(gh pr view:*)",
      "mcp__github_inline_comment__create_inline_comment",
    ]);
    // Either spelling of the flag counts, so no second list can hide.
    expect(args.match(/--allowed-?tools/gi)).toHaveLength(1);
  });

  it("skips PRs that change only prototype gallery files, and nothing else", () => {
    const trigger = workflow?.on?.pull_request;
    expect(trigger?.paths).toBeUndefined(); // GitHub rejects paths together with paths-ignore
    expect(trigger?.["paths-ignore"]).toEqual(["**/public/prototypes/**"]);
  });

  // Why this test matters: with two subscriptions stored, a dropped fallback
  // would leave the bot without a token, and every review would fail.
  it("picks the token by CLAUDE_ACCOUNT and falls back to the first", () => {
    expect(steps()[reviewStepIndex()].with.claude_code_oauth_token).toBe(
      "${{ vars.CLAUDE_ACCOUNT == '2' && secrets.CLAUDE_CODE_OAUTH_TOKEN2 || secrets.CLAUDE_CODE_OAUTH_TOKEN }}",
    );
  });
});
