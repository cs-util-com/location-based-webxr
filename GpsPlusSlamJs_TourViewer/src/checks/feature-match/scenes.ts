/**
 * The photo test's protocol as plain data: scenes of shots (one shared
 * first shot per scene), the run's shot list, the pairs derived from the
 * shots, the light check per shot, the next open shot and the summary the
 * tester pastes back. Pure, so the slice and every view share one reading.
 *
 * @see scenes.ts.md
 */
import {
  lightCheck,
  MAX_SPOTS,
  type PairKey,
  type ShotLight,
} from "./bench-export";

export type { ShotLight } from "./bench-export";
/** The most own scenes a run can add. */
export const MAX_EXTRA = 8;

export type SceneKind = "light" | "flat" | "deep" | "own";

/**
 * How a shot can take itself: "still" where nothing changes from the
 * scene's previous shot (once the phone rests), "move" where the phone
 * turns first, null where the gyroscope cannot judge the change (a step,
 * a light change, the first shot of a scene): by tap.
 */
type HandsOff = "still" | "move" | null;

/** A shot's key within its scene kind. */
export type ShotKey =
  | "L1"
  | "L2"
  | "L3"
  | "L4"
  | "F1"
  | "F2"
  | "F3"
  | "F4"
  | "F5"
  | "F6"
  | "D1"
  | "D2"
  | "D3"
  | "X1"
  | "X2";

interface ShotDef {
  readonly key: ShotKey;
  /** What to photograph, in a few words. */
  readonly text: string;
  readonly handsOff: HandsOff;
}

/** The shots of each scene kind, in the order they are taken. */
const SCENE_SHOTS: Readonly<Record<SceneKind, readonly ShotDef[]>> = {
  light: [
    { key: "L1", text: "normal light", handsOff: null },
    { key: "L2", text: "again, unchanged", handsOff: "still" },
    { key: "L3", text: "light dimmed", handsOff: null },
    {
      key: "L4",
      text: "as dark as possible, shapes still show",
      handsOff: null,
    },
  ],
  flat: [
    { key: "F1", text: "upright at 1.5 m", handsOff: null },
    { key: "F2", text: "again, unchanged", handsOff: "still" },
    { key: "F3", text: "turned 30-45 deg in its plane", handsOff: "move" },
    { key: "F4", text: "from 3 m", handsOff: null },
    { key: "F5", text: "from 1 m", handsOff: null },
    { key: "F6", text: "1 m to one side at 1.5 m", handsOff: null },
  ],
  deep: [
    { key: "D1", text: "a deep scene", handsOff: null },
    { key: "D2", text: "again, unchanged", handsOff: "still" },
    { key: "D3", text: "1 m to one side", handsOff: null },
  ],
  own: [
    { key: "X1", text: "your own first photo", handsOff: null },
    { key: "X2", text: "your own second photo", handsOff: null },
  ],
};

const SCENE_TITLES: Readonly<Record<SceneKind, string>> = {
  light: "Light",
  flat: "Flat surface",
  deep: "Deep scene",
  own: "Your own pair",
};

export interface Scene {
  /** `light-s1`..`light-s3`, `flat-s1`, `deep-s1`, `own-1`..`own-8`. */
  readonly id: string;
  readonly kind: SceneKind;
  /** The place: 1-3 for the light scenes, 1 for the rest. */
  readonly spot: number;
  readonly title: string;
}

/** One shot of the run; its id `<scene id>/<key>` names its records. */
export interface Shot extends ShotDef {
  readonly id: string;
  readonly scene: string;
  readonly kind: SceneKind;
  readonly spot: number;
  /** Its index within its scene; 0 is the scene's first shot. */
  readonly step: number;
}

const clampInt = (n: number, lo: number, hi: number): number =>
  Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.trunc(n))) : lo;

