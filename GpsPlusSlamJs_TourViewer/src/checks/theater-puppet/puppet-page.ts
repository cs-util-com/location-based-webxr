/**
 * The page `theater-puppet.html`: how it feels to lead a small figure through
 * the room like a puppet.
 *
 * Sidecar: `puppet-page.ts.md`.
 */

import { configureStore } from "@reduxjs/toolkit";
import { probeImmersiveArSupport } from "gps-plus-slam-app-framework/ar";
import type { Pose } from "gps-plus-slam-app-framework/ar/qr/qr-pose";
import { Vector3 } from "three";
import { characterOf } from "../../theater/characters";
import {
  elementIn,
  setButton,
  setLine,
  setText,
} from "../../theater/page-elements";
import { stageColoursOf } from "../../theater/stage-colours";
import { madeRoom } from "../../theater/made-room";
import { openPuppetAr } from "./puppet-ar";
import { openPuppetDesk, type PuppetDesk } from "./puppet-desk";
import { createPathKeeper, type PuppetPath } from "./puppet-path";
import { handOf } from "../../theater/figure-lead";
import { stringsOf } from "../../theater/lead-settings";
import { settingsIn, settingsLine } from "./puppet-settings";
import {
  pageActions,
  pageReducer,
  pageStart,
  type PuppetPageState,
  roomButton,
  roomWords,
  startButton,
  startWords,
  TEXT,
} from "./puppet-slice";
import { createPuppetStage, type PuppetStage } from "./puppet-stage";
import { createPuppetWalk, type PuppetState } from "../../theater/puppet-walk";
import {
  createRoomMesh,
  EMPTY_ROOM,
  type Room,
  type Triangles,
} from "../../theater/room-mesh";

const FIGURE = "builtin:squirrel";
/** A path of so many seconds is worth to be shown. */
const REPLAY_FROM_S = 2;
/** It rests so long before it begins again. */
const REST_S = 0.8;
/** Further than this from the hand it is stuck, and for so long. */
const STUCK_M = 0.3;
const STUCK_S = 0.7;

/** What a browser test sees of the made room. */
export interface PuppetProbe {
  readonly lead: PuppetDesk["lead"];
  readonly onPage: PuppetDesk["onPage"];
  readonly state: () => PuppetState | null;
}

