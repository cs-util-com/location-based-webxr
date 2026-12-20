# tour-signing-fixture.ts

Tests use `test-utils/tour-signing-fixture` to build real store-mode ZIPs.
`buildListedTourFixture(files, options?)` hashes decompressed entries read
back through the capped reader. It returns the ZIP, entries, manifest and
its exact text. Options set the wrapping folder, series id, version, links
and recovery key commitment.

`generateFixtureKey()` creates a fresh Ed25519 key pair and returns the
private key and public did:key. `signManifestText(text, key, context?)`
returns the signature file text. `buildSignedTourFixture(files, key, options?)`
adds that file and returns its text as `signatureText`. The signature uses
`options.context` or the tour prefix. Callers supply valid fixture data.
ZIP, manifest and WebCrypto errors propagate to the test.

```ts
const key = await generateFixtureKey();
const { zip } = await buildSignedTourFixture({ 'data.txt': 'data' }, key);
```

Covered by `ar/tour-integrity.test.ts` and the Tour Viewer session tests.
