/**
 * The try-out page: draws what the store says, and lets a finger, the phone
 * or the small play move the figure.
 *
 * Sidecar: `try-out-page.ts.md`.
 */

import "./monitor-start";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import type { GestureEvent } from "../../ar-edit/ar-gesture";
import { listenToFingers } from "../../ar-edit/ar-pointers";
import { onHold } from "../../theater/hold-area";
import {
  elementIn,
  setLine,
  setText,
  whenChanged,
} from "../../theater/page-elements";
import type { Performer } from "../../theater/library-sheet";
import { stageColoursOf } from "../../theater/stage-colours";
import { createFingerTurn } from "./finger-turn";
import { walkedRound, type CameraWay } from "./framing";
import { eased, phoneTurn, REST, type HeadAngles } from "./head-angles";
import { playAt, PLAY_S } from "./small-play";
import { tryOutDevice, type TryOutDevice } from "./try-out-device";
import {
  BUILT_IN,
  candidatesOf,
  createTryOutStore,
  hintOf,
  isPhoneHead,
  besideShown,
  tryOutActions as did,
  VARIANTS,
  type Candidate,
  type Drawing,
  type Variant,
} from "./try-out-slice";
import { standing, type Shown } from "./try-out-stage";

/** Half of the way in this many seconds. The phone's is hardly seen: the
 *  figure does the same at once, only without the trembling of a hand. */
const FOLLOW_S = { finger: 0.07, phone: 0.03, rest: 0.22 } as const;
/** A page that was away does not run after the time it missed. */
const LONGEST_FRAME_S = 0.1;
const FIRST_WAY: CameraWay = { yaw: 0, pitch: 0.18 };
/** The squirrel is a hand's breadth beside the King in a real play. Here it
 *  is to be seen, so it reaches to his chest. */
const SMALL = { id: "builtin:squirrel", part: 0.65 } as const;

const partOf = (id: string): number => (id === SMALL.id ? SMALL.part : 1);
/** How long the skeletons are made in a frame. While they are waited for the
 *  picture may stutter. */
const MAKING_MS = { waited: 40, beside: 6 } as const;
/** The two that are compared, as the address and the buttons name them. */
const DRAWINGS: readonly Drawing[] = ["today", "skeleton"];

const variantOf = (value: string | null): Variant =>
  VARIANTS.find((v) => v === value) ?? "a";

/** The way over the stage of one of the two. */
const placesOf = (role: "you" | "partner") => (t: number) => {
  const { x, z, offset } = playAt(t)[role];
  return { x, z, yaw: offset.yaw };
};

