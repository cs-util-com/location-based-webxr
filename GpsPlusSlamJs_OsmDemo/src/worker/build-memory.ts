/**
 * What a city build costs the worker in memory, for the perf log.
 *
 * @see build-memory.ts.md
 */

import type { HeapMemory } from "../forest-perf.js";
import type { CityUpdate, MeshBuildMemory } from "./protocol.js";

/**
 * Keeps the heap readings around the last city build and the size of the
 * largest reply. Both readings are taken in the build's own turn, so
 * nothing else of this worker runs between them.
 */
export class BuildMemoryLog {
  private memory: MeshBuildMemory | undefined;

  constructor(private readonly readHeap: () => HeapMemory | undefined) {}

  /**
   * Reads the heap before a build; the function it returns takes what was
   * built and reads the heap after it, when that is a part.
   */
  start(): (city: CityUpdate | undefined) => void {
    const heapBefore = this.readHeap();
    return (city) => {
      if (city?.part === undefined) return;
      const heapAfter = this.readHeap();
      this.memory = {
        ...(heapBefore === undefined ? {} : { heapBefore }),
        ...(heapAfter === undefined ? {} : { heapAfter }),
        largestReplyBytes: this.memory?.largestReplyBytes ?? 0,
      };
    };
  }

  /**
   * Takes the size of what was built. A call of its own because it
   * walks the whole reply: the caller reads its clock first.
   */
  replied(city: CityUpdate): void {
    if (city.part === undefined || this.memory === undefined) return;
    this.memory = {
      ...this.memory,
      largestReplyBytes: Math.max(
        this.memory.largestReplyBytes,
        bufferBytes(city),
      ),
    };
  }

  /** The figures so far; undefined before the first build. */
  latest(): MeshBuildMemory | undefined {
    return this.memory;
  }
}

/** Every buffer reachable in a plain value without cycles, each once. */
export function buffersOf(value: unknown): ReadonlySet<ArrayBufferLike> {
  const buffers = new Set<ArrayBufferLike>();
  const visit = (v: unknown): void => {
    if (typeof v !== "object" || v === null) return;
    if (v instanceof ArrayBuffer) buffers.add(v);
    else if (ArrayBuffer.isView(v)) buffers.add(v.buffer);
    else for (const inner of Object.values(v)) visit(inner);
  };
  visit(value);
  return buffers;
}

/**
 * The bytes of every buffer reachable in a plain value, each buffer once and
 * whole (a posted view takes its whole buffer along). Moved and copied ones
 * alike, unlike `transferablesOf`, which lists only what moves.
 */
export function bufferBytes(value: unknown): number {
  let bytes = 0;
  for (const buffer of buffersOf(value)) bytes += buffer.byteLength;
  return bytes;
}
