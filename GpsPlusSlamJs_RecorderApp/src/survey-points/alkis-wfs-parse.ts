/**
 * Reads the two answers of a land register's WFS (the AAA model as GML)
 * into checked features. Everything in them is untrusted: a broken answer
 * throws, a bad feature is dropped alone.
 *
 * @see alkis-wfs-parse.ts.md
 */
import { SurveyPointAnswerError } from './survey-point-source';
import type { UtmPosition, UtmZone } from './utm';

const WFS_NS = 'http://www.opengis.net/wfs/2.0';
const GML_NS = 'http://www.opengis.net/gml/3.2';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const OID_PREFIX = 'urn:adv:oid:';
const ID_PATTERN = /^[A-Za-z0-9]{16}$/;
/** An integer from 0 to 99999. */
const CODE_PATTERN = /^\d{1,5}$/;
const NUMBER_PATTERN = /^[+-]?\d+(\.\d+)?$/;

export interface ParsedPosition extends UtmPosition {
  readonly id: string;
  readonly boundaryPointId: string;
  readonly accuracyCode?: number;
}

export interface ParsedBoundaryPoint {
  readonly id: string;
  /** Absent when the register names no mark. */
  readonly markCode?: number;
}

export interface ParsedAnswer<T> {
  readonly features: readonly T[];
  /** Features that could not be read. */
  readonly dropped: number;
  /** The service matched more features than it returned. */
  readonly incomplete: boolean;
}

/** The first request's answer: the positions, on the grid of `zone`. */
export function parsePositions(
  xml: string,
  zone: UtmZone
): ParsedAnswer<ParsedPosition> {
  return parseCollection(xml, 'AX_PunktortTA', (el) => readPosition(el, zone));
}

/** The second request's answer: the boundary points and their marks. */
export function parseBoundaryPoints(
  xml: string
): ParsedAnswer<ParsedBoundaryPoint> {
  return parseCollection(xml, 'AX_Grenzpunkt', readBoundaryPoint);
}

function parseCollection<T>(
  xml: string,
  typeName: string,
  read: (feature: Element) => T | null
): ParsedAnswer<T> {
  const root = parseRoot(xml);
  const features: T[] = [];
  let dropped = 0;
  for (const member of root.children) {
    if (member.namespaceURI !== WFS_NS || member.localName !== 'member') {
      continue;
    }
    const element = member.firstElementChild;
    const feature = element?.localName === typeName ? read(element) : null;
    if (feature === null) dropped += 1;
    else features.push(feature);
  }
  if (dropped > 0 && features.length === 0) {
    throw new SurveyPointAnswerError('no feature of the answer is readable');
  }
  const count = (name: string): number => Number(root.getAttribute(name));
  return {
    features,
    dropped,
    incomplete: count('numberMatched') > count('numberReturned'),
  };
}

function parseRoot(xml: string): Element {
  // Before the parser sees it: entities can blow up a small file.
  if (/<!DOCTYPE/i.test(xml)) {
    throw new SurveyPointAnswerError('the answer declares a document type');
  }
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  // Chrome puts its error element inside the broken document, so it is
  // looked for everywhere. An exception report can also end a cut answer.
  for (const fault of ['parsererror', 'ExceptionReport']) {
    if (doc.getElementsByTagNameNS('*', fault).length > 0) {
      throw new SurveyPointAnswerError(`the answer holds a ${fault}`);
    }
  }
  const root = doc.documentElement;
  if (root.namespaceURI !== WFS_NS || root.localName !== 'FeatureCollection') {
    throw new SurveyPointAnswerError('the answer is no feature collection');
  }
  return root;
}

/** The first element of that name inside `el`, in any namespace: the one of
 *  the features carries a version number. */
const inside = (el: Element, name: string): Element | null =>
  el.getElementsByTagNameNS('*', name)[0] ?? null;

const textOf = (el: Element): string => (el.textContent ?? '').trim();

function readId(text: string | null): string | null {
  return text !== null && ID_PATTERN.test(text) ? text : null;
}

/** The code, undefined without the element, null when it is no code. */
function readCode(el: Element | null): number | null | undefined {
  if (el === null) return undefined;
  const text = textOf(el);
  return CODE_PATTERN.test(text) ? Number(text) : null;
}

function readCoordinates(feature: Element, zone: UtmZone): UtmPosition | null {
  const point = inside(feature, 'Point');
  const pos = point && inside(point, 'pos');
  if (!pos || !point.getAttribute('srsName')?.endsWith(`EPSG::258${zone}`)) {
    return null;
  }
  const parts = textOf(pos).split(/\s+/);
  if (parts.length !== 2 || !parts.every((p) => NUMBER_PATTERN.test(p))) {
    return null;
  }
  return { east: Number(parts[0]), north: Number(parts[1]) };
}

function readPosition(feature: Element, zone: UtmZone): ParsedPosition | null {
  const id = readId(feature.getAttributeNS(GML_NS, 'id'));
  const href = inside(feature, 'istTeilVon')?.getAttributeNS(XLINK_NS, 'href');
  const boundaryPointId = href?.startsWith(OID_PREFIX)
    ? readId(href.slice(OID_PREFIX.length))
    : null;
  const coordinates = readCoordinates(feature, zone);
  const accuracyCode = readCode(inside(feature, 'genauigkeitsstufe'));
  if (!id || !boundaryPointId || !coordinates || accuracyCode === null) {
    return null;
  }
  return {
    id,
    boundaryPointId,
    ...coordinates,
    ...(accuracyCode === undefined ? {} : { accuracyCode }),
  };
}

function readBoundaryPoint(feature: Element): ParsedBoundaryPoint | null {
  const id = readId(feature.getAttributeNS(GML_NS, 'id'));
  const markCode = readCode(inside(feature, 'abmarkung_Marke'));
  if (!id || markCode === null) return null;
  return { id, ...(markCode === undefined ? {} : { markCode }) };
}
