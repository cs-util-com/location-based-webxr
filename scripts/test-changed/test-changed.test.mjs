// Why this test matters: select.test.mjs proves the gate's decisions on plain
// values, not the shell around them: what the shell feeds them from git and
// the command line, that a refused run exits 2 before it queues, and that a
// dry run queues for nothing and runs nothing. Without that exit a merge
// passes as a green gate that checked no package.
//
// Each case here starts the real command, which starts several git processes
// of its own, and a process start takes seconds on a busy machine. So a case
// belongs here only when the wiring is what it checks; every other one goes to
// select.test.mjs. The repository is built once, whole: a case only checks out
// the branch it needs, so the cases run in any order.
//
// The script finds its root from its own path, so these run a copy of it in a
// throwaway repository. A run that wrongly goes on stops short: no slot, and
// no pnpm script exists there.
import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { graphDependents } from './graph-dependents.mjs';
import { parseWatchLine, watchLine } from '../test-timing/stall-watch.mjs';

const SCRIPTS_DIR = fileURLToPath(new URL('..', import.meta.url));

describe('test-changed in a git workspace', { timeout: 60_000 }, () => {
  const framework = 'GpsPlusSlamJs_AppFramework';
  const globe = 'GpsPlusSlamJs_Globe';
  const atmosphere = framework + '/src/visualization/atmosphere';
  const shader = atmosphere + '/atmosphere-glsl.ts';
  const pin = globe + '/src/globe-pass-shaders.test.ts';
  const REFUSED = 'HEAD is a merge commit and nothing is uncommitted';
  const fast = { CI: '1', VITEST_MAX_WORKERS: '4', GATE_SKIP_BROWSER_STAGES: '1' };
  /** @type {string} */
  let repo;
  /** The commit every branch forks from. */
  let base = '';
  let branch = 'base';

  /** @param {string[]} args @param {string} [input] */
  const git = (args, input) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      input,
      // Piped, so a failing git says why in the error.
      stdio: 'pipe',
    });

  /** @param {string} name */
  const checkout = (name) => {
    if (branch === name) return;
    git(['checkout', name]);
    branch = name;
  };

  /**
   * @param {Record<string, string>} env
   * @param {string[]} args
   */
  const run = (env, ...args) => {
    const result = spawnSync(
      process.execPath,
      [path.join(repo, 'scripts', 'test-changed', 'test-changed.mjs'), ...args],
      {
        cwd: repo,
        encoding: 'utf8',
        timeout: 20_000,
        env: { ...process.env, GATE_SLOT_DIR: 'off', ...env },
      },
    );
    return { status: result.status, out: `${result.stdout}${result.stderr}` };
  };

  /**
   * One commit for `git fast-import`, which writes the whole history in a
   * single process.
   * @param {string} ref
   * @param {string | null} from - null goes on from the commit before on `ref`
   * @param {Record<string, string>} files
   * @param {string} [merged] - a second parent; `files` then holds what it brings in
   */
  const commit = (ref, from, files, merged) => {
    const data = (/** @type {string} */ text) => `data ${Buffer.byteLength(text)}\n${text}\n`;
    return [
      `commit ${ref}\ncommitter t <t@t> 0 +0000\n`,
      data(ref),
      from ? `from ${from}\n` : '',
      merged ? `merge ${merged}\n` : '',
      ...Object.entries(files).map(([file, text]) => `M 100644 inline ${file}\n${data(text)}`),
      '\n',
    ].join('');
  };

  // The describe's timeout covers its tests only; a hook keeps vitest's 10 s
  // default, which a loaded machine misses. Only what the CLI can import is
  // copied: no tests, sidecars or fixtures.
  beforeAll(() => {
    repo = mkdtempSync(path.join(os.tmpdir(), 'test-changed-merge-'));
    cpSync(SCRIPTS_DIR, path.join(repo, 'scripts'), {
      recursive: true,
      filter: (source) =>
        !/\.(test\.mjs|md)$/.test(source) && !source.includes('__test-fixtures__'),
    });
    mkdirSync(path.join(repo, 'Pkg'));
    // Keep the real import chain and package exports in the fixture.
    for (const file of [
      framework + '/package.json', globe + '/package.json',
      shader, atmosphere + '/sky-atmosphere.ts', globe + '/src/globe-ground-sky.ts', pin,
    ]) {
      cpSync(path.join(SCRIPTS_DIR, '..', file), path.join(repo, file));
    }
    const packages = ['Pkg', framework, globe].map((dir) => '  - ' + dir);
    writeFileSync(path.join(repo, 'pnpm-workspace.yaml'), ['packages:', ...packages, ''].join('\n'));
    writeFileSync(path.join(repo, 'Pkg', 'package.json'), '{"name":"pkg"}\n');
    git(['init', '--initial-branch=base']);
    git(['add', '.']);
    git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-m', 'base']);
    base = git(['rev-parse', 'HEAD']).trim();
    // A comment inside the GLSL changes the program the Globe pins.
    const source = readFileSync(path.join(repo, shader), 'utf8');
    const commented = source.replace(/(const SKY_FRAGMENT_GLSL[^\n]*\n)/, '$1// Sky colour.\n');
    const heads = 'refs/heads/';
    const remotes = 'refs/remotes/origin/';
    git(['fast-import', '--quiet'], [
      // main ends in a merge, where a fresh branch starts.
      commit(heads + 'landed', base, { 'Pkg/landed.txt': 'landed' }),
      commit(heads + 'main', base, { 'Pkg/landed.txt': 'landed' }, heads + 'landed'),
      // feature ends in a merge that is not on main.
      commit(heads + 'side', base, { 'Pkg/side.txt': 'side' }),
      commit(heads + 'feature', base, { 'Pkg/feature.txt': 'feature' }),
      commit(heads + 'feature', null, { 'Pkg/side.txt': 'side' }, heads + 'side'),
      // topic is pushed; sky was pushed before its last commit.
      commit(heads + 'topic', base, { 'Pkg/src/map.ts': 'src/map.ts' }),
      commit(heads + 'sky', base, { [shader]: commented }),
      `reset ${remotes}main\nfrom ${heads}main\n\n`,
      `reset ${remotes}topic\nfrom ${heads}topic\n\n`,
      `reset ${remotes}sky\nfrom ${base}\n\n`,
    ].join(''));
    // What `git push -u` leaves behind.
    appendFileSync(path.join(repo, '.git', 'config'), [
      '[remote "origin"]', '\turl = ./.git/remote.git', '\tfetch = +refs/heads/*:refs/remotes/origin/*',
      ...['topic', 'sky'].flatMap((name) => [
        `[branch "${name}"]`, '\tremote = origin', `\tmerge = refs/heads/${name}`,
      ]), '',
    ].join('\n'));
  }, 60_000);

  afterAll(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  // Why this matters: neither a clean checkout nor a push should hide a
  // committed source change from the package's lint stage. An ordinary commit
  // is not refused either.
  it('selects the committed package source of a pushed branch', () => {
    checkout('topic');
    const { status, out } = run(fast, '--dry-run');
    expect(status).toBe(0);
    expect(out).toContain('the full gate of Pkg');
    expect(out).toContain(`vs ${base}`);
    expect(out).not.toContain(REFUSED);
    expect(out).toContain('stage watchdog');
  });

  // Why this matters: a comment inside GLSL changes the program the Globe
  // pins. The fast gate's diff base must still reach that test after commit,
  // on a branch whose upstream does not have the commit yet.
  it('reaches the Globe shader pin from a committed framework shader comment', () => {
    checkout('sky');
    const { status, out } = run(fast, '--dry-run');
    expect(status).toBe(0);
    expect(out).toContain(`vs ${base}`);
    const reached = graphDependents({ root: repo, ref: base, changedDirs: [framework] });
    expect(reached.dirs).toContain(globe);
    expect(reached.impact?.tests).toContain(pin);
    expect(out).toContain('the full gate of ' + framework);
  });

  // Why this matters: git's own answers must reach the refusal, and the exit
  // code must come before the queue, where a run can wait for hours.
  it('refuses a clean merge with exit 2, before the machine slot', () => {
    checkout('feature');
    const { status, out } = run({});
    expect(status).toBe(2);
    expect(out).toContain(REFUSED);
    expect(out).not.toContain('stage watchdog');
  });

  // Why this matters: the refusal names `--ref` as the way out, so the value
  // on the command line must reach the selection.
  it('takes a named base instead of refusing', () => {
    checkout('feature');
    const { status, out } = run({}, '--ref', 'HEAD~1', '--dry-run');
    expect(status).toBe(0);
    expect(out).not.toContain(REFUSED);
    expect(out).toContain('vs HEAD~1 - changed Pkg');
  });

  // Why this matters: `--all` is the other way out. The waiter on a detached
  // gate (wait-gate.mjs) sizes its quiet window from the watchdog limit the
  // GATE states in its log, since the waiter's own shell may carry another
  // GATE_STALL_MIN. If the gate stopped writing that line, every wait would
  // silently fall back to its own environment.
  it('takes --all instead of refusing, and states its watchdog limit', () => {
    checkout('feature');
    const { status, out } = run({ GATE_STALL_MIN: '7' }, '--all', '--dry-run');
    expect(status).toBe(0);
    expect(out).not.toContain(REFUSED);
    expect(out).toContain('--all');
    expect(parseWatchLine(out)).toEqual({ minutes: 7 });
    // The same line for a watch that is off, without a second run.
    expect(parseWatchLine(watchLine({ GATE_STALL_MIN: 'off' }, { watched: true }))).toEqual({ off: true });
  });

  it('names a full cascade on a dry run of a root change, and runs nothing', () => {
    checkout('feature');
    const manifest = path.join(repo, 'package.json');
    writeFileSync(manifest, '{}\n');
    const { status, out } = run({}, '--dry-run');
    rmSync(manifest);
    expect(status).toBe(0);
    expect(out).toContain('full cascade');
    expect(out).not.toContain('test-changed: pnpm');
  });

  // Why this matters: a fresh branch off main sits on main's own merge, where
  // nothing was merged by the branch; and a dry run must not wait for, or
  // take, the slot other gates queue for.
  it('does not refuse a merge already on main, and takes no machine slot on a dry run', () => {
    checkout('main');
    const slots = path.join(repo, '..', `${path.basename(repo)}-slots`);
    const { status, out } = run({ GATE_SLOT_DIR: path.join(slots, 'gate') }, '--dry-run');
    const touched = existsSync(slots);
    rmSync(slots, { recursive: true, force: true });
    expect(status).toBe(0);
    expect(out).not.toContain(REFUSED);
    expect(out).toContain('stage watchdog');
    expect(touched).toBe(false);
  });
});
