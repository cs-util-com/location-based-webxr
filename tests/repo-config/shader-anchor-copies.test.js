// Repo-meta test: the two copies of `insertAfterAnchor` are the same code.
//
// WHY THERE ARE TWO AT ALL. `GpsPlusSlamJs_Osm` does not depend on
// `gps-plus-slam-app-framework` (the framework depends on it), so it cannot
// import the framework's helper and keeps a copy.
//
// WHY IT COMPARES ONE FUNCTION. The framework's file also holds
// `chainShaderPatch`, which the OSM package does not need. Comments,
// whitespace and trailing commas are normalised away, because the packages'
// prettier settings differ; the rest, the error text included, must be equal.

import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The code of `insertAfterAnchor` in `file`, without its formatting. */
function helperCode(file) {
  const source = readFileSync(resolve(repoRoot, file), 'utf8').replace(/\r\n/g, '\n');
  const found = /^export function insertAfterAnchor\([\s\S]*?^\}$/m.exec(source);
  if (!found) throw new Error(`${file} has no exported insertAfterAnchor`);
  return found[0]
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s+/g, '')
    .replace(/,\)/g, ')');
}

describe('the insertAfterAnchor copies', () => {
  it('carry the same code', () => {
    // Why this test matters: a check or an error text changed in one copy
    // alone would leave the other package with the old promise. If this
    // fails, make the same change in both files.
    expect(helperCode('GpsPlusSlamJs_Osm/src/three/shader-anchor.ts')).toBe(
      helperCode('GpsPlusSlamJs_AppFramework/src/utils/chain-shader-patch.ts'),
    );
  });
});