/** Starts the page in `doc`. `address` is read once and kept up to date. */
export function startTryOut(
  doc: Document,
  device: TryOutDevice = tryOutDevice(),
  page: Window & typeof globalThis = window,
): void {
  const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
    elementIn<T>(doc, selector);
  const store = createTryOutStore();
  const { dispatch } = store;
  const getState = () => store.getState();
  const address = new URLSearchParams(page.location.search);

  const box = $("#stage");
  const style = page.getComputedStyle(doc.documentElement);
  const stage = device.stage($<HTMLCanvasElement>("#stage canvas"), {
    ...stageColoursOf(style),
    spot: style.getPropertyValue("--theater-lane-1").trim() || "white",
  });

  // ---- what moves the head ----

  let zero: Pose["rotation"] | null = null;
  const sensor = device.sensor(
    page,
    (state) => dispatch(did.sensorChanged(state)),
    () => void (zero = null),
  );
  const fingers = createFingerTurn({
    partAt: (y) => stage.partAt(y),
    spanPx: () => stage.spanPx(),
  });
  let way = FIRST_WAY;
  const walker = new Map<number, { readonly x: number; readonly y: number }>();

  /** One finger walks round the stage; a second one does nothing. */
  function walk(event: GestureEvent): void {
    if (event.kind === "down") walker.set(event.touch.id, event.touch);
    else if (event.kind === "reset") walker.clear();
    else if (event.kind !== "move") walker.delete(event.id);
    else {
      const [id] = walker.keys();
      const touch = event.touches.find((one) => one.id === id);
      const from = walker.get(id ?? NaN);
      for (const one of event.touches) walker.set(one.id, one);
      if (touch === undefined || from === undefined) return;
      const by = { x: touch.x - from.x, y: touch.y - from.y };
      way = walkedRound(way, by, box.clientWidth);
      dispatch(did.tried());
    }
  }
  const gestures = listenToFingers({
    root: box,
    targetAt: () => ({ part: null, itemId: null }),
    send(event) {
      const state = getState();
      if (state.variant === "c") return walk(event);
      if (isPhoneHead(state)) return;
      fingers.send(event);
      if (event.kind === "move" && !state.hasTried[state.variant]) {
        dispatch(did.tried());
      }
    },
  });
  onHold(
    $("#hold"),
    () => {
      sensor.start();
      zero = null;
      dispatch(did.heldChanged(true));
      dispatch(did.tried());
    },
    () => dispatch(did.heldChanged(false)),
  );

  /** Where the head is asked to be; `null` when nobody asks. */
  function asked(): HeadAngles | null {
    const state = getState();
    if (!isPhoneHead(state)) return fingers.held();
    const now = sensor.rotation();
    if (!state.isHeld || now === null) return null;
    zero ??= now;
    return phoneTurn(zero, now);
  }

  // ---- each frame ----

  let head = REST;
  let lastMs: number | null = null;
  let playS = 0;
  function frame(ms: number): void {
    page.requestAnimationFrame(frame);
    gestures.flush();
    const dt = Math.min(LONGEST_FRAME_S, (ms - (lastMs ?? ms)) / 1000);
    lastMs = ms;
    const { shownId, variant, isTalking, drawing, hasSkeletons } = getState();
    if (shownId === null) return;
    const second = ms / 1000;
    if (variant !== "c") {
      const to = asked();
      const pace = isPhoneHead(getState()) ? FOLLOW_S.phone : FOLLOW_S.finger;
      head = eased(head, to ?? REST, dt, to === null ? FOLLOW_S.rest : pace);
      stage.showOne(
        { id: shownId, role: standing(head, isTalking) },
        dt,
        second,
      );
      return;
    }
    playS = (playS + dt) % PLAY_S;
    const shown = (id: string, role: Shown["role"]): Shown => ({
      ...{ id, role },
      part: partOf(id),
    });
    if (drawing !== null && !hasSkeletons) {
      const isWaited = drawing === "skeleton";
      const share = isWaited ? MAKING_MS.waited : MAKING_MS.beside;
      const isMade = stage.work(share) && stage.has(besideShown(getState())!);
      if (isMade) dispatch(did.skeletonsMade(true));
      // It begins with what is to be looked at.
      if (isMade && isWaited) {
        playS = 0;
        stage.jump();
      }
    }
    const { you, partner } = playAt(playS);
    const partnerId = besideShown(getState())!;
    const all = [
      shown(shownId, { ...you, isSpeaking: you.isSpeaking || isTalking }),
      ...(stage.has(partnerId) ? [shown(partnerId, partner)] : []),
    ];
    stage.showPlay(
      ...([all, dt, second, way] as const),
      drawing === null ? undefined : { playS, isSeen: drawing === "skeleton" },
    );
  }

  // ---- who is on the stage ----

  async function bringOn(
    id: string,
    as: "you" | "partner",
  ): Promise<Performer> {
    const isCompared = getState().drawing !== null;
    const performer = await device.performer(id);
    const sheet = isCompared ? await device.acted(id) : null;
    if (!stage.has(id)) {
      stage.add(id, performer);
      const role = { placeAt: placesOf(as), lengthS: PLAY_S, part: partOf(id) };
      if (sheet) stage.act(id, sheet, role);
    }
    return performer;
  }
  const choose = whenChanged((id: string | null) => {
    if (id === null) return;
    void (async () => {
      try {
        const performer = await bringOn(id, "you");
        const hasNeck = performer.sure === "neck";
        dispatch(did.characterReady({ id, hasNeck }));
      } catch {
        dispatch(did.characterFailed(id));
      }
    })();
  });
  const bringPartner = whenChanged((id: string | null) => {
    if (id === null) return;
    bringOn(id, "partner").catch(() => dispatch(did.partnerFailed(id)));
  });
  async function readCharacters(): Promise<void> {
    const wantedId = address.get("character");
    try {
      const saved = await device.saved();
      dispatch(did.charactersRead({ saved, wantedId }));
    } catch (error) {
      const trouble = error instanceof Error ? error.message : String(error);
      dispatch(did.charactersRead({ saved: [], wantedId, trouble }));
    }
  }

  // ---- what is written ----

  const faces = $("#faces");
  const drawFaces = whenChanged((all: readonly Candidate[]) => {
    faces.replaceChildren(
      ...all.map(({ id, name }) => {
        const button = doc.createElement("button");
        button.type = "button";
        button.dataset["character"] = id;
        const face = doc.createElement("canvas");
        face.width = face.height = 112;
        const label = doc.createElement("span");
        label.textContent = name;
        button.append(face, label);
        button.addEventListener("click", () =>
          dispatch(did.characterChosen(id)),
        );
        return button;
      }),
    );
    void paintFaces(all);
  });
  /** One after the other: each saved one is a large picture. */
  async function paintFaces(all: readonly Candidate[]): Promise<void> {
    for (const { id } of [...BUILT_IN, ...all.slice(0, -BUILT_IN.length)]) {
      const face = [...faces.children].find(
        (one) => (one as HTMLElement).dataset["character"] === id,
      );
      const canvas = face?.querySelector("canvas");
      // Without its face it still has its name.
      if (canvas) await device.paintFace(id, canvas).catch(() => undefined);
    }
  }
  const markFace = whenChanged((id: string | null) => {
    for (const one of faces.children) {
      const isChosen = (one as HTMLElement).dataset["character"] === id;
      one.setAttribute("aria-pressed", String(isChosen));
      if (isChosen)
        one.scrollIntoView?.({ block: "nearest", inline: "center" });
    }
  });
  const keepAddress = whenChanged(
    ([shown, id]: readonly [Variant | Drawing, string | null]) => {
      const isCompared = shown === "today" || shown === "skeleton";
      address.set(isCompared ? "play" : "v", shown);
      // The one to compare is the newest, also the next time.
      if (id !== null && !isCompared) address.set("character", id);
      page.history.replaceState(null, "", `?${address.toString()}`);
    },
  );
  const enter = whenChanged((variant: Variant) => {
    stage.jump();
    head = REST;
    // A finger that is still down lifts in another way, which would not hear it.
    fingers.send({ kind: "reset" });
    walker.clear();
    if (variant === "b") sensor.start();
    else sensor.stop();
    if (variant === "c") playS = 0;
  });

  const tabs = VARIANTS.map((variant) => ({
    variant,
    tab: $(`[data-variant="${variant}"]`),
  }));
  for (const { variant, tab } of tabs) {
    tab.addEventListener("click", () => dispatch(did.variantChosen(variant)));
  }
  const compared = DRAWINGS.map((drawing) => {
    const button = $(`[data-drawing="${drawing}"]`);
    button.addEventListener("click", () =>
      dispatch(did.drawingChosen(drawing)),
    );
    return { drawing, button };
  });
  const talk = $("#talk");
  talk.addEventListener("click", () => dispatch(did.talkToggled()));

  function render(): void {
    const state = getState();
    doc.body.dataset["v"] = state.variant;
    for (const { variant, tab } of tabs) {
      tab.setAttribute("aria-pressed", String(variant === state.variant));
    }
    $("#drawn-as").hidden = state.drawing === null;
    doc.body.classList.toggle("is-compared", state.drawing !== null);
    for (const { drawing, button } of compared) {
      button.setAttribute("aria-pressed", String(drawing === state.drawing));
    }
    talk.setAttribute("aria-pressed", String(state.isTalking));
    setText($("#talk span"), state.isTalking ? "Hush" : "Talk");
    setLine($("#hint"), hintOf(state));
    setLine($("#note"), state.note);
    $("#none").hidden = state.saved === null || state.saved.length > 0;
    $("#hold").hidden = !isPhoneHead(state);
    setText(
      $("#hold span"),
      state.isHeld ? "Now move the phone" : "Hold here to be the head",
    );
    const isShown = state.shownId !== null && state.shownId === state.chosenId;
    box.setAttribute("aria-busy", String(!isShown));
    drawFaces(candidatesOf(state));
    markFace(state.chosenId);
    if (state.chosenId !== null) {
      keepAddress([state.drawing ?? state.variant, state.chosenId]);
    }
    enter(state.variant);
    choose(state.chosenId);
    bringPartner(besideShown(state));
  }
  store.subscribe(render);
  const wanted = DRAWINGS.find((one) => one === address.get("play"));
  dispatch(
    wanted === undefined
      ? did.variantChosen(variantOf(address.get("v")))
      : did.drawingChosen(wanted),
  );
  void readCharacters();
  page.requestAnimationFrame(frame);
}
