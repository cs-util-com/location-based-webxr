/**
 * The brotli twin of a stored tile: a second object with the same content,
 * packed tighter, that is served in the tile's place to clients that read
 * brotli. The stored tile stays the only file that is filled, refreshed,
 * reported, verified and deleted.
 *
 * @see brotli-twin.ts.md
 */

import { TILE_PREFIX } from "osm-h3/source/osm-tiles-routes";
import type { TileObjectHead } from "./bindings";

/** R2 key of a validated cell's twin, under no prefix that is served. */
export function twinObjectKey(cell: string): string {
  return `twins/${TILE_PREFIX}${cell}.json.br`;
}

/**
 * Whether a client's own `Accept-Encoding` names `br`. A `*` does not count:
 * the gzip file is the safe answer to a client that names nothing.
 */
export function acceptsBrotli(acceptEncoding: string | null | undefined) {
  return (acceptEncoding ?? "").split(",").some((part) => {
    const [coding = "", ...parameters] = part.toLowerCase().split(";");
    return (
      coding.trim() === "br" &&
      !parameters.some((p) => /^\s*q\s*=\s*0(\.0*)?\s*$/.test(p))
    );
  });
}

/**
 * Whether `twin` was made from the very object `tile`. A tile that was
 * replaced since has another ETag, which puts its old twin out of use.
 */
export function isTwinOf(
  twin: Pick<TileObjectHead, "httpMetadata" | "customMetadata">,
  tile: Pick<TileObjectHead, "httpEtag">,
): boolean {
  return (
    twin.httpMetadata?.contentEncoding === "br" &&
    twin.customMetadata?.["sourceEtag"] === tile.httpEtag
  );
}
