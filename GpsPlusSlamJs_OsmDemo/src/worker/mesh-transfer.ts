/**
 * The transfer list of a worker reply (`demo-worker.ts` posts with it):
 * which buffers move to the page instead of being copied. A module of its
 * own so the list is testable without starting a worker.
 *
 * @see mesh-transfer.ts.md
 */

import { lifeBuffers, type ForestTileReply } from "osm-h3";
import type {
  CityPart,
  CityUpdate,
  RegionSlabs,
  UpdateStep,
  WorkerCallKind,
  WorkerCalls,
} from "./protocol.js";

/** The city news in a reply of either kind that carries some. */
function cityOf(kind: WorkerCallKind, value: unknown): CityUpdate | undefined {
  if (kind === "update") {
    return (value as WorkerCalls["update"]["result"] | undefined)?.city;
  }
  if (kind !== "cityPart") return undefined;
  const reply = value as WorkerCalls["cityPart"]["result"];
  return reply.kind === "built" ? reply.city : undefined;
}

/**
 * Buffers to hand over rather than copy, per request kind.
 *
 * WHY PER KIND AND NOT A BLANKET SWEEP. Transferring **detaches** a buffer on this
 * side, so it may only be done for data the worker does not keep:
 *
 * - **update, cityPart**: the geometry of the part and of the border squares comes from `chunkMeshes`, freshly allocated per call and
 *   never retained here, so handing it over is free. This is the payload that
 *   matters: the building geometry is the largest thing that crosses.
 * - **terrain**: the field's `heights` MUST NOT be transferred. That same object
 *   stays in module state for the next mesh build, and detaching it would leave the
 *   worker holding a zero-length array. Buildings would silently drop to flat ground
 *   on the following refresh, which reads as a terrain bug rather than as a
 *   memory-ownership one.
 * - **forestTile**: the tile's words, a copy the provider made for this reply
 *   (its cache keeps its own buffer).
 * - **init / explain**: small plain objects with nothing worth transferring.
 *
 * Until this existed the package's `Float32Array` output was only transfer**able**,
 * while four docstrings claimed the transfer itself as the payoff of the worker
 * split: the docs asserted a property the code lacked.
 */
export function transferablesOf(
  kind: WorkerCallKind,
  value: unknown,
): Transferable[] {
  if (kind === "forestTile") {
    // THE REPLY'S OWN COPY: the provider slices the cached words for every
    // reply, so moving them never detaches the cache.
    const reply = value as ForestTileReply | undefined;
    return reply?.status === "ok"
      ? [reply.tile.words.buffer as ArrayBuffer]
      : [];
  }
  // The below-surface outlines are not in this list: they are small.
  const city = cityOf(kind, value);
  const parts = [city?.part, city?.squares].filter((p) => p !== undefined);
  // PER CHUNK. The layers are lists now, so the transfer list is a
  // flatMap rather than six fields - and it must stay complete: a buffer left
  // out is silently COPIED instead of moved, which is invisible except as the
  // thing this list exists to avoid.
  const water = city?.openWater?.built?.surface;
  const near = city?.near?.built;
  const { mesh, graves, models, life, traffic } = near ?? {};
  return [
    ...partBuffers(parts),
    ...areaBuffers(kind, value),
    ...parts.map((part) => part.streetLights?.buffer),
    ...(water === undefined
      ? []
      : [
          water.positions,
          water.waves,
          water.shoreM,
          water.surf,
          water.flow,
          water.wake,
          water.indices,
          water.blocks,
        ].map(({ buffer }) => buffer)),
    ...(mesh === undefined
      ? []
      : [mesh.positions, mesh.paint, mesh.indices, mesh.blocks].map(
          ({ buffer }) => buffer,
        )),
    ...(graves === undefined
      ? []
      : [graves.places, graves.looks, graves.blocks].map(
          ({ buffer }) => buffer,
        )),
    ...(life === undefined ? [] : lifeBuffers(life)),
    ...(models === undefined
      ? []
      : [models.corners, models.places, models.modelOf, models.tints].map(
          ({ buffer }) => buffer,
        )),
    ...(traffic === undefined
      ? []
      : [
          ...Object.values<Float32Array>({ ...traffic.network }),
          traffic.parked,
        ].map(({ buffer }) => buffer)),
  ].filter((buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer);
}

/** The areas' tiles, built anew for every pass and kept by nothing. */
function areaBuffers(kind: WorkerCallKind, value: unknown) {
  if (kind !== "update") return [];
  const reply = value as Partial<WorkerCalls["update"]["result"]> | undefined;
  return slabBuffers(reply?.slabs);
}

const slabBuffers = (slabs: RegionSlabs | undefined) =>
  (slabs?.regions ?? []).flatMap(({ tiles }) => [
    tiles.positions.buffer,
    tiles.edges.buffer,
    tiles.indices.buffer,
  ]);

/** The same for a step ahead of the reply, which carries no part of the city. */
export function transferablesOfStep(step: UpdateStep): Transferable[] {
  return slabBuffers(step.scene?.slabs).filter(
    (buffer): buffer is ArrayBuffer => buffer instanceof ArrayBuffer,
  );
}

const partBuffers = (parts: readonly CityPart[]) =>
  parts
    .flatMap((part) => [...part.buildings, ...part.plates, ...part.roads])
    .flatMap((chunk) => [
      chunk.mesh.positions.buffer,
      chunk.mesh.normals.buffer,
      chunk.mesh.indices.buffer,
      // `colors` IS DELIBERATELY ABSENT. Moving it turned the browser suite
      // red: something re-reads that buffer after the post.
      //
      // The two shell attributes ARE transferred: they are new, and nothing but
      // the AR material reads them. The optional entries rely on the
      // `instanceof` filter below to drop `undefined`.
      chunk.height01?.buffer,
      chunk.featureRand?.buffer,
      // THE LOOK COLOURS of a time-of-day build (`look-choice.ts`): one code
      // buffer per look, fresh per build and kept by nothing in the worker,
      // so moved like the geometry; copying four of them would be the
      // time-of-day build's whole extra cost on this boundary.
      ...(chunk.lookColours ?? []).map((codes) => codes.buffer),
      chunk.glow?.buffer,
    ]);
