import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { approxDistanceMetres } from './approx-distance.js';
import { approxDistanceMetres as fromProximity } from './h3-proximity.js';

describe('approx-distance', () => {
  // Why this test matters: a page that only measures a distance would load
  // the H3 library (0.5 MB) if this module imported it, directly or through
  // another module, and nothing else would show it.
  it('imports nothing, and is the function h3-proximity gives', () => {
    const source = readFileSync(
      new URL('./approx-distance.ts', import.meta.url),
      'utf8'
    );
    expect(source).not.toMatch(/^\s*(?:import|export)\b.*\bfrom\b/m);
    expect(fromProximity).toBe(approxDistanceMetres);
  });
});
