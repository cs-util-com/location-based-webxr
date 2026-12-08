import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join, relative } from 'node:path';

/**
 * The EXPERIMENTAL burst photo lab is reached by typing its URL. It must
 * not be reachable from the recorder, must not pull its code into the
 * recorder's bundle, must not send or store anything, and must be built so
 * it exists on a deployed preview.
 */

const PAGE = 'experimental-burst-photo-lab.html';
const labDir = dirname(fileURLToPath(import.meta.url));
const srcDir = resolve(labDir, '..');
const appRoot = resolve(srcDir, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.ts$/.test(entry.name) ? [full] : [];
  });
}

describe('the burst photo lab is isolated from the recorder', () => {
  // Why this matters: a link would put an experiment one tap away in the
  // app people record with. The pages are listed from disk, so a new page
  // is covered too.
  it('is linked from no other page of the app', () => {
    const pages = readdirSync(appRoot).filter(
      (name) => name.endsWith('.html') && name !== PAGE
    );
    expect(pages).toContain('index.html');
    for (const page of pages) {
      expect(readFileSync(resolve(appRoot, page), 'utf8')).not.toContain(
        'experimental-burst-photo-lab'
      );
    }
  });

  // Why this matters: an import from the app side would run the
  // experiment's code inside a real recording session.
  it('is imported by nothing outside src/experimental-burst-lab/', () => {
    const offenders = sourceFiles(srcDir)
      .filter((file) => !file.startsWith(labDir))
      .filter((file) =>
        /experimental-burst-lab/.test(readFileSync(file, 'utf8'))
      )
      .map((file) => relative(appRoot, file));
    expect(offenders).toEqual([]);
  });

  // Why this matters: the burst shows whatever the camera saw; it leaves
  // the phone only through Save burst, which the user sends.
  it('contains no way to send or store anything', () => {
    const strip = (s: string) =>
      s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const forbidden =
      /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage|indexedDB)\b/;
    const files = [
      ...sourceFiles(labDir).filter((f) => !/\.test\.ts$/.test(f)),
      resolve(appRoot, PAGE),
    ];
    for (const file of files) {
      const match = forbidden.exec(strip(readFileSync(file, 'utf8')));
      expect(match?.[0], relative(appRoot, file)).toBeUndefined();
    }
  });

  // Why this matters: only a bundler entry is built, so only then does the
  // page exist on a deployed preview, the one place it is used.
  it('is a build entry of the recorder app', () => {
    const config = readFileSync(
      resolve(appRoot, 'config/vite.config.ts'),
      'utf8'
    );
    expect(config).toContain(PAGE);
  });
});