/** Runs the page in `root`. Throws when it has no element that is needed. */
export function startPuppetPage(root: Document, search: string): void {
  const { settings, isDesk, ignored } = settingsIn(search);
  const store = configureStore({
    reducer: pageReducer,
    preloadedState: pageStart(settings),
  });
  const { dispatch } = store;
  const getState = (): PuppetPageState => store.getState();
  const startPage = elementIn(root, "#puppet-start");
  const start = elementIn<HTMLButtonElement>(startPage, "#start");
  const overlay = elementIn(root, "#ar-overlay");
  const again = elementIn<HTMLButtonElement>(overlay, "#again");
  const ahead = elementIn<HTMLInputElement>(overlay, "#ahead");

  const walk = createPuppetWalk();
  const keeper = createPathKeeper();
  let stage: PuppetStage | null = null;
  let room: Room = EMPTY_ROOM;
  let shown: PuppetState | null = null;
  let stuckS = 0;
  let replay: { readonly path: PuppetPath; atS: number } | null = null;

  function show(): void {
    const state = getState();
    const isInRoom = state.at === "ar" || state.at === "desk";
    startPage.hidden = isInRoom;
    // AR takes the overlay while it starts.
    overlay.hidden = !isInRoom && state.at !== "starting";
    overlay.dataset["at"] = state.at;
    setButton(start, startButton(state));
    const words = elementIn(startPage, "#status");
    setLine(words, startWords(state));
    words.classList.toggle("bad", state.trouble !== "");
    setButton(again, roomButton(state));
    setText(elementIn(overlay, "#words"), roomWords(state));
    ahead.value = String(state.settings.aheadM);
    elementIn(overlay, "#lead").hidden = state.isReplaying;
    setText(
      elementIn(overlay, "#ahead-value"),
      `${state.settings.aheadM.toFixed(2)} m`,
    );
    setText(elementIn(overlay, "#values code"), settingsLine(state.settings));
    setText(
      elementIn(overlay, "#strings"),
      state.settings.isFree
        ? "It hangs right at your hand."
        : `It stands on the ground up to ${stringsOf(state.settings).toFixed(2)} m below your hand.`,
    );
    // One set of rules for both places where it is said.
    for (const note of root.querySelectorAll<HTMLElement>(".ignored")) {
      setLine(
        note,
        ignored.length === 0
          ? ""
          : `Not taken from the address: ${ignored.join(", ")}`,
      );
    }
  }
  store.subscribe(show);
  show();

  /** Tells the page of what changed, not of every frame. */
  function notice(now: Parameters<typeof pageActions.noticed>[0]): void {
    const state = getState();
    const isNew = Object.entries(now).some(
      ([key, value]) => state[key as keyof typeof now] !== value,
    );
    if (isNew) dispatch(pageActions.noticed(now));
  }

  const newStage = (): PuppetStage =>
    createPuppetStage(
      characterOf(FIGURE)!,
      stageColoursOf(getComputedStyle(root.body)),
      devicePixelRatio,
    );

  function startAnew(): void {
    walk.reset();
    keeper.clear();
    replay = null;
    shown = null;
    stuckS = 0;
    stage?.jump();
    stage?.showNet(true);
  }
  function takeRoom(triangles: Triangles): void {
    room = createRoomMesh(triangles);
    stage?.showRoom(triangles, room);
    notice({ hasRoom: triangles.indices.length > 0 });
  }

  /** The figure as the phone leads it. */
  function led(timeS: number, dt: number, phone: Pose | null) {
    const { settings: now } = getState();
    const hand = phone && handOf(phone, now.aheadM);
    const state = walk.step(hand, timeS, room, now);
    if (state === null || hand === null) return state;
    keeper.add(timeS, state);
    stuckS = state.strayM > STUCK_M ? stuckS + dt : 0;
    notice({ isStuck: stuckS > STUCK_S });
    if (state.doing === "flying") notice({ hasJumped: true });
    if (!getState().canReplay) {
      const lastsS = keeper.path()?.lastsS ?? 0;
      notice({ canReplay: lastsS >= REPLAY_FROM_S });
    }
    return state;
  }
  /** The figure as it was led. */
  function replayed(playing: NonNullable<typeof replay>, dt: number) {
    playing.atS += dt;
    if (playing.atS > playing.path.lastsS + REST_S) {
      playing.atS = 0;
      stage?.jump();
    }
    return playing.path.at(playing.atS);
  }
  function frame(
    timeS: number,
    dt: number,
    phone: Pose | null,
    viewer: Vector3,
  ): void {
    shown = replay ? replayed(replay, dt) : led(timeS, dt, phone);
    stage?.frame(shown, dt, viewer);
  }

  again.addEventListener("click", () => {
    const path = keeper.path();
    dispatch(pageActions.replayToggled());
    startAnew();
    if (!getState().isReplaying || path === null) return;
    replay = { path, atS: 0 };
    // Over the camera picture the figure alone is judged; without one the net
    // is all there is of the room.
    stage?.showNet(getState().at === "desk");
  });
  ahead.addEventListener("input", () =>
    dispatch(pageActions.aheadSet(Number(ahead.value))),
  );
  // A tap on the page is a finger's, not one into the room.
  overlay.addEventListener("beforexrselect", (e) => e.preventDefault());

  function enterDesk(): void {
    try {
      stage = newStage();
      dispatch(pageActions.entered(getState(), "desk"));
      const made = stage;
      const desk = openPuppetDesk(overlay, made.object, (timeS, dt) => {
        const phone = desk.phone();
        frame(timeS, dt, phone, desk.viewer);
        const { isReplaying, settings: now } = getState();
        made.showHand(isReplaying ? null : handOf(phone, now.aheadM).at);
      });
      takeRoom(madeRoom());
      const probe: PuppetProbe = {
        ...{ lead: desk.lead, onPage: desk.onPage, state: () => shown },
      };
      Object.assign(root.defaultView!, { __puppet: probe });
    } catch {
      dispatch(pageActions.failed(TEXT.deskFailed));
    }
  }

  async function enterAr(): Promise<void> {
    dispatch(pageActions.arStarting());
    const viewer = new Vector3();
    try {
      stage = newStage();
      room = EMPTY_ROOM;
      startAnew();
      await openPuppetAr(overlay, stage.object, {
        onFrame(timeS, dt, phone) {
          if (phone !== null) viewer.set(...phone.position);
          frame(timeS, dt, phone, viewer);
        },
        onRoom: takeRoom,
        onReset() {
          room = EMPTY_ROOM;
          // The net from before stands in the wrong place, and would hide.
          stage?.showRoom({ positions: [], indices: [] }, EMPTY_ROOM);
          startAnew();
          dispatch(pageActions.placeLost());
        },
        onNoDepth: () => notice({ hasNoDepth: true }),
        onEnded() {
          stage = null;
          dispatch(pageActions.failed(""));
        },
      });
      dispatch(pageActions.entered(getState(), "ar"));
    } catch {
      stage = null;
      dispatch(pageActions.failed(TEXT.arFailed));
    }
  }

  if (isDesk) {
    enterDesk();
    return;
  }
  start.addEventListener("click", () => {
    if (getState().ar === "none") enterDesk();
    else void enterAr();
  });
  void probeImmersiveArSupport().then(
    (is) => dispatch(pageActions.arFound(is)),
    () => dispatch(pageActions.arFound(false)),
  );
}
