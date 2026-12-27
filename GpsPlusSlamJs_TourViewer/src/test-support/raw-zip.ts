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

function header(length: number, fill: (view: DataView) => void): Uint8Array {
  const bytes = new Uint8Array(length);
  fill(new DataView(bytes.buffer));
  return bytes;
}

/** `entries` in a file, their names as they are given, one twice as well. */
export function rawZip(entries: readonly RawEntry[]): Blob {
  const parts: Uint8Array[] = [];
  const list: Uint8Array[] = [];
  let at = 0;
  let listed = 0;
  for (const entry of entries) {
    const { data = EMPTY, method = 0, size = data.length } = entry;
    const name = new TextEncoder().encode(entry.name);
    const sum = entry.checkSum ?? crc32(data);
    /** What the record of the file and that in the list have alike. */
    const alike = (view: DataView, from: number): void => {
      view.setUint16(from, 20, true);
      view.setUint16(from + 2, 0x800, true);
      view.setUint16(from + 4, method, true);
      view.setUint32(from + 10, sum, true);
      view.setUint32(from + 14, data.length, true);
      view.setUint32(from + 18, size, true);
      view.setUint16(from + 22, name.length, true);
    };
    const offset = at;
    const own = header(30, (view) => {
      view.setUint32(0, 0x04034b50, true);
      alike(view, 4);
    });
    const inList = header(46, (view) => {
      view.setUint32(0, 0x02014b50, true);
      alike(view, 6);
      view.setUint32(42, offset, true);
    });
    parts.push(own, name, data);
    list.push(inList, name);
    at += 30 + name.length + data.length;
    listed += 46 + name.length;
  }
  const count = entries.length;
  const isMany = count >= 0xffff;
  const wide = header(isMany ? 76 : 0, (view) => {
    if (!isMany) return;
    view.setUint32(0, 0x06064b50, true);
    view.setBigUint64(4, 44n, true);
    view.setBigUint64(24, BigInt(count), true);
    view.setBigUint64(32, BigInt(count), true);
    view.setBigUint64(40, BigInt(listed), true);
    view.setBigUint64(48, BigInt(at), true);
    view.setUint32(56, 0x07064b50, true);
    view.setBigUint64(64, BigInt(at + listed), true);
    view.setUint32(72, 1, true);
  });
  const end = header(22, (view) => {
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(8, Math.min(count, 0xffff), true);
    view.setUint16(10, Math.min(count, 0xffff), true);
    view.setUint32(12, listed, true);
    view.setUint32(16, at, true);
  });
  // A Blob of a million parts takes longer than the test.
  const joined = new Uint8Array(at + listed + wide.length + 22);
  let to = 0;
  for (const part of [...parts, ...list, wide, end]) {
    joined.set(part, to);
    to += part.length;
  }
  return new Blob([joined]);
}
