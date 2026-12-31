/**
 * The small map of the older recordings: how many of them crossed each place,
 * a tap on a place, and the way of the chosen one. A place is an H3 tile
 * whose size follows the zoom.
 *
 * @see recordings-map.ts.md
 */
import L from 'leaflet';
import { cellToBoundary } from 'h3-js';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import type { GpsPathCoord } from 'gps-plus-slam-app-framework/storage/zip-reader';
import { addOsmTileLayer } from 'gps-plus-slam-app-framework/visualization/osm-tile-layer';
import { addAccuracyCircles } from 'gps-plus-slam-app-framework/visualization/accuracy-circles';
import { VIS_COLORS } from 'gps-plus-slam-app-framework/visualization/vis-colors';
import type { RecordingSummary } from '../state/start-screen-slice';
import {
  buildTileIndex,
  coverageCellLatLngs,
  leafletZoomToH3Res,
} from './map-tile-index';
import { FIT_BOUNDS_PADDING, PATH_POLYLINE_WEIGHT } from './map-osm-base';

const log = createLogger('RecordingsMap');
const TILE_COLOR = VIS_COLORS.FUSED_VIO.css;
const WAY_COLOR = VIS_COLORS.RAW_GPS.css;
const WORLD_ZOOM = 2;

export interface RecordingsMap {
  /** Draw the tiles of these recordings; `place` is the tapped one. */
  show(
    recordings: readonly RecordingSummary[],
    place: readonly number[] | null
  ): void;
  /** Draw this way instead of the last; an empty one draws none. */
  showWay(way: readonly GpsPathCoord[]): void;
  /** Its box is on the screen again, or has another size. */
  resized(): void;
  destroy(): void;
}

const sameIds = (a: readonly number[] | null, b: readonly number[]): boolean =>
  a !== null && a.length === b.length && a.every((id, i) => id === b[i]);

/**
 * `onPlace` hears the ids of the recordings at a tapped place, and null when
 * the chosen place is tapped again. Null when the map cannot be made.
 */
export function createRecordingsMap(
  box: HTMLElement,
  onPlace: (ids: readonly number[] | null) => void
): RecordingsMap | null {
  let map: L.Map;
  try {
    map = L.map(box, { worldCopyJump: true }).setView([0, 0], WORLD_ZOOM);
  } catch (err) {
    log.error('The map of the recordings could not be made:', err);
    return null;
  }
  addOsmTileLayer(map);
  const tiles = L.layerGroup().addTo(map);
  let way: L.Layer[] = [];
  let recordings: readonly RecordingSummary[] = [];
  let place: readonly number[] | null = null;
  let touched = false;
  let drawn = '';

  function drawTiles(): void {
    const res = leafletZoomToH3Res(map.getZoom());
    const what = JSON.stringify([res, place, recordings.map((r) => r.id)]);
    if (what === drawn) return;
    drawn = what;
    tiles.clearLayers();
    const { tilesToRecordings } = buildTileIndex(recordings, res);
    for (const [tile, crossing] of tilesToRecordings) {
      const ids = crossing.map((r) => r.id).sort((a, b) => a - b);
      const chosen = sameIds(place, ids);
      const corners = cellToBoundary(tile).map(
        ([lat, lng]) => [lat, lng] as L.LatLngTuple
      );
      L.polygon(corners, {
        color: chosen ? '#ffffff' : TILE_COLOR,
        weight: chosen ? 3 : 1,
        fillColor: TILE_COLOR,
        // More recordings, more colour, but the map stays readable.
        fillOpacity: Math.min(0.6, 0.18 + ids.length * 0.12),
      })
        .bindTooltip(String(ids.length), {
          permanent: true,
          direction: 'center',
          className: 'start-map-count',
        })
        .on('click', () => onPlace(chosen ? null : ids))
        .addTo(tiles);
    }
  }

  /** Takes every place in while a folder is read, until a person moves the
   *  map: one that then moves by itself cannot be used. */
  function frame(): void {
    if (touched) return;
    const bounds = L.latLngBounds(coverageCellLatLngs(recordings));
    if (!bounds.isValid()) return;
    if (map.getZoom() > WORLD_ZOOM && map.getBounds().contains(bounds)) return;
    map.fitBounds(bounds.pad(0.1), { maxZoom: 16, animate: false });
  }

  map.on('zoomend', drawTiles);
  for (const event of ['pointerdown', 'wheel', 'keydown']) {
    box.addEventListener(event, () => (touched = true), {
      once: true,
      passive: true,
    });
  }
  // The box may still have no size when the map is made.
  const observer =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => map.invalidateSize());
  observer?.observe(box);

  return {
    show(next, nextPlace) {
      recordings = next;
      place = nextPlace;
      frame();
      drawTiles();
    },
    showWay(path) {
      for (const layer of way) layer.remove();
      way = [];
      if (path.length === 0) return;
      const line = path.map((p) => [p.lat, p.lng] as L.LatLngTuple);
      way = [
        ...addAccuracyCircles(map, path, WAY_COLOR),
        L.polyline(line, {
          color: WAY_COLOR,
          weight: PATH_POLYLINE_WEIGHT + 1,
          interactive: false,
        }).addTo(map),
      ];
      const bounds = L.latLngBounds(line);
      if (!map.getBounds().contains(bounds)) {
        map.fitBounds(bounds, { padding: FIT_BOUNDS_PADDING, animate: false });
      }
    },
    resized: () => map.invalidateSize(),
    destroy() {
      observer?.disconnect();
      map.remove();
    },
  };
}
