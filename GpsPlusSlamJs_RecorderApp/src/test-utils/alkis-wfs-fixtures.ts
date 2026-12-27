/**
 * Answers of a land register's WFS for the survey point tests: the shape is
 * the real service's, every id and number is invented. No test may ask the
 * real service.
 */
import { Blob as NodeBlob } from 'node:buffer';
import { vi } from 'vitest';

/**
 * For a jsdom test that reads a Response: its body is Node's Blob, and
 * jsdom's own Blob would turn that into the text "[object Blob]" where the
 * framework puts the content type on it. A browser has one Blob only.
 */
export function useNodeBlob(): void {
  vi.stubGlobal('Blob', NodeBlob);
}

export interface FixturePosition {
  readonly id: string;
  /** The boundary point it belongs to. */
  readonly partOf: string;
  readonly east: number | string;
  readonly north: number | string;
  readonly accuracy?: number | string;
  readonly srs?: string;
}

export interface FixtureBoundaryPoint {
  readonly id: string;
  /** Absent: the element is missing. */
  readonly mark?: number | string;
}

const SRS_32 = 'urn:ogc:def:crs:EPSG::25832';

/** An invented 16-character object id: `P` for a position, `G` for a point. */
export const oid = (kind: 'P' | 'G', n: number): string =>
  `DEXX${kind}${String(n).padStart(11, '0')}`;

function collection(
  members: readonly string[],
  matched: number | 'unknown'
): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<wfs:FeatureCollection timeStamp="2026-01-01T12:00:00.000+01:00" numberReturned="${members.length}" numberMatched="${matched}"
  xmlns="http://www.adv-online.de/namespaces/adv/gid/7.1"
  xmlns:gml="http://www.opengis.net/gml/3.2"
  xmlns:wfs="http://www.opengis.net/wfs/2.0"
  xmlns:xlink="http://www.w3.org/1999/xlink">
<wfs:boundedBy>
<gml:Envelope srsName="${SRS_32}" srsDimension="2">
<gml:lowerCorner>400010.000 5000020.000</gml:lowerCorner>
<gml:upperCorner>400120.000 5000230.000</gml:upperCorner>
</gml:Envelope>
</wfs:boundedBy>
${members.map((m) => `<wfs:member>\n${m}\n</wfs:member>`).join('\n')}
</wfs:FeatureCollection>`;
}

export function positionsXml(
  positions: readonly FixturePosition[],
  matched: number | 'unknown' = positions.length
): string {
  return collection(
    positions.map(
      (p, i) => `<AX_PunktortTA gml:id="${p.id}">
<istTeilVon xlink:href="urn:adv:oid:${p.partOf}"/>
<position>
<gml:Point gml:id="o1.id.${i + 1}.position.Geom_0" srsName="${p.srs ?? SRS_32}" srsDimension="2">
<gml:pos>${p.east} ${p.north}</gml:pos>
</gml:Point>
</position>${
        p.accuracy === undefined
          ? ''
          : `
<qualitaetsangaben>
<AX_DQPunktort>
<genauigkeitsstufe>${p.accuracy}</genauigkeitsstufe>
</AX_DQPunktort>
</qualitaetsangaben>`
      }
</AX_PunktortTA>`
    ),
    matched
  );
}

export function boundaryPointsXml(
  points: readonly FixtureBoundaryPoint[],
  matched = points.length
): string {
  return collection(
    points.map(
      (p) => `<AX_Grenzpunkt gml:id="${p.id}">${
        p.mark === undefined
          ? ''
          : `\n<abmarkung_Marke>${p.mark}</abmarkung_Marke>`
      }
</AX_Grenzpunkt>`
    ),
    matched
  );
}

/** An empty box: no member, and the features' namespace is not declared. */
export const EMPTY_COLLECTION_XML = `<?xml version="1.0" encoding="utf-8"?>
<wfs:FeatureCollection timeStamp="2026-01-01T12:00:00.000+01:00" numberReturned="0" numberMatched="0" xmlns:wfs="http://www.opengis.net/wfs/2.0"></wfs:FeatureCollection>`;

export const EXCEPTION_REPORT_XML = `<?xml version="1.0"?>
<ows:ExceptionReport xmlns:ows="http://www.opengis.net/ows/1.1" version="1.0.0">
<ows:Exception exceptionCode="NoApplicableCode" locator="InvalidParameterValue">
<ows:ExceptionText>InvalidParameterValue</ows:ExceptionText>
</ows:Exception>
</ows:ExceptionReport>`;

const GML_CONTENT_TYPE = 'application/gml+xml; version=3.2.1; charset=utf-8';

export function xmlResponse(
  body: string,
  { status = 200, type = GML_CONTENT_TYPE } = {}
): Response {
  return new Response(body, { status, headers: { 'content-type': type } });
}

/** Which of the two requests an address is. */
export const isPositionRequest = (url: string): boolean =>
  url.includes('TYPENAMES=adv:AX_PunktortTA');

/** The ids request 2 asks for, in the order of the address. */
export const requestedIds = (url: string): string[] =>
  (/RESOURCEID=([^&]*)/.exec(url)?.[1] ?? '').split(',');

/** A `fetch` that answers like the service from the given features. */
export function fakeWfs(
  positions: readonly FixturePosition[],
  points: readonly FixtureBoundaryPoint[],
  matched?: number | 'unknown'
): { readonly fetchImpl: typeof fetch; readonly urls: string[] } {
  const urls: string[] = [];
  const byId = new Map(points.map((p) => [p.id, p]));
  const fetchImpl = ((input: RequestInfo | URL): Promise<Response> => {
    const url = input as string;
    urls.push(url);
    if (isPositionRequest(url)) {
      return Promise.resolve(xmlResponse(positionsXml(positions, matched)));
    }
    const found = requestedIds(url).flatMap((id) => byId.get(id) ?? []);
    return Promise.resolve(xmlResponse(boundaryPointsXml(found)));
  }) as typeof fetch;
  return { fetchImpl, urls };
}
