// @vitest-environment jsdom
/**
 * Why these tests matter: everything the service sends is untrusted. One bad
 * feature may cost one symbol, never the whole box; a broken answer must be
 * told from an empty one, or the user reads "no marks here" for an outage.
 */
import { describe, expect, it } from 'vitest';
import {
  EMPTY_COLLECTION_XML,
  EXCEPTION_REPORT_XML,
  boundaryPointsXml,
  oid,
  positionsXml,
} from '../test-utils/alkis-wfs-fixtures';
import { SurveyPointAnswerError } from './survey-point-source';
import { parseBoundaryPoints, parsePositions } from './alkis-wfs-parse';

const GOOD = {
  id: oid('P', 1),
  partOf: oid('G', 1),
  east: '400110.123',
  north: '5000220.456',
  accuracy: 2100,
} as const;

describe('parsePositions', () => {
  // Why: the shape of the real answer, with and without an accuracy class
  // (about a quarter of the positions have none).
  it('reads the id, the boundary point, the coordinates and the class', () => {
    const answer = parsePositions(
      positionsXml([
        GOOD,
        { id: oid('P', 2), partOf: oid('G', 2), east: 400020, north: 5000030 },
      ]),
      32
    );
    expect(answer).toEqual({
      features: [
        {
          id: oid('P', 1),
          boundaryPointId: oid('G', 1),
          east: 400110.123,
          north: 5000220.456,
          accuracyCode: 2100,
        },
        {
          id: oid('P', 2),
          boundaryPointId: oid('G', 2),
          east: 400020,
          north: 5000030,
        },
      ],
      dropped: 0,
      incomplete: false,
    });
  });

  // Why: an empty box is a good answer; it does not even declare the
  // features' namespace.
  it('reads an empty collection as no features', () => {
    expect(parsePositions(EMPTY_COLLECTION_XML, 32)).toEqual({
      features: [],
      dropped: 0,
      incomplete: false,
    });
  });

  // Why: the note must say when the service cut the answer.
  it('is incomplete when more matched than came back', () => {
    expect(parsePositions(positionsXml([GOOD], 2), 32).incomplete).toBe(true);
  });

  // Why: each of these is one bad feature next to a good one; only the bad
  // one may go.
  it.each([
    ['a short id', { id: 'DEXX1' }],
    [
      'a boundary point id with a stray character',
      { partOf: `${oid('G', 2).slice(0, 15)}&#x2F;` },
    ],
    ['a class that is no integer', { accuracy: '21.5' }],
    ['a class out of range', { accuracy: '123456' }],
    ['a coordinate that is no number', { east: 'abc' }],
    ['an infinite coordinate', { north: 'Infinity' }],
    ['a third coordinate', { north: '5000100 12' }],
    ['another coordinate system', { srs: 'urn:ogc:def:crs:EPSG::25833' }],
  ])('drops only the feature with %s', (_what, bad) => {
    const answer = parsePositions(
      positionsXml([GOOD, { ...GOOD, id: oid('P', 2), ...bad }]),
      32
    );
    expect(answer.features.map((f) => f.id)).toEqual([oid('P', 1)]);
    expect(answer.dropped).toBe(1);
  });

  // Why: when nothing of what came back can be used, the format changed.
  // Reading that as "no marks here" would be a wrong statement.
  it('is broken when features came back and none is usable', () => {
    expect(() =>
      parsePositions(positionsXml([{ ...GOOD, east: 'x' }]), 32)
    ).toThrow(SurveyPointAnswerError);
  });

  // Why: none of these is an answer to the question, whatever its status.
  it.each([
    ['an exception report', EXCEPTION_REPORT_XML],
    ['cut XML', positionsXml([GOOD]).slice(0, 900)],
    ['a web page', '<!DOCTYPE html><html><body>Wartung</body></html>'],
    ['a well-formed web page', '<html><body><p>Wartung</p></body></html>'],
    ['nothing', ''],
    [
      'a collection of another namespace',
      '<FeatureCollection numberReturned="0" numberMatched="0"/>',
    ],
    [
      'a collection the server broke off with an exception',
      positionsXml([GOOD]).replace(
        '</wfs:FeatureCollection>',
        `<wfs:truncatedResponse>${EXCEPTION_REPORT_XML.replace(/<\?.*?\?>/, '')}</wfs:truncatedResponse></wfs:FeatureCollection>`
      ),
    ],
  ])('refuses %s', (_what, xml) => {
    expect(() => parsePositions(xml, 32)).toThrow(SurveyPointAnswerError);
  });

  // Why: entity declarations can blow a small file up in memory, so a
  // document type is refused before the parser sees it.
  it('refuses a document type declaration', () => {
    const xml = positionsXml([GOOD]).replace(
      '?>',
      '?><!DOCTYPE x [<!ENTITY a "b">]>'
    );
    expect(() => parsePositions(xml, 32)).toThrow(/document type/);
  });
});

describe('parseBoundaryPoints', () => {
  // Why: a missing mark element is a statement of the register (no mark),
  // not a broken feature.
  it('reads the mark codes, a missing one included', () => {
    const answer = parseBoundaryPoints(
      boundaryPointsXml([
        { id: oid('G', 1), mark: 1000 },
        { id: oid('G', 2) },
        { id: oid('G', 3), mark: 'stone' },
      ])
    );
    expect(answer.features).toEqual([
      { id: oid('G', 1), markCode: 1000 },
      { id: oid('G', 2) },
    ]);
    expect(answer.dropped).toBe(1);
  });
});
