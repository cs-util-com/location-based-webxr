/**
 * Compares files byte by byte, in parts, so that no whole zip is in memory.
 *
 * @see same-bytes.ts.md
 */

/** Bytes compared at a time. */
const COMPARE_BYTES = 4 * 1024 * 1024;

/** Whether two arrays hold the same bytes. */
export function sameArrays(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Whether `a` and `b` begin with the same `length` bytes. Rejects when one
 * cannot be read, and once `signal` is aborted: what was not compared to its
 * end is never called the same.
 */
export async function sameStart(
  a: Blob,
  b: Blob,
  length: number,
  signal?: AbortSignal
): Promise<boolean> {
  if (a.size < length || b.size < length) return false;
  for (let from = 0; from < length; from += COMPARE_BYTES) {
    const to = Math.min(from + COMPARE_BYTES, length);
    const [x, y] = await Promise.all(
      [a, b].map(
        async (blob) => new Uint8Array(await blob.slice(from, to).arrayBuffer())
      )
    );
    signal?.throwIfAborted();
    if (x === undefined || y === undefined || !sameArrays(x, y)) return false;
  }
  return true;
}

/** Whether `a` and `b` are the same, all of them. Rejects as
 *  {@link sameStart} does. */
export const sameBytes = async (
  a: Blob,
  b: Blob,
  signal?: AbortSignal
): Promise<boolean> =>
  a.size === b.size && (await sameStart(a, b, a.size, signal));