/** The light scene per place, then flat, deep and the own scenes; clamped. */
export function sceneList(spots: number, extra: number): Scene[] {
  const s = clampInt(spots, 1, MAX_SPOTS);
  const x = clampInt(extra, 0, MAX_EXTRA);
  const scene = (id: string, kind: SceneKind, spot: number): Scene => ({
    id,
    kind,
    spot,
    title: SCENE_TITLES[kind],
  });
  return [
    ...Array.from({ length: s }, (_, i) =>
      scene(`light-s${String(i + 1)}`, "light", i + 1),
    ),
    scene("flat-s1", "flat", 1),
    scene("deep-s1", "deep", 1),
    ...Array.from({ length: x }, (_, i) =>
      scene(`own-${String(i + 1)}`, "own", 1),
    ),
  ];
}

/** Every shot of the run in the order it walks them. */
export const shotList = (spots: number, extra: number): Shot[] =>
  sceneList(spots, extra).flatMap((sc) =>
    SCENE_SHOTS[sc.kind].map((d, step) => ({
      ...d,
      id: `${sc.id}/${d.key}`,
      scene: sc.id,
      kind: sc.kind,
      spot: sc.spot,
      step,
    })),
  );

/** The shot before `list[index]` in its scene; none for a first shot. */
export const previousInScene = (
  list: readonly Shot[],
  index: number,
): Shot | undefined => (list[index]?.step ? list[index - 1] : undefined);

// --- derived pairs -------------------------------------------------------------

/** "real": two captures; "turnN": F1's centre square against F2's turned N deg cw. */
type PairKind = "real" | "turn0" | "turn90" | "turn180";

interface PairDef {
  readonly a: ShotKey;
  readonly b: ShotKey;
  readonly name: string;
  readonly kind: PairKind;
  readonly legacy: PairKey;
  readonly axis: string;
  readonly controlFor: readonly string[];
}

const def = (
  a: ShotKey,
  b: ShotKey,
  kind: PairKind,
  legacy: PairKey,
  axis: string,
  controlFor: readonly string[] = [],
  name = `${a}-${b}`,
): PairDef => ({ a, b, name, kind, legacy, axis, controlFor });

/** The plan's pair table per scene kind. */
const SCENE_PAIRS: Readonly<Record<SceneKind, readonly PairDef[]>> = {
  light: [
    def("L1", "L2", "real", "1a", "light", ["light"]),
    def("L1", "L3", "real", "1b", "light"),
    def("L1", "L4", "real", "1c", "light"),
  ],
  flat: [
    def("F1", "F2", "real", "2a", "control", ["scale", "side-flat", "oblique"]),
    def("F1", "F2", "turn0", "t0", "rot", ["rot"], "F1-T0"),
    def("F1", "F2", "turn90", "t90", "rot", [], "F1-T90"),
    def("F1", "F2", "turn180", "t180", "rot", [], "F1-T180"),
    def("F1", "F3", "real", "2d", "oblique"),
    def("F1", "F4", "real", "3b", "scale"),
    def("F5", "F4", "real", "3c", "scale"),
    def("F1", "F6", "real", "4b", "side-flat"),
  ],
  deep: [
    def("D1", "D2", "real", "4c", "side-deep", ["side-deep"]),
    def("D1", "D3", "real", "4d", "side-deep"),
  ],
  own: [def("X1", "X2", "real", "x", "own")],
};

/** A pair derived from two shots; never stored. */
export interface DerivedPair {
  /** `<scene id>/<name>`, e.g. `flat-s1/F1-T90`. */
  readonly id: string;
  readonly scene: string;
  readonly spot: number;
  readonly name: string;
  /** Shot ids. */
  readonly a: string;
  readonly b: string;
  readonly kind: PairKind;
  /** The protocol key (`bench-export.ts` PAIRS) the PC side reads it by. */
  readonly legacy: PairKey;
  readonly axis: string;
  /** The axes this pair is the control of; empty for a test pair. */
  readonly controlFor: readonly string[];
}

