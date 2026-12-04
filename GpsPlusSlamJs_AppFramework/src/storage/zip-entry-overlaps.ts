/**
 * Which records of a zip's central directory overlap one another, found in
 * one pass over the records sorted by offset (O(n log n)), from the
 * directory alone: no local header is read.
 *
 * A record spans at least its 30-byte local header plus its compressed
 * data. That is a lower bound on what it really spans (the local name,
 * extra field and data descriptor come on top), so records of a well-formed
 * zip, laid out one after another, never overlap here. Two records at one
 * offset are always found, and so is any overlap within that lower bound.
 * An overlap only through a local name, extra field or data descriptor is
 * not: each such record still has its own offset, so the decompression
 * budget charges each read of it in full.
 */

/** The fixed part of a zip local file header, in bytes. */
const LOCAL_HEADER_MIN_BYTES = 30;

/** What the check reads of a record: zip.js's `Entry` has both. */
export interface ZipRecordSpan {
  /** Where the record's local header starts. */
  readonly offset: number;
  readonly compressedSize: number;
}

function isUsable(record: ZipRecordSpan): boolean {
  return (
    Number.isSafeInteger(record.offset) &&
    record.offset >= 0 &&
    Number.isSafeInteger(record.compressedSize) &&
    record.compressedSize >= 0
  );
}

/**
 * Every record that overlaps at least one other record of `records`, and
 * every record whose offset or size is not a non-negative safe integer
 * (such a value compares false with everything, so it could never be
 * found to overlap).
 */
export function overlappingRecords<T extends ZipRecordSpan>(
  records: readonly T[]
): Set<T> {
  const flagged = new Set<T>(records.filter((r) => !isUsable(r)));
  const sorted = records
    .filter((r) => !flagged.has(r))
    .sort((a, b) => a.offset - b.offset);
  // The record reaching furthest so far: a record starting before its end
  // overlaps it. Every overlapping pair is found this way, because the
  // furthest-reaching record changes only to one past every earlier end.
  let reacher: T | undefined;
  let reach = 0;
  for (const record of sorted) {
    if (reacher !== undefined && record.offset < reach) {
      flagged.add(record);
      flagged.add(reacher);
    }
    const end = record.offset + LOCAL_HEADER_MIN_BYTES + record.compressedSize;
    if (reacher === undefined || end > reach) {
      reacher = record;
      reach = end;
    }
  }
  return flagged;
}
