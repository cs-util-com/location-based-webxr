/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { latLngToCell } from 'h3-js';
import type { RecordingSummary } from '../state/start-screen-slice';
import { createRecordingsMap, type RecordingsMap } from './recordings-map';

// The tiles come from the net; the map itself is the real Leaflet.
vi.mock('gps-plus-slam-app-framework/visualization/osm-tile-layer', () => ({
  addOsmTileLayer: vi.fn(),
}));

const cell = (lat: number, lng: number) => latLngToCell(lat, lng, 11);
const tour = (id: number, cells: string[]): RecordingSummary => ({
  id,
  filename: `${id}.zip`,
  recordedAt: null,
  scenario: 'park',
  cells,
  lacksMapData: false,
});

describe('the map of the recordings', () => {
  let box: HTMLElement;
  let map: RecordingsMap;
  const onPlace = vi.fn<(ids: readonly number[] | null) => void>();
  const counts = () =>
    [...box.querySelectorAll('.start-map-count')]
      .map((label) => label.textContent)
      .sort();
  const tiles = () => [
    ...box.querySelectorAll<SVGPathElement>('path.leaflet-interactive'),
  ];
  const tap = (tile: Element) =>
    tile.dispatchEvent(new MouseEvent('click', { bubbles: true }));

  beforeEach(() => {
    onPlace.mockClear();
    box = document.createElement('div');
    Object.defineProperties(box, {
      clientWidth: { value: 400 },
      clientHeight: { value: 300 },
    });
    document.body.replaceChildren(box);
    const made = createRecordingsMap(box, onPlace);
    if (!made) throw new Error('no map');
    map = made;
  });
  afterEach(() => map.destroy());

  // Why this test matters: the number on a tile is how a person finds where
  // they walked more than once.
  it('counts the recordings of each place', () => {
    map.show(
      [tour(0, [cell(10, 10)]), tour(1, [cell(10, 10), cell(10.05, 10.05)])],
      null
    );
    expect(counts()).toEqual(['1', '2']);
  });

  // Why this test matters: a tap hands on the recordings of the place, and a
  // second one is the way back to all.
  it('hands on a tapped place, and null when it is tapped again', () => {
    const tours = [tour(1, [cell(10, 10)]), tour(0, [cell(10, 10)])];
    map.show(tours, null);
    tap(tiles()[0]!);
    expect(onPlace).toHaveBeenLastCalledWith([0, 1]);
    map.show(tours, [0, 1]);
    tap(tiles()[0]!);
    expect(onPlace).toHaveBeenLastCalledWith(null);
  });

  // Why this test matters: cells are read from zips as they are; a broken one
  // must cost its tile, not the map.
  it('leaves out a cell that is none', () => {
    map.show([tour(0, ['ffffffffffffffff', cell(10, 10)])], null);
    expect(counts()).toEqual(['1']);
  });

  // Why this test matters: recordings come in one by one. A place beside the
  // map would look as if it were missing, but a map that moves under the
  // finger cannot be used.
  it('takes later places in until the map is touched', () => {
    const label = () => box.querySelectorAll('.start-map-count').length;
    const inView = () =>
      [...box.querySelectorAll<HTMLElement>('.start-map-count')].filter(
        (node) => {
          const x = parseFloat(node.style.left);
          const y = parseFloat(node.style.top);
          return x >= 0 && x <= 400 && y >= 0 && y <= 300;
        }
      ).length;
    const [a, b, c] = [cell(10, 10), cell(10.2, 10.2), cell(11, 11)];
    map.show([tour(0, [a])], null);
    map.show([tour(0, [a]), tour(1, [b])], null);
    expect([label(), inView()]).toEqual([2, 2]);
    box.dispatchEvent(new Event('pointerdown'));
    map.show([tour(0, [a]), tour(1, [b]), tour(2, [c])], null);
    expect([label(), inView()]).toEqual([3, 2]);
  });

  it('draws the way of one recording at a time', () => {
    const lines = () =>
      box.querySelectorAll(
        '.leaflet-overlay-pane path:not(.leaflet-interactive)'
      ).length;
    const way = [
      { lat: 10, lng: 10 },
      { lat: 10.001, lng: 10.001 },
    ];
    map.showWay(way);
    const one = lines();
    expect(one).toBeGreaterThan(0);
    map.showWay(way);
    expect(lines()).toBe(one);
    map.showWay([]);
    expect(lines()).toBe(0);
  });

  // Why this test matters: the circles say how far each position can be
  // trusted; one without an accuracy must not get an invented one.
  it('draws the accuracy of the positions that have one', () => {
    const lines = () =>
      box.querySelectorAll('.leaflet-overlay-pane path').length;
    const at = { lat: 10, lng: 10 };
    map.showWay([at, at]);
    const bare = lines();
    map.showWay([{ ...at, accuracy: 5 }, { ...at, accuracy: 0 }, at]);
    expect(lines()).toBe(bare + 1);
  });

  it('is null where no map can be made', () => {
    expect(createRecordingsMap(box, onPlace)).toBeNull();
  });
});