/** Every pair of the run, in shot-list order. */
export const derivedPairs = (spots: number, extra: number): DerivedPair[] =>
  sceneList(spots, extra).flatMap((sc) =>
    SCENE_PAIRS[sc.kind].map((d) => ({
      id: `${sc.id}/${d.name}`,
      scene: sc.id,
      spot: sc.spot,
      name: d.name,
      a: `${sc.id}/${d.a}`,
      b: `${sc.id}/${d.b}`,
      kind: d.kind,
      legacy: d.legacy,
      axis: d.axis,
      controlFor: d.controlFor,
    })),
  );

/** What the pair rules read of a shot's photo. */
interface ShotPhoto {
  readonly id: string;
  readonly greyMean: number;
}
/** The photos by shot id; a shot without one has no entry. */
export type ShotPhotos = Readonly<Record<string, ShotPhoto | undefined>>;

/** The pairs that name `shot`: what a retake of it measures again. */
export const pairsUsing = (
  pairs: readonly DerivedPair[],
  shot: string,
): DerivedPair[] => pairs.filter((p) => p.a === shot || p.b === shot);

/** The pairs whose two shots have a photo. */
export const readyPairs = (
  pairs: readonly DerivedPair[],
  photos: ShotPhotos,
): DerivedPair[] => pairs.filter((p) => photos[p.a] && photos[p.b]);

/** The key a pair's result is stored under: stale after either retake. */
export const resultKey = (p: DerivedPair, idA: string, idB: string): string =>
  `${p.id}@${idA}+${idB}`;

/** The ready pairs by the key their result is stored under, in run order. */
export function readyResultKeys(
  pairs: readonly DerivedPair[],
  photos: ShotPhotos,
): Map<string, DerivedPair> {
  const out = new Map<string, DerivedPair>();
  for (const p of readyPairs(pairs, photos)) {
    out.set(resultKey(p, photos[p.a]!.id, photos[p.b]!.id), p);
  }
  return out;
}

// --- the light check -----------------------------------------------------------

/**
 * A light shot's check against its scene's L1 (L2 by the control rule,
 * L3 and L4 by the dimmed rule), and L4 against L3; null for every other
 * shot or while a photo it needs is missing.
 */
export function lightOf(shot: string, photos: ShotPhotos): ShotLight | null {
  const m = /^(light-s\d+)\/(L[234])$/.exec(shot);
  const own = photos[shot];
  const first = m ? photos[`${m[1]}/L1`] : undefined;
  if (!m || !own || !first) return null;
  const key = m[2] === "L2" ? "1a" : m[2] === "L3" ? "1b" : "1c";
  const check = lightCheck(key, first.greyMean, own.greyMean);
  const dimmed = photos[`${m[1]}/L3`];
  if (
    m[2] === "L4" &&
    check === "ok" &&
    dimmed &&
    own.greyMean > dimmed.greyMean
  ) {
    return "not-darker-than-dimmed";
  }
  return check;
}

/** A shot's light check failed: it wants a retake. */
export const needsRetake = (shot: string, photos: ShotPhotos): boolean => {
  const l = lightOf(shot, photos);
  return l !== null && l !== "ok";
};

/**
 * The first open shot (no photo, not skipped) after `from`, else the
 * first one before it; null when no other shot is open.
 */
export function nextOpen(
  list: readonly Shot[],
  photos: ShotPhotos,
  from: number,
  skipped: ReadonlySet<string> = new Set(),
): number | null {
  const open = (s: Shot): boolean => !photos[s.id] && !skipped.has(s.id);
  const after = list.findIndex((s, i) => i > from && open(s));
  if (after >= 0) return after;
  const first = list.findIndex(open);
  return first >= 0 && first !== from ? first : null;
}

// --- the summary ---------------------------------------------------------------

/**
 * The run's zip: `YYYY-MM-DD-HHMM-feature-match-run-<session>.zip`, the
 * local date and time the run started (`startedAt`, epoch ms) first, so
 * runs saved into one folder are told apart and sort by when they were
 * taken. Throws a RangeError for a time that is no date.
 */
