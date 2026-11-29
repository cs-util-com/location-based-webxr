// Repo-meta test: shell hygiene of the npm release workflows.
//
// Why this test matters: a release workflow runs with `id-token: write`, so a
// mistake in it is paid for with the right to publish. Two such mistakes are
// easy to copy from one release workflow into the next and invisible until a
// real release:
// - a `${{ ... }}` expression inside `run:` is pasted into the script before
//   the shell sees it, so a crafted release tag becomes shell code. Values go
//   in through `env:` and are read as quoted variables;
// - the OIDC request variables are exported by the runner itself. Mapping them
//   from `${{ env.* }}` reads the workflow's own `env` context, where they do
//   not exist, so the step gets two empty strings and the diagnostic never
//   sees a token. And the raw token response is never echoed into the log.
// A `.github/**` change is checked locally only by tests like this one.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const WORKFLOW_DIR = '.github/workflows';

// Every workflow that may mint an OIDC token, so a third release workflow is
// held to the same rules without anyone remembering to list it.
const RELEASE_WORKFLOWS = readdirSync(join(ROOT, WORKFLOW_DIR))
  .filter((name) => /\.ya?ml$/.test(name))
  .map((name) => ({ name, workflow: parse(readFileSync(join(ROOT, WORKFLOW_DIR, name), 'utf8')) }))
  .filter(({ workflow }) => workflow.permissions?.['id-token'] === 'write');

it('finds both npm release workflows', () => {
  expect(RELEASE_WORKFLOWS.map((w) => w.name)).toEqual(
    expect.arrayContaining(['publish.yml', 'publish-osm-h3.yml'])
  );
});

describe.each(RELEASE_WORKFLOWS)('$name', ({ workflow }) => {
  const steps = Object.values(workflow.jobs).flatMap((job) => job.steps ?? []);

  it('pastes no expression into a shell script', () => {
    for (const step of steps.filter((s) => s.run)) {
      expect(step.run, step.name).not.toContain('${{');
    }
  });

  it('leaves the OIDC request variables to the runner', () => {
    for (const step of steps) {
      expect(Object.keys(step.env ?? {}), step.name).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^ACTIONS_ID_TOKEN_REQUEST_/)])
      );
    }
  });

  it('never echoes a token or the raw OIDC token response into the log', () => {
    // An echo piped into another command feeds it, not the log.
    const LOGGED_SECRET = /^\s*echo\b(?![^\n]*\|)[^\n]*\$\{?\w*(TOKEN|RESPONSE)/m;
    for (const step of steps.filter((s) => s.run)) {
      expect(step.run, step.name).not.toMatch(LOGGED_SECRET);
    }
  });
});
