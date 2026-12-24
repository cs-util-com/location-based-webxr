/**
 * The text a tile is stored as, and a look at its map data time that does not
 * decode the tile.
 *
 * @see stored-tile-text.ts.md
 */
import type { OsmTileResult } from "./osm-data-source.js";

/** More than the member and its time take. */
const END_CHARS = 80;
const TIME_AT_END = /,"osmBaseTimestamp":"([^"\\]*)"\}$/;

/** The text of a tile, with the map data time last, where the look finds it. */
export function tileText(result: OsmTileResult): string {
  const { osmBaseTimestamp, ...rest } = result;
  return JSON.stringify({ ...rest, osmBaseTimestamp });
}

/**
 * The `osmBaseTimestamp` that ends the text of a stored tile; undefined when
 * the text ends otherwise, which does not mean that the tile has no time.
 *
 * For a whole tile it is the tile's own: the last brace closes the tile, so
 * the member before it is no map object's tag, and a quote inside a string is
 * escaped. A text that was CUT OFF can end in such a tag, so a caller that
 * would keep the stored text because of this time decodes it first.
 */
export function dataTimeAtEnd(text: string): string | undefined {
  return TIME_AT_END.exec(text.slice(-END_CHARS))?.[1];
}
