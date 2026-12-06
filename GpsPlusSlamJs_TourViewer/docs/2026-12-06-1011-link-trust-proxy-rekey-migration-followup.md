# Link trust records after the proxy rewrite: one-time migration follow-up

- **What changed:** `normalizeShareUrl` in the AppFramework (`storage/share-link`) now rewrites the absolute production proxy address `https://gps.csutil.com/api/drive-proxy?id=<id>` to the configured proxy base, `<base>?id=<id>`. On a deployment the base is relative, `/api/drive-proxy`.
- **What it does to link trust:** `archive-open.ts` keys a link's trust record with `linkTrustKey(opened.archive.url)`, so a record stored under the absolute address is not found after the update.
  - `recordSight` in `tour-trust.ts` raises no warning when no record exists, and `nextRecord` then pins the key just observed.
  - So the first open after the update is a silent trust-on-first-use. If the archive's signing key changed in the meantime, the `source-key-changed` warning is suppressed once for that source.
  - The AppFramework CHANGELOG names this effect; this PR writes no migration.
- **The migration, when wanted:** it is cheap and lossless.
  - For a key `link:/api/drive-proxy?id=X` with no record, the predecessor is `link:<PRODUCTION_DRIVE_PROXY_URL>?id=X` (the constant lives in the AppFramework's `utils/drive-proxy-url`).
  - Read the predecessor once when the new key is absent, use it as the existing record, and store it under the new key.
  - Tests to write first:
    - a record stored under the absolute key raises `source-key-changed` on the first open under the relative key when the signing key differs;
    - the same record raises nothing when the key matches, and is then found under the new key;
    - a key with no predecessor still behaves as trust-on-first-use.
- **Related records with no migration either:** editor drafts (`draftKeyForTour`, keyed on the archive address) are orphaned, not destroyed; the archive cache downloads the archive once more. Neither weakens a safety check, so they need no migration of their own.
