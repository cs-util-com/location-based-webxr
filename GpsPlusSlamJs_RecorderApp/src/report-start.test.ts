/**
 * The start of the error reports runs before anything else of the built page.
 *
 * Why this test matters: an error in code that runs earlier is never reported,
 * and the order in the source does not tell the order of the built chunks.
 *
 * @vitest-environment node
 */
import { fileURLToPath } from 'node:url';

import { build } from 'vite';
import { expect, it } from 'vitest';

import {
  builtChunks,
  reportStartOf,
} from '../../GpsPlusSlamJs_AppFramework/scripts/report-start-order.mjs';

it('starts the reports before any other code of the page', async () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const result = await build({
    root,
    configFile: `${root}config/vite.config.ts`,
    logLevel: 'silent',
    build: { write: false, minify: false },
  });
  expect(reportStartOf(builtChunks(result), 'main')).toEqual({
    starts: [expect.stringMatching(/\/src\/monitor-start\.ts$/)],
    foreign: [],
  });
}, 120_000);
