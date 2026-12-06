# Link trust records after the proxy rewrite: one-time migration follow-up

- **What changed:** `normalizeShareUrl` in the AppFramework (`storage/share-link`) now rewrites the absolute production proxy address `https://gps.csutil.com/api/drive-proxy?id=<id>` to the configured proxy base, `<base>?id=<id>`. On a deployment the base is relative, `/api/drive-proxy`. The rewritten address keeps only `id`.
- **Why no migration ships with it:** old tours need no migration; format and key changes ship without migration code. This note records what a migration would cover, should one be wanted.
- **What it does to link trust:** `archive-open.ts` keys a link's trust record with `linkTrustKey(opened.archive.url)`, so a record stored under the absolute address is not found after the update.
  - `judgeTrust` in `tour-trust.ts` raises no warning for a key with no record, and `nextRecord` then stores what was just observed.
  - So an open whose trust rests only on the link starts from no record after the update: whatever the old record would have warned about is not warned about on that open.
- **What it does to the archive cache:** an archive cached under the absolute address is not found under the rewritten key. Online it is downloaded once more; offline the open fails until that download. The old entry stays orphaned in storage.
- **Drafts are unaffected** (a link opened in the editor is keyed by `fileKeyOf`, `tour-session.ts:455`).
- **The migration, when wanted:**
  - For a trust key `link:/api/drive-proxy?id=X` with no record, read `link:<PRODUCTION_DRIVE_PROXY_URL>?id=X` once (the constant lives in the AppFramework's `utils/drive-proxy-url`), use it as the existing record, and store it under the new key.
  - The same predecessor lookup serves the cache (read the old absolute entry when the new one is missing, under the usual size limits and revalidation).
  - It is not lossless: an old record or entry is missed when its URL carried more query parameters than `id`, or spelled the id percent-encoded (`id=%61bc` where the rewrite gives `id=abc`); those still start from no record or a fresh download.
  - Tests to write first:
    - a record stored under the absolute key raises `source-key-changed` on the first link-only open under the relative key when the signer differs, and `source-lost-signature` when the tour is now unsigned;
    - the same record raises nothing when the signer matches, and is then found under the new key;
    - a key with no predecessor still behaves as trust-on-first-use;
    - an archive cached under the absolute key opens offline under the relative one.
