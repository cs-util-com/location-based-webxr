/**
 * Test-only: zip files that no honest program writes. Every field that a
 * reader could trust can be wrong here.
 */
import { crc32 } from "gps-plus-slam-app-framework/utils/crc32";

interface RawEntry {
  readonly name: string;
  readonly data?: Uint8Array;
  /** How it is packed: 0 as it is, 8 deflated. */
  readonly method?: number;
  /** What the list says of it; the truth unless given. */
  readonly size?: number;
  readonly checkSum?: number;
}

const EMPTY = new Uint8Array();
const ENCODER = new TextEncoder();
const lengthOf = (all: readonly Uint8Array[]): number =>
  all.reduce((sum, { length }) => sum + length, 0);

/** `entries` in a file, their names as they are given, one twice as well. */
export function rawZip(entries: readonly RawEntry[]): Blob {
  const count = entries.length;
  const names = entries.map((entry) => ENCODER.encode(entry.name));
  const inNames = lengthOf(names);
  /** How long the files are, and the list of them behind. */
  const at =
    30 * count + inNames + lengthOf(entries.map((o) => o.data ?? EMPTY));
  const listed = 46 * count + inNames;
  const isMany = count >= 0xffff;
  // Written where it stands: an array for each part of a million files takes
  // longer than the test.
  const file = new Uint8Array(at + listed + (isMany ? 76 : 0) + 22);
  const view = new DataView(file.buffer);
  let own = 0;
  let inList = at;
  entries.forEach((entry, i) => {
    const { data = EMPTY, method = 0, size = data.length } = entry;
    const name = names[i]!;
    const sum = entry.checkSum ?? (data.length === 0 ? 0 : crc32(data));
    /** What the record of the file and that in the list have alike. */
    const alike = (from: number): void => {
      view.setUint16(from, 20, true);
      view.setUint16(from + 2, 0x800, true);
      view.setUint16(from + 4, method, true);
      view.setUint32(from + 10, sum, true);
      view.setUint32(from + 14, data.length, true);
      view.setUint32(from + 18, size, true);
      view.setUint16(from + 22, name.length, true);
    };
    view.setUint32(own, 0x04034b50, true);
    alike(own + 4);
    file.set(name, own + 30);
    file.set(data, own + 30 + name.length);
    view.setUint32(inList, 0x02014b50, true);
    alike(inList + 6);
    view.setUint32(inList + 42, own, true);
    file.set(name, inList + 46);
    own += 30 + name.length + data.length;
    inList += 46 + name.length;
  });
  if (isMany) {
    const wide = inList;
    view.setUint32(wide, 0x06064b50, true);
    view.setBigUint64(wide + 4, 44n, true);
    view.setBigUint64(wide + 24, BigInt(count), true);
    view.setBigUint64(wide + 32, BigInt(count), true);
    view.setBigUint64(wide + 40, BigInt(listed), true);
    view.setBigUint64(wide + 48, BigInt(at), true);
    view.setUint32(wide + 56, 0x07064b50, true);
    view.setBigUint64(wide + 64, BigInt(at + listed), true);
    view.setUint32(wide + 72, 1, true);
  }
  const end = file.length - 22;
  view.setUint32(end, 0x06054b50, true);
  view.setUint16(end + 8, Math.min(count, 0xffff), true);
  view.setUint16(end + 10, Math.min(count, 0xffff), true);
  view.setUint32(end + 12, listed, true);
  view.setUint32(end + 16, at, true);
  return new Blob([file]);
}
