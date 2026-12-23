# `licensing/index.ts`

## Purpose

Public barrel for the AppFramework's licensing surface. Re-exports the
bundled `COMMUNITY_LICENSE_KEY` so consumers of
`gps-plus-slam-app-framework/licensing` keep a stable import path even
though the constant itself now lives in the core library.

## Public API

- `COMMUNITY_LICENSE_KEY: string`: the free key that is built into
  `gps-plus-slam-js`, re-exported from its `community-license-key` entry.
  `createSlamAppStore` uses it by default, so an app needs no license setup;
  its `licenseKey` option is optional and only needed if you have your own
  key. Code that builds the library's store itself passes the key, as in the
  example below.

## Invariants & assumptions

- Source of truth is the core lib (`gps-plus-slam-js`). Re-signing
  happens in that repo's CI; the AppFramework just re-exports.
- The AppFramework's `prepublishOnly` runs
  `verify:community-key-lifetime` against the resolved core-lib copy as
  defense-in-depth.

## Examples

```ts
import { COMMUNITY_LICENSE_KEY } from 'gps-plus-slam-app-framework/licensing';
import { createGpsSlamStore } from 'gps-plus-slam-js';

const store = createGpsSlamStore({ licenseKey: COMMUNITY_LICENSE_KEY });
```

## Tests

- `src/state/create-slam-app-store.license-key.test.ts` — exercises the default-license
  path through `createSlamAppStore`.
- `src/test-setup.ts` — calls `validateLicenseKey(COMMUNITY_LICENSE_KEY)`
  when a test that needs a licensed export imports it first, so those tests
  implicitly prove this re-export resolves and the token is currently valid.
