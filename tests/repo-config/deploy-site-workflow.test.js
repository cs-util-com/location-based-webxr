// Repo-meta test: what the site's deploy workflow may do with its token.
//
// Why this test matters: the token can replace the whole public site. The
// workflow runs only by hand, so no pull request shows a step that hands the
// token to an install script, to the build or to a page under test, or a
// trigger that would deploy by itself.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const workflow = parse(readFileSync(join(ROOT, '.github/workflows/deploy-site.yml'), 'utf8'));
const { steps, ...job } = workflow.jobs.deploy;
const SECRET = '${{ secrets.CLOUDFLARE_API_TOKEN }}';
const holdsToken = (step) => JSON.stringify(step).includes('secrets.CLOUDFLARE_API_TOKEN');

describe('deploy-site.yml', () => {
  it('starts by hand only, one run at a time, with read access', () => {
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
    expect(workflow.concurrency).toEqual({ group: 'deploy-site', 'cancel-in-progress': false });
    expect(workflow.permissions).toEqual({ contents: 'read' });
  });

  it('gives the token to wrangler steps alone', () => {
    const withToken = steps.filter(holdsToken);
    expect(withToken.map((step) => step.name)).toEqual([
      'Read what is live',
      'Upload',
      'Go live',
    ]);
    for (const { name, run, env } of withToken) {
      expect(env.CLOUDFLARE_API_TOKEN, name).toBe(SECRET);
      expect(run, name).toContain('node_modules/.bin/wrangler ');
      // `pnpm exec` counts too: it may install before it runs the command.
      expect(run, name).not.toMatch(/\b(pnpm|npm|npx|node) /);
    }
  });

  it('knows outside those steps only whether the token exists', () => {
    const rest = JSON.stringify([workflow.env ?? {}, job]);
    expect(rest.replaceAll("secrets.CLOUDFLARE_API_TOKEN != ''", '')).not.toContain('secrets.');
  });

  it('pastes no expression into a shell script', () => {
    // An input pasted in would become shell code beside the token.
    for (const { name, run } of steps.filter((step) => step.run)) {
      expect(run, name).not.toContain('${{');
    }
  });

  it('does nothing without the token: every step but the first two asks for it', () => {
    for (const step of steps.slice(2)) {
      expect(step.if, step.name ?? step.uses).toMatch(/env\.(HAS_TOKEN|BUILD|GO_LIVE) == 'true'|steps\.switch/);
    }
  });

  it('pins every action to a commit', () => {
    for (const { uses } of steps.filter((step) => step.uses)) {
      expect(uses).toMatch(/@[0-9a-f]{40}$/);
    }
  });
});
