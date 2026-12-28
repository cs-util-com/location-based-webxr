/** Test helpers: a small test zip in a file of the caller's folder. */
import {
  appendEntriesToZipFile,
  inspectZipDirectory,
} from 'gps-plus-slam-app-framework/storage/zip-append';
import {
  blockEntry,
  blockPath,
  emptyZip,
  type ExpectedEntry,
} from '../zip-write-check/zip-check-blocks';

export async function writeBytes(
  handle: FileSystemFileHandle,
  bytes: Uint8Array<ArrayBuffer>
): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(bytes);
  await writable.close();
}

export async function readBytes(
  handle: FileSystemFileHandle
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await (await handle.getFile()).arrayBuffer());
}

/** Append blocks with the real append; returns what they must read as. */
export async function appendBlocks(
  handle: FileSystemFileHandle,
  blocks: readonly (readonly [path: string, number: number])[]
): Promise<ExpectedEntry[]> {
  const expected: ExpectedEntry[] = [];
  const directory = await inspectZipDirectory(await handle.getFile());
  if (directory.kind !== 'ok') throw new Error(directory.message);
  await appendEntriesToZipFile(
    handle,
    directory,
    blocks.map(([path, number]) =>
      blockEntry(path, number, (entry) => expected.push(entry))
    )
  );
  return expected;
}

export async function makeTestZip(
  folder: FileSystemDirectoryHandle,
  blocks: number
) {
  const handle = await folder.getFileHandle('test.zip', { create: true });
  await writeBytes(handle, emptyZip());
  const old = await appendBlocks(
    handle,
    Array.from({ length: blocks }, (_, i) => [blockPath(i + 1), i + 1] as const)
  );
  return { handle, old, oldBytes: (await handle.getFile()).size };
}
