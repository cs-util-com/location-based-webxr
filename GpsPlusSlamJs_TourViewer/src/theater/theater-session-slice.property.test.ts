import { isDeepStrictEqual } from "node:util";
import fc from "fast-check";
import { expect, it } from "vitest";
import {
  hasActor,
  keptTakes,
  NEW_SCENE,
  parseTheaterScene,
  theaterDocumentActions,
} from "../theater-document";
import {
  purgeBegun,
  stepTheater,
  theaterReducer,
  type FlowEvent,
  type FlowState,
  type TheaterState,
} from "./theater-session-slice";

/** One thing that happens: something that is possible now, or anything. */
interface Happening {
  readonly kind:
    | "step"
    | "anything"
    | "purge begins"
    | "purge"
    | "found"
    | "opened"
    | "actors";
  readonly pick: number;
  readonly actorId: string;
  readonly seconds: number;
}
const happening: fc.Arbitrary<Happening> = fc.record({
  kind: fc.oneof(
    { weight: 12, arbitrary: fc.constant("step" as const) },
    { weight: 2, arbitrary: fc.constant("anything" as const) },
    { weight: 2, arbitrary: fc.constant("actors" as const) },
    {
      weight: 1,
      arbitrary: fc.constantFrom("purge begins", "purge", "found", "opened"),
    },
  ),
  pick: fc.nat({ max: 10_000 }),
  actorId: fc.constantFrom(...NEW_SCENE.actors.map((actor) => actor.actorId)),
  seconds: fc.oneof(
    fc.integer({ min: 0, max: 20 }),
    fc.double({ min: 0, max: 20, noNaN: true }),
  ),
});

/** What a person at the takes does, with what fits there; `id` is new. */
function events(s: TheaterState, h: Happening, id: string): FlowEvent[] {
  const { actorId, seconds: headS, seconds: lengthS } = h;
  const { scene, draft } = s.document;
  const taken = scene.takes[h.pick % (scene.takes.length || 1)]?.takeId;
  const takeId = s.session.state === "exporting" ? null : draft?.takeId;
  return [
    ...(s.session.micOpen ? [] : [{ type: "mic opened" } as const]),
    { type: "enter ar" },
    { type: "place" },
    { type: "move stage" },
    { type: "choose", actorId, headS },
    { type: "record", headS },
    { type: "countdown end", takeId: id },
    { type: "stop", recordedS: lengthS },
    { type: "timeout", recordedS: lengthS },
    { type: "interrupt", recordedS: lengthS },
    { type: "recover" },
    { type: "discard" },
    { type: "keep" },
    { type: "next" },
    { type: "open" },
    { type: "select", takeId: taken ?? "none" },
    { type: "delete" },
    { type: "retake" },
    { type: "continue", headS },
    { type: "bring rest", recordedS: lengthS },
    { type: "undo" },
    { type: "redo" },
    { type: "open bin" },
    { type: "export" },
    { type: "back" },
    { type: "back", pick: true },
    { type: "done", takeId: takeId ?? null },
    { type: "failed", takeId: takeId ?? null },
  ];
}
const SURPRISES = (h: Happening): FlowEvent[] => [
  { type: "ar ended", recordedS: h.seconds },
  { type: "mic closed", recordedS: h.seconds },
  { type: "mic opened" },
  { type: "done", takeId: "none" },
  { type: "failed", takeId: "none" },
  { type: "countdown end", takeId: "take-1" },
];

/** The event of `h`: mostly the next one that is possible, so that a run gets
 *  far. */
function pickEvent(s: TheaterState, h: Happening, id: string): FlowEvent {
  const all = events(s, h, id);
  if (h.kind === "anything") all.push(...SURPRISES(h));
  const from = h.pick % all.length;
  const row = [...all.slice(from), ...all.slice(0, from)];
  const isPossible = (e: FlowEvent): boolean =>
    h.kind === "anything" || stepTheater(s, e).refusal === null;
  return row.find(isPossible) ?? row[0]!;
}

/** Somebody is taken out, put in or drawn as somebody else. */
function casting({ pick, actorId, seconds }: Happening, id: string) {
  const { actorAdded, actorRemoved, actorRecast } = theaterDocumentActions;
  const figureId = id.replace("-", "");
  const figure = { figureId, heightM: 1, crownTop: 0.1, neck: 0.3 };
  // The same three again and again, so that there are takes of them.
  if (pick % 4 === 0) return actorRecast({ actorId, figure });
  if (pick % 4 === 1) return actorRemoved({ actorId });
  const name = `At ${seconds}`;
  return actorAdded({ actorId: `new-${pick % 5}`, name, figure });
}

const WAITS: readonly FlowState[] = ["reviewing", "recovering", "saving"];
const MAY_WAIT: readonly FlowState[] = [...WAITS, "not-in-ar", "placing"];
const DECISIONS: readonly string[] = [
  ...["done", "delete", "undo", "redo", "bring rest", "actors"],
];
const keptIds = (s: TheaterState): string =>
  keptTakes(s.document.scene)
    .map(({ takeId, lengthS }) => `${takeId} ${lengthS}`)
    .join();
const idsOf = ({ document }: TheaterState): string[] =>
  [...document.scene.takes, document.draft].flatMap((take) =>
    take ? [take.takeId] : [],
  );
