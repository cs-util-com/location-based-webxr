/**
 * What a full city build costs the worker in memory, for the perf log.
 *
 * @see build-memory.ts.md
 */

import type { HeapMemory } from "../forest-perf.js";
import type { MeshBuildMemory, UpdateResult } from "./protocol.js";

/**
 * Keeps the heap readings around the last full build and the size of the
 * largest mesh reply. Both readings are taken in the build's own turn, so
 * nothing else of this worker runs between them.
 */
export class BuildMemoryLog {
  private memory: MeshBuildMemory | undefined;

  constructor(private readonly readHeap: () => HeapMemory | undefined) {}

  /** Runs `build` and measures it when it built the whole city. */
  around(build: () => UpdateResult["mesh"]): UpdateResult["mesh"] {
    const heapBefore = this.readHeap();
    const mesh = build();
    if (mesh.kind !== "full") return mesh;
    const heapAfter = this.readHeap();
    this.memory = {
      ...(heapBefore === undefined ? {} : { heapBefore }),
      ...(heapAfter === undefined ? {} : { heapAfter }),
      largestReplyBytes: Math.max(
        this.memory?.largestReplyBytes ?? 0,
        bufferBytes(mesh),
      ),
    };
    return mesh;
  }

  /** The figures so far; undefined before the first full build. */
  latest(): MeshBuildMemory | undefined {
    return this.memory;
  }
}

/**
 * The bytes of every buffer reachable in a plain value, each buffer once and
 * whole (a posted view takes its whole buffer along). Moved and copied ones
 * alike, unlike `transferablesOf`, which lists only what moves.
 */
export function bufferBytes(value: unknown): number {
  const buffers = new Set<ArrayBufferLike>();
  const visit = (v: unknown): void => {
    if (typeof v !== "object" || v === null) return;
    if (v instanceof ArrayBuffer) buffers.add(v);
    else if (ArrayBuffer.isView(v)) buffers.add(v.buffer);
    else for (const inner of Object.values(v)) visit(inner);
  };
  visit(value);
  let bytes = 0;
  for (const buffer of buffers) bytes += buffer.byteLength;
  return bytes;
}
