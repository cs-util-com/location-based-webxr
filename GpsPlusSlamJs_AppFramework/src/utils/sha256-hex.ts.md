# sha256-hex.ts

**Purpose:** lowercase hex, and the SHA-256 of bytes as lowercase hex via
WebCrypto - one copy. Its callers: the printed code's identity
(`qr-payload/qr-code-id.ts`, which keeps the first 12 hex digits), a
tour's file hashes and a signing key's fingerprint, and
the Tour Viewer's file-opened tour key (`tour-file-key.ts`, deep-imported
as `gps-plus-slam-app-framework/utils/sha256-hex`).

## Public API

- `bytesToHex(bytes: Uint8Array): string` - two lowercase digits a byte.
- `sha256Hex(data: Uint8Array | ArrayBuffer): Promise<string>` - 64 hex
  digits. Hashes only the bytes a view covers (it copies the view into a
  plain `ArrayBuffer`, which WebCrypto requires). Rejects where WebCrypto
  is missing (an insecure origin).

## Invariants & assumptions

- WebCrypto has no streaming digest, so the whole input is in memory: the
  callers hash one archive entry at a time, bounded by the per-entry
  cap (256 MiB; the largest real entry is 7.9 MB). A video above that
  would need a streaming hash.

## Examples

```ts
await sha256Hex(new TextEncoder().encode('abc')); // "ba7816bf..."
bytesToHex(Uint8Array.of(0, 255)); // "00ff"
```

## Tests

- `sha256-hex.test.ts` - the FIPS 180-2 vectors, a sub-view hashed alone,
  an ArrayBuffer input, and the hex padding. `qr-code-id.test.ts` covers
  the printed-code identity built on it.
