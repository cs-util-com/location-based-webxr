/**
 * TEST ONLY: the zip of a short recorded walk, as Stop writes it: actions with
 * photos and depth samples, and photos that are no real pictures.
 */
import { BlobReader, BlobWriter, TextReader, ZipWriter } from '@zip.js/zip.js';
import { packDepthAction } from 'gps-plus-slam-app-framework/storage/depth-sample-codec';

import type { WrittenZip } from '../recording/add-photo-positions';

/** Square pixels on photos of 64 x 48. */
export const WALK_PROJECTION = [
  1.25,
  0,
  0,
  0,
  0,
  5 / 3,
  0,
  0,
  0,
  0,
  -1,
  -1,
  0,
  0,
  -0.02,
  0,
];

export const walkPhoto = (i: number): string =>
  `images/frame-${String(i + 1).padStart(6, '0')}.jpg`;

export interface WalkZipOptions {
  /** Photos, 1 s and `stepM` apart (default 30 and 0.5 m). */
  readonly photos?: number;
  readonly stepM?: number;
  readonly depth?: boolean;
  /** Of every depth sample (default {@link WALK_PROJECTION}). */
  readonly projection?: readonly number[];
  /** Extra actions at the end of the walk. */
  readonly extra?: readonly object[];
  /** Photos the zip does not carry. */
  readonly missing?: readonly number[];
  /** The bytes of every photo (default a few letters). */
  readonly picture?: Uint8Array<ArrayBuffer>;
}

function actionsOf(o: WalkZipOptions): object[] {
  const actions: object[] = [];
  for (let i = 0; i < (o.photos ?? 30); i += 1) {
    const position = [i * (o.stepM ?? 0.5), 1.5, 0];
    const rotation = [0, 0, 0, 1];
    actions.push({
      type: 'gpsData/add2dImage',
      payload: {
        imageFile: walkPhoto(i),
        position,
        rotation,
        capturedAt: 1_000_000 + 1000 * i,
        width: 64,
        height: 48,
      },
    });
    if (o.depth === false) continue;
    actions.push(
      packDepthAction({
        type: 'recording/recordDepthSample',
        payload: {
          timestamp: 1_000_000 + 1000 * i,
          cameraPos: position,
          cameraRot: rotation,
          points: [{ screenX: 0.5, screenY: 0.5, depthM: 2 }],
          projectionMatrix: o.projection ?? WALK_PROJECTION,
        },
      }) as object
    );
  }
  return [...actions, ...(o.extra ?? [])];
}

export async function walkZip(o: WalkZipOptions = {}): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter('application/zip'), { level: 0 });
  const add = (path: string, text: string) =>
    writer.add(path, new TextReader(text));
  await add('session.json', '{"odomCoordVersion":5}');
  for (const [i, action] of actionsOf(o).entries()) {
    const name = String(i + 1).padStart(6, '0');
    await add(`actions/${name}.json`, JSON.stringify(action));
  }
  for (let i = 0; i < (o.photos ?? 30); i += 1) {
    if ((o.missing ?? []).includes(i)) continue;
    const photo = o.picture ?? `photo ${i}`;
    await writer.add(walkPhoto(i), new BlobReader(new Blob([photo])));
  }
  return writer.close();
}

/** The framework's fake folder, as far as it is used here: the app's own type
 *  check does not cover the framework's test files. */
interface FakeFolder {
  setStoredContent(name: string, content: ArrayBuffer): void;
  getStoredContent(name: string): ArrayBuffer | undefined;
  getFileHandle(name: string): Promise<FileSystemFileHandle>;
}

/** `blob` in a chosen file in `folder`, as Stop left it. */
export async function inChosenFile(folder: FakeFolder, blob: Blob) {
  const put = (content: ArrayBuffer): void =>
    folder.setStoredContent('walk.zip', content);
  put(await blob.arrayBuffer());
  const handle = await folder.getFileHandle('walk.zip');
  const file = await handle.getFile();
  const zip: WrittenZip = {
    handle,
    size: file.size,
    lastModified: file.lastModified,
    blob,
  };
  return {
    zip,
    put,
    stored: () => new Blob([folder.getStoredContent('walk.zip') ?? '']),
  };
}
