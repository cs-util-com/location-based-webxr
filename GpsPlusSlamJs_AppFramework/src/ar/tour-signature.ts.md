# tour-signature.ts

**Purpose:** `manifest.sig.json` - an Ed25519 signature over the EXACT
bytes of a tour's `manifest.json` by the key its `author` names as a
`did:key`, verified with WebCrypto.
Key creation, signing and export for creators are not part of this module.

## Public API

- `TOUR_SIGNATURE_CONTEXT = "tour-kit manifest.json signature v1\n"` - a
  format constant: what is signed is these UTF-8 bytes followed by the
  manifest file's bytes as stored (`signedMessage(manifestBytes)`).
- `parseManifestSignature(text): ManifestSignature` - `{ formatVersion: 1,
alg: "Ed25519", author: <Ed25519 did:key>, sig: <64 bytes, unpadded
base64url> }`; unknown fields ignored. Throws `TourIntegrityError`:
  `newer-format` for a format version above 1 or an algorithm other than
  Ed25519 (checked first: "made with a newer version of the app", never
  tampering), else `malformed-signature` (no
  format version, an algorithm that is not a name, a bad author or
  signature).
- `verifyManifestSignature(manifestBytes, signatureText, subtle?, context?)` ->
  `{ kind: "valid", author }` or `{ kind: "unsupported", author, reason }`;
  throws `TourIntegrityError` `malformed-signature` or `bad-signature`.
- `signedMessage(manifestBytes, context?)` returns the UTF-8 bytes of the
  context followed by the unchanged manifest bytes. Both functions use
  `TOUR_SIGNATURE_CONTEXT` by default. Choose the prefix from the expected
  format and pass it unchanged to `ar/tour-integrity` for every check.
  Another prefix than the signer's fails with `bad-signature` where the
  browser can check Ed25519, and reads `unsupported` where it cannot.
  - A context is a constant of the caller's format: one non-empty line
    ending in a newline, without a lone surrogate, else both throw
    `RangeError`. No such line is the
    start of another, so one signature cannot fit two formats.
  - `undefined` means the tour context: a caller that looks its context up
    has to treat a miss as an error itself.
- `assertSignatureContext(context): void` throws that `RangeError` on its own:
  `ar/tour-integrity` calls it before it reads an archive.
- `keyFingerprint(author): Promise<string>` - `"3f2a 91c0 77de 5b10 e4a9"`:
  the first 80 bits of the SHA-256 of the raw key, five groups of four hex
  digits, for people to compare (key creation adds a nickname). Rejects for a string
  that is not an Ed25519 did:key.

## Invariants & assumptions

- **The fingerprint's 80 bits.** It is compared
  by eye, so a look-alike key only has to match what is shown: 48 bits
  (the first build) is about 2^48 hashes, within reach of one GPU; 80 bits is
  about 2^80, out of reach. Reverses towards 128 bits if a well-funded
  attacker is in scope, and stops helping if visitors read only the first
  group or two (a key nickname is the answer there).
- **A format version.** `formatVersion` (1) is required, so a later
  format or algorithm is recognised as newer, not as a broken signature.
  No signature without it exists: signing arrives with key creation.

- **Exact bytes, a context prefix.** No JSON canonicalisation has to agree
  between writer and reader; the prefix keeps a tour signature from being
  valid for anything else the same key might sign (domain separation).
  A signature made without it does not verify (tested).
- **Three outcomes, never confused.** `valid` only after
  `crypto.subtle.verify` returned true for the key the `author` line names.
  A forged author line (a valid signature by another key) is
  `bad-signature`. `unsupported` - "cannot check the signature on this
  browser" - only when the browser has no Ed25519 (`NotSupportedError`) or
  no WebCrypto at all (an insecure context); it is never treated as valid.
  Any other failure (a key that does not import) is `bad-signature`.
- **Browser support (verified 2026-10-04).** MDN browser-compat-data
  (`api/SubtleCrypto.json`, entries `sign/verify/importKey/generateKey
.ed25519`): Chrome 137, Firefox 129, Safari 17; Chrome Android, Edge,
  Opera, Samsung Internet, WebView Android, Firefox Android and Safari iOS
  are listed as "mirror" of their engine, so `verify` works on Chrome
  Android from 137. caniuse (`mdn-api_subtlecrypto_verify_ed25519`)
  shows the current releases as supported (Chrome Android 154, Samsung
  Internet 30, Firefox Android 157, Safari iOS 17.0+); it lists only the
  latest Android version. Safari signs with randomised (not RFC 8032
  deterministic) signatures - irrelevant to verification.
  - Where Ed25519 is missing (an older browser), `importKey` rejects with
    `NotSupportedError`; that is the `unsupported` path.
- **The core library's license key** also
  verifies Ed25519, through a bundled library; the tour kit uses WebCrypto
  so it adds no dependency.

## Sources

- MDN browser-compat-data, `api/SubtleCrypto.json`:
  https://github.com/mdn/browser-compat-data/blob/main/api/SubtleCrypto.json
- MDN, SubtleCrypto.verify():
  https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/verify
- caniuse, SubtleCrypto verify Ed25519:
  https://caniuse.com/mdn-api_subtlecrypto_verify_ed25519
- W3C CCG did:key v0.9: https://w3c-ccg.github.io/did-key-spec/ (see
  `utils/did-key.ts.md`).

## Examples

```ts
const verdict = await verifyManifestSignature(manifestBytes, sigText);
if (verdict.kind === 'valid') show(await keyFingerprint(verdict.author));
```

## Tests

`tour-signature.test.ts` pins the literal tour prefix including its newline
and the UTF-8 bytes of a custom prefix, and the refusal of contexts that are
empty, have no newline at the end, span two lines or hold a lone surrogate.

`tour-signature.test.ts` (real WebCrypto Ed25519 in Node): a valid
signature; other bytes, a forged author line and a signature without the
context prefix are bad; any single flipped byte of the manifest or of the
signature fails (properties); a browser without Ed25519 and a page
without WebCrypto read `unsupported`, a `DataError` reads bad; the parser's
refusals (no format version, a non-numeric one, a non-name algorithm);
newer formats and unknown algorithms read `newer-format`; the
fingerprint's 80-bit shape and stability.