export function runZipName(session: string, startedAt: number): string {
  const d = new Date(startedAt);
  if (!Number.isFinite(d.getTime())) {
    throw new RangeError(`runZipName: no date: ${String(startedAt)}`);
  }
  const two = (n: number): string => String(n).padStart(2, "0");
  const stamp = `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}`;
  return `${stamp}-feature-match-run-${session}.zip`;
}

export interface SummaryInput {
  readonly session: string;
  /** The run zip's name (`runZipName`). */
  readonly file: string;
  readonly spots: number;
  readonly extra: number;
  readonly photos: ShotPhotos;
  /** Photos taken again over a shot that had one (lost photos are not). */
  readonly retakes: number;
  /** The measured outcomes by result key; a stale key counts as nothing. */
  readonly results: Readonly<
    Record<
      string,
      {
        readonly status: "done" | "failed";
        readonly context?: "beside-camera" | "idle";
        readonly hidden?: boolean;
      }
    >
  >;
  readonly device: string;
  /** The methods ticked; the summary names those the phone measures. */
  readonly methods?: {
    readonly sift: boolean;
    readonly xfeat: boolean;
    readonly aliked: boolean;
    readonly siftLightGlue: boolean;
  };
}

/** The methods line: the ones the phone measures, XFeat left for the PC. */
function methodsLine(m: NonNullable<SummaryInput["methods"]>): string {
  const names = [
    m.sift ? "SIFT" : null,
    m.aliked ? "ALIKED + LightGlue" : null,
    m.siftLightGlue ? "SIFT + LightGlue" : null,
  ].filter((n) => n !== null);
  return `Methods on this phone: ${names.length ? names.join(", ") : "none"}${m.xfeat ? " (XFeat is not measured on this phone: it is for the PC)" : ""}`;
}

/** The plain text in the zip: what is taken, missing, ready and checked. */
export function summaryText(i: SummaryInput): string {
  const list = shotList(i.spots, i.extra);
  const pairs = derivedPairs(i.spots, i.extra);
  const taken = list.filter((s) => i.photos[s.id]);
  const missing = list.filter((s) => !i.photos[s.id]);
  const light = list.flatMap((s) => {
    const l = lightOf(s.id, i.photos);
    return l ? [`${s.id} ${l}`] : [];
  });
  const places = clampInt(i.spots, 1, MAX_SPOTS);
  const keys = [...readyResultKeys(pairs, i.photos).keys()];
  const count = (status: "done" | "failed"): number =>
    keys.filter((k) => i.results[k]?.status === status).length;
  const measured = count("done");
  const failed = count("failed");
  const done = keys.flatMap((k) => {
    const r = i.results[k];
    return r?.status === "done" ? [r] : [];
  });
  const timings = `Timings: ${String(done.filter((r) => r.context === "beside-camera").length)} measured beside the camera, ${String(done.filter((r) => r.context === "idle").length)} idle, ${String(done.filter((r) => r.hidden === true).length)} with the page hidden`;
  return [
    "Feature matcher photo test - summary",
    `Session: ${i.session}`,
    `Shots taken: ${String(taken.length)} of ${String(list.length)} (light at ${String(places)} place${places === 1 ? "" : "s"})`,
    `Missing: ${missing.length ? missing.map((s) => s.id).join(", ") : "none"}`,
    `Pairs ready: ${String(readyPairs(pairs, i.photos).length)} of ${String(pairs.length)}`,
    `Light checks: ${light.length ? light.join(", ") : "-"}`,
    `Retakes: ${String(i.retakes)}`,
    `Pairs measured on this phone: ${String(measured)}, failed: ${String(failed)}, pending (to be measured on the PC): ${String(keys.length - measured - failed)}`,
    ...(i.methods ? [methodsLine(i.methods)] : []),
    timings,
    `File: ${i.file}`,
    `Phone: ${i.device}`,
    "No location and no names are included; only the file name says when the run started.",
  ].join("\n");
}