/** Whether the scene can be written and read back: nobody meets themselves. */
function isFile({ document }: TheaterState): boolean {
  const file: unknown = JSON.parse(JSON.stringify(document.scene));
  return isDeepStrictEqual(parseTheaterScene(file), document.scene);
}

interface Moment {
  readonly before: TheaterState;
  readonly after: TheaterState;
  readonly refusal: string | null;
  /** The step, or what else happened. */
  readonly what: string;
  readonly purged: readonly string[];
}

/** Does what `h` says; a take that begins or is found gets `id`. */
function happen(before: TheaterState, h: Happening, id: string): Moment {
  const { takesPurged, takeRecorded, sceneOpened } = theaterDocumentActions;
  const other = { before, refusal: null, what: h.kind, purged: [] };
  if (h.kind === "purge begins") {
    return { ...other, after: theaterReducer(before, purgeBegun()) };
  }
  if (h.kind === "purge") {
    const purged = idsOf(before).filter((_, n) => n % 3 === h.pick % 3);
    const after = theaterReducer(before, takesPurged({ takeIds: purged }));
    return { ...other, after, purged };
  }
  if (h.kind === "found") {
    const { actorId, seconds: startS } = h;
    const take = { takeId: id, actorId, startS, lengthS: 1, againId: null };
    return { ...other, after: theaterReducer(before, takeRecorded(take)) };
  }
  if (h.kind === "opened") {
    return { ...other, after: theaterReducer(before, sceneOpened(NEW_SCENE)) };
  }
  if (h.kind === "actors") {
    return { ...other, after: theaterReducer(before, casting(h, id)) };
  }
  const event = pickEvent(before, h, id);
  const { state: after, refusal } = stepTheater(before, event);
  return { ...other, after, refusal, what: event.type };
}

/** What must hold in every moment; an entry is false where it does not. */
function rules({ before, after, refusal, what, purged }: Moment) {
  const was = before.session;
  const now = after.session;
  const ids = idsOf(after);
  const waits = after.document.draft !== null;
  const begins = was.state !== "recording" && now.state === "recording";
  const ends = was.state === "recording" && now.state !== "recording";
  const isOutside = [
    ...["purge begins", "purge", "found", "opened", "actors"],
  ].includes(what);
  const wanted = ({ document }: TheaterState): string[] =>
    [...keptTakes(document.scene), document.draft].flatMap((take) =>
      take ? [take.takeId] : [],
    );
  // The takes of a scene that is closed are in its file; the one that waits
  // is in none.
  const isClosed = what === "opened" && before.document.draft === null;
  return {
    "a refused step changes nothing, any other does":
      isOutside || (refusal !== null) === (after === before),
    "every take is still there":
      isClosed ||
      idsOf(before).every((id) => ids.includes(id) || purged.includes(id)),
    "a recording that ends is a take": !ends || ids.includes(was.takeId!),
    "a recording has a stage": !begins || now.stagePlaced,
    "a stage is there but while the first place for it is looked for":
      now.stagePlaced ||
      ["not-in-ar", "placing"].includes(now.state) ||
      isOutside,
    "nothing is recorded or counted down to without a microphone":
      now.micOpen || !["countdown", "recording"].includes(now.state),
    "the take made again is in the scene":
      now.againId === null ||
      keptTakes(after.document.scene).some((t) => t.takeId === now.againId),
    "who is played is there":
      now.actorId === null || hasActor(after.document.scene, now.actorId),
    "somebody is played where a take begins or is decided about":
      now.actorId !== null ||
      ["not-in-ar", "placing", "choosing", "kept", "takes"].includes(
        now.state,
      ) ||
      now.state.startsWith("export"),
    "the take it goes on from is in the scene":
      now.continuesId === null ||
      keptTakes(after.document.scene).some((t) => t.takeId === now.continuesId),
    "a take is recorded only in a recording":
      (now.takeId !== null) === (now.state === "recording"),
    "a take waits where the person is asked about it":
      waits || !WAITS.includes(now.state),
    "a take waits nowhere else": !waits || MAY_WAIT.includes(now.state),
    "only a decision changes the scene":
      isClosed ||
      DECISIONS.includes(what) ||
      keptIds(after) === keptIds(before),
    "no take comes back while files are being deleted":
      isOutside ||
      !was.isPurging ||
      wanted(after).every(
        (id) => wanted(before).includes(id) || id === was.takeId,
      ),
    "the scene is one that can be read":
      after.document.scene === before.document.scene || isFile(after),
  };
}

it("loses no take, whatever happens in whatever order", () => {
  // Why this test matters: nobody can act the same take twice. A tap at the
  // wrong moment, a call, an answer that comes late: after each of them every
  // take that was recorded has to be somewhere, and the scene in order.
  const seen = new Set<FlowState>();
  fc.assert(
    fc.property(
      fc.array(happening, { minLength: 1, maxLength: 60, size: "max" }),
      (happenings) => {
        let s = theaterReducer(undefined, { type: "start" });
        s = stepTheater(s, { type: "mic opened" }).state;
        happenings.forEach((h, i) => {
          const moment = happen(s, h, `take-${i}`);
          const broken = Object.entries(rules(moment)).filter(([, ok]) => !ok);
          if (broken.length > 0) {
            throw new Error(`${moment.what}: ${broken.map(([r]) => r).join()}`);
          }
          s = moment.after;
          seen.add(s.session.state);
        });
      },
    ),
  );
  // Otherwise the above says nothing about the states that were not reached.
  expect(seen.size).toBe(14);
});
