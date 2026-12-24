// Repo-meta test: the two copies of `mulberry32` are the same code.
//
// WHY THERE ARE TWO AT ALL. `GpsPlusSlamJs_Osm` does not depend on
// `gps-plus-slam-app-framework` (the framework depends on it), so it cannot
// import the framework's generator and keeps a copy.
//
// Whitespace is normalised away, because the packages' prettier settings
// differ; the rest must be equal.

import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The code of `mulberry32` in `file`, without its formatting. */
function generatorCode(file) {
  const source = readFileSync(resolve(repoRoot, file), 'utf8').replace(/\r\n/g, '\n');
  const found = /^export function mulberry32\([\s\S]*?^\}$/m.exec(source);
  if (!found) throw new Error(`${file} has no exported mulberry32`);
  return found[0].replace(/\s+/g, '');
}

describe('the mulberry32 copies', () => {
  it('carry the same code', () => {
    // Why this test matters: the sequence is a contract of both packages. A
    // step changed in one copy alone would give two generators under one name.
    // If this fails, make the same change in both files.
    expect(generatorCode('GpsPlusSlamJs_Osm/src/utils/mulberry32.ts')).toBe(
      generatorCode('GpsPlusSlamJs_AppFramework/src/utils/mulberry32.ts'),
    );
  });
});
