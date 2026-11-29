// Repo-meta test: the Osm package's npm identity and its release workflow
// (.github/workflows/publish-osm-h3.yml).
//
// Why this test matters: the package is published as `osm-h3` through npm
// Trusted Publishing, and every part of that chain fails late and quietly.
// npm matches the OIDC token against the workflow FILENAME registered on
// npmjs.com, so a renamed file or a missing `id-token: write` only shows up
// as a 404 on the real publish. A tag filter that also matched
// `app-framework@` tags would publish the wrong package on a framework
// release. And the name carries the OSM mark, which the OSMF trademark policy
// (section 3.3.6) permits for a package that works with OSM data only together
// with the section 2.2 disclaimer in its README. A `.github/**` change is
// checked locally only by tests like this one.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { readTracked, trackedFiles } from './tracked-tree.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => readFileSync(join(ROOT, file), 'utf8');

const PACKAGE_DIR = 'GpsPlusSlamJs_Osm';
const WORKFLOW_FILE = '.github/workflows/publish-osm-h3.yml';
const TAG_PREFIX = 'osm-h3@';

const manifest = JSON.parse(read(`${PACKAGE_DIR}/package.json`));
const workflow = parse(read(WORKFLOW_FILE));
const job = workflow.jobs.publish;
const runOf = (name) => job.steps.find((s) => s.name === name)?.run ?? '';

describe('osm-h3 package identity', () => {
  it('is named osm-h3 and is publishable', () => {
    expect(manifest.name).toBe('osm-h3');
    expect(manifest.private).toBeUndefined();
    expect(manifest.repository.directory).toBe(PACKAGE_DIR);
  });

  it('every workspace dependent asks for osm-h3, none for the old name', () => {
    const workspace = read('pnpm-workspace.yaml');
    const dirs = [...workspace.matchAll(/^\s+-\s+(GpsPlusSlamJs_\w+)\s*$/gm)].map((m) => m[1]);
    expect(dirs).toContain(PACKAGE_DIR);
    for (const dir of dirs) {
      const pkg = JSON.parse(read(`${dir}/package.json`));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
      expect(Object.keys(deps), dir).not.toContain('gps-plus-slam-osm');
    }
  });

  // Why: no file of the package may still send or expect the old name (a
  // User-Agent is how an Overpass operator tells clients apart, so two names for
  // one client mislead them). The CHANGELOG names it on purpose, and the other
  // two `gps-plus-slam-osm-*` packages are different packages.
  it('no file of the package uses the old name, outside the CHANGELOG', () => {
    const OLD_NAME = /gps-plus-slam-osm(?!-tiles|-demo)/;
    const offenders = [];
    const walk = (dir) => {
      for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) {
          if (!['node_modules', 'dist', 'coverage'].includes(entry.name)) walk(path);
        } else if (path !== `${PACKAGE_DIR}/CHANGELOG.md` && OLD_NAME.test(read(path))) {
          offenders.push(path);
        }
      }
    };
    walk(PACKAGE_DIR);
    expect(offenders).toEqual([]);
  });

  // Why: a consumer can still name the old package where no build resolves it:
  // a JSDoc `import("...")` type in a JavaScript test harness is not
  // type-checked, so it keeps the old name silently after a rename and only
  // misleads the next reader. The check spans every tracked code file of the
  // tree, matching the name as a quoted module specifier (this file names it on purpose).
  it('no tracked code file anywhere imports the old name', () => {
    const OLD_SPECIFIER = /["']gps-plus-slam-osm(?!-tiles|-demo)[/"']/;
    const offenders = trackedFiles()
      .filter((file) => /\.(ts|tsx|js|mjs|cjs)$/.test(file))
      .filter((file) => file !== 'tests/repo-config/osm-h3-release.test.js')
      .filter((file) => OLD_SPECIFIER.test(readTracked(file)));
    expect(offenders).toEqual([]);
  });

  // Why: package.json declares Apache-2.0, and that licence asks for its text to
  // travel with every copy. npm would pack a LICENSE file by itself, but naming it
  // in `files` keeps the tarball's content visible in one place.
  it('ships the root Apache-2.0 LICENSE text', () => {
    expect(manifest.license).toBe('Apache-2.0');
    expect(manifest.files).toContain('LICENSE');
    expect(read(`${PACKAGE_DIR}/LICENSE`)).toBe(read('LICENSE'));
  });

  it('the README carries the OSMF trademark disclaimer (policy section 2.2)', () => {
    const readme = read(`${PACKAGE_DIR}/README.md`);
    expect(readme.split('\n')[0]).toBe('# osm-h3');
    expect(readme).toContain(
      'This project is not endorsed by or affiliated with the OpenStreetMap Foundation.'
    );
  });
});

describe('publish-osm-h3 workflow', () => {
  it('runs on a published release and only for osm-h3@ tags', () => {
    expect(Object.keys(workflow.on)).toEqual(['release']);
    expect(workflow.on.release.types).toEqual(['published']);
    expect(job.if).toBe(`startsWith(github.event.release.tag_name, '${TAG_PREFIX}')`);
  });

  it('grants exactly what Trusted Publishing needs', () => {
    expect(workflow.permissions).toEqual({ contents: 'read', 'id-token': 'write' });
    // GitHub-hosted only: npm does not accept OIDC from self-hosted runners.
    expect(job['runs-on']).toBe('ubuntu-latest');
    // A job environment changes the OIDC claims npm matches against.
    expect(job.environment).toBeUndefined();
  });

  it('checks out the tag and refuses a tag that disagrees with package.json', () => {
    const checkout = job.steps.find((s) => String(s.uses).startsWith('actions/checkout@'));
    expect(checkout.with.ref).toBe('${{ github.event.release.tag_name }}');
    const verify = job.steps.find((s) => s.name === 'Verify tag matches package.json version');
    expect(verify['working-directory']).toBe(PACKAGE_DIR);
    expect(verify.run).toContain(`${TAG_PREFIX}$(node -p "require('./package.json').version")`);
    expect(verify.run).toContain('exit 1');
    // The tag reaches the shell as data, never pasted into the script.
    expect(verify.env.TAG).toBe('${{ github.event.release.tag_name }}');
    expect(verify.run).toContain('"$TAG"');
  });

  // Why: npm lets a new trusted-publisher entry wait only 2 days for its first
  // publish before it expires, and the entry can only be made once the package
  // exists. Someone setting up the first release reads the README or this
  // header, so both must say it.
  it('the README and the workflow header say how the first release goes', () => {
    const readme = read(`${PACKAGE_DIR}/README.md`);
    const releasing = readme.slice(readme.indexOf('## Releasing'), readme.indexOf('## License'));
    const header = read(WORKFLOW_FILE).split('\non:')[0];
    for (const text of [releasing, header]) {
      expect(text).toMatch(/first version is published by hand/);
      expect(text).toMatch(/2 days/);
    }
  });

  it('publishes the Osm package with pnpm and no token', () => {
    const publish = job.steps.find((s) => s.name === 'Publish osm-h3');
    expect(publish['working-directory']).toBe(PACKAGE_DIR);
    expect(publish.run).toContain('pnpm publish --access public --no-git-checks');
    expect(JSON.stringify(job)).not.toMatch(/NODE_AUTH_TOKEN|NPM_TOKEN/);
    expect(runOf('Install')).toBe('pnpm install --frozen-lockfile');
  });

  it('pins every action to a commit sha, like publish.yml', () => {
    for (const step of job.steps.filter((s) => s.uses)) {
      expect(step.uses, step.uses).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    }
  });
});
