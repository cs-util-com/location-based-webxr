// Repo-meta test: what the site's deploy workflow may do with its token.
//
// Why this test matters: the token can replace the whole public site. The
// workflow runs only by hand, so no pull request shows a step that hands the
// token to an install script, to the build or to a page under test, or a
// trigger that would deploy by itself.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { EXIT_BLOCKED } from '../../scripts/check-site.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const workflow = parse(readFileSync(join(ROOT, '.github/workflows/deploy-site.yml'), 'utf8'));
const { steps, ...job } = workflow.jobs.deploy;
const SECRET = '${{ secrets.CLOUDFLARE_API_TOKEN }}';
const indexOf = (name) => {
  const found = steps.flatMap((step, index) => (step.name === name ? [index] : []));
  expect(found, `steps called "${name}"`).toHaveLength(1);
  return found[0];
};
const SWITCH_FIRST = "env.SWITCH_FIRST == 'true'";
const CHECK_FIRST = "env.CHECK_FIRST == 'true'";
const holdsToken = (step) => JSON.stringify(step).includes('secrets.CLOUDFLARE_API_TOKEN');

describe('deploy-site.yml', () => {
  it('starts by hand only, one run at a time, with read access', () => {
    // Why: a push or a schedule would deploy unasked, and two runs at a time
    // would switch the site under each other's check.
    expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch']);
    expect(workflow.concurrency).toEqual({ group: 'deploy-site', 'cancel-in-progress': false });
    expect(workflow.permissions).toEqual({ contents: 'read' });
  });

  it('gives the token to wrangler steps alone', () => {
    // Why: an install script or a page under test that can read the token can
    // replace the site.
    const withToken = steps.filter(holdsToken);
    expect(withToken.map((step) => step.name)).toEqual(['Read what is live', 'Upload', 'Go live']);
    for (const { name, run, env } of withToken) {
      expect(env.CLOUDFLARE_API_TOKEN, name).toBe(SECRET);
      expect(run, name).toContain('node_modules/.bin/wrangler ');
      // `pnpm exec` counts too: it may install before it runs the command.
      expect(run, name).not.toMatch(/\b(pnpm|npm|npx|node) /);
    }
  });

  it('knows outside those steps only whether the token exists', () => {
    // Why: a job-wide token would reach every step the test above keeps it from.
    const rest = JSON.stringify([workflow.env ?? {}, job]);
    expect(rest.replaceAll(/secrets\.\w+ != ''/g, '')).not.toContain('secrets.');
  });

  it('gives the upload token of the source maps to the build step alone', () => {
    // Why: without it no error report has a readable line; an install script
    // or a page under test has no use for it.
    const holders = steps.filter((step) => JSON.stringify(step).includes('secrets.SENTRY_AUTH_TOKEN'));
    expect(holders.map((step) => step.name)).toEqual(['Build']);
    expect(holders[0].env).toEqual({
      SENTRY_AUTH_TOKEN: "${{ !inputs.without_source_maps && secrets.SENTRY_AUTH_TOKEN || '' }}",
    });
  });

  it('fails a build without that token, unless the run asks for no source maps', () => {
    // Why: a build without the token looks fine, and every error report of
    // that version is unreadable for good.
    const check = steps[indexOf('Ask for the source-map token')];
    expect(check.if).toBe("env.BUILD == 'true'");
    expect(indexOf('Ask for the source-map token')).toBeLessThan(indexOf('Install dependencies'));
    expect(job.env.HAS_MAPS_TOKEN).toBe("${{ secrets.SENTRY_AUTH_TOKEN != '' }}");
    expect(job.env.WITHOUT_MAPS).toBe('${{ inputs.without_source_maps }}');
    expect(workflow.on.workflow_dispatch.inputs.without_source_maps).toMatchObject({
      type: 'boolean',
      default: false,
    });
    const run = (HAS_MAPS_TOKEN, WITHOUT_MAPS) =>
      spawnSync('bash', ['-e', '-o', 'pipefail', '-c', check.run], {
        env: { PATH: process.env.PATH, HAS_MAPS_TOKEN, WITHOUT_MAPS },
        encoding: 'utf8',
      });
    expect(run('true', 'false').status).toBe(0);
    expect(run('false', 'true').status).toBe(0);
    const missing = run('false', 'false');
    expect(missing.status).toBe(1);
    expect(missing.stdout).toMatch(/^::error::SENTRY_AUTH_TOKEN .*without_source_maps=true/m);
  });

  it('pastes no expression into a shell script', () => {
    // An input pasted in would become shell code beside the token.
    for (const { name, run } of steps.filter((step) => step.run)) {
      expect(run, name).not.toContain('${{');
    }
  });

  it('does nothing without the token: every step but the first two asks for it', () => {
    // Why: a fork has no token, and its run should say so instead of failing.
    for (const step of steps.slice(2)) {
      expect(step.if, step.name ?? step.uses).toMatch(
        /env\.(HAS_TOKEN|BUILD|GO_LIVE|SWITCH_FIRST|CHECK_FIRST) == 'true'|steps\.switch/,
      );
    }
  });

  it('pins every action to a commit', () => {
    // Why: a moved tag would run a stranger's code in the job of the token.
    for (const { uses } of steps.filter((step) => step.uses)) {
      expect(uses).toMatch(/@[0-9a-f]{40}$/);
    }
  });

  it('tells a rollback that goes live from every run that checks first', () => {
    // Why: the order of the steps below hangs on these two flags alone.
    expect(job.env.SWITCH_FIRST).toBe(
      "${{ secrets.CLOUDFLARE_API_TOKEN != '' && inputs.version != '' && inputs.go_live }}",
    );
    expect(job.env.CHECK_FIRST).toBe(
      "${{ secrets.CLOUDFLARE_API_TOKEN != '' && (inputs.version == '' || !inputs.go_live) }}",
    );
  });

  it('needs only the checkout and wrangler before a rollback switches', () => {
    // Why: a rollback runs while the site is broken. A browser download that
    // hangs or fails must not stand between the call and the switch.
    const before = steps
      .slice(0, indexOf('Go live'))
      .filter((step) => !/env\.(BUILD|CHECK_FIRST) == 'true'$/.test(step.if ?? ''));
    expect(before.map((step) => step.name ?? step.uses.split('@')[0])).toEqual([
      'Check the call',
      'Skip without the API token',
      'actions/checkout',
      'pnpm/action-setup',
      'actions/setup-node',
      'Install wrangler',
      'Read what is live',
      'Name the version',
    ]);
    const wrangler = steps[indexOf('Install wrangler')];
    expect(wrangler.if).toBe(SWITCH_FIRST);
    const node = steps.find((step) => step.uses?.startsWith('actions/setup-node@'));
    expect(node.with.cache).toBe("${{ inputs.version == '' && 'pnpm' || '' }}");
    // The workspace root alone: no app, no browser.
    expect(wrangler.run).toBe('pnpm install --frozen-lockfile --filter .');
  });

  it('gives a rollback what its check needs after the switch', () => {
    // Why: without this the live check of every rollback would be red.
    const [goLive, install, browser, live] = [
      'Go live',
      'Install dependencies after the switch',
      'Install the browser after the switch',
      'Check the live site',
    ].map(indexOf);
    expect([goLive, install, browser, live]).toEqual([goLive, goLive + 1, goLive + 2, goLive + 3]);
    for (const [after, first] of [
      [install, 'Install dependencies'],
      [browser, 'Install the browser'],
    ]) {
      expect(steps[after].if).toBe(SWITCH_FIRST);
      expect(steps[after].run).toBe(steps[indexOf(first)].run);
      expect(steps[after]['working-directory']).toBe(steps[indexOf(first)]['working-directory']);
    }
  });

  it('builds, uploads and checks the preview before a build goes live', () => {
    // Why: a build that switches before its check puts an unproven site online.
    const order = [
      'Install dependencies',
      'Install the browser',
      'Build',
      'Upload',
      'Check the preview',
      'Go live',
      'Check the live site',
    ].map(indexOf);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    for (const name of ['Install dependencies', 'Install the browser', 'Check the preview']) {
      expect(steps[indexOf(name)].if, name).toBe(CHECK_FIRST);
      expect(steps[indexOf(name)], name).not.toHaveProperty('continue-on-error');
    }
  });

  it('asks the preview and the live site for the files of a build', () => {
    // Why: a rollback has no build folder; a build without this argument would
    // miss a file that a page loads only later.
    expect(job.env.BUILT_SITE).toBe("${{ inputs.version == '' && 'dist-site' || '' }}");
    for (const name of ['Check the preview', 'Check the live site']) {
      expect(steps[indexOf(name)].run, name).toMatch(
        /node scripts\/check-site\.mjs "\$(PREVIEW|SITE)" \$\{BUILT_SITE:\+"\$BUILT_SITE"\}/,
      );
    }
  });

  describe('when bot protection answers at the live address', () => {
    /** Runs the live check with a `node` that gives these exit codes in turn. */
    const run = (codes, { preview = 'success', switched = 'success' } = {}) => {
      const folder = mkdtempSync(join(tmpdir(), 'live-check-'));
      try {
        const at = (name) => join(folder, name);
        writeFileSync(at('codes'), codes.map((code) => `${code}\n`).join(''));
        writeFileSync(at('sleep'), '#!/bin/bash\n', { mode: 0o755 });
        writeFileSync(
          at('node'),
          `#!/bin/bash\necho "asked $2"\ncode=$(head -n1 '${at('codes')}')\nsed -i 1d '${at('codes')}'\nexit "$code"\n`,
          { mode: 0o755 },
        );
        const { status, stdout } = spawnSync(
          'bash',
          ['-e', '-o', 'pipefail', '-c', steps[indexOf('Check the live site')].run],
          {
            env: {
              PATH: `${folder}${delimiter}${process.env.PATH}`,
              GITHUB_OUTPUT: at('output'),
              SITE: 'https://live.test',
              PREVIEW: 'https://preview.test',
              PREVIEW_CHECK: preview,
              SWITCHED: switched,
            },
            encoding: 'utf8',
          },
        );
        return {
          status,
          asked: Array.from(stdout.matchAll(/^asked (.*)$/gm), ([, address]) => address),
          warns: /^::warning::/m.test(stdout),
        };
      } finally {
        rmSync(folder, { recursive: true });
      }
    };

    it('ends green with a warning after a good preview and a confirmed switch', () => {
      // Why: a run that is red every time hides the one that is really broken.
      expect(run([EXIT_BLOCKED])).toEqual({
        status: 0,
        asked: ['https://live.test'],
        warns: true,
      });
      expect(steps[indexOf('Check the preview')].id).toBe('preview');
      expect(steps[indexOf('Check the live site')].env).toMatchObject({
        PREVIEW_CHECK: '${{ steps.preview.outcome }}',
        SWITCHED: '${{ steps.switch.outcome }}',
      });
      // The switch step fails unless the new version is the only one live.
      expect(steps[indexOf('Go live')].run).toMatch(/jq -e .*length == 1 and .*version_id == \$id/);
      expect(steps[indexOf('Go live')]).not.toHaveProperty('continue-on-error');
    });

    it('checks the preview address of a rollback now, and is red when that is bad', () => {
      // Why: a rollback switches before any check, so nothing else has proven it.
      const rollback = { preview: 'skipped' };
      const asked = ['https://live.test', 'https://preview.test'];
      expect(run([EXIT_BLOCKED, 0], rollback)).toEqual({ status: 0, asked, warns: true });
      expect(run([EXIT_BLOCKED, 1], rollback)).toEqual({ status: 1, asked, warns: false });
      expect(run([EXIT_BLOCKED, EXIT_BLOCKED], rollback).status).toBe(EXIT_BLOCKED);
    });

    it('stays red for every other result, and without a confirmed switch', () => {
      // Why: the way out is for a challenge alone, never for a broken site.
      expect(run([1])).toMatchObject({ status: 1, warns: false });
      expect(run([EXIT_BLOCKED], { switched: 'failure' }).status).toBe(EXIT_BLOCKED);
      expect(run([0])).toMatchObject({ status: 0, warns: false });
    });
  });

  it('says how to go back when a run fails or is cut off after the switch', () => {
    // Why: a cancelled or timed-out run leaves the new version live unchecked,
    // and a rollback started meanwhile waits behind a run that hangs.
    const hint = steps[indexOf('Say how to go back')];
    expect(hint.if).toBe(
      "(failure() || cancelled()) && steps.switch.outcome != 'skipped' && steps.switch.outcome != ''",
    );
    expect(hint.run).toMatch(/gh run cancel.*gh workflow run deploy-site\.yml -f version=/s);
  });

  it('limits every step, and the job above the sum of them', () => {
    // Why: at the job's limit the runner cuts off whatever runs, the way back
    // included; a step's own limit leaves the steps after it their time.
    for (const step of steps) {
      expect(step['timeout-minutes'], step.name ?? step.uses).toBeGreaterThan(0);
    }
    const sum = steps.reduce((total, step) => total + step['timeout-minutes'], 0);
    expect(job['timeout-minutes']).toBeGreaterThan(sum);
  });
});
