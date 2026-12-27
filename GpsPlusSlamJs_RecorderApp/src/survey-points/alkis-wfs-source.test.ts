// @vitest-environment jsdom
/**
 * Why these tests matter: the source turns two answers into the points the
 * user searches for, and its addresses decide what the server learns.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  boundaryPointsXml,
  EMPTY_COLLECTION_XML,
  EXCEPTION_REPORT_XML,
  fakeWfs,
  isPositionRequest,
  oid,
  positionsXml,
  requestedIds,
  useNodeBlob,
  xmlResponse,
  type FixtureBoundaryPoint,
  type FixturePosition,
} from '../test-utils/alkis-wfs-fixtures';
import { createNwSurveyPointSource } from './alkis-wfs-source';
import { SurveyPointAnswerError, sourceFor } from './survey-point-source';
import { etrs89ToGps } from './etrs89-to-gps';
import { utmToLatLon } from './utm';

useNodeBlob();

const BOX = { minE: 399950, minN: 4999950, maxE: 400250, maxN: 5000250 };
const NOW = Date.UTC(2027, 0, 1);
const source = createNwSurveyPointSource({ now: () => NOW });

const position = (
  n: number,
  more: Partial<FixturePosition> = {}
): FixturePosition => ({
  id: oid('P', n),
  partOf: oid('G', n),
  east: 400000 + (n % 200),
  north: 5000100,
  ...more,
});

const load = (fetchImpl: typeof fetch) =>
  source.load(BOX, { fetchImpl, signal: new AbortController().signal });

function loadFeatures(
  positions: readonly FixturePosition[],
  points: readonly FixtureBoundaryPoint[],
  matched?: number | 'unknown'
) {
  const wfs = fakeWfs(positions, points, matched);
  return { ...wfs, answer: load(wfs.fetchImpl) };
}

describe('the North Rhine-Westphalia source', () => {
  // Why: the address is what the server learns. It holds the box and
  // nothing else, and each parameter was measured against the service.
  it('asks for the box and then for its boundary points', async () => {
    const { answer, urls } = loadFeatures(
      [position(2), position(1)],
      [{ id: oid('G', 1), mark: 1000 }]
    );
    await answer;
    const base =
      'https://www.wfs.nrw.de/geobasis/wfs_nw_alkis_aaa-modell-basiert?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature';
    expect(urls).toEqual([
      `${base}&TYPENAMES=adv:AX_PunktortTA&SRSNAME=urn:ogc:def:crs:EPSG::25832` +
        '&BBOX=399950,4999950,400250,5000250,urn:ogc:def:crs:EPSG::25832' +
        '&PROPERTYNAME=adv:istTeilVon,adv:position,adv:qualitaetsangaben/adv:AX_DQPunktort/adv:genauigkeitsstufe&COUNT=2000',
      `${base}&TYPENAMES=adv:AX_Grenzpunkt&RESOURCEID=${oid('G', 1)},${oid('G', 2)}&PROPERTYNAME=adv:abmarkung_Marke`,
    ]);
  });

  // Why: a browser's fetch called as a method of another object throws
  // "Illegal invocation"; every test fake would hide that.
  it('calls fetch as a plain function', async () => {
    const receivers: unknown[] = [];
    const { fetchImpl } = fakeWfs([], []);
    await load(function (this: unknown, ...args) {
      receivers.push(this);
      return fetchImpl(...args);
    });
    expect(receivers).toEqual([undefined]);
  });

  // Why: the join gives a position its mark. The place is converted and
  // moved into the frame of GPS, where the symbols are drawn.
  it('joins a position with the mark of its boundary point', async () => {
    const { answer } = loadFeatures(
      [position(1, { accuracy: 2100 }), position(2)],
      [
        { id: oid('G', 2), mark: 1110 },
        { id: oid('G', 1), mark: 1000 },
      ]
    );
    const place = (east: number) =>
      etrs89ToGps(utmToLatLon({ east, north: 5000100 }, 32), NOW);
    expect(await answer).toEqual({
      points: [
        {
          id: oid('G', 1),
          ...place(400001),
          markCode: 1000,
          accuracyCode: 2100,
        },
        { id: oid('G', 2), ...place(400002), markCode: 1110 },
      ],
      incomplete: false,
    });
  });

  // Why: other kinds of survey points use the same position type, and a
  // point without a known mark would count as "not found".
  it('leaves out unmatched positions and points without a known mark', async () => {
    const { answer } = loadFeatures(
      [1, 2, 3, 4, 5].map((n) => position(n)),
      [
        { id: oid('G', 1), mark: 1000 },
        { id: oid('G', 2), mark: 9500 },
        { id: oid('G', 3), mark: 9998 },
        { id: oid('G', 4) },
      ]
    );
    expect((await answer).points.map((p) => p.id)).toEqual([oid('G', 1)]);
  });

  // Why: the result must not depend on the order of the answer, or a symbol
  // could jump between two loads.
  it.each([
    ['the better class', { accuracy: 2300 }, { accuracy: 2100 }, 400050],
    ['a class over none', {}, { accuracy: 3300 }, 400050],
    ['the lower id when the classes are equal', {}, {}, 400020],
  ])('takes %s of two positions, in any order', async (_w, a, b, east) => {
    const pair = [
      position(1, { partOf: oid('G', 7), east: 400020, ...a }),
      position(2, { partOf: oid('G', 7), east: 400050, ...b }),
    ];
    const expected = utmToLatLon({ east, north: 5000100 }, 32);
    for (const order of [pair, [...pair].reverse()]) {
      const { answer } = loadFeatures(order, [{ id: oid('G', 7), mark: 1000 }]);
      const { points } = await answer;
      expect(points).toHaveLength(1);
      expect(points[0]!.lon).toBeCloseTo(etrs89ToGps(expected, NOW).lon, 9);
    }
  });

  // Why: an empty RESOURCEID could ask for every point of the state.
  it('sends no second request when the box is empty', async () => {
    const fetchImpl = vi.fn(() =>
      Promise.resolve(xmlResponse(EMPTY_COLLECTION_XML))
    );
    expect(await load(fetchImpl)).toEqual({ points: [], incomplete: false });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  // Why: about 470 ids fit an address. The batches are sorted, so they say
  // nothing about the user, whatever the order of the answer.
  it('asks for 401 ids in two sorted batches', async () => {
    const positions = Array.from({ length: 401 }, (_, i) => position(i));
    const sorted = positions.map((p) => p.partOf).sort();
    for (const order of [positions, [...positions].reverse()]) {
      const { answer, urls } = loadFeatures(order, []);
      await answer;
      const batches = urls.filter((u) => !isPositionRequest(u));
      expect(batches.map((u) => requestedIds(u).length)).toEqual([400, 1]);
      expect(batches.flatMap(requestedIds)).toEqual(sorted);
    }
  });

  // Why: the note says when marks are missing.
  it('is incomplete when the service had more positions', async () => {
    const { answer } = loadFeatures(
      [position(1)],
      [{ id: oid('G', 1), mark: 1000 }],
      2
    );
    expect((await answer).incomplete).toBe(true);
  });

  // Why: a cut second answer loses marks just the same, also when only one of
  // the batches is cut.
  it('is incomplete when the service had more boundary points', async () => {
    const positions = Array.from({ length: 401 }, (_, i) => position(i));
    const answer = await load(((url: string) =>
      Promise.resolve(
        xmlResponse(
          isPositionRequest(url)
            ? positionsXml(positions)
            : boundaryPointsXml(
                [{ id: requestedIds(url)[0]!, mark: 1000 }],
                requestedIds(url).length
              )
        )
      )) as typeof fetch);
    expect(answer.points).toHaveLength(2);
    expect(answer.incomplete).toBe(true);
  });

  // Why: the standard lets a service answer "unknown" for the number of
  // matches; then only a full answer tells that there may be more.
  it.each([
    [1999, false],
    [2000, true],
  ])('with an unknown total, %i positions: %s', async (n, incomplete) => {
    const positions = Array.from({ length: n }, (_, i) => position(i));
    const { answer } = loadFeatures(positions, [], 'unknown');
    expect((await answer).incomplete).toBe(incomplete);
  });

  // Why: 5 m are the slack for a point on the edge; a stray one is dropped
  // alone.
  it('drops a position outside the box', async () => {
    const { answer, urls } = loadFeatures(
      [
        position(1, { east: 399946 }),
        position(2, { east: 399944 }),
        position(3, { north: 5000256 }),
      ],
      [
        { id: oid('G', 1), mark: 1000 },
        { id: oid('G', 2), mark: 1000 },
      ]
    );
    expect((await answer).points.map((p) => p.id)).toEqual([oid('G', 1)]);
    expect(requestedIds(urls[1]!)).toEqual([oid('G', 1)]);
  });

  // Why: swapped axes or a wrong zone put every point outside; drawing them
  // or saying "no marks here" would both be wrong.
  it('is broken when no position lies in the box', async () => {
    const { answer } = loadFeatures(
      [position(1, { east: 5000100, north: 400100 })],
      []
    );
    await expect(answer).rejects.toBeInstanceOf(SurveyPointAnswerError);
  });

  // Why: a proxy's web page, a refusal and an exception sent with status 200
  // are all no answer.
  it.each([
    ['status 400', EXCEPTION_REPORT_XML, { status: 400, type: 'text/xml' }],
    ['status 200', EXCEPTION_REPORT_XML, { type: 'text/xml' }],
    ['an empty box with status 500', EMPTY_COLLECTION_XML, { status: 500 }],
    ['a web page', EMPTY_COLLECTION_XML, { type: 'text/html' }],
  ])('is broken for %s', async (_what, body, init) => {
    await expect(
      load(() => Promise.resolve(xmlResponse(body, init)))
    ).rejects.toBeInstanceOf(SurveyPointAnswerError);
  });

  // Why: an endless body must not fill the phone's memory.
  it('refuses a body above 5 MB', async () => {
    const big = EMPTY_COLLECTION_XML + ' '.repeat(5 * 1024 * 1024);
    await expect(
      load(() => Promise.resolve(xmlResponse(big)))
    ).rejects.toThrow();
  });
});

describe('sourceFor', () => {
  // Why: outside the bounds nothing may be sent; the edges themselves
  // belong to the source.
  it('finds a source only inside its bounds', () => {
    const { minLat, maxLat, minLon, maxLon } = source.bounds;
    const pick = (lat: number, lon: number) =>
      sourceFor({ lat, lon }, [source]);
    expect(pick(51, 7)).toBe(source);
    expect(pick(minLat, minLon)).toBe(source);
    expect(pick(maxLat, maxLon)).toBe(source);
    expect(pick(minLat - 0.01, 7)).toBeNull();
    expect(pick(maxLat + 0.01, 7)).toBeNull();
    expect(pick(51, minLon - 0.01)).toBeNull();
    expect(pick(51, maxLon + 0.01)).toBeNull();
    expect(pick(Number.NaN, 7)).toBeNull();
  });
});
