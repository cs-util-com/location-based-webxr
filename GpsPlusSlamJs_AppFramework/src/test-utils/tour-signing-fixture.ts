/**
 * TEST ONLY (imported by `*.test.ts` files alone, never by the app): builds
 * tour zips that carry a `manifest.json` (and optionally,
 * a `manifest.sig.json`) the way the format prescribes, so the verification
 * tests have honest fixtures. Never imported by production code and never
 * shipped in an app.
 *
 * The hashes are taken the way the READER takes them: the files are packed
 * into a zip first, then read back through zip.js and the capped reader
 * (`readZipEntryBlob`), and each entry's DECOMPRESSED bytes are hashed. A
 * fixture that hashed its input strings instead would agree with the
 * verifier by construction and prove nothing about the read path.
 */

import { ZipReader } from '@zip.js/zip.js';
import { signedMessage } from '../ar/tour-signature.js';
import {
  MANIFEST_SIGNATURE_ENTRY,
  serializeSignedTourManifest,
  SIGNED_MANIFEST_ENTRY,
  type SignedTourManifest,
  type TourFileRecord,
} from '../ar/tour-signed-manifest.js';
import { ByteSourceReader } from '../storage/zip-byte-source-reader.js';
import { LocalCacheByteSource } from '../storage/local-cache-byte-source.js';
import {
  writeStoreZip,
  type ZipEntryInput,
} from '../storage/pack-files-as-zip.js';
import {
  DecompressionBudget,
  listZipEntriesCapped,
  readZipEntryBlob,
} from '../storage/capped-zip-entries.js';
import { ed25519PublicKeyToDidKey } from '../utils/did-key.js';
import { encodeBase64Url } from '../utils/qr-payload/base64url.js';
import { sha256Hex } from '../utils/sha256-hex.js';

export interface TourFixtureOptions {
  /** A wrapping folder for every entry (`"mytour/"`), as a re-zip makes. */
  readonly wrap?: string;
  /** The signature prefix for signed fixtures. */
  readonly context?: string;
  readonly seriesId?: string;
  readonly version?: number;
  readonly links?: SignedTourManifest['links'];
  readonly recoveryKeyCommitment?: string;
}

export interface TourFixture {
  /** The finished archive. */
  readonly zip: Blob;
  /** Every entry of `zip`, in order - re-pack a changed copy of it (with
   *  `writeStoreZip`) to build a tampered archive around the same
   *  manifest. */
  readonly entries: readonly ZipEntryInput[];
  readonly manifest: SignedTourManifest;
  /** The exact bytes of `manifest.json` as stored. */
  readonly manifestText: string;
}

/** The decompressed bytes of every file entry, read the reader's way. */
async function readBack(zip: Blob): Promise<Map<string, Uint8Array>> {
  const reader = new ZipReader(
    new ByteSourceReader(new LocalCacheByteSource(zip))
  );
  try {
    const budget = DecompressionBudget.forArchive(zip.size);
    const out = new Map<string, Uint8Array>();
    for (const entry of await listZipEntriesCapped(reader)) {
      if (entry.directory) continue;
      const blob = await readZipEntryBlob(
        entry,
        budget,
        'application/octet-stream'
      );
      out.set(entry.filename, new Uint8Array(await blob.arrayBuffer()));
    }
    return out;
  } finally {
    await reader.close();
  }
}

/**
 * A tour zip of `files` (names relative to the tour folder) plus a
 * `manifest.json` listing each one's SHA-256 and size, unsigned.
 */
export async function buildListedTourFixture(
  files: Readonly<Record<string, string | Uint8Array>>,
  options: TourFixtureOptions = {}
): Promise<TourFixture> {
  const wrap = options.wrap ?? '';
  const content: ZipEntryInput[] = Object.entries(files).map(
    ([path, data]) => ({
      path: `${wrap}${path}`,
      data,
    })
  );
  const bytes = await readBack(await writeStoreZip(content, 'tour fixture'));
  const records: Record<string, TourFileRecord> = {};
  for (const [name, data] of bytes) {
    records[name.slice(wrap.length)] = {
      sha256: await sha256Hex(data),
      size: data.length,
    };
  }
  const manifest: SignedTourManifest = {
    formatVersion: 1,
    seriesId: options.seriesId ?? 'Fx7qT2mK9pL4sV8bN1rW6a',
    version: options.version ?? 1,
    createdAt: '2026-10-04T08:00:00.000Z',
    files: records,
    links: options.links ?? [],
    ...(options.recoveryKeyCommitment === undefined
      ? {}
      : { recoveryKeyCommitment: options.recoveryKeyCommitment }),
  };
  const manifestText = serializeSignedTourManifest(manifest);
  const entries = [
    ...content,
    { path: `${wrap}${SIGNED_MANIFEST_ENTRY}`, data: manifestText },
  ];
  return {
    zip: await writeStoreZip(entries, 'tour fixture'),
    entries,
    manifest,
    manifestText,
  };
}

/** A fresh Ed25519 key pair for fixtures, with its did:key. */
export async function generateFixtureKey(): Promise<{
  privateKey: CryptoKey;
  author: string;
}> {
  const pair = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, [
    'sign',
    'verify',
  ]);
  const raw = new Uint8Array(
    await crypto.subtle.exportKey('raw', pair.publicKey)
  );
  return { privateKey: pair.privateKey, author: ed25519PublicKeyToDidKey(raw) };
}

/** The `manifest.sig.json` text for `manifestText`, signed the way the
 *  format prescribes (the context prefix, then the exact bytes). */
export async function signManifestText(
  manifestText: string,
  key: { privateKey: CryptoKey; author: string },
  context?: string
): Promise<string> {
  const message = signedMessage(
    new TextEncoder().encode(manifestText),
    context
  );
  const sig = await crypto.subtle.sign(
    { name: 'Ed25519' },
    key.privateKey,
    message
  );
  return JSON.stringify({
    formatVersion: 1,
    alg: 'Ed25519',
    author: key.author,
    sig: encodeBase64Url(new Uint8Array(sig)),
  });
}

/** A listed tour plus `manifest.sig.json` by `key`. */
export async function buildSignedTourFixture(
  files: Readonly<Record<string, string | Uint8Array>>,
  key: { privateKey: CryptoKey; author: string },
  options: TourFixtureOptions = {}
): Promise<TourFixture & { signatureText: string }> {
  const listed = await buildListedTourFixture(files, options);
  const signatureText = await signManifestText(
    listed.manifestText,
    key,
    options.context
  );
  const entries = [
    ...listed.entries,
    {
      path: `${options.wrap ?? ''}${MANIFEST_SIGNATURE_ENTRY}`,
      data: signatureText,
    },
  ];
  return {
    ...listed,
    entries,
    zip: await writeStoreZip(entries, 'tour fixture'),
    signatureText,
  };
}
