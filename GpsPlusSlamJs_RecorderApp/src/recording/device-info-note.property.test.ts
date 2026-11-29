/**
 * Why these properties matter: the URL part of the device-info note is a
 * privacy boundary. Whatever a link carries (campaign ids, payloads, typos),
 * only the apps' own flags may keep a value in a recording, and the note
 * must stay flat and bounded.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';

import {
  URL_PARAM_VALUE_ALLOW_LIST,
  describeUrlParams,
} from './device-info-note';

const SECRET = 'zz-secret-value-zz';

const paramName = fc.oneof(
  fc.constantFrom(...URL_PARAM_VALUE_ALLOW_LIST),
  fc.stringMatching(/^[a-zA-Z_][a-zA-Z0-9_-]{0,20}$/)
);

describe('describeUrlParams (properties)', () => {
  it('keeps a value only for an allowed name, and stays flat and bounded', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(paramName, fc.boolean()), { maxLength: 30 }),
        (entries) => {
          const params = new URLSearchParams();
          for (const [name, secret] of entries) {
            params.append(name, secret ? SECRET : '1');
          }
          const detail = describeUrlParams(`?${params.toString()}`);

          for (const value of Object.values(detail)) {
            expect(value === null || typeof value === 'string').toBe(true);
          }
          const valueNames = Object.keys(detail)
            .filter((key) => key.startsWith('url:'))
            .map((key) => key.slice(4));
          expect(
            valueNames.filter((name) => !URL_PARAM_VALUE_ALLOW_LIST.has(name))
          ).toEqual([]);
          const others = detail['urlOtherParams'];
          const otherNames =
            typeof others === 'string' ? others.split(',') : [];
          expect(otherNames.length).toBeLessThanOrEqual(13);
          expect(otherNames).not.toContain(SECRET);
          // An allowed flag given twice keeps its last value.
          const lastValue = new Map(entries);
          const allowedSecret = [...lastValue].some(
            ([name, secret]) => secret && URL_PARAM_VALUE_ALLOW_LIST.has(name)
          );
          // A secret value appears only where an allowed flag carried it.
          expect(JSON.stringify(detail).includes(SECRET)).toBe(allowedSecret);
        }
      ),
      { numRuns: 200 }
    );
  });
});
