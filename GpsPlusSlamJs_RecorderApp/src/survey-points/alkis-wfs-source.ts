/**
 * Boundary points from the land register of North Rhine-Westphalia (ALKIS),
 * through its WFS.
 *
 * Two kinds of request, because the service offers no join: the positions
 * in the box, then the boundary points those positions belong to, which say
 * what mark was set. Plain GET requests without own headers, so the browser
 * sends no preflight.
 *
 * @see alkis-wfs-source.ts.md
 */
import { readResponseBodyCapped } from 'gps-plus-slam-app-framework/storage/capped-response-body';
import { createLogger } from 'gps-plus-slam-app-framework/utils/logger';
import {
  parseBoundaryPoints,
  parsePositions,
  type ParsedBoundaryPoint,
  type ParsedPosition,
} from './alkis-wfs-parse';
import { etrs89ToGps } from './etrs89-to-gps';
import { classifyMark } from './survey-point-codes';
import {
  SurveyPointAnswerError,
  type SurveyPoint,
  type SurveyPointIo,
  type SurveyPointSource,
  type UtmBox,
} from './survey-point-source';
import { utmToLatLon } from './utm';

const log = createLogger('SurveyPoints');

const SERVICE_URL =
  'https://www.wfs.nrw.de/geobasis/wfs_nw_alkis_aaa-modell-basiert' +
  '?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature';
const ZONE = 32;
const CRS = `urn:ogc:def:crs:EPSG::258${ZONE}`;
/** Three times the fullest box measured (674 positions). */
const MAX_POSITIONS = 2000;
/** An address of about 7,000 characters. The service took 471 ids and
 *  refused 674 (status 414). */
const IDS_PER_REQUEST = 400;
/** The largest answer measured was 1.3 MB. */
const MAX_BODY_BYTES = 5 * 1024 * 1024;
/** A position on the edge of the box may lie this far outside. */
const BOX_SLACK_M = 5;
const XML_CONTENT_TYPE = /^(application|text)\/([\w.+-]+\+)?xml\b/i;

const positionsUrl = ({ minE, minN, maxE, maxN }: UtmBox): string =>
  `${SERVICE_URL}&TYPENAMES=adv:AX_PunktortTA&SRSNAME=${CRS}` +
  `&BBOX=${minE},${minN},${maxE},${maxN},${CRS}` +
  '&PROPERTYNAME=adv:istTeilVon,adv:position,adv:qualitaetsangaben/adv:AX_DQPunktort/adv:genauigkeitsstufe' +
  `&COUNT=${MAX_POSITIONS}`;

const boundaryPointsUrl = (ids: readonly string[]): string =>
  `${SERVICE_URL}&TYPENAMES=adv:AX_Grenzpunkt&RESOURCEID=${ids.join(',')}` +
  '&PROPERTYNAME=adv:abmarkung_Marke';

async function getXml(url: string, io: SurveyPointIo): Promise<string> {
  // Not called as a method of `io`: a browser's fetch refuses that.
  const { fetchImpl, signal } = io;
  // The next batch must not start once the load was given up.
  signal.throwIfAborted();
  const response = await fetchImpl(url, { signal });
  if (response.status !== 200) {
    throw new SurveyPointAnswerError(`status ${response.status}`);
  }
  if (!XML_CONTENT_TYPE.test(response.headers.get('content-type') ?? '')) {
    throw new SurveyPointAnswerError('the answer is no XML');
  }
  const body = await readResponseBodyCapped(response, MAX_BODY_BYTES);
  return body.text();
}

const isInBox = (box: UtmBox, { east, north }: ParsedPosition): boolean =>
  east >= box.minE - BOX_SLACK_M &&
  east <= box.maxE + BOX_SLACK_M &&
  north >= box.minN - BOX_SLACK_M &&
  north <= box.maxN + BOX_SLACK_M;

/** The better class first, none last, then the lower id: the choice between
 *  two positions of one point must not depend on the answer's order. */
function isBetter(a: ParsedPosition, b: ParsedPosition): boolean {
  const classA = a.accuracyCode ?? Infinity;
  const classB = b.accuracyCode ?? Infinity;
  return classA === classB ? a.id < b.id : classA < classB;
}

function bestPositions(
  positions: readonly ParsedPosition[]
): Map<string, ParsedPosition> {
  const best = new Map<string, ParsedPosition>();
  for (const position of positions) {
    const known = best.get(position.boundaryPointId);
    if (!known || isBetter(position, known)) {
      best.set(position.boundaryPointId, position);
    }
  }
  return best;
}

/** Asks for all of them, sorted: a choice of the nearest would tell the
 *  server where in the box the user stands. */
async function loadBoundaryPoints(
  ids: Iterable<string>,
  io: SurveyPointIo
): Promise<{
  readonly points: readonly ParsedBoundaryPoint[];
  readonly dropped: number;
  readonly incomplete: boolean;
}> {
  const sorted = [...ids].sort();
  const points: ParsedBoundaryPoint[] = [];
  let dropped = 0;
  let incomplete = false;
  for (let i = 0; i < sorted.length; i += IDS_PER_REQUEST) {
    const batch = sorted.slice(i, i + IDS_PER_REQUEST);
    const answer = parseBoundaryPoints(
      await getXml(boundaryPointsUrl(batch), io)
    );
    points.push(...answer.features);
    dropped += answer.dropped;
    incomplete ||= answer.incomplete;
  }
  return { points, dropped, incomplete };
}

export function createNwSurveyPointSource({
  now = Date.now,
}: { readonly now?: () => number } = {}): SurveyPointSource {
  return {
    id: 'nw',
    zone: ZONE,
    credit: 'Source: Geobasis NRW, dl-de/zero-2.0',
    bounds: { minLat: 50.24, maxLat: 52.56, minLon: 5.61, maxLon: 9.59 },
    async load(box, io) {
      const answer = parsePositions(await getXml(positionsUrl(box), io), ZONE);
      const inBox = answer.features.filter((p) => isInBox(box, p));
      if (answer.features.length > 0 && inBox.length === 0) {
        // Swapped axes or another zone.
        throw new SurveyPointAnswerError('no position lies in the box');
      }
      const positions = bestPositions(inBox);
      const marks = await loadBoundaryPoints(positions.keys(), io);

      const epochMs = now();
      const points: SurveyPoint[] = [];
      for (const { id, markCode } of marks.points) {
        const position = positions.get(id);
        if (!position) continue;
        if (markCode === undefined || classifyMark(markCode) !== 'mark') {
          continue;
        }
        points.push({
          id,
          ...etrs89ToGps(utmToLatLon(position, ZONE), epochMs),
          markCode,
          ...(position.accuracyCode === undefined
            ? {}
            : { accuracyCode: position.accuracyCode }),
        });
      }
      const dropped =
        answer.dropped + marks.dropped + answer.features.length - inBox.length;
      // No count of points: the register is public and the boxes lie on a
      // fixed grid, so the counts could name the box in an error report.
      log.info(`Loaded, ${dropped} unusable features dropped`);
      return {
        points,
        incomplete:
          answer.incomplete ||
          marks.incomplete ||
          // The service may not say how many matched.
          answer.features.length + answer.dropped >= MAX_POSITIONS,
      };
    },
  };
}
