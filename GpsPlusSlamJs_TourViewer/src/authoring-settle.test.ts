/**
 * Authoring anchoring, end to end through the real creator setup
 * (authoring plan 2026-09-28-0953 §3.2 and §3.2a, milestone M2c).
 *
 * The owner saw two things in the field: notes slid while he placed them
 * (symptom A), and after re-opening the tour they were not where he had
 * put them, even after scanning the code again (symptom B). His model
 * (D2): notes rigid in AR while authoring, each stored as geo only, and
 * the geo of a visit's notes settled together with the code's.
 *
 * Why these tests matter: each one reproduces a symptom through the
 * composed module - real store and reducers, real fused-pose source fed
 * with detections, real three.js scene graph - and fails against the code
 * that had the symptom. Only the device (QR controller, reticle, camera)
 * is stood in.
 */
import { createArEditCommands } from "./ar-edit/ar-edit-commands.js";
import { createArGestureWriter } from "./ar-edit/ar-gesture-write.js";
import {
  editedPose,
  type ArEdit,
  type ArItemPose,
} from "./ar-edit/ar-gesture.js";
import { arItemOf, overGround } from "./ar-edit/ar-item.js";
import { angleDiffDeg } from "./editor3d/gizmo-maths.js";
import { headingOfGeo, turnedGeo } from "./placement/geo-pose-rules.js";
import { DRAFT_EDIT_MAKE_AGAIN } from "./draft-edit-gate.js";
import {
  setLevelTexts,
  setLevels,
  tourManifestIs,
} from "./test-support/open-tour.js";
import {
  finishErrorLine,
  finishFailed,
  finishRunning,
} from "./finish-status.js";
import {
  memoryDraftOps,
  memoryDraftStore,
} from "./test-support/memory-draft-stores.js";
import { stationBlocks } from "./test-support/station-content.js";
import { isAnyOf } from "@reduxjs/toolkit";
import fc from "fast-check";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  buildObjectPoints,
  projectViewPoint,
  rotateVectorByQuaternion,
  type Pose,
} from "gps-plus-slam-app-framework/ar/qr";
import type {
  QrDetectionEvent,
  QrTrackingControllerConfig,
} from "gps-plus-slam-app-framework/ar/qr/qr-tracking-controller";
import { originReset } from "gps-plus-slam-app-framework/state";
import { MIN_ALIGNMENT_SAMPLES } from "gps-plus-slam-app-framework/ar/qr/qr-mint-level";
import { parseQrLevel } from "gps-plus-slam-app-framework/ar/qr/qr-level";
import {
  createEmptyTourManifest,
  parseTourManifest,
  serializeTourManifest,
  type TourManifest,
  type TourObject,
} from "gps-plus-slam-app-framework/ar/tour-manifest";
import {
  packFilesAsZip,
  type DraftFileStore,
} from "gps-plus-slam-app-framework/storage";
import { TOUR_PICTURE_VIEWPOINT_VIEWS } from "gps-plus-slam-app-framework/ar/tour-kinds";
import { Group, Matrix4, Object3D, Quaternion, Vector3 } from "three";

import { blockViewWrite } from "./editor/inspector-write-rules.js";
import { worldPartOf } from "./play-kinds.js";
import { writeSideM } from "./printed-side.js";
import { SELECTION_MARK_NAME } from "./selection-mark.js";
import type {
  ArEditPart,
  ArGestureLayerHost,
  ArSheetHost,
} from "./ar-gesture-host.js";
import { wireCreatorSetup, type CreatorSetupDom } from "./creator-setup.js";
import {
  creatorSelectionActions,
  selectCreatorSheet,
} from "./creator-selection-slice.js";
import type { ObjectListHandlers, ObjectListModel } from "./object-list.js";
import type { TourViewerSeams } from "./seams.js";
import {
  createTourViewerSession,
  createTourViewerStore,
  endQrPipeline,
  type TourViewerStore,
} from "./tour-viewer-session.js";
import {
  isCodeChange,
  isDocumentEdit,
  tourDocumentActions,
} from "./tour-document.js";
import { objectPoseNue } from "./content-placement.js";
import { mintPin } from "./test-support/mint-pin.js";
import {
  deletedKey,
  CODES_KEY,
  objectKey,
  photoKey,
  readDraft,
  visitKey,
} from "./draft-persistence.js";
import type { SummaryModel } from "./summary-model.js";
import type { SummaryPanel } from "./summary-panel.js";
import { parseVisitLogEntry } from "./visit-log.js";
import { readCodeSpots } from "./level-spots.js";
import { storedGeo } from "./visit-settle.js";
import { readPrintedText } from "./level-printed.js";
import { qrCodeId } from "gps-plus-slam-app-framework/utils/qr-payload/qr-code-id";
import { mintQrGeoPose } from "gps-plus-slam-app-framework/ar/qr/qr-geo-pose-minting";
import { NOT_BACKED_UP, OUTCOME_HOLD_MS } from "./object-editing.js";
import { undoSettle } from "./creator-undo.js";
import { WEBXR_TO_NUE } from "gps-plus-slam-app-framework/ar/webxr-nue-basis";
import {
  correctedAlignment,
  odomNueFromWebXr,
  throughAlignment,
} from "./visit-anchoring.js";
import { landWrite } from "./test-support/land-write.js";
import { asHosted, tourOf, withCaption } from "./test-support/tour-of.js";
import { tourObjects } from "gps-plus-slam-app-framework/ar/tour-station-pose";

// The pipeline builds its controller from this module; capture the config
// it hands over (its `onDetection` is how detections reach the setup) and
// give back a controller that does nothing.
const captured = vi.hoisted(() => ({
  configs: [] as QrTrackingControllerConfig[],
}));
vi.mock("gps-plus-slam-app-framework/ar/qr/qr-tracking-controller", () => ({
  createQrTrackingController: (config: QrTrackingControllerConfig) => {
    captured.configs.push(config);
    return {
      offerFrame: () => undefined,
      isBusy: () => false,
      status: "idle",
      reset: () => undefined,
      dispose: () => undefined,
    };
  },
}));

// The code's id is a hash (async): the window in which a measurement is in
// flight. A test that needs that window holds it with `idHold`; otherwise
// this is the real function, unchanged.
const idHold = vi.hoisted(() => ({
  gate: null as Promise<void> | null,
  /** Calls let through before the gate holds. */
  pass: 0,
  held: 0,
}));
vi.mock(
  "gps-plus-slam-app-framework/utils/qr-payload/qr-code-id",
  async (importOriginal) => {
    const actual = await importOriginal<{ qrCodeId: typeof qrCodeId }>();
    return {
      ...actual,
      qrCodeId: (text: string) => {
        if (idHold.gate === null) return actual.qrCodeId(text);
        if (idHold.pass > 0) {
          idHold.pass -= 1;
          return actual.qrCodeId(text);
        }
        idHold.held += 1;
        return idHold.gate.then(() => actual.qrCodeId(text));
      },
    };
  },
);

/**
 * Per-test timeout. A test here walks one or two whole AR visits through the
 * real fused-pose source (eight detections each, plus the mint): 0.4-1.2 s
 * on an idle machine, 5-10 s measured at 100% CPU with other suites running.
 * The default 5 s would make them fail on load alone, never on behaviour.
 */
const SLOW_MS = 30_000;

// The library's geo maths (minting a pin's pose, `worldNueToGps`) is
// licensed, and building a store activates it. Fixtures mint pins BEFORE
// their test builds a harness (`withHostedTour([hostedPin(...)])`), so
// without this a test passed only after an earlier one had built a store
// and failed alone (follow-up F8).
beforeAll(() => {
  createTourViewerStore();
});

const SIZE_M = 0.16;
const ZERO = { lat: 47.5, lon: 8.7 };
const K = { fx: 820, fy: 820, cx: 512, cy: 384 };

function yawQ(deg: number): [number, number, number, number] {
  const half = (deg * Math.PI) / 360;
  return [0, Math.sin(half), 0, Math.cos(half)];
}

/** A yaw-only rigid alignment, the only shape the solver produces. */
function yawAlignment(deg: number, t: [number, number, number]): number[] {
  return new Matrix4()
    .compose(
      new Vector3(...t),
      new Quaternion(...yawQ(deg)),
      new Vector3(1, 1, 1),
    )
    .toArray();
}

/** The printed code's true pose in raw WebXR odometry. */
const TRUE_CODE: Pose = { position: [0, 0, 0], rotation: yawQ(6) };
const TEXT = "https://gps.csutil.com/tour/?qr=anchoring";

/** A raw WebXR pose moved by a rigid `origin` change (the identity when
 *  none): what the same physical pose reads in another session's odometry. */
function inOrigin(pose: Pose, origin?: Matrix4): Pose {
  if (origin === undefined) return pose;
  const m = new Matrix4()
    .compose(
      new Vector3(...pose.position),
      new Quaternion(...pose.rotation),
      new Vector3(1, 1, 1),
    )
    .premultiply(origin);
  const p = new Vector3();
  const q = new Quaternion();
  m.decompose(p, q, new Vector3());
  return { position: [p.x, p.y, p.z], rotation: [q.x, q.y, q.z, q.w] };
}

/** The i-th detection of the code, from a camera stepping sideways
 *  (the fused-pose wiring test's walk: stable after about seven), in the
 *  odometry of a session whose origin is `origin` away from the first. */
function detection(
  i: number,
  origin?: Matrix4,
  text = TEXT,
  startMs = 0,
): QrDetectionEvent {
  const dx = -0.3 + 0.1 * i;
  const corners = buildObjectPoints(SIZE_M).map((p) => {
    const w = rotateVectorByQuaternion(TRUE_CODE.rotation, p);
    return projectViewPoint([w[0] - dx, w[1], w[2] - 1.2], K)!;
  });
  const raw: Pose = {
    position: [0, 0, 0],
    rotation: yawQ(6 + ((i % 3) - 1) * 6),
  };
  return {
    text,
    timestamp: startMs + i * 125,
    corners,
    cameraPose: inOrigin(
      { position: [dx, 0, 1.2], rotation: [0, 0, 0, 1] },
      origin,
    ),
    intrinsics: K,
    imageWidth: 1024,
    imageHeight: 768,
    qrPoseWorld: inOrigin(raw, origin),
    qrPoseInCamera: raw,
    reprojectionErrorPx: 0.5,
  };
}

const DOM_KEYS = [
  "panel",
  "controls",
  "finishBlock",
  "replaceHelp",
  "replaceHelpGeneric",
  "replaceHelpDrive",
  "replaceDriveCopy",
  "sizeInput",
  "printPanel",
  "status",
  "finishButton",
  "finishStatus",
  "downloadButton",
  "addButton",
  "pinLabel",
  "pinSave",
  "pinCancel",
  "photoButton",
  "newStationButton",
  "undoButton",
  "undoLabel",
  "draftOffer",
  "draftOfferText",
  "draftRestore",
  "draftDismiss",
  "draftDiscard",
  "sizeOffer",
  "sizeOfferText",
  "sizeOfferUse",
  "sizeOfferKeep",
  "objectList",
  "keepScanRow",
  "keepScanInput",
  "debugSave",
  "debugSaveText",
  "debugSaveButton",
  "debugSaveStatus",
] as const;

function el() {
  const handlers = new Map<string, (event?: unknown) => void>();
  return {
    hidden: false,
    textContent: "",
    disabled: false,
    value: "",
    open: false,
    dataset: {} as Record<string, string>,
    /** Attributes set (`aria-pressed` on "New station here"). */
    attributes: {} as Record<string, string>,
    setAttribute(name: string, value: string) {
      this.attributes[name] = value;
    },
    focus: () => undefined,
    addEventListener: (type: string, handler: (event?: unknown) => void) =>
      handlers.set(type, handler),
    click: () => handlers.get("click")?.(),
    /** Fire any other listener with an event (the overlay's
     *  `beforexrselect`). */
    fire: (type: string, event: unknown) => handlers.get(type)?.(event),
    /** Whether a listener of `type` was added to this element. */
    listens: (type: string) => handlers.has(type),
    // The object list's view (authoring plan M4): records what the setup
    // binds and draws - the model is tested in object-list.test.ts, the
    // DOM by the Playwright suite.
    listHandlers: null as ObjectListHandlers | null,
    lastModel: null as ObjectListModel | null,
    bind(bound: ObjectListHandlers) {
      this.listHandlers = bound;
    },
    render(model: ObjectListModel) {
      this.lastModel = model;
    },
  };
}

/**
 * Let what was started run on until no memory store is asked for anything
 * more: a write reads the draft's meta before it lands, so a fixed number
 * of turns would measure the length of that chain. Turns only, no timer:
 * some tests here hold the clock. A write a test holds ends the wait.
 */
async function flush(): Promise<void> {
  for (let round = 0; round < 50; round += 1) {
    const before = memoryDraftOps();
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    if (memoryDraftOps() === before) return;
  }
  throw new Error("the draft store never came to rest");
}

/**
 * A draft store whose writes wait until `release`, so a test sees the
 * in-progress state - and which can REFUSE a write (false, as a quota wall
 * does) or REJECT one (a throw), for the failure branches.
 */
function slowDraftStore() {
  const store = memoryDraftStore();
  const { files } = store;
  const held: (() => void)[] = [];
  const mode = { refuse: false, reject: false };
  const slow: DraftFileStore = {
    ...store,
    put: (key, data) =>
      new Promise<boolean>((resolve, reject) => {
        held.push(() => {
          if (mode.reject) {
            reject(new Error("the store threw"));
            return;
          }
          if (!mode.refuse) files.set(key, data as Blob | string);
          resolve(!mode.refuse);
        });
      }),
  };
  return {
    store: slow,
    files,
    mode,
    /** Land every write held so far, and what they set off. */
    release: async (): Promise<void> => {
      // One at a time per draft: a landed write lets the next one start.
      await flush();
      while (held.length > 0) {
        for (const land of held.splice(0)) land();
        await flush();
      }
    },
    /** Land the writes held now; what they set off waits. */
    releaseHeld: async (): Promise<void> => {
      for (const land of held.splice(0)) land();
      await flush();
    },
  };
}

/**
 * A creator in a running AR session: the real store with a GPS alignment
 * laid over it that a test can change, a real scene root with the AR world
 * group under it (its matrix IS the alignment, as the real binding lands it), a
 * reticle at a chosen odometry spot, and labels that are real Object3Ds.
 */
function authoring(
  options: {
    /** The page's mode (default "creator"). */
    mode?: "creator" | "visitor";
    store?: DraftFileStore;
    /** Holds the draft's opening until it settles (the window between
     *  the object list showing and the namespace being open). */
    storeOpens?: Promise<void>;
    summary?: Pick<SummaryPanel, "show" | "hide">;
    /** The session's state lives in the AR store, as the page wires it:
     *  every change of it then renders the readout. */
    oneStore?: boolean;
    /** The late code of the sheet that edits an item in AR. */
    arEditPart?: Promise<ArEditPart>;
    /** Told each time that code is asked for ahead of an "Edit". */
    arEditAhead?: () => void;
    /** The device cannot run AR (a desktop). */
    noAr?: boolean;
  } = {},
) {
  /** Whether the AR session is up, as the controller reports it, and
   *  (`refusesEnd`) whether the browser refuses to end it. */
  const device = { live: true, refusesEnd: false };
  /** Photo encodes held until the test lets them land (`hold`). */
  const encodes: { hold: boolean; fail: boolean; waiting: (() => void)[] } = {
    hold: false,
    /** The encode rejects (a camera frame that cannot be encoded). */
    fail: false,
    waiting: [],
  };
  captured.configs.length = 0;
  const dom = Object.fromEntries(DOM_KEYS.map((k) => [k, el()])) as Record<
    (typeof DOM_KEYS)[number],
    ReturnType<typeof el>
  >;
  /** The creator's variant of the scan card. */
  const scanCard = { root: el(), title: el(), line: el(), close: el() };
  /** The line that names the station the creator stands in. */
  const stationLine = { line: el(), words: el(), edit: el() };
  const real = createTourViewerStore();
  const ctx = createTourViewerSession(
    ...(options.oneStore === true ? [real] : []),
  );
  ctx.session = openTourWithNothingRead();
  const gps: {
    alignment: number[];
    zero: { lat: number; lon: number } | null;
    /** The visit's device fixes and odometry, when a test walks. */
    walk: { fixes: unknown[]; odometry: number[][] } | null;
    /** The store's median GPS accuracy (m); unset: unknown. */
    accuracyM?: number;
  } = { alignment: yawAlignment(0, [0, 400, 0]), zero: ZERO, walk: null };
  const dispatched: { type: string; payload?: unknown }[] = [];
  const withAccuracy = (fixes: unknown[]): unknown[] =>
    gps.accuracyM === undefined
      ? fixes
      : fixes.map((fix) => ({
          latLongAccuracy: gps.accuracyM,
          ...(fix as object),
        }));
  const arStore = {
    ...real,
    getState: () =>
      ({
        ...real.getState(),
        gpsData: {
          zero: gps.zero,
          gpsEvents: {
            alignmentMatrix: gps.alignment,
            // The store's median accuracy is its fixes', and the creator
            // reads it from them (device fixes only): a fix stating none
            // states the median set here.
            gpsPositions: withAccuracy(
              gps.walk?.fixes ??
                Array.from({ length: MIN_ALIGNMENT_SAMPLES }, () => ({
                  latitude: ZERO.lat,
                  longitude: ZERO.lon,
                })),
            ),
            odometryPositions: gps.walk?.odometry ?? [],
            ...(gps.accuracyM === undefined
              ? {}
              : { gpsAccuracyMedian: gps.accuracyM }),
          },
        },
      }) as never,
    dispatch: (action: { type: string; payload?: unknown }) => {
      dispatched.push(action);
      return real.dispatch(action as never);
    },
  } as unknown as TourViewerStore;

  const scene = new Group();
  /** Runs at every read of the scene; a test throws here for a scene that
   *  cannot be drawn. */
  const drawing: { fails: () => void } = { fails: () => undefined };
  const world = new Group();
  world.matrixAutoUpdate = false;
  scene.add(world);
  const setAlignment = (m: number[]): void => {
    gps.alignment = m;
    world.matrix.fromArray(m);
    scene.updateMatrixWorld(true);
  };
  setAlignment(gps.alignment);

  const reticleLocal = new Vector3(2, 0, -1);
  ctx.reticle = {
    isVisible: () => true,
    getWorldNormal: (v: Vector3) => v.set(0, 1, 0),
    getWorldPosition: (v: Vector3) =>
      v.copy(reticleLocal).applyMatrix4(world.matrixWorld),
    dispose: () => undefined,
  };
  const labels: Object3D[] = [];
  /** What a tap in AR picks (the raycast itself is `object-pick.test.ts`'s):
   *  handed the rendered roots by id, as production hands them. */
  const pick: {
    fn: (
      targets: ReadonlyMap<string, Object3D>,
      tap: { targetRayInViewer: readonly number[] } | null,
    ) => string | null;
  } = { fn: () => null };
  /** One-shot timers the setup armed (the `schedule` seam), fired by hand. */
  const timers: { fn: () => void; ms: number; cancelled: boolean }[] = [];
  const seams = {
    schedule: (fn: () => void, ms: number) => {
      const timer = { fn, ms, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    pickObjectInView: (
      targets: ReadonlyMap<string, Object3D>,
      tap: { targetRayInViewer: readonly number[] } | null,
    ) => pick.fn(targets, tap),
    canShareZip: () => false,
    // The Finish saves the rebuilt zip by itself (field test 2, F4).
    downloadZip: () => Promise.resolve(true),
    createQrFrontEnd: () => ({
      kind: "barcode-detector",
      detect: () => Promise.resolve(null),
    }),
    solveQrPose: () => null,
    getIntrinsics: () => null,
    getScene: () => {
      drawing.fails();
      return scene;
    },
    getArPose: () => null,
    getViewerCamera: () => null,
    // The print-size check measures nothing here.
    estimateQrPrintSize: () => null,
    getArWorldGroup: () => world,
    createLabel: (text: string) => {
      const object = new Object3D();
      object.name = text;
      labels.push(object);
      return { object, dispose: () => undefined };
    },
    encodeFrameJpeg: () => {
      const jpeg = { blob: new Blob([]), width: 4, height: 3 };
      const failure = new Error("the frame could not be encoded");
      if (!encodes.hold) {
        return encodes.fail ? Promise.reject(failure) : Promise.resolve(jpeg);
      }
      return new Promise((resolve, reject) => {
        encodes.waiting.push(() => {
          if (encodes.fail) reject(failure);
          else resolve(jpeg);
        });
      });
    },
  } as unknown as TourViewerSeams;
  const setup = wireCreatorSetup({
    ctx,
    mode: options.mode ?? "creator",
    arStore,
    arController: {
      getState: () => ({
        status:
          options.noAr === true
            ? "unsupported"
            : device.live
              ? "running"
              : "idle",
      }),
      // A Finish ends the session: the entry's session end runs, as
      // `ar-entry.ts` onSessionEnd would.
      disable: () => {
        if (device.refusesEnd) {
          return Promise.reject(new Error("the session did not end"));
        }
        if (device.live) endVisit();
        return Promise.resolve();
      },
    } as never,
    seams,
    wizard: {
      openStep: () => undefined,
      revealStep: () => undefined,
    } as never,
    dom: { ...dom, scanCard, stationLine } as unknown as CreatorSetupDom,
    // A pin's preview is the world door's head on a stem, whose caption
    // node cannot draw: here a node named by its caption, kept with the
    // labels, so each render of a pin stays countable by its text.
    previewDrawings: {
      worldPart: (block, env) => {
        if (block.kind !== "shortText" || block.view !== "pin") {
          return worldPartOf(block, env);
        }
        // A pin named "Broken" cannot be drawn: its preview fails.
        if (block.caption === "Broken") throw new Error("cannot draw");
        const object = new Object3D();
        object.name = block.caption;
        labels.push(object);
        return { object, dispose: () => undefined };
      },
      makeLectern: () => ({ object: new Object3D(), dispose: () => undefined }),
      makeReadingSign: () => ({
        object: new Object3D(),
        dispose: () => undefined,
      }),
    },
    openDraftStore: () =>
      (options.storeOpens ?? Promise.resolve()).then(() => options.store),
    ...(options.summary === undefined ? {} : { summary: options.summary }),
    ...(options.arEditPart === undefined
      ? {}
      : {
          arEdit: {
            loader: {
              load: () => options.arEditPart!,
              ahead: () => options.arEditAhead?.(),
            },
            root: el() as unknown as HTMLElement,
            outcome: [],
            search: "",
          },
        }),
  });
  // AFTER the wiring, which writes the page's default into the field (as
  // fused-pose-wiring.test.ts does): the creator typed this size.
  writeSideM(dom.sizeInput, SIZE_M);
  expect(setup.startAuthorPipeline()).toBe(true);
  // The synthetic detections are corners of a SIZE_M code: the pipeline
  // must solve them at that size, or every pose below carries a scale
  // error while the suite stays green (PR #595 review: the field was
  // written in metres, before the wiring overwrote it with 18 cm).
  expect(ctx.activeSizeM).toBe(SIZE_M);

  /** Walk the code until its fused pose is stable. */
  function seeTheCode(origin?: Matrix4, text = TEXT, startMs = 0): void {
    for (let i = 0; i < 8; i += 1) {
      captured.configs
        .at(-1)
        ?.onDetection?.(detection(i, origin, text, startMs));
    }
  }

  /** Measure the code: stable, and the gate open, it is measured on its
   *  own (UI round 1, U3). */
  async function mint(
    origin?: Matrix4,
    text = TEXT,
    startMs = 0,
  ): Promise<void> {
    const measured = () =>
      dispatched.filter((x) => x.type === "tourAuthoring/codeMeasured").length;
    const before = measured();
    seeTheCode(origin, text, startMs);
    await vi.waitFor(() => {
      expect(measured()).toBeGreaterThan(before);
      expect(setup.codes.inHand()).not.toBeNull();
    });
    // The measurement's own end (its render; Finish waits for it).
    await flush();
  }

  /** The AR session ends: the creator setup settles FIRST (while the
   *  store still holds the visit's alignment), then the entry's teardown
   *  (`ar-entry.ts` onSessionEnd) - here the parts the setup reads. */
  function endVisit(): void {
    try {
      setup.endAuthorVisit();
    } finally {
      device.live = false;
      ctx.arSessionGeneration += 1;
      endQrPipeline(ctx);
      ctx.lastDetectedText = null;
      for (const preview of ctx.placedPreviews.values()) preview.dispose();
      ctx.placedPreviews.clear();
      setup.renderAuthorReadout();
    }
  }

  /** A new AR session: a fresh pipeline, then the visit's start. */
  function beginVisit(): void {
    device.live = true;
    expect(setup.startAuthorPipeline()).toBe(true);
    setup.beginAuthorVisit();
  }

  /** The `tourAuthoring/settled` actions logged so far. */
  function settledLogs() {
    return dispatched.filter((a) => a.type === "tourAuthoring/settled") as {
      type: string;
      payload: {
        arVisitIndex: number;
        trigger: string;
        basis: string;
        visitAlignment: unknown;
        usedAlignment: number[];
        /** Since D33 each object carries its own choice. */
        objects: {
          id: string;
          geo: TourObject["geo"];
          basis?: string;
          usedAlignment?: number[];
          refusedCorrection?: unknown;
        }[];
        /** Since D33: the alignment the level was re-minted through. */
        levelAlignment?: number[] | null;
        level: { id: string; json: string } | null;
        /** Since M5a: every level the settle re-minted. */
        levels?: { id: string; json: string; alignment: number[] }[];
        referenceLevel: { id: string; json: string } | null;
        zero: { lat: number; lon: number } | null;
        sighting: { odomPose: Pose; levelId: string } | null;
        refusedCorrection: unknown;
      };
    }[];
  }

  /** Place a pin at `local` (odometry-NUE) with this label. */
  async function placePin(label: string, local: [number, number, number]) {
    reticleLocal.set(...local);
    dom.pinLabel.value = label;
    dom.pinSave.click();
    await flush();
  }

  /** Where a label sits in the AR world group's frame right now. */
  function inWorldGroup(label: string): Vector3 {
    const object = [...labels].reverse().find((o) => o.name === label);
    expect(object, `no preview for ${label}`).toBeDefined();
    scene.updateMatrixWorld(true);
    return world.worldToLocal(object!.getWorldPosition(new Vector3()));
  }

  /** Tap "Capture a photo" with the camera at `cameraPose` (raw WebXR). */
  function tapPhoto(cameraPose: Pose): void {
    ctx.latestFrame = {
      image: { data: new Uint8ClampedArray(48), width: 4, height: 3 },
      cameraPose,
      capturedAtMs: performance.timeOrigin + performance.now(),
    };
    dom.photoButton.click();
  }

  return {
    ctx,
    dom,
    /** The page's seams, for a test that changes one (a save that does
     *  not go through). */
    seams: seams as {
      downloadZip: (blob: Blob, name: string) => Promise<boolean>;
      getArPose: () => unknown;
    },
    stationLine,
    setup,
    codes: setup.codes,
    dispatched,
    device,
    encodes,
    tapPhoto,
    world,
    setAlignment,
    /** The runtime moves the odometry's origin, as after lost tracking. */
    resetTracking: (): void => {
      real.dispatch(originReset(null));
    },
    /** The zero arrives (or goes): a store dispatch, as the first fix's. */
    setZero: (zero: { lat: number; lon: number } | null): void => {
      gps.zero = zero;
      real.dispatch({ type: "test/zeroChanged" } as never);
    },
    placePin,
    inWorldGroup,
    scanCard,
    seeTheCode,
    mint,
    endVisit,
    beginVisit,
    settledLogs,
    drawing,
    labels,
    scene,
    pick,
    timers,
    /** Fire every armed timer that was not cancelled. */
    fireTimers: (): void => {
      for (const t of timers.splice(0)) if (!t.cancelled) t.fn();
    },
    /** Put the reticle at `local` (odometry-NUE). */
    setReticle: (local: [number, number, number]): void => {
      reticleLocal.set(...local);
    },
    /** The visit's device fixes and their odometry, as the store holds
     *  them (cleared by the next `setWalk(null)`). */
    setWalk: (walk: { fixes: unknown[]; odometry: number[][] } | null) => {
      gps.walk = walk;
    },
    /** The store's median GPS accuracy (m). */
    setAccuracy: (accuracyM: number): void => {
      gps.accuracyM = accuracyM;
    },
  };
}

/** A tour open on the page, as placing needs (only an open tour keeps a
 *  draft on this phone): its zip holds no codes and nothing is read from
 *  it. A test that needs the hosted file opens one over it. */
function openTourWithNothingRead(): never {
  return {
    archive: { url: "https://example.test/tour.zip", size: 0 },
    hostedFileName: () => null,
    entries: [],
    loadEntryText: () => Promise.reject(new Error("no such entry")),
    readWholeArchive: () => Promise.reject(new Error("not read here")),
  } as never;
}

/** The list behind "Add", of which these tests need nothing. */
const noAdd: ArEditPart["createArAddList"] = () => ({
  follow: () => undefined,
});

describe(
  "symptom A: a note placed in AR stays put while GPS re-solves",
  { timeout: SLOW_MS },
  () => {
    it("keeps a pin's preview at its spot in AR when the alignment changes", async () => {
      // Before M2c the preview was added to the SCENE ROOT from its geo, while
      // the camera rides the world group, so every alignment re-solve slid the
      // note against the real world - what the owner saw (plan §2.1, A1).
      const a = authoring();
      a.codes.setInHand({ id: "lvl", json: "{}" }, null);
      await a.placePin("Gate", [2, 0, -1]);
      const before = a.inWorldGroup("Gate");
      expect(before.distanceTo(new Vector3(2, 0, -1))).toBeLessThan(1e-9);

      // GPS moves the alignment 4 m and turns it 8 degrees.
      a.setAlignment(yawAlignment(8, [4, 400, -1]));

      const after = a.inWorldGroup("Gate");
      expect(after.distanceTo(new Vector3(2, 0, -1))).toBeLessThan(1e-9);
    });

    it("keeps each object's odometry pose and its visit, a photo's through the one conversion", async () => {
      // What the settle recomputes geo from (plan §3.2): the pose in the
      // world group's frame, and the AR visit it is valid in. A photo's
      // capture pose is raw WebXR, so it goes through `odomNueFromWebXr` -
      // never the trailing basis form.
      const a = authoring();
      a.codes.setInHand({ id: "lvl", json: "{}" }, null);
      await a.placePin("Gate", [2, 0, -1]);
      const cameraPose: Pose = {
        position: [0.5, 1.4, -0.2],
        rotation: yawQ(90),
      };
      a.ctx.latestFrame = {
        image: { data: new Uint8ClampedArray(48), width: 4, height: 3 },
        cameraPose,
        capturedAtMs: performance.timeOrigin + performance.now(),
      };
      a.dom.photoButton.click();
      await flush();

      const [pin, photo] = a.ctx.tourDocument.entries();
      expect(pin?.placement?.visit).toBe(0);
      expect(pin?.placement?.local.position).toEqual([2, 0, -1]);
      expect(photo?.object.kind).toBe("picture");
      expect(photo?.placement?.visit).toBe(0);
      expect(photo?.placement?.local).toEqual(odomNueFromWebXr(cameraPose));
    });
  },
);

/** A pose's GPS-world NUE position from its geo. */
function worldOf(geo: TourObject["geo"]): Vector3 {
  return new Vector3(...objectPoseNue(geo, ZERO).positionNue);
}

/** The code's stored GPS-world NUE position. */
function codeWorldOf(json: string): Vector3 {
  return worldOf(parseQrLevel(JSON.parse(json) as unknown).qr.geo!);
}

/** The fused pose the mint used, from its own log. */
function mintedOdom(
  dispatched: { type: string; payload?: unknown }[],
): Vector3 {
  const measured = dispatched.find(
    (a) => a.type === "tourAuthoring/codeMeasured",
  ) as { payload: { fusedOdomPose: Pose } } | undefined;
  expect(measured, "the mint should have logged its pose").toBeDefined();
  return new Vector3(
    ...odomNueFromWebXr(measured!.payload.fusedOdomPose).position,
  );
}

describe(
  "symptom B within a visit: the code and its notes settle together (B2)",
  { timeout: SLOW_MS },
  () => {
    it("stores a pin relative to the code as placed, though GPS moved between the two taps", async () => {
      // Plan §2.2 B2: the code was composed through the alignment at its Save
      // tap and the pin through the alignment at ITS tap. They differ, so the
      // zip's relative geometry was wrong before anyone relocalized. At the
      // visit's end both are recomputed through the visit's final alignment.
      const a = authoring();
      await a.mint();
      const codeLocal = mintedOdom(a.dispatched);
      a.setAlignment(yawAlignment(7, [3, 400, -2]));
      await a.placePin("Gate", [2, 0, -1]);
      a.setAlignment(yawAlignment(4, [1.5, 400.2, -1]));

      a.endVisit();

      const pin = a.ctx.tourDocument.entries()[0]!.object;
      const offset = worldOf(pin.geo).sub(codeWorldOf(a.codes.inHand()!.json));
      const expected = new Vector3(2, 0, -1)
        .sub(codeLocal)
        .applyQuaternion(new Quaternion(...yawQ(4)));
      expect(offset.distanceTo(expected)).toBeLessThan(1e-3);
    });

    it("logs the settle into the recording: the new geo, the level and the alignment used", async () => {
      // Plan §3.2: a replay must reproduce the zip, and the zip now carries
      // the SETTLED geo - which exists nowhere but in this action.
      const a = authoring();
      await a.mint();
      const tapLevel = a.codes.inHand();
      await a.placePin("Gate", [2, 0, -1]);
      const end = yawAlignment(4, [1.5, 400.2, -1]);
      a.setAlignment(end);

      a.endVisit();

      const logs = a.settledLogs();
      expect(logs).toHaveLength(1);
      const payload = logs[0]!.payload;
      expect(payload.arVisitIndex).toBe(0);
      expect(payload.trigger).toBe("visit-end");
      expect(payload.basis).toBe("measured-here");
      expect(payload.visitAlignment).toEqual(end);
      expect(payload.usedAlignment).toEqual(end);
      // Since D33 each object also logs its own choice. This visit never
      // reached 40 m of GPS extent, so the pin fell back to the end alignment.
      expect(payload.objects).toEqual([
        {
          id: a.ctx.tourDocument.entries()[0]!.object.id,
          geo: a.ctx.tourDocument.entries()[0]!.object.geo,
          basis: "measured-here",
          usedAlignment: end,
          refusedCorrection: null,
        },
      ]);
      expect(payload.level).toEqual(a.codes.inHand());
      expect(payload.levelAlignment).toEqual(end);
      // The level in hand BEFORE the settle and the zero (review #7): what a
      // replay needs to recompute a code-corrected settle.
      expect(payload.referenceLevel).toEqual(tapLevel);
      expect(payload.zero).toEqual(ZERO);
      // JSON-safe: the recording writes it to a file as it is.
      expect(JSON.parse(JSON.stringify(payload))).toEqual(payload);
    });

    it("rewrites the draft's record and level, so a reload keeps the settled geo", async () => {
      // A page reload restores from the draft. Without the rewrite it would
      // bring back the tap-time geo the settle just replaced (plan §3.2 says
      // only a KILLED tab keeps the tap-time geo).
      const store = memoryDraftStore();
      const { files } = store;
      const a = authoring({ store });
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      const tapGeo = a.ctx.tourDocument.entries()[0]!.object.geo;
      const tapLevel = a.codes.inHand()!.json;
      a.setAlignment(yawAlignment(9, [2, 400, 2]));

      a.endVisit();
      await flush();

      const pin = a.ctx.tourDocument.entries()[0]!.object;
      expect(pin.geo, "the settle should have moved the pin").not.toEqual(
        tapGeo,
      );
      expect(a.codes.inHand()!.json).not.toBe(tapLevel);
      const onDisk = JSON.parse(
        files.get(objectKey(pin.id)) as string,
      ) as TourObject;
      expect(onDisk.geo).toEqual(pin.geo);
      const codes = JSON.parse(files.get(CODES_KEY) as string) as {
        level: { json: string };
      };
      expect(codes.level.json).toBe(a.codes.inHand()!.json);
    });
  },
);

describe(
  "symptom B across visits: a later visit is corrected through the code (D10b)",
  { timeout: SLOW_MS },
  () => {
    /** Visit 0 measures the code and places "Gate"; its visit ends. */
    async function firstVisit() {
      const a = authoring();
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      a.endVisit();
      return a;
    }

    // The second visit's GPS alignment is 20 m and 30 degrees away from the
    // first's - GPS error that differs between visits (plan §7b finding 2).
    const SECOND = yawAlignment(30, [20, 401, -8]);

    it("keeps a second visit's note where it was placed relative to the code, when the code was seen", async () => {
      const a = await firstVisit();
      const codeLocal = mintedOdom(a.dispatched);
      a.beginVisit();
      a.setAlignment(SECOND);
      a.seeTheCode();
      await flush();
      await a.placePin("Later", [3, 0, 1]);
      a.endVisit();

      const later = a.ctx.tourDocument.entries()[1]!.object;
      const offset = worldOf(later.geo).sub(
        codeWorldOf(a.codes.inHand()!.json),
      );
      // Relative to the code exactly as placed, turned by the FIRST visit's
      // alignment (the frame the code's geo was stored in) - not the 20 m
      // the second visit's GPS put between them.
      const expected = new Vector3(3, 0, 1).sub(codeLocal);
      expect(offset.distanceTo(expected)).toBeLessThan(1e-2);
      const logs = a.settledLogs();
      expect(logs.at(-1)?.payload.basis).toBe("code-corrected");
      // The stored code is the reference; the second visit does not move it.
      expect(logs.at(-1)?.payload.level).toBeNull();
      // A replay recomputes the corrected alignment from the log alone.
      const last = logs.at(-1)!.payload;
      const stored = parseQrLevel(
        JSON.parse(last.referenceLevel!.json) as unknown,
      ).qr.geo!;
      const storedPose = objectPoseNue(stored, last.zero!);
      const replayed = correctedAlignment(
        last.visitAlignment as number[],
        odomNueFromWebXr(last.sighting!.odomPose),
        { position: storedPose.positionNue, rotation: storedPose.rotationNue },
      )!;
      replayed.forEach((v, i) => {
        expect(v).toBeCloseTo(last.usedAlignment[i]!, 9);
      });
    });

    it("keeps the note's place relative to the code when the second session's odometry origin moved", async () => {
      // Why this test matters (M2c review #3): every other cross-visit test
      // saw the code at the same odometry pose in both visits, so a settle
      // through the MEASURING visit's pose instead of this visit's sighting
      // passed. Each WebXR session has its own origin; here the second one
      // is turned 70 degrees and moved 8 m, and the reticle spot is where
      // the SAME physical point reads in it.
      const a = await firstVisit();
      const codeLocal = mintedOdom(a.dispatched);
      const origin = new Matrix4().compose(
        new Vector3(4, -0.3, -7),
        new Quaternion(...yawQ(70)),
        new Vector3(1, 1, 1),
      );
      a.beginVisit();
      // The second visit's GPS alignment, as the solver would find it for
      // the moved origin: SECOND's GPS error, in the new odometry frame.
      const originNue = new Matrix4()
        .copy(WEBXR_TO_NUE)
        .multiply(origin)
        .multiply(new Matrix4().copy(WEBXR_TO_NUE).invert());
      a.setAlignment(
        new Matrix4()
          .fromArray(SECOND)
          .multiply(originNue.clone().invert())
          .toArray(),
      );
      a.seeTheCode(origin);
      await flush();
      // The physical spot at odometry-NUE [3, 0, 1] of the first session.
      const spotRaw: Pose = {
        position: [1, 0, -3],
        rotation: [0, 0, 0, 1],
      };
      expect(odomNueFromWebXr(spotRaw).position).toEqual([3, 0, 1]);
      const spot2 = odomNueFromWebXr(inOrigin(spotRaw, origin)).position;
      await a.placePin("Later", [...spot2]);
      a.endVisit();

      const later = a.ctx.tourDocument.entries()[1]!.object;
      const offset = worldOf(later.geo).sub(
        codeWorldOf(a.codes.inHand()!.json),
      );
      expect(
        offset.distanceTo(new Vector3(3, 0, 1).sub(codeLocal)),
      ).toBeLessThan(1e-2);
    });

    it("refuses a correction 60 m away - a second print, not GPS - says so in the panel, and logs it", async () => {
      // Why this test matters (M2c review #2): a level's id is a hash of the
      // printed text, so a second print hung 60 m away IS "the code" to the
      // setup. Corrected through it, every note of the visit would move
      // 60 m. Refused, the visit keeps its own GPS alignment, the author
      // is told in one line, and the recording says why.
      const a = await firstVisit();
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [60, 400, 0]));
      a.seeTheCode();
      await flush();
      a.setup.renderAuthorReadout();
      expect(a.dom.status.textContent).toMatch(
        /Code seen 60 m from its saved position/,
      );
      await a.placePin("Later", [3, 0, 1]);
      a.endVisit();
      const last = a.settledLogs().at(-1)!.payload as {
        basis: string;
        refusedCorrection: { horizontalM: number; maxHorizontalM: number };
      };
      expect(last.basis).toBe("visit-alignment");
      expect(last.refusedCorrection.horizontalM).toBeCloseTo(60, 1);
      expect(last.refusedCorrection.maxHorizontalM).toBeLessThan(60);
    });

    // Why this test matters (the stale refused line filed in the M2 review,
    // fixed in M5b): "Use this size" voids the code's sightings - they were
    // solved at the old size - but the refused-correction line judged from
    // them stayed on the panel until the next GPS fix.
    // Why this test matters (code book plan M5b): with several codes the
    // refused line must say WHICH code it means, by the same numbering the
    // summary uses - the tour's codes first, so the number never follows
    // whichever code is in hand.
    it("names the code in the refused line when the tour has several", async () => {
      const a = await firstVisit();
      // The tour also holds another code, listed before this page's.
      setLevels(
        a.ctx,
        new Map([
          [
            "other0000001",
            {
              version: 1,
              qr: {
                text: "https://example.invalid/?qr=other",
                physicalSizeM: 0.16,
              },
            } as never,
          ],
        ]),
      );
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [60, 400, 0]));
      a.seeTheCode();
      await flush();
      a.setup.renderAuthorReadout();
      expect(a.dom.status.textContent).toMatch(/Code 2: Code seen 60 m/);
    });

    it("drops the refused line at once when the code's size is adopted", async () => {
      const a = await firstVisit();
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [60, 400, 0]));
      a.seeTheCode();
      await flush();
      a.setup.renderAuthorReadout();
      expect(a.dom.status.textContent).toMatch(/Code seen 60 m/);
      a.ctx.printSizeCheck = {
        ...a.ctx.printSizeCheck!,
        offer: () => ({ text: TEXT, sizeM: 0.3 }),
        answer: () => undefined,
      };
      a.dom.sizeOfferUse.click();
      a.setup.renderAuthorReadout();
      expect(a.dom.status.textContent).not.toMatch(/Code seen 60 m/);
    });

    it("without a sighting of the code, keeps the plain visit alignment (and its GPS difference)", async () => {
      const a = await firstVisit();
      a.beginVisit();
      a.setAlignment(SECOND);
      await a.placePin("Later", [3, 0, 1]);
      a.endVisit();

      expect(a.settledLogs().at(-1)?.payload.basis).toBe("visit-alignment");
    });

    it("shows the earlier visit's note from its geo on re-entry, then at its spot relative to the code once the code is seen", async () => {
      // Plan §3.2 "Earlier visits' objects on re-entry": placed from geo like
      // viewer content until the code is seen in this visit, then through the
      // code correction - which, like this visit's own notes, is rigid in AR.
      const a = await firstVisit();
      const gate = a.ctx.tourDocument.entries()[0]!.object;
      a.setAlignment(SECOND);
      a.beginVisit();

      // From geo: at the scene root, where the stored geo is.
      const shown = [...a.labels].reverse().find((o) => o.name === "Gate");
      expect(
        shown,
        "the earlier note should be shown on re-entry",
      ).toBeDefined();
      a.scene.updateMatrixWorld(true);
      expect(
        shown!.getWorldPosition(new Vector3()).distanceTo(worldOf(gate.geo)),
      ).toBeLessThan(1e-3);

      a.seeTheCode();
      await flush();
      // The code sits at the same odometry spot in this visit, so the note is
      // back at the odometry spot it was placed at - whatever GPS says.
      expect(
        a.inWorldGroup("Gate").distanceTo(new Vector3(2, 0, -1)),
      ).toBeLessThan(1e-2);
      a.setAlignment(yawAlignment(-12, [5, 399, 3]));
      expect(
        a.inWorldGroup("Gate").distanceTo(new Vector3(2, 0, -1)),
      ).toBeLessThan(1e-2);
    });

    it("keeps the earlier notes in the code's frame on new fixes while the code is out of view, though GPS drifts past the bound; only a sighting re-places them (M5b review #8, §7m #8)", async () => {
      // Why this test matters: the owner's complaint was notes DRIFTING
      // while authoring (plan 2026-09-28-0953 §1, §2.1). M5b re-judges the
      // latest sighting on every new fix so the move prompt sees the
      // refusal current; it once re-placed the earlier notes as a side
      // effect, so a GPS drift past the bound moved them from the code's
      // frame to their geo with no tap and no new look at the code. The
      // frame changes only on a sighting of the code (or an explicit
      // action), as before M5b; the per-fix re-judge feeds the prompt and
      // the panel only (creator-setup.ts.md "Earlier visits' objects").
      const a = await firstVisit();
      a.beginVisit();
      a.setAlignment(SECOND);
      a.seeTheCode();
      await flush();
      const atCode = new Vector3(2, 0, -1);
      expect(a.inWorldGroup("Gate").distanceTo(atCode)).toBeLessThan(1e-2);

      // The code leaves the view; GPS drifts 60 m, and fixes keep landing.
      a.ctx.lastDetectedText = null;
      a.setAlignment(yawAlignment(0, [60, 400, 0]));
      const fixes: unknown[] = [];
      for (let i = 0; i < MIN_ALIGNMENT_SAMPLES + 3; i += 1) {
        fixes.push({ latitude: ZERO.lat, longitude: ZERO.lon });
        a.setWalk({ fixes: [...fixes], odometry: fixes.map(() => [0, 0, 0]) });
        a.setup.renderAuthorReadout();
        expect(a.inWorldGroup("Gate").distanceTo(atCode)).toBeLessThan(1e-2);
      }
      // The re-judge still ran: the panel says the settle would refuse the
      // code through this alignment (what the move prompt reads).
      expect(a.dom.status.textContent).toMatch(/Code seen \d+ m/);

      // A new look at the code is what re-places them: through the drifted
      // alignment it is refused, so the note goes to its geo.
      a.seeTheCode();
      await flush();
      expect(a.inWorldGroup("Gate").distanceTo(atCode)).toBeGreaterThan(20);
      // At its geo in the SCENE (code book plan M1, a sampled mutant): the
      // frame moved back to the scene root, not left under the AR world
      // group with an identity matrix, which would put it 60 m off.
      const gate = a.ctx.tourDocument.entries()[0]!.object;
      const shown = [...a.labels].reverse().find((o) => o.name === "Gate")!;
      a.scene.updateMatrixWorld(true);
      expect(
        shown.getWorldPosition(new Vector3()).distanceTo(worldOf(gate.geo)),
      ).toBeLessThan(1e-3);
    });

    // Why: the frame changes on a sighting only, the settle's choice on
    // every fix. A code refused at its sighting and inside the bound some
    // fixes later leaves its notes drawn plainly, 20 m from where its
    // correction has them: a finger would take air, and throw the note.
    it("gives a finger the note where it is drawn after fixes brought a refused code inside the bound", async () => {
      const a = await firstVisit();
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [60, 400, 0]));
      a.seeTheCode();
      await flush();
      expectHeldWhereDrawn(a, "Gate");
      a.setAlignment(SECOND);
      a.setup.renderAuthorReadout();
      const atCode = new Vector3(2, 0, -1);
      expect(a.inWorldGroup("Gate").distanceTo(atCode)).toBeGreaterThan(5);
      expectHeldWhereDrawn(a, "Gate");
      // The next look at the code hangs the note in its frame.
      a.seeTheCode();
      await flush();
      expect(a.inWorldGroup("Gate").distanceTo(atCode)).toBeLessThan(1e-2);
      expectHeldWhereDrawn(a, "Gate");
    });

    // Why this test matters (code book plan M5b): the earlier visits'
    // objects were drawn in ONE frame, the code in hand's - so with two
    // codes whose stored poses disagree (minted 8 degrees and 3 m apart in
    // GPS), the notes next to the other code were drawn off by that
    // disagreement during the whole visit. Each is drawn through the code
    // nearest it that this visit sighted.
    /**
     * Walk 1 measures A, places "Near A", then (the GPS moved 8 degrees and
     * 3 m, the odometry 20 m) measures B 20 m east and places "Near B":
     * two codes whose stored poses disagree. Walk 2 begins with a GPS
     * offset both codes' plausibility bound accepts.
     */
    async function twoCodesThenNextVisit() {
      const a = authoring();
      // A GPS extent of 59 m, and an odometry that stands still at A, then
      // walks 20 m before B (under the maturity floor, which the device's
      // own extent bounds; the tie does not depend on it): each note is
      // tied to the code it was placed beside, since a note placed by a
      // code must stay by that code however the alignment moves.
      const fixes = Array.from({ length: 60 }, (_, i) => ({
        id: `fix-${String(i)}`,
        timestamp: 1_000 + i * 1000,
        coordinates: [i, 0, 0],
        latitude: ZERO.lat,
        longitude: ZERO.lon,
      }));
      const atA = { fixes, odometry: fixes.map(() => [0, 0, 0]) };
      const walked = Array.from({ length: 20 }, (_, i) => ({
        id: `walk-${String(i)}`,
        timestamp: 100_000 + i * 1000,
        coordinates: [59, 0, 0],
        latitude: ZERO.lat,
        longitude: ZERO.lon,
      }));
      const atB = {
        fixes: [...fixes, ...walked],
        odometry: [...atA.odometry, ...walked.map((_, i) => [i + 1, 0, 0])],
      };
      a.setWalk(atA);
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      a.setZero(ZERO);
      await a.mint();
      await a.placePin("Near A", [2, 0, -1]);
      // The GPS moves before code B is measured, 20 m away.
      a.setWalk(atB);
      a.setAlignment(yawAlignment(8, [3, 400, 0]));
      a.setZero(ZERO);
      const twentyAway = new Matrix4().makeTranslation(20, 0, 0);
      const SECOND_TEXT = "https://gps.csutil.com/tour/?qr=second";
      await a.mint(twentyAway, SECOND_TEXT, 10_000);
      // Odometry north/up/east: B is 20 m EAST (WebXR x), so beside it is
      // 2 m north and 21 m east.
      await a.placePin("Near B", [2, 0, 21]);
      a.endVisit();

      a.beginVisit();
      a.setWalk(atA);
      a.setAlignment(yawAlignment(4, [5, 400, 2]));
      a.setZero(ZERO);
      return { a, twentyAway, SECOND_TEXT };
    }

    // Why this test matters (M5b review #1): only a sighting of the code IN
    // HAND redrew the frames, so a walk that reached the other code saw its
    // notes drawn through the first code's frame. The order of the
    // sightings must not matter.
    it("draws each earlier note through its code whichever code is sighted first", async () => {
      const { a, twentyAway, SECOND_TEXT } = await twoCodesThenNextVisit();
      // B (in hand) first, then A.
      a.seeTheCode(twentyAway, SECOND_TEXT, 20_000);
      a.seeTheCode(undefined, TEXT, 30_000);
      await flush();
      expect(
        a.inWorldGroup("Near A").distanceTo(new Vector3(2, 0, -1)),
      ).toBeLessThan(1e-2);
      expect(
        a.inWorldGroup("Near B").distanceTo(new Vector3(2, 0, 21)),
      ).toBeLessThan(1e-2);
    });

    // Why this test matters (M5b review #3): drawing an object in another
    // frame re-rendered it - every earlier note blinked and every hosted
    // photo was read from the zip and decoded again at the code's first
    // sighting. It is moved, not rendered again.
    it("moves an earlier note into its code's frame without rendering it again", async () => {
      const { a } = await twoCodesThenNextVisit();
      const rendered = () => a.labels.filter((o) => o.name === "Near A").length;
      const before = rendered();
      expect(before).toBeGreaterThan(0);
      a.seeTheCode(undefined, TEXT, 30_000);
      await flush();
      expect(rendered()).toBe(before);
      expect(
        a.inWorldGroup("Near A").distanceTo(new Vector3(2, 0, -1)),
      ).toBeLessThan(1e-2);
    });

    // Why this test matters (M5b review #2; M5 design review #6): a code
    // MEASURED in this visit has no stored pose to correct through, so the
    // notes nearest it are drawn plainly from geo - not through a farther
    // code's correction.
    it("draws a note nearest a code measured in this visit plainly, not through a farther code", async () => {
      const { a, twentyAway, SECOND_TEXT } = await twoCodesThenNextVisit();
      a.seeTheCode(twentyAway, SECOND_TEXT, 20_000);
      await flush();
      // A new code C, measured where A hangs (A itself is not seen).
      await a.mint(undefined, "https://gps.csutil.com/tour/?qr=third", 40_000);
      await flush();
      const near = [...a.labels].reverse().find((o) => o.name === "Near A")!;
      a.scene.updateMatrixWorld(true);
      const gate = a.ctx.tourDocument
        .entries()
        .find(
          (p) => p.object.kind === "shortText" && p.object.caption === "Near A",
        )!.object;
      expect(
        near.getWorldPosition(new Vector3()).distanceTo(worldOf(gate.geo)),
      ).toBeLessThan(1e-3);
    });

    it("draws each earlier note through the code nearest it that this visit sighted", async () => {
      const a = authoring();
      // A GPS extent of 59 m, and an odometry that stands still at A, then
      // walks 20 m before B (under the maturity floor, which the device's
      // own extent bounds; the tie does not depend on it): each note is
      // tied to the code it was placed beside, since a note placed by a
      // code must stay by that code however the alignment moves.
      const fixes = Array.from({ length: 60 }, (_, i) => ({
        id: `fix-${String(i)}`,
        timestamp: 1_000 + i * 1000,
        coordinates: [i, 0, 0],
        latitude: ZERO.lat,
        longitude: ZERO.lon,
      }));
      const atA = { fixes, odometry: fixes.map(() => [0, 0, 0]) };
      const walked = Array.from({ length: 20 }, (_, i) => ({
        id: `walk-${String(i)}`,
        timestamp: 100_000 + i * 1000,
        coordinates: [59, 0, 0],
        latitude: ZERO.lat,
        longitude: ZERO.lon,
      }));
      const atB = {
        fixes: [...fixes, ...walked],
        odometry: [...atA.odometry, ...walked.map((_, i) => [i + 1, 0, 0])],
      };
      a.setWalk(atA);
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      a.setZero(ZERO);
      await a.mint();
      await a.placePin("Near A", [2, 0, -1]);
      // The GPS moves before code B is measured, 20 m away.
      a.setWalk(atB);
      a.setAlignment(yawAlignment(8, [3, 400, 0]));
      a.setZero(ZERO);
      const twentyAway = new Matrix4().makeTranslation(20, 0, 0);
      const SECOND_TEXT = "https://gps.csutil.com/tour/?qr=second";
      await a.mint(twentyAway, SECOND_TEXT, 10_000);
      // Odometry north/up/east: B is 20 m EAST (WebXR x), so beside it is
      // 2 m north and 21 m east.
      await a.placePin("Near B", [2, 0, 21]);
      a.endVisit();

      a.beginVisit();
      a.setWalk(atA);
      // This visit's GPS is off again, by an amount both codes' plausibility
      // bound accepts.
      a.setAlignment(yawAlignment(4, [5, 400, 2]));
      a.setZero(ZERO);
      a.seeTheCode(undefined, TEXT, 20_000);
      a.seeTheCode(twentyAway, SECOND_TEXT, 30_000);
      await flush();
      // Both codes sit at the same odometry spots in this visit, so each
      // note is back at the odometry spot it was placed at - through ITS
      // code, whichever code is in hand.
      expect(
        a.inWorldGroup("Near A").distanceTo(new Vector3(2, 0, -1)),
      ).toBeLessThan(1e-2);
      expect(
        a.inWorldGroup("Near B").distanceTo(new Vector3(2, 0, 21)),
      ).toBeLessThan(1e-2);
    });
  },
);

/**
 * Open a tour the Finish can write: a zip with an empty manifest, its load
 * settled. With `holdArchive` the Finish's whole-archive read waits until
 * `releaseArchive`, so a test can act while the rebuild is in flight.
 */
async function openFinishableTour(
  a: ReturnType<typeof authoring>,
  options: {
    holdArchive?: boolean;
    /** Level files the hosted zip already carries (`qr/<id>.json`). */
    levels?: readonly { id: string; json: string }[];
  } = {},
): Promise<{ releaseArchive: () => void }> {
  const levels = (options.levels ?? []).map((l) => ({
    path: `qr/${l.id}.json`,
    data: l.json,
  }));
  const blob = await packFilesAsZip([
    {
      path: "tour.json",
      data: serializeTourManifest(createEmptyTourManifest()),
    },
    ...levels,
  ]);
  const held: (() => void)[] = [];
  a.ctx.session = {
    archive: { url: "https://example.test/tour.zip", size: blob.size },
    hostedFileName: () => null,
    entries: [
      { filename: "tour.json" },
      ...levels.map((l) => ({ filename: l.path })),
    ],
    manifestWrap: "",
    integrity: { kind: "none" },
    readWholeArchive: () =>
      options.holdArchive === true
        ? new Promise<Blob>((resolve) => {
            held.push(() => {
              resolve(blob);
            });
          })
        : Promise.resolve(blob),
    loadEntry: (filename: string) =>
      Promise.resolve(
        new Blob([levels.find((l) => l.path === filename)?.data ?? ""]),
      ),
    loadEntryText: (filename: string) =>
      Promise.resolve(levels.find((l) => l.path === filename)?.data ?? ""),
  } as never;
  tourManifestIs(a.ctx, "settled");
  // The tour's file is the empty one, unless the test already gave the
  // page a tour; work placed before it opened comes along (scan-to-open
  // plan §9 #5).
  if (a.ctx.tourDocument.manifest() === null) {
    a.ctx.tourDocument.open(createEmptyTourManifest());
  }
  return {
    releaseArchive: () => {
      for (const release of held.splice(0)) release();
    },
  };
}

/** The page's tour becomes `manifest` (the hosted file carries its
 *  objects now), this page's other entries kept with their pictures and
 *  AR placements - as a tour opened over work made before it. */
function hostInstead(
  a: { ctx: ReturnType<typeof createTourViewerSession> },
  manifest: TourManifest,
): void {
  const hosted = new Set(tourObjects(manifest).map((o) => o.id));
  const keep = a.ctx.tourDocument
    .entries()
    .filter((e) => !hosted.has(e.object.id));
  a.ctx.tourDocument.close();
  for (const e of keep) a.ctx.tourDocument.place(e.object, e, "kept");
  a.ctx.tourDocument.open(manifest);
}

/** The item as the gestures see it, from what the page hands them. */
function itemIn(a: Pick<ReturnType<typeof authoring>, "setup">, id: string) {
  return arItemOf(a.setup.gestures.drawn(id)!)!;
}

/** The gestures have the pin `label` where the scene draws it, turned as it
 *  is drawn. Read off a pin's node: node draws no photo. */
function expectHeldWhereDrawn(a: ReturnType<typeof authoring>, label: string) {
  const { object } = a.ctx.tourDocument
    .objects()
    .find((o) => o.object.kind === "shortText" && o.object.caption === label)!;
  const node = [...a.labels].reverse().find((o) => o.name === label)!;
  a.scene.updateMatrixWorld(true);
  const at = new Vector3();
  const turn = new Quaternion();
  new Matrix4()
    .copy(a.world.matrixWorld)
    .invert()
    .multiply(node.matrixWorld)
    .decompose(at, turn, new Vector3());
  const { foot, headingDeg } = itemIn(a, object.id);
  expect(Math.hypot(foot.x - at.z, foot.y - at.y, foot.z + at.x)).toBeLessThan(
    1e-3,
  );
  const drawnDeg = headingOfGeo({
    ...object.geo,
    rotation: [turn.x, turn.y, turn.z, turn.w],
  });
  expect(Math.abs(angleDiffDeg(headingDeg, drawnDeg))).toBeLessThan(1e-2);
}

type WithViewpoint = Extract<TourObject, { kind: "picture" | "video" }>;
const VIEWPOINT = {
  position: [3, 1.6, 8],
  rotation: yawQ(40),
  hfovDeg: 56,
  distanceM: 6,
} as const;
const itemOf = (a: ReturnType<typeof authoring>, id: string) =>
  a.ctx.tourDocument.objects().find((o) => o.object.id === id)!
    .object as WithViewpoint;
/** The inspector's view chip, as the AR page writes it. */
function switchView(a: ReturnType<typeof authoring>, id: string, view: string) {
  const made = blockViewWrite(a.ctx.tourDocument.state(), id, view);
  if (made.kind !== "item") throw new Error(`no switch: ${made.kind}`);
  a.ctx.tourDocument.edit(made.after, made.what);
}
/** The frame at `geo` in the world (GPS-world, north-up-east). */
function frameAt(geo: TourObject["geo"]) {
  return new Matrix4().compose(
    worldOf(geo),
    new Quaternion(...objectPoseNue(geo, ZERO).rotationNue),
    new Vector3(1, 1, 1),
  );
}
/** The frame of the item's station in the world. */
function stationFrame(a: ReturnType<typeof authoring>, id: string) {
  const { station } = itemOf(a, id);
  return frameAt(
    a.ctx.tourDocument.state().stations.find((s) => s.id === station)!.geo,
  );
}
/** The item's viewpoint in the world. */
function viewpointInWorld(a: ReturnType<typeof authoring>, id: string) {
  const { viewpoint } = itemOf(a, id);
  return stationFrame(a, id).multiply(
    new Matrix4().compose(
      new Vector3(...viewpoint!.position),
      new Quaternion(...viewpoint!.rotation),
      new Vector3(1, 1, 1),
    ),
  );
}
/** The viewpoint as it is seen from the item. */
function viewpointFromItem(a: ReturnType<typeof authoring>, id: string) {
  return frameAt(itemOf(a, id).geo).invert().multiply(viewpointInWorld(a, id));
}
/** The spot in the world a short text points to. */
function aimInWorld(a: ReturnType<typeof authoring>, id: string) {
  const { object } = a.ctx.tourDocument
    .objects()
    .find((o) => o.object.id === id)!;
  if (object.kind !== "shortText") throw new Error("not a short text");
  return new Vector3(...object.pointsTo!).applyMatrix4(stationFrame(a, id));
}
/** Where the short text `caption` of the open tour is stored. */
function itemsBy(a: ReturnType<typeof authoring>, caption: string) {
  return a.ctx.tourDocument
    .objects()
    .find((o) => "caption" in o.object && o.object.caption === caption)!.object
    .geo;
}

function gap(a: Matrix4, b: Matrix4): { m: number; deg: number } {
  const parts = [a, b].map((m) => {
    const at = new Vector3();
    const turn = new Quaternion();
    m.decompose(at, turn, new Vector3());
    return { at, turn };
  });
  return {
    m: parts[0]!.at.distanceTo(parts[1]!.at),
    deg: (parts[0]!.turn.angleTo(parts[1]!.turn) * 180) / Math.PI,
  };
}

/** Tap Finish with a settle that throws once it has a record. */
async function failFinishSettle(
  a: ReturnType<typeof authoring>,
): Promise<void> {
  const broken = vi
    .spyOn(a.ctx.tourDocument, "settleBatch")
    .mockImplementation(() => {
      throw new Error("broken");
    });
  a.dom.finishButton.click();
  await flush();
  expect(broken).toHaveBeenCalledOnce();
  broken.mockRestore();
}

/** Wait for a Finish's async body to reach an end state (a real zip
 *  rebuild: polled, never a fixed count of turns). */
async function finished(
  ctx: ReturnType<typeof createTourViewerSession>,
): Promise<void> {
  for (let i = 0; i < 600; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    const state = ctx.tourDocument.state();
    if (
      !finishRunning(state) &&
      ((ctx.saves?.newest() ?? null) !== null || finishFailed(state))
    ) {
      return;
    }
  }
}

/** A walk of `metres` north from the zero, a fix a metre, the device moving
 *  with it: the extent and the walked distance the visit's picks read. */
function walked(metres: number) {
  const fixes: unknown[] = [];
  const odometry: number[][] = [];
  for (let i = 0; i <= metres; i += 1) {
    fixes.push({
      id: `fix-${String(i)}`,
      timestamp: 1_000 + i * 1000,
      coordinates: [i, 0, 0],
      latitude: ZERO.lat + (i / 6_371_000) * (180 / Math.PI),
      longitude: ZERO.lon,
      latLongAccuracy: 6,
    });
    odometry.push([i, 0, 0]);
  }
  return { fixes, odometry };
}

describe(
  "a station started in a visit settles with it",
  { timeout: SLOW_MS },
  () => {
    // Why these tests matter: a station is anchored where its first item
    // stood at the tap, through the alignment at the tap; the visit's
    // settle then moves the item by the visit's correction. Left behind,
    // the anchor sits off the item it was started for (by the size of the
    // correction), and a correction near the found radius pushes the item
    // out of its own station. Through the real setup: the station is
    // re-posed with the visit's objects, and no item moves twice.
    /** The pin labelled `label` and the station frame it stands in. */
    function pinAndStation(a: ReturnType<typeof authoring>, label: string) {
      const pin = a.ctx.tourDocument
        .objects()
        .find(
          (o) => o.object.kind === "shortText" && o.object.caption === label,
        )!.object;
      const station = a.ctx.tourDocument
        .state()
        .stations.find((f) => f.id === pin.station)!;
      return { pin, station };
    }

    // A shift and a turn of the size a settle corrects in the field; the
    // anchor must follow at any size, so no value of either would change
    // the verdict (the planner's own tests sweep both past the radius).
    for (const [name, end] of [
      // 10 m north and 1 m up: the anchor takes its item's height too.
      ["a 10 m correction", yawAlignment(0, [10, 401, 0])],
      ["a 10 degree correction", yawAlignment(10, [0, 400, 0])],
    ] as const) {
      it(`keeps the visit's station anchored at its first item after ${name}`, async () => {
        const a = authoring();
        await a.placePin("first", [12, 0, -5]);
        await a.placePin("second", [20, 0, 3]);
        const tap = pinAndStation(a, "first");
        expect(pinAndStation(a, "second").station.id).toBe(tap.station.id);
        a.setAlignment([...end]);

        a.endVisit();

        const { pin, station } = pinAndStation(a, "first");
        expect(
          worldOf(pin.geo).distanceTo(worldOf(tap.pin.geo)),
          "the settle moved the item",
        ).toBeGreaterThan(1);
        expect(station.id).toBe(tap.station.id);
        expect(station.geo).toMatchObject({
          lat: pin.geo.lat,
          lon: pin.geo.lon,
          alt: pin.geo.alt,
        });
        // The second item stands where the settle puts it - once, not
        // also shifted by its station's move - and still in the station.
        const second = pinAndStation(a, "second");
        expect(second.station.id).toBe(station.id);
        expect(
          worldOf(second.pin.geo).distanceTo(
            new Vector3(
              ...throughAlignment(
                { position: [20, 0, 3], rotation: [0, 0, 0, 1] },
                [...end],
              )!.position,
            ),
          ),
        ).toBeLessThan(1e-3);
        expect(a.ctx.tourDocument.state().stations).toHaveLength(1);
      });
    }

    // Why: an item moved to the ring takes a new moment and so another
    // alignment at the settle. The station it started did not move: a
    // visitor finds it, and every other item of it, by its anchor. So the
    // anchor lands on the same numbers whether or not its first item was
    // moved, for an item placed by the ring and for a photo.
    describe("whatever its first item does later in the visit", () => {
      /** The settled anchor of the station the first item started, after
       *  alignments that differ at the placement, at the move and at the
       *  end. */
      async function anchorAfter(
        placed: "pin" | "photo" | "held pin",
        moved: boolean,
      ) {
        const a = authoring();
        await openFinishableTour(a);
        a.ctx.tourDocument.open(tourOf([]));
        a.setWalk(walked(5));
        a.setAlignment(yawAlignment(0, [0, 400, 0]));
        if (placed === "photo") {
          a.tapPhoto({ position: [1, 1.5, -2], rotation: yawQ(25) });
          await flush();
        } else if (placed === "held pin") {
          a.ctx.store.draftGate.hold(() => undefined);
          await a.placePin("first", [12, 0, -5]);
          a.ctx.store.draftGate.release();
          await flush();
        } else {
          await a.placePin("first", [12, 0, -5]);
        }
        const { object } = a.ctx.tourDocument.entries()[0]!;
        a.setWalk(walked(60));
        a.setAlignment(yawAlignment(6, [4, 400, -3]));
        a.setZero(ZERO);
        a.setWalk(walked(90));
        a.setAlignment(yawAlignment(-9, [-6, 400, 7]));
        a.setZero(ZERO);
        if (moved) {
          a.setReticle([15, 0, -2]);
          a.dom.objectList.listHandlers!.move(object.id);
          await flush();
          expect(
            a.dispatched.filter((x) => x.type === "tourAuthoring/objectMoved"),
          ).toHaveLength(1);
        }
        a.setWalk(walked(120));
        a.setAlignment(yawAlignment(3, [1, 401, 2]));
        a.setZero(ZERO);
        a.endVisit();
        await flush();
        const { stations } = a.ctx.tourDocument.state();
        expect(stations).toHaveLength(1);
        return stations[0]!.geo;
      }

      for (const placed of ["pin", "photo", "held pin"] as const) {
        it(`its anchor settles on the same spot (${placed})`, async () => {
          expect(await anchorAfter(placed, true)).toEqual(
            await anchorAfter(placed, false),
          );
        });
      }
    });

    it("leaves a station an earlier visit started where that visit settled it", async () => {
      const a = authoring();
      await a.placePin("first", [12, 0, -5]);
      a.endVisit();
      const before = pinAndStation(a, "first").station.geo;
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [10, 400, 0]));
      await a.placePin("later", [40, 0, 40]);
      a.endVisit();
      expect(pinAndStation(a, "first").station.geo).toEqual(before);
    });

    it("leaves an item of the visit's station that this visit did not place where it stood", async () => {
      // Why: the settle moves the visit's station rigidly with its items
      // and then puts back only this visit's items at their settled
      // spots. An item that joined the station from earlier work (changed
      // to it here, a restored draft) is no item of this visit:
      // the visit's correction says nothing about where it stands, so it
      // must not be shifted with the station.
      const a = authoring();
      await a.placePin("old", [12, 0, -5]);
      a.endVisit();
      a.beginVisit();
      await a.placePin("first", [40, 0, 40]);
      const started = pinAndStation(a, "first").station.id;
      const old = pinAndStation(a, "old").pin;
      const near = pinAndStation(a, "first").pin.geo;
      a.ctx.tourDocument.move(
        { ...old, geo: { ...old.geo, lat: near.lat + 0.00003, lon: near.lon } },
        "a note",
        undefined,
        started,
      );
      const joined = pinAndStation(a, "old");
      expect(joined.station.id, "it joined the visit's station").toBe(started);
      a.setAlignment(yawAlignment(0, [10, 401, 0]));

      a.endVisit();

      const after = pinAndStation(a, "old");
      expect(after.station.id).toBe(started);
      expect(
        worldOf(after.pin.geo).distanceTo(worldOf(joined.pin.geo)),
        "not shifted by the station's settle",
      ).toBeLessThan(1e-3);
      expect(
        worldOf(pinAndStation(a, "first").pin.geo).distanceTo(worldOf(near)),
        "the visit's own item did settle",
      ).toBeGreaterThan(1);
    });
  },
);

describe(
  "each visit settles once, and what arrives late joins its visit's settle (M2c review #1, #6)",
  { timeout: SLOW_MS },
  () => {
    const CAMERA: Pose = { position: [0.5, 1.4, -0.2], rotation: yawQ(90) };

    /** Where the settle puts a photo taken at `CAMERA` through `alignment`. */
    function settledPhotoAt(alignment: number[]): Vector3 {
      return new Vector3(
        ...throughAlignment(odomNueFromWebXr(CAMERA), alignment)!.position,
      );
    }

    it("a Finish tapped on the page, outside AR, does not stop the NEXT visit from settling", async () => {
      // Review #1: `arSessionGeneration` is bumped at a session's END, so
      // between visits it already holds the NEXT visit's number. A Finish on
      // the page marked that number "settled by Finish", and the next
      // visit's own session end then skipped its settle - its notes went
      // into the zip with tap-time geo.
      const a = authoring();
      await openFinishableTour(a);
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      a.endVisit();
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();

      a.beginVisit();
      a.seeTheCode();
      await flush();
      await a.placePin("Later", [3, 0, 1]);
      a.endVisit();

      expect(a.settledLogs().map((l) => l.payload.arVisitIndex)).toEqual([
        0, 1,
      ]);
    });

    it("settles a photo whose encode finished after its visit ended, through that visit's alignment", async () => {
      // Review #6: the photo's visit is taken at the tap, but the photo was
      // pushed after that visit's settle had run - minted through whatever
      // the store held by then (the teardown resets the alignment), and
      // never settled.
      const a = authoring();
      await a.mint();
      const end = yawAlignment(4, [1.5, 400.2, -1]);
      a.setAlignment(end);
      a.encodes.hold = true;
      a.tapPhoto(CAMERA);
      a.endVisit();
      // The teardown's reset, then the next visit's GPS.
      a.setAlignment(yawAlignment(-20, [9, 398, 7]));
      for (const land of a.encodes.waiting.splice(0)) land();
      await flush();

      const photo = a.ctx.tourDocument.entries().at(-1)!.object;
      expect(photo.kind).toBe("picture");
      expect(worldOf(photo.geo).distanceTo(settledPhotoAt(end))).toBeLessThan(
        1e-3,
      );
      const late = a.settledLogs().at(-1)!.payload;
      expect(late.trigger).toBe("late-arrival");
      expect(late.arVisitIndex).toBe(0);
      expect(late.usedAlignment).toEqual(end);
      expect(late.objects.map((o) => o.id)).toEqual([photo.id]);
    });

    // Why this test matters: a late photo is settled by its mint. Taken as
    // unsettled, it would be settled again as it lands, a rounding error
    // away: a second step in the history that changes nothing a creator
    // sees, so the first undo seems to do nothing and the photo stays.
    // Swept over the way the camera faced: at some, both come out equal to
    // the last digit, and a second settle would leave no step.
    it("takes a late photo back with one undo, whichever way it was taken", async () => {
      for (const deg of [0, 40, 80, 120, 160, 200, 240, 300]) {
        const a = authoring();
        await a.mint();
        a.encodes.hold = true;
        a.tapPhoto({ ...CAMERA, rotation: yawQ(deg) });
        a.setAlignment(yawAlignment(47, [15, 401.3, -8]));
        a.setZero(ZERO);
        a.endVisit();
        for (const land of a.encodes.waiting.splice(0)) land();
        await flush();
        const { tourDocument } = a.ctx;
        expect(tourDocument.entries()).toHaveLength(1);
        expect(a.settledLogs().at(-1)!.payload.trigger).toBe("late-arrival");
        expect(tourDocument.undo().kind).toBe("undone");
        expect(tourDocument.entries(), `${String(deg)} degrees`).toEqual([]);
      }
    });

    it("settles a late photo of a visit that settled nothing else, through the code correction", async () => {
      // A visit that placed nothing and measured nothing has nothing to
      // settle at its end - but the alignment it WOULD settle through still
      // has to be kept for a photo still encoding.
      const a = authoring();
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      await a.mint();
      a.endVisit();
      const first = yawAlignment(0, [0, 400, 0]);
      a.beginVisit();
      a.setAlignment(yawAlignment(30, [20, 401, -8]));
      a.seeTheCode();
      await flush();
      a.encodes.hold = true;
      a.tapPhoto(CAMERA);
      a.endVisit();
      a.setAlignment(yawAlignment(-20, [9, 398, 7]));
      for (const land of a.encodes.waiting.splice(0)) land();
      await flush();

      const photo = a.ctx.tourDocument.entries().at(-1)!.object;
      // The code sits at the same odometry spot in both visits here, so
      // the corrected alignment is the first visit's.
      expect(worldOf(photo.geo).distanceTo(settledPhotoAt(first))).toBeLessThan(
        1e-2,
      );
      expect(a.settledLogs().at(-1)!.payload.basis).toBe("code-corrected");
    });

    // Why this test matters (code book plan M5a, M4 milestone review #4):
    // a photo whose encode lands after the visit closed is minted through
    // the visit's END choice. That was the code in hand's - here B,
    // measured new - though the creator had walked back to stored A and
    // taken the photo there. It is the code seen last.
    it("settles a late photo through the code seen last, not the code in hand", async () => {
      const first = authoring();
      first.setAlignment(yawAlignment(0, [0, 400, 0]));
      await first.mint();
      first.endVisit();
      const stored = first.codes.inHand()!;

      const a = authoring();
      await openFinishableTour(a, { levels: [stored] });
      // As the tour's open sets them (`archive-open.ts`): the parsed levels
      // and their texts.
      setLevels(
        a.ctx,
        new Map([
          [stored.id, parseQrLevel(JSON.parse(stored.json) as unknown)],
        ]),
      );
      setLevelTexts(a.ctx, new Map([[stored.id, stored.json]]));
      a.setAlignment(yawAlignment(30, [20, 401, -8]));
      // B, new: measured first, it takes the hand.
      await a.mint(
        new Matrix4().makeTranslation(20, 0, 0),
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      expect(a.codes.inHand()?.id).not.toBe(stored.id);
      // Back at A: seen last, then a photo still encoding as the visit ends.
      // A fresh page derives A's level id first (an async hash), so the
      // first look only identifies it; the second is the sighting.
      a.seeTheCode(undefined, TEXT, 20_000);
      await qrCodeId(TEXT);
      await new Promise((resolve) => setTimeout(resolve, 0));
      a.seeTheCode(undefined, TEXT, 30_000);
      await flush();
      a.encodes.hold = true;
      a.tapPhoto(CAMERA);
      a.endVisit();
      a.setAlignment(yawAlignment(-20, [9, 398, 7]));
      for (const land of a.encodes.waiting.splice(0)) land();
      await flush();

      const late = a.settledLogs().at(-1)!.payload;
      expect(late.trigger).toBe("late-arrival");
      expect(late.basis).toBe("code-corrected");
      // The record names the code it went through, and that code's
      // sighting (M5a milestone review #2: nothing else pinned it).
      expect(late.referenceLevel?.id).toBe(stored.id);
      expect(late.sighting?.levelId).toBe(stored.id);
      const photo = a.ctx.tourDocument.entries().at(-1)!.object;
      // A sits at the same odometry spot in both visits, so A's correction
      // is the first visit's alignment.
      expect(
        worldOf(photo.geo).distanceTo(
          settledPhotoAt(yawAlignment(0, [0, 400, 0])),
        ),
      ).toBeLessThan(1e-2);
    });

    it("after a Finish that failed, settles the running visit again at its end, with what was placed since", async () => {
      // The Finish settles at the tap; one that wrote no zip must not keep
      // the visit marked settled, or a pin placed after the failure would
      // keep its tap-time geo in the next Finish's zip.
      const a = authoring();
      await openFinishableTour(a);
      (
        a.ctx.session as unknown as { readWholeArchive: () => Promise<Blob> }
      ).readWholeArchive = () => Promise.reject(new Error("offline"));
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
      await a.placePin("Later", [3, 0, 1]);
      const end = yawAlignment(4, [1.5, 400.2, -1]);
      a.setAlignment(end);
      a.endVisit();

      const logs = a.settledLogs();
      expect(logs.map((l) => l.payload.trigger)).toEqual([
        "finish",
        "visit-end",
      ]);
      expect(logs[1]!.payload.usedAlignment).toEqual(end);
      expect(logs[1]!.payload.objects).toHaveLength(2);
    });

    // Why: the zip holds the visit's code and items as the Finish settled
    // them. An error after it leaves the visit running, and its end settles
    // what came since. Measured anew through a later alignment, the code
    // stood out of step with the items in the zip by the drift between the
    // two. Everything the visit still settles goes through the Finish's own.
    it.each([
      [2, 0.5],
      [4, 1.5],
      [15, 6],
      [30, 12],
    ])(
      "keeps a code measured in the visit beside the items of a zip written before an error (then turned %s degrees, moved %s m)",
      async (turnDeg, shiftM) => {
        const a = authoring();
        await openFinishableTour(a);
        await a.mint();
        await a.placePin("Gate", [2, 0, -1]);
        a.device.refusesEnd = true;
        a.dom.finishButton.click();
        await finished(a.ctx);
        a.device.refusesEnd = false;
        expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
        const pin = (caption: string) =>
          a.ctx.tourDocument
            .objects()
            .map(({ object }) => object)
            .find((o) => o.kind === "shortText" && o.caption === caption)!;
        expect(a.ctx.tourDocument.entries(), "in the zip").toHaveLength(0);
        const gate = pin("Gate");
        const code = codeWorldOf(a.codes.inHand()!.json);

        a.setAlignment(yawAlignment(turnDeg, [shiftM, 400.2, -shiftM]));
        await a.placePin("Later", [3, 0, 1]);
        const first = a.codes.inHand()!.id;
        const eastM = 6;
        await a.mint(
          new Matrix4().makeTranslation(eastM, 0, 0),
          "https://gps.csutil.com/tour/?qr=second",
          10_000,
        );
        a.endVisit();
        await flush();

        const codes = a.codes.references();
        const at = (which: (id: string) => boolean) =>
          worldOf(codes.find((c) => which(c.levelId))!.geo!);
        const stays = at((id) => id === first);
        expect(stays.distanceTo(code), "the code stays").toBeLessThan(1e-3);
        expect(
          at((id) => id !== first)
            .sub(stays)
            .distanceTo(new Vector3(0, 0, eastM)),
          "a code measured since stands beside it as in the room",
        ).toBeLessThan(1e-2);
        expect(pin("Gate").geo, "in the zip as it was").toEqual(gate.geo);
        // Placed after the error: as far from the other pin as in the room.
        const apart = worldOf(pin("Later").geo).sub(worldOf(gate.geo));
        expect(
          apart.distanceTo(new Vector3(1, 0, 2)),
          "the later pin keeps its place beside the earlier one",
        ).toBeLessThan(1e-2);
      },
    );

    it("in AR the Done is the one way out: the panel's Finish steps aside, and Done finishes only when a finish can start (polish round M3, Q-Done)", async () => {
      // Why: Exit AR and Finish did the same thing in two buttons (B6). In
      // a session the AR button's Done runs the finish (`finishNow`); the
      // panel's Finish is hidden then, and comes back as the retry after
      // a failed finish or on the page.
      const a = authoring();
      const tour = await openFinishableTour(a, { holdArchive: true });
      a.setup.renderAuthorReadout();
      expect(a.dom.finishButton.hidden).toBe(true);
      // Nothing measured, nothing placed: no finish can start yet.
      expect(a.setup.finishNow()).toBe(false);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(false);
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      expect(a.setup.finishNow()).toBe(true);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(true);
      tour.releaseArchive();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
    });

    it("a Done while a code is being measured keeps the session, says so first, and saves once it is measured (PR #598 review, F17, r837 review)", async () => {
      // Why: a finish waits for an in-flight measurement, so Done's
      // finishNow was false and the session ended with changes unsaved and
      // nothing said in AR. Then the explanation was appended last and
      // wiped by the re-render after Done (#599 review), and at the end of
      // a status clamped to two lines in AR (r837 review #1). Now it LEADS
      // the line, survives re-renders, and the save the creator asked for
      // starts by itself when the measurement lands - a window of
      // milliseconds is no time to read "tap again" (r837 review #2).
      const a = authoring();
      await openFinishableTour(a);
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      // A second code: its first id call (seeing it) passes, the
      // measurement's is held - the measurement is in flight.
      const SECOND_TEXT = "https://gps.csutil.com/tour/?qr=second";
      let release: () => void = () => undefined;
      idHold.pass = 1;
      idHold.gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      try {
        const measured = () =>
          a.dispatched.filter((x) => x.type === "tourAuthoring/codeMeasured")
            .length;
        const before = measured();
        a.seeTheCode(new Matrix4().makeTranslation(1, 0, 0), SECOND_TEXT);
        await vi.waitFor(() => {
          expect(idHold.held).toBeGreaterThan(0);
        });
        expect(a.setup.finishNow()).toBe(true);
        expect(finishRunning(a.ctx.tourDocument.state())).toBe(false);
        const waits = /^A code is being measured - the tour saves as soon/;
        expect(a.dom.status.textContent).toMatch(waits);
        // `ar-entry.ts` re-renders right after Done (`renderArState`), and
        // every store dispatch re-renders too.
        a.setup.renderAuthorReadout();
        expect(a.dom.status.textContent).toMatch(waits);
        idHold.gate = null;
        release();
        await vi.waitFor(() => {
          expect(measured()).toBeGreaterThan(before);
        });
        // No second Done: the measurement's landing starts the save. Read
        // from its result - an unheld archive finishes within a tick, so
        // `finishing` may already be false again.
        await vi.waitFor(() => {
          expect(a.ctx.saves?.newest() ?? null).not.toBeNull();
        });
        await finished(a.ctx);
        expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
        expect(a.dom.status.textContent).not.toMatch(waits);
      } finally {
        idHold.gate = null;
        idHold.held = 0;
        idHold.pass = 0;
        release();
      }
    });

    it("keeps a photo that lands while a live Finish rebuilds the zip - settled, and left for the next Finish", async () => {
      // Review #6: the Finish emptied the whole placed list when its rebuild
      // landed, which wiped a photo pushed DURING the rebuild - it was in
      // neither the zip nor the list.
      const a = authoring();
      const tour = await openFinishableTour(a, { holdArchive: true });
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      const end = yawAlignment(4, [1.5, 400.2, -1]);
      a.setAlignment(end);
      a.encodes.hold = true;
      a.tapPhoto(CAMERA);
      a.dom.finishButton.click(); // settles the running visit at the tap
      a.setAlignment(yawAlignment(-20, [9, 398, 7]));
      for (const land of a.encodes.waiting.splice(0)) land();
      await flush();
      tour.releaseArchive();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();

      const written = tourObjects(a.ctx.tourDocument.manifest()!).map((o) =>
        o.kind === "shortText" ? o.caption : o.id,
      );
      expect(written).toEqual(["Gate"]);
      expect(a.ctx.tourDocument.entries().map((p) => p.object.kind)).toEqual([
        "picture",
      ]);
      const photo = a.ctx.tourDocument.entries()[0]!.object;
      expect(worldOf(photo.geo).distanceTo(settledPhotoAt(end))).toBeLessThan(
        1e-3,
      );
      // One settle for the visit, plus the late photo's - the session end
      // the Finish caused did not settle the visit again.
      expect(a.settledLogs().map((l) => l.payload.trigger)).toEqual([
        "finish",
        "late-arrival",
      ]);
    });
  },
);

describe(
  "earlier objects wait for the zero (M2c review #4)",
  { timeout: SLOW_MS },
  () => {
    it("shows a restored object once the zero arrives, when the visit began without one", async () => {
      // Why this test matters: an object is placed from its geo, which needs
      // the zero - and the zero arrives with the first GPS fix, AFTER the
      // visit began on the first visit of a page load (a restored draft).
      // The preview returned early and nothing rendered it later, so the
      // creator saw an empty scene and placed the same notes again.
      const a = authoring();
      const old = mintPin({
        id: "old",
        label: "Old",
        worldNuePosition: { x: 4, y: 401, z: -2 },
        zero: ZERO,
        nowIso: "2026-09-30T10:00:00.000Z",
      })!;
      a.ctx.tourDocument.place(old, {}, "an earlier visit's pin");
      a.setZero(null);
      a.beginVisit();
      await flush();
      expect(a.labels.map((o) => o.name)).not.toContain("Old");

      a.setZero(ZERO);
      await flush();
      const shown = a.labels.filter((o) => o.name === "Old");
      expect(shown).toHaveLength(1);
      a.scene.updateMatrixWorld(true);
      expect(
        shown[0]!.getWorldPosition(new Vector3()).distanceTo(worldOf(old.geo)),
      ).toBeLessThan(1e-3);

      // Later dispatches do not render it a second time.
      a.setZero(ZERO);
      await flush();
      expect(a.labels.filter((o) => o.name === "Old")).toHaveLength(1);
    });
  },
);

describe(
  "a new measurement of a stored code corrects the visit, it does not replace the code (D10b, M2c review #5)",
  { timeout: SLOW_MS },
  () => {
    // GPS 20 m and 30 degrees away from the visit that stored the code.
    const SECOND = yawAlignment(30, [20, 401, -8]);

    /** The `kept` of the last `tourAuthoring/codeMeasured`. */
    function lastKept(a: ReturnType<typeof authoring>): unknown {
      const logs = a.dispatched.filter(
        (x) => x.type === "tourAuthoring/codeMeasured",
      ) as { payload: { kept: unknown } }[];
      return logs.at(-1)?.payload.kept;
    }

    /** A code measured and settled in a first visit, in its own page. */
    async function storedByAnEarlierPage(): Promise<{
      id: string;
      json: string;
    }> {
      const first = authoring();
      await first.mint();
      first.endVisit();
      return first.codes.inHand()!;
    }

    it("keeps an earlier visit's measurement as the reference when the code is seen again", async () => {
      // Why this test matters: "newest wins" re-minted the code through
      // the second visit's GPS, moving it away from the notes the first
      // visit had settled against it. Since U3 a stored code in hand is
      // not even re-measured: its sighting corrects the visit.
      const a = authoring();
      await a.mint();
      a.endVisit();
      const stored = a.codes.inHand()!;
      const codeLocal = mintedOdom(a.dispatched);
      a.beginVisit();
      a.setAlignment(SECOND);
      a.seeTheCode();
      await flush();
      a.setup.renderAuthorReadout();

      expect(a.codes.inHand()).toEqual(stored);
      expect(
        a.dispatched.filter((x) => x.type === "tourAuthoring/codeMeasured"),
      ).toHaveLength(1);
      await a.placePin("Later", [3, 0, 1]);
      a.endVisit();
      const last = a.settledLogs().at(-1)!.payload;
      expect(last.basis).toBe("code-corrected");
      expect(last.level).toBeNull();
      const offset = worldOf(a.ctx.tourDocument.entries()[0]!.object.geo).sub(
        codeWorldOf(stored.json),
      );
      expect(
        offset.distanceTo(new Vector3(3, 0, 1).sub(codeLocal)),
      ).toBeLessThan(1e-2);
    });

    // Why this test matters (code book plan M4 milestone review #1): a code
    // measured on this page that another code then took the hand from was
    // not "stored" to the measuring - only the code in hand and the hosted
    // ones were. A later visit measured it from scratch through ITS GPS,
    // replaced its saved pose, and left the notes the first visit placed
    // beside it behind by the two visits' GPS difference (here 20 m).
    it("keeps a code measured earlier on this page as the reference in a later visit, though another code is in hand", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = authoring({ store });
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      await a.mint();
      const codeLocal = mintedOdom(a.dispatched);
      await a.mint(
        new Matrix4().makeTranslation(20, 0, 0),
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      a.endVisit();
      await flush();
      const savedA = () =>
        (
          JSON.parse(files.get(CODES_KEY) as string) as {
            levels: { id: string; json: string }[];
          }
        ).levels[0]!;
      const stored = savedA();
      const measured = () =>
        a.dispatched.filter((x) => x.type === "tourAuthoring/codeMeasured")
          .length;
      const before = measured();

      a.beginVisit();
      a.setAlignment(SECOND);
      a.seeTheCode(undefined, TEXT, 20_000);
      await flush();
      await a.placePin("Beside A", [3, 0, 1]);
      a.endVisit();
      await flush();

      expect(measured()).toBe(before);
      expect(savedA()).toEqual(stored);
      const pin = a.ctx.tourDocument
        .entries()
        .find(
          (p) =>
            p.object.kind === "shortText" && p.object.caption === "Beside A",
        )!.object;
      // Placed relative to the code as it was stored, not 20 m off.
      const offset = worldOf(pin.geo).sub(codeWorldOf(stored.json));
      expect(
        offset.distanceTo(new Vector3(3, 0, 1).sub(codeLocal)),
      ).toBeLessThan(1e-2);
    });

    it("keeps the hosted zip's code as the reference in a new page, and Finish writes it back unchanged", async () => {
      // Symptom B across sessions: a hosted tour opened in a new page must
      // be measured before Finish, and that measurement used to REPLACE
      // the hosted code's geo through this visit's GPS - while the hosted
      // notes kept the old frame.
      const hosted = await storedByAnEarlierPage();
      const a = authoring();
      await openFinishableTour(a, { levels: [hosted] });
      setLevels(
        a.ctx,
        new Map([
          [hosted.id, parseQrLevel(JSON.parse(hosted.json) as unknown)],
        ]),
      );
      a.setAlignment(SECOND);
      await a.mint();

      expect(a.codes.inHand()).toEqual(hosted);
      expect(lastKept(a)).toBe("hosted-level");
      // The panel says the saved position stays - never that it is replaced.
      expect(a.dom.status.textContent).toMatch(/Saved position kept/);
      expect(a.dom.status.textContent).not.toMatch(/replaces/);
      await a.placePin("Later", [3, 0, 1]);
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
      const settle = a.settledLogs().at(-1)!.payload;
      expect(settle.basis).toBe("code-corrected");
      expect(settle.referenceLevel).toEqual(hosted);
      expect(settle.level).toBeNull();
      // What the zip carries for the code is the hosted file, byte for byte.
      expect(a.codes.inHand()!.json).toBe(hosted.json);
    });

    // Why this test matters: "Use this size" for the stored code in hand
    // empties the hand and starts measuring again at the new size - the
    // sightings before it were solved at a size now known to be wrong.
    // M5a milestone review #1 dropped them, so the visit settled plainly;
    // the owner's field recording of 2026-10-08 (F2) showed what that
    // costs: four pins the creator had corrected through the code settled
    // through the plain GPS alignment, 104 degrees off, 3 to 6 m from
    // where they were put. Owner decision D-F2: those sightings still
    // place the visit's objects (the old size errs by centimetres); they
    // no longer decide anything about the code itself.
    it("places a pin from before a size adoption through the code, still", async () => {
      const hosted = await storedByAnEarlierPage();
      const a = authoring();
      await openFinishableTour(a, { levels: [hosted] });
      setLevels(
        a.ctx,
        new Map([
          [hosted.id, parseQrLevel(JSON.parse(hosted.json) as unknown)],
        ]),
      );
      setLevelTexts(a.ctx, new Map([[hosted.id, hosted.json]]));
      a.setAlignment(SECOND);
      await a.mint();
      expect(lastKept(a)).toBe("hosted-level");
      const codeLocal = mintedOdom(a.dispatched);
      // A pin placed while the code (at the old size) corrects the visit.
      await a.placePin("Before", [3, 0, 1]);
      // The print-size check offers a size for this code; it is adopted.
      a.ctx.printSizeCheck = {
        ...a.ctx.printSizeCheck!,
        offer: () => ({ text: TEXT, sizeM: 0.3 }),
        answer: () => undefined,
      };
      a.dom.sizeOfferUse.click();
      expect(a.codes.inHand()).toBeNull();
      a.endVisit();
      const settled = a.settledLogs().at(-1)!.payload;
      expect(settled.objects).toHaveLength(1);
      expect(settled.objects[0]?.basis).toBe("code-corrected");
      expect(settled.basis).toBe("code-corrected");
      // Placed relative to the code as it is stored, not 20 m off.
      const pin = a.ctx.tourDocument
        .entries()
        .find((p) => p.object.kind === "shortText")!.object;
      const offset = worldOf(pin.geo).sub(codeWorldOf(hosted.json));
      expect(
        offset.distanceTo(new Vector3(3, 0, 1).sub(codeLocal)),
      ).toBeLessThan(1e-2);
      // And the code itself is not decided from them: nothing re-mints it.
      expect(settled.level).toBeNull();
    });

    it("makes the new measurement the reference when the hosted level has no readable pose", async () => {
      const hosted = await storedByAnEarlierPage();
      const a = authoring();
      await openFinishableTour(a, {
        levels: [{ id: hosted.id, json: '{"old":true}' }],
      });
      a.setAlignment(SECOND);
      await a.mint();
      expect(lastKept(a)).toBe("measurement");
      expect(a.codes.inHand()!.json).not.toBe('{"old":true}');
      a.endVisit();
      expect(a.settledLogs().at(-1)!.payload.basis).toBe("measured-here");
    });

    it("measures a code once per visit: seeing it again does not re-measure it (UI round 1, U3)", async () => {
      // Why: measuring is automatic now; re-measuring on every sighting
      // would churn the code's pick and its level all visit long. The
      // settle refines nothing from later sightings of a code measured here
      // - it re-mints from the measurement through its own pick (D33).
      const a = authoring();
      await a.mint();
      const firstJson = a.codes.inHand()!.json;
      a.setAlignment(yawAlignment(3, [1, 400, 1]));
      a.seeTheCode();
      await flush();
      expect(
        a.dispatched.filter((x) => x.type === "tourAuthoring/codeMeasured"),
      ).toHaveLength(1);
      expect(a.codes.inHand()!.json).toBe(firstJson);
    });

    it("writes the code's printed text on its level, and the visit's re-mint keeps it (F2)", async () => {
      // Why: the level is filed under a hash of the text, so a re-print
      // could only guess the spelling it was printed from; the text on the
      // level is what it reads instead. The settle re-mints the level at
      // the visit's end - the text must survive that.
      const a = authoring();
      await a.mint();
      const measured = a.codes.inHand()!.json;
      expect(readPrintedText(measured)).toBe(TEXT);
      a.setAlignment(yawAlignment(3, [1, 400, 1]));
      a.endVisit();
      // The settle re-minted it (r834 review #3: else the carry is untested).
      expect(a.codes.inHand()!.json).not.toBe(measured);
      expect(readPrintedText(a.codes.inHand()!.json)).toBe(TEXT);
    });
  },
);

describe(
  "the status line in AR is clamped to two lines, the whole of it a tap away (360x640)",
  { timeout: SLOW_MS },
  () => {
    // Why: the live readout joins up to five sentences (the code's status,
    // the measuring readout, the setup hint, the tour, the zip size). In AR
    // it sat above the controls and, on a 360x640 phone with the code's
    // re-measure offered and an object selected, pushed the last of them
    // below the first screen (ar-layout.spec.js). Clamped, it costs two
    // lines; a tap on it shows all of it, and nothing is dropped from the
    // text (screen readers and every assertion on it read the whole). The
    // page, where nothing is over a camera, is unclamped.
    it("clamps in AR, opens and closes on a tap, and is whole on the page", async () => {
      const a = authoring();
      await a.mint();
      a.setup.renderAuthorReadout();
      expect(a.dom.status.dataset["clamped"]).toBe("true");
      expect(a.dom.status.textContent).toMatch(/Measured|Saved|saved/);
      a.dom.status.click();
      expect(a.dom.status.dataset["clamped"]).toBe("false");
      a.dom.status.click();
      expect(a.dom.status.dataset["clamped"]).toBe("true");
      a.dom.status.click();
      // A new visit starts clamped again; the page is never clamped.
      a.endVisit();
      a.setup.renderAuthorReadout();
      expect(a.dom.status.dataset["clamped"]).toBe("false");
      a.beginVisit();
      a.setup.renderAuthorReadout();
      expect(a.dom.status.dataset["clamped"]).toBe("true");
    });
  },
);

describe("the creator's scan card", { timeout: SLOW_MS }, () => {
  // Why: the card is the only thing that asks the creator to look at the
  // code first, and the setup is its one writer in a creator's session.
  // Composed here with the real codes and visits: it must close through a
  // real sighting of the code in hand, open again with the next visit, and
  // never block placing.

  /** A tour with a measured code, as far as the card reads one. */
  function measuredTour(a: ReturnType<typeof authoring>): void {
    setLevels(
      a.ctx,
      new Map([
        [
          "measured0001",
          {
            version: 1,
            qr: {
              physicalSizeM: 0.16,
              geo: { lat: 47.5, lon: 8.7, alt: 400, headingDeg: 0 },
            },
          } as never,
        ],
      ]),
    );
  }

  it("asks first for the code, until this visit has seen it - and never blocks placing", async () => {
    const a = authoring();
    measuredTour(a);
    await a.mint();
    await a.placePin("Gate", [2, 0, -1]);
    a.endVisit();
    a.beginVisit();
    a.setup.renderAuthorReadout();
    expect(a.scanCard.root.hidden).toBe(false);
    expect(a.scanCard.title.textContent).toBe(
      "First, point the camera at this tour's printed code",
    );
    // The readout no longer carries the sentence.
    expect(a.dom.status.textContent).not.toMatch(/First, point the camera/);
    // Placing is not blocked while the card shows.
    expect(a.dom.addButton.disabled).toBe(false);

    a.seeTheCode();
    await flush();
    expect(a.scanCard.root.hidden).toBe(true);
  });

  it("stays while only a DIFFERENT code is seen", async () => {
    const a = authoring();
    measuredTour(a);
    a.codes.setInHand({ id: "ffffffffffff", json: "{}" }, null);
    a.beginVisit();
    a.seeTheCode();
    await flush();
    expect(a.scanCard.root.hidden).toBe(false);
  });

  it("closes at once on its x, for this visit only", () => {
    const a = authoring();
    measuredTour(a);
    a.beginVisit();
    a.setup.renderAuthorReadout();
    expect(a.scanCard.root.hidden).toBe(false);
    // A tap on the x is not also an XR select.
    expect(a.scanCard.close.listens("beforexrselect")).toBe(true);
    a.scanCard.close.click();
    expect(a.scanCard.root.hidden).toBe(true);
    a.setup.renderAuthorReadout();
    expect(a.scanCard.root.hidden).toBe(true);
    a.endVisit();
    a.beginVisit();
    a.setup.renderAuthorReadout();
    expect(a.scanCard.root.hidden).toBe(false);
  });

  it("never shows for a tour without a measured code", () => {
    const a = authoring();
    setLevels(
      a.ctx,
      new Map([["bare00000001", { version: 1, qr: {} } as never]]),
    );
    a.beginVisit();
    a.setup.renderAuthorReadout();
    expect(a.scanCard.root.hidden).toBe(true);
  });

  it("is never touched on a visitor page, where the visitor's entry owns it", () => {
    // Why: `#scan-card` is one element with one writer per mode; a
    // creator-side listener or render on a visitor page would hide the
    // visitor's card, or close it on a tap meant for the visitor's own.
    const a = authoring({ mode: "visitor" });
    measuredTour(a);
    a.scanCard.root.hidden = false;
    expect(a.scanCard.close.listens("click")).toBe(false);
    expect(a.scanCard.close.listens("beforexrselect")).toBe(false);
    a.beginVisit();
    a.setup.renderAuthorReadout();
    a.scanCard.close.click();
    a.setup.renderAuthorReadout();
    expect(a.scanCard.root.hidden).toBe(false);
    expect(a.scanCard.title.textContent).toBe("");
  });
});

describe(
  "editing placed objects, through the composed setup (authoring plan 2026-09-28-0953 §3.4, M4)",
  { timeout: SLOW_MS },
  () => {
    // Why these tests matter (owner item 6: "create works; move, edit and
    // delete do not"): each action has to reach every place the object
    // lives - the in-memory list the Finish writes, the preview in AR, the
    // draft that survives a crash and the troubleshooting recording - and a
    // move has to go through the same code correction as the settle, or a
    // pin moved in a later visit lands where that visit's GPS says instead
    // of where the code says (symptom B through the editing door).

    /** A pin the hosted zip carries, at GPS-world NUE (north, 400, east). */
    function hostedPin(id: string, label: string, north = 4, east = 2) {
      return mintPin({
        id,
        label,
        worldNuePosition: { x: north, y: 400, z: east },
        zero: ZERO,
        nowIso: "2026-09-29T10:00:00.000Z",
      })!;
    }

    /** A stand-here video with a viewpoint somebody measured. */
    function hostedVideo(id: string): TourObject {
      const { geo, createdAtIso } = hostedPhoto(id);
      return {
        id,
        kind: "video",
        view: "standHere",
        video: `${id}-file`,
        widthM: 1.6,
        viewpoint: VIEWPOINT,
        createdAtIso,
        geo,
      } as unknown as TourObject;
    }

    /** A photo the hosted zip carries, by the zero. */
    function hostedPhoto(id: string): TourObject {
      return {
        id,
        kind: "picture",
        view: "plane",
        image: id,
        widthM: 1,
        imageAsset: {
          id: id,
          path: `content/${id}.jpg`,
          kind: "image",
          width: 4,
          height: 3,
        },
        createdAtIso: "2026-09-29T10:00:00.000Z",
        geo: { lat: ZERO.lat, lon: ZERO.lon, alt: 400, rotation: [0, 0, 0, 1] },
      };
    }

    /** A creator in AR with a hosted tour open whose zip carries `objects`. */
    async function withHostedTour(
      objects: TourObject[],
      store?: DraftFileStore,
    ) {
      const a = authoring(store === undefined ? {} : { store });
      await openFinishableTour(a);
      a.ctx.tourDocument.open(tourOf(objects));
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      a.beginVisit();
      await flush();
      return a;
    }

    function logged(a: ReturnType<typeof authoring>, type: string) {
      return a.dispatched.filter((x) => x.type === type) as {
        payload: Record<string, unknown>;
      }[];
    }

    it("shows the hosted zip's objects in author mode, keyed by id, and lists them", async () => {
      const a = await withHostedTour([hostedPin("h1", "Hosted gate")]);
      expect(a.ctx.placedPreviews.has("h1")).toBe(true);
      expect(a.labels.some((o) => o.name === "Hosted gate")).toBe(true);
      // Listed on the page (in AR only a tapped object is shown).
      a.endVisit();
      a.setup.renderAuthorReadout();
      const model = a.dom.objectList.lastModel!;
      expect(model.rows.map((r) => [r.id, r.detail])).toEqual([
        ["h1", "Pin · in the zip"],
      ]);
    });

    it("edits a hosted pin's text in place: one record by id, a new label, a log with before and after", async () => {
      const a = await withHostedTour(
        [hostedPin("h1", "Hosted gate")],
        memoryDraftStore(),
      );
      a.dom.objectList.listHandlers!.editText("h1", "  The old mill ");
      await flush();
      // The hosted pin as its station reads it back, its text changed.
      expect(a.ctx.tourDocument.entries().map((p) => p.object)).toEqual([
        {
          ...asHosted(hostedPin("h1", "Hosted gate")),
          caption: "The old mill",
        },
      ]);
      expect(a.labels.some((o) => o.name === "The old mill")).toBe(true);
      expect(a.ctx.placedPreviews.size).toBe(1);
      const log = logged(a, "tourAuthoring/objectEdited").at(-1)!.payload;
      expect((log["before"] as { caption: string }).caption).toBe(
        "Hosted gate",
      );
      expect((log["after"] as { caption: string }).caption).toBe(
        "The old mill",
      );
      expect(log["surface"]).toBe("ar");
      expect(a.dom.objectList.lastModel?.note).toMatch(/Saved "The old mill"/);
      // An empty text changes nothing.
      a.dom.objectList.listHandlers!.editText("h1", "   ");
      expect(a.ctx.tourDocument.entries()[0]?.object).toMatchObject({
        caption: "The old mill",
      });
    });

    it("shows the edit as in progress until the draft write lands, then says whether it did", async () => {
      // The async-UI rule: an in-progress state, then the durable end
      // state - and a refused write said, never swallowed.
      const store = memoryDraftStore();
      const { files } = store;
      const held: (() => void)[] = [];
      let refuse = false;
      const slow: DraftFileStore = {
        ...store,
        put: (key, data) =>
          new Promise<boolean>((resolve) => {
            held.push(() => {
              files.set(key, data as Blob | string);
              resolve(!refuse);
            });
          }),
      };
      const a = await withHostedTour([hostedPin("h1", "Gate")], slow);
      const release = async () => {
        for (const r of held.splice(0)) r();
        await flush();
      };
      await release();
      // Selected in AR, so its row is the one shown.
      a.pick.fn = () => "h1";
      a.setup.selectInView(null);
      a.dom.objectList.listHandlers!.editText("h1", "First");
      await flush();
      const busy = a.dom.objectList.lastModel!.rows[0]!;
      expect([busy.busy, busy.enabled]).toEqual(["Saving…", false]);
      await release();
      const done = a.dom.objectList.lastModel!;
      expect(done.rows[0]?.busy).toBeNull();
      expect(done.note).toMatch(/Saved "First"/);

      refuse = true;
      a.dom.objectList.listHandlers!.editText("h1", "Second");
      await flush();
      await release();
      expect(a.dom.objectList.lastModel?.note).toMatch(
        /could not save a backup copy/,
      );
    });

    it("deletes a hosted pin as a tombstone: gone from the scene and the list, recorded in the draft and the log", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = await withHostedTour([hostedPin("h1", "Gate")], store);
      a.dom.objectList.listHandlers!.remove("h1");
      await flush();
      expect(a.ctx.tourDocument.deleted()).toEqual(["h1"]);
      expect(a.ctx.placedPreviews.has("h1")).toBe(false);
      expect(files.has(deletedKey("h1"))).toBe(true);
      expect(a.dom.objectList.lastModel?.rows).toEqual([]);
      expect(a.dom.objectList.lastModel?.note).toMatch(
        /Deleted "Gate" - it leaves the zip when you save the tour/,
      );
      const log = logged(a, "tourAuthoring/objectDeleted").at(-1)!.payload;
      expect(log["hosted"]).toBe(true);
    });

    it("deletes a pin placed on this device outright - no tombstone, its draft file gone", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = await withHostedTour([], store);
      await a.mint();
      await a.placePin("Temp", [1, 0, 1]);
      const id = a.ctx.tourDocument.entries().at(-1)!.object.id;
      expect(files.has(objectKey(id))).toBe(true);
      a.dom.objectList.listHandlers!.remove(id);
      await flush();
      expect(a.ctx.tourDocument.entries()).toEqual([]);
      expect(a.ctx.tourDocument.deleted()).toEqual([]);
      expect(files.has(objectKey(id))).toBe(false);
    });

    it("moves an earlier visit's pin to the reticle through the code correction, as the settle would", async () => {
      // D10b for editing: the second visit's GPS is 20 m and 30 degrees
      // off; the moved pin must land where the CODE says.
      //
      // And the second session's odometry origin is somewhere else (M4
      // review #8): each WebXR session has its own, so with the code at
      // the same odometry pose in both visits a move through the MEASURING
      // visit's code pose instead of this visit's sighting would pass.
      // Turned 70 degrees and moved 8 m, as the cross-visit settle test.
      const a = authoring();
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      a.endVisit();
      const codeLocal = mintedOdom(a.dispatched);
      const gate = a.ctx.tourDocument.entries()[0]!.object;
      const origin = new Matrix4().compose(
        new Vector3(4, -0.3, -7),
        new Quaternion(...yawQ(70)),
        new Vector3(1, 1, 1),
      );
      const originNue = new Matrix4()
        .copy(WEBXR_TO_NUE)
        .multiply(origin)
        .multiply(new Matrix4().copy(WEBXR_TO_NUE).invert());
      a.beginVisit();
      a.setAlignment(
        new Matrix4()
          .fromArray(yawAlignment(30, [20, 401, -8]))
          .multiply(originNue.clone().invert())
          .toArray(),
      );
      a.seeTheCode(origin);
      await flush();
      // The physical spot at odometry-NUE [4, 0, 2] of the FIRST session,
      // as this session's odometry reads it.
      const spotRaw: Pose = { position: [2, 0, -4], rotation: [0, 0, 0, 1] };
      expect(odomNueFromWebXr(spotRaw).position).toEqual([4, 0, 2]);
      const spot2 = odomNueFromWebXr(inOrigin(spotRaw, origin)).position;
      a.setReticle([...spot2]);
      a.dom.objectList.listHandlers!.move(gate.id);
      await flush();

      const moved = a.ctx.tourDocument.entries()[0]!.object;
      expect(moved.id).toBe(gate.id);
      const offset = worldOf(moved.geo).sub(
        codeWorldOf(a.codes.inHand()!.json),
      );
      expect(
        offset.distanceTo(new Vector3(4, 0, 2).sub(codeLocal)),
      ).toBeLessThan(1e-2);
      const log = logged(a, "tourAuthoring/objectMoved").at(-1)!.payload;
      expect(log["basis"]).toBe("code-corrected");
      const reticle = log["reticleOdomNue"] as number[];
      spot2.forEach((v, i) => {
        expect(reticle[i]).toBeCloseTo(v, 9);
      });
      expect(log["sighting"]).not.toBeNull();
      // Rigid in AR now, like a new placement - and the visit's own settle
      // keeps it where the move put it.
      expect(
        a.inWorldGroup("Gate").distanceTo(new Vector3(...spot2)),
      ).toBeLessThan(1e-6);
      a.endVisit();
      expect(
        worldOf(a.ctx.tourDocument.entries()[0]!.object.geo).distanceTo(
          worldOf(moved.geo),
        ),
      ).toBeLessThan(1e-2);
    });

    // Why: a pin's view turns (its placement row), so the settle carries
    // the moved pin's odometry rotation through the alignment. A move that
    // wrote the identity in odometry left the pin facing the session's
    // yaw, an arbitrary direction; it must keep the facing it had, here
    // the 70 degrees it was turned to, so a move that resets it to north
    // fails too. The first visit is turned 40 degrees, so the
    // code-corrected alignment of the second is turned as well.
    it("keeps a moved pin's facing against north under a turned alignment, and through the settle", async () => {
      const a = authoring();
      a.setAlignment(yawAlignment(40, [0, 400, 0]));
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      a.endVisit();
      const placed = a.ctx.tourDocument.entries()[0]!.object;
      a.ctx.tourDocument.edit(
        { ...placed, geo: turnedGeo(placed.geo, 70) },
        "a turn",
      );
      const gate = a.ctx.tourDocument.entries()[0]!.object;
      const before = headingOfGeo(gate.geo);
      expect(before).toBeCloseTo(70, 6);
      a.beginVisit();
      a.setAlignment(yawAlignment(30, [20, 401, -8]));
      a.seeTheCode();
      await flush();
      a.setReticle([4, 0, 2]);
      a.dom.objectList.listHandlers!.move(gate.id);
      await flush();
      const gap = (h: number): number =>
        Math.abs(((h - before + 540) % 360) - 180);
      const moved = a.ctx.tourDocument.entries()[0]!.object;
      expect(gap(headingOfGeo(moved.geo))).toBeLessThan(1e-6);
      a.endVisit();
      await flush();
      const settled = a.ctx.tourDocument.entries()[0]!.object;
      expect(gap(headingOfGeo(settled.geo))).toBeLessThan(1e-6);
    });

    // Why: a new pin is taken into odometry with a north facing; once the
    // code is seen it settles through the code-corrected alignment, so the
    // facing must be taken back through THAT alignment, as a move's is, or
    // the pin faces the correction's turn.
    it("settles a pin placed after a later visit sees the code facing north", async () => {
      const a = authoring();
      a.setAlignment(yawAlignment(40, [0, 400, 0]));
      await a.mint();
      a.endVisit();
      a.beginVisit();
      a.setAlignment(yawAlignment(30, [20, 401, -8]));
      a.seeTheCode();
      await flush();
      await a.placePin("Gate", [2, 0, -1]);
      const gap = (h: number): number => Math.abs(((h + 540) % 360) - 180);
      const placed = a.ctx.tourDocument.entries()[0]!.object;
      expect(gap(headingOfGeo(placed.geo))).toBeLessThan(1e-6);
      a.endVisit();
      await flush();
      const settled = a.ctx.tourDocument.entries()[0]!.object;
      expect(gap(headingOfGeo(settled.geo))).toBeLessThan(1e-6);
    });

    // Why these tests matter: the settle may pick another alignment than
    // the one in hand at the tap, turned from it by degrees to tens of
    // degrees: a stored code seen only afterwards, an object past the
    // code's reach, a first visit whose alignment still turns while the
    // walk is short. A sign with no orientation set shows its heading to
    // visitors, and a pin's is stored, so a facing taken through the
    // alignment at the tap came out wrong by the turn between the two. A
    // new pin's north and a moved item's own heading are facts about the
    // compass, not about the room, so no later alignment may turn them.
    // The alignments differ by 5, 15 and 40 degrees: the size of a turn
    // decides nothing, any turn must leave them exactly as they were.
    describe("a facing that is a compass heading survives the settle's choice of alignment", () => {
      const SIGN = "sign";
      /** What stands in the tour before the visit: a sign turned to 70. */
      function sign(): TourObject {
        const at = hostedPin(SIGN, "This way");
        return {
          ...at,
          view: "sign",
          geo: turnedGeo(at.geo, 70),
        };
      }
      /** The two ways an item takes a compass heading in AR. */
      const WAYS = [
        [
          "a placed pin",
          async (a: ReturnType<typeof authoring>, spot: Spot) => {
            await a.placePin("New", spot);
            return a.ctx.tourDocument
              .objects()
              .find((o) => o.object.id !== SIGN)!.object;
          },
        ],
        [
          "a moved sign turned to 70 degrees",
          async (a: ReturnType<typeof authoring>, spot: Spot) => {
            const before = objectIn(a, SIGN);
            a.setReticle(spot);
            a.dom.objectList.listHandlers!.move(SIGN);
            await flush();
            const after = objectIn(a, SIGN);
            expect(headingOfGeo(after.geo)).toBeCloseTo(70, 6);
            expect(facingOf(after)).toEqual(facingOf(before));
            return after;
          },
        ],
      ] as const;
      type Spot = [number, number, number];

      function objectIn(
        a: ReturnType<typeof authoring>,
        id: string,
      ): TourObject {
        return a.ctx.tourDocument.objects().find((o) => o.object.id === id)!
          .object;
      }

      function facingOf(object: TourObject) {
        const { rotation, headingDeg } = object.geo;
        return { rotation, headingDeg };
      }

      /** The visit's settle: what it did with `object`, with the facing
       *  before and after. */
      async function settledWith(
        a: ReturnType<typeof authoring>,
        object: TourObject,
      ) {
        a.endVisit();
        await flush();
        const log = a
          .settledLogs()
          .at(-1)!
          .payload.objects.find((o) => o.id === object.id)!;
        const after = objectIn(a, object.id);
        return { log, after };
      }

      /** A tour whose stored code was measured at a visit turned 40
       *  degrees, the sign standing in it, and the next visit begun with
       *  its alignment turned otherwise. */
      async function laterVisit() {
        const a = authoring();
        await openFinishableTour(a);
        a.ctx.tourDocument.open(tourOf([sign()]));
        a.setAlignment(yawAlignment(40, [0, 400, 0]));
        await a.mint();
        a.endVisit();
        a.beginVisit();
        a.setAlignment(yawAlignment(30, [20, 401, -8]));
        return a;
      }

      for (const [way, act] of WAYS) {
        it(`${way}: a stored code seen only after the tap`, async () => {
          const a = await laterVisit();
          const placed = await act(a, [2, 0, -1]);
          a.seeTheCode();
          await flush();
          const { log, after } = await settledWith(a, placed);
          expect(log.basis).toBe("code-corrected");
          expect(facingOf(after)).toEqual(facingOf(placed));
        });

        it(`${way}: past the code's reach`, async () => {
          const a = await laterVisit();
          // 80 m out: twice the reach of a code's sighting.
          const fixes: unknown[] = [];
          const odometry: number[][] = [];
          for (let i = 0; i <= 80; i += 1) {
            fixes.push({
              latitude: ZERO.lat + (i / 6_371_000) * (180 / Math.PI),
              longitude: ZERO.lon,
              latLongAccuracy: 6,
            });
            odometry.push([i, 0, 0]);
          }
          a.setWalk({
            fixes: fixes.slice(0, 5),
            odometry: odometry.slice(0, 5),
          });
          a.seeTheCode();
          await flush();
          a.setWalk({ fixes, odometry });
          a.setup.renderAuthorReadout();
          const placed = await act(a, [80, 0, 1]);
          const { log, after } = await settledWith(a, placed);
          expect(log.basis).not.toBe("code-corrected");
          expect(facingOf(after)).toEqual(facingOf(placed));
        });

        for (const turnDeg of [5, 15, 40]) {
          it(`${way}: a first visit with no code, its alignment turned by ${String(turnDeg)} degrees after the tap`, async () => {
            const a = await withHostedTour([sign()]);
            const placed = await act(a, [2, 0, -1]);
            const later = yawAlignment(turnDeg, [3, 400, -2]);
            a.setAlignment(later);
            const { log, after } = await settledWith(a, placed);
            expect(log.usedAlignment).toEqual(later);
            expect(facingOf(after)).toEqual(facingOf(placed));
          });
        }
      }

      it("a photo still turns rigidly with the alignment: its facing is the room's", async () => {
        const a = await withHostedTour([]);
        a.tapPhoto({ position: [1, 1.5, -2], rotation: yawQ(25) });
        await flush();
        const placed = a.ctx.tourDocument.entries()[0]!.object;
        a.setAlignment(yawAlignment(15, [3, 400, -2]));
        const { after } = await settledWith(a, placed);
        const turned =
          ((headingOfGeo(after.geo) - headingOfGeo(placed.geo) + 540) % 360) -
          180;
        expect(turned).toBeCloseTo(-15, 6);
      });
    });

    // Why: a pin corrected beside a stored code must settle through that
    // code, also when the visit walks on and sees the code again. Settled
    // through the visit's plain GPS alignment, which can be turned 100
    // degrees from the code's, it lands far from where it was put.
    it("keeps a pin moved through the code there after the visit walks on and sees the code again", async () => {
      const a = authoring();
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      a.endVisit();
      const gate = a.ctx.tourDocument.entries()[0]!.object;
      // The next visit: its GPS is 20 m and 30 degrees off.
      a.beginVisit();
      a.setAlignment(yawAlignment(30, [20, 401, -8]));
      // The walk: still at the code for the move, then 30 m out and back.
      const fixes: unknown[] = [];
      const odometry: number[][] = [];
      for (let i = 0; i <= 65; i += 1) {
        const n = i < 5 ? 0 : i <= 35 ? i - 5 : 65 - i;
        fixes.push({
          latitude: ZERO.lat + (n / 6_371_000) * (180 / Math.PI),
          longitude: ZERO.lon,
          latLongAccuracy: 6,
        });
        odometry.push([n, 0, 0]);
      }
      a.setWalk({ fixes: fixes.slice(0, 5), odometry: odometry.slice(0, 5) });
      a.seeTheCode();
      await flush();
      a.setReticle([4, 0, 2]);
      a.dom.objectList.listHandlers!.move(gate.id);
      await flush();
      const moved = a.ctx.tourDocument.entries()[0]!.object;
      expect(
        logged(a, "tourAuthoring/objectMoved").at(-1)!.payload["basis"],
      ).toBe("code-corrected");
      // Walk on, and see the code again at the end.
      a.setWalk({ fixes, odometry });
      a.setup.renderAuthorReadout();
      a.seeTheCode(undefined, TEXT, 120_000);
      await flush();
      a.endVisit();
      await flush();
      const settled = a.settledLogs().at(-1)!.payload as {
        objects?: { id: string; basis: string }[];
      };
      expect(settled.objects?.find((o) => o.id === gate.id)?.basis).toBe(
        "code-corrected",
      );
      expect(
        worldOf(a.ctx.tourDocument.entries()[0]!.object.geo).distanceTo(
          worldOf(moved.geo),
        ),
      ).toBeLessThan(1e-2);
    });

    it("selects what a tap in AR hits among the rendered objects, and clears the selection on a miss", async () => {
      const a = await withHostedTour([hostedPin("h1", "Gate")]);
      let seen: ReadonlyMap<string, Object3D> | null = null;
      let seenTap: unknown = "not called";
      a.pick.fn = (targets, tap) => {
        seen = targets;
        seenTap = tap;
        return targets.has("h1") ? "h1" : null;
      };
      // Where the tap pointed (M4 review #4), as the reticle driver hands
      // it: the pick casts through the tapped point, not the screen centre.
      const tap = {
        targetRayInViewer: new Matrix4().makeRotationY(0.1).toArray(),
      };
      a.setup.selectInView(tap);
      // The ray is cast against each object's rendered root.
      expect(seen!.get("h1")).toBe(a.ctx.placedPreviews.get("h1")!.root);
      expect(seenTap).toBe(tap);
      const model = a.dom.objectList.lastModel!;
      expect(model.rows.map((r) => [r.id, r.selected, r.canMove])).toEqual([
        ["h1", true, true],
      ]);
      a.pick.fn = () => null;
      a.setup.selectInView(null);
      expect(a.dom.objectList.lastModel!.rows).toEqual([]);
    });

    it("lets the selection go with Close, back to placing (polish round M3, Q-HUD)", async () => {
      // Why: object mode is left by Close (H1's object bar, renamed from Done) as well as by a
      // tap on empty scene; the place buttons come back with it.
      const a = await withHostedTour([
        hostedPin("h1", "Gate"),
        hostedPin("h2", "Mill"),
      ]);
      await a.mint();
      const list = a.dom.objectList;
      a.pick.fn = () => "h2";
      a.setup.selectInView(null);
      expect(list.lastModel!.rows.map((r) => r.id)).toEqual(["h2"]);
      expect(a.dom.addButton.hidden).toBe(true);
      list.listHandlers!.deselect();
      expect(list.lastModel!.rows).toEqual([]);
      expect(a.dom.addButton.hidden).toBe(false);
    });

    it("marks the selected object in the scene, and takes the mark away with the selection (polish round M3, B2)", async () => {
      // Why: the owner wants to SEE what a tap selected (B2); the list row
      // alone is off to the side of the camera view.
      const a = await withHostedTour([
        hostedPin("h1", "Gate"),
        hostedPin("h2", "Mill"),
      ]);
      await flush();
      const ringOn = (id: string) =>
        a.ctx.placedPreviews
          .get(id)
          ?.root.getObjectByName(SELECTION_MARK_NAME) !== undefined;
      expect(a.ctx.placedPreviews.has("h2")).toBe(true);
      a.pick.fn = () => "h2";
      a.setup.selectInView(null);
      expect(ringOn("h2")).toBe(true);
      expect(ringOn("h1")).toBe(false);
      a.dom.objectList.listHandlers!.deselect();
      expect(ringOn("h2")).toBe(false);
    });

    it("cancels the XR select of a tap on the panel, so Delete does not also select what is behind it", () => {
      // What this pins (M4 review #8): the cancelling listener is the
      // PANEL's - the overlay element every control of the setup sits in -
      // and no other element's, so a listener moved to, say, the controls
      // row (which the object list is not in) fails here. That the
      // object list's buttons really sit inside the panel, so their
      // `beforexrselect` bubbles to it, is DOM layout this fake cannot
      // see: the e2e "a tap in AR selects the object under the ring, a tap
      // on the panel does not, and Move takes the pin to the reticle"
      // (object-editing.spec.js) dispatches the event at the Delete button
      // and asserts no select fired.
      const a = authoring();
      const listening = (
        Object.entries(a.dom) as [string, { listens(type: string): boolean }][]
      )
        .filter(([, element]) => element.listens("beforexrselect"))
        .map(([key]) => key);
      expect(listening).toEqual(["panel"]);
      let prevented = false;
      a.dom.panel.fire("beforexrselect", {
        preventDefault: () => {
          prevented = true;
        },
      });
      expect(prevented).toBe(true);
    });

    // Why these tests matter (M4 review #5 and #6): Delete had no confirm
    // and no undo, so one mis-tap in AR - where the panel shares the screen
    // with the scene - lost a hosted note until the creator re-made it. And
    // the async-UI rule (CLAUDE.md) asks for the in-progress state and the
    // failure branch of every draft write, which only the edit had tests
    // for; in AR the outcome also vanished at the next tap, before it could
    // be read.

    it("offers Undo after deleting a hosted pin, and Undo brings it back to the list, the scene, the draft and the log", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = await withHostedTour([hostedPin("h1", "Gate")], store);
      // On the page: in AR the strip's persistent Undo takes the note's
      // place, so the note's Undo is the page's.
      a.endVisit();
      const list = a.dom.objectList;
      list.listHandlers!.remove("h1");
      await flush();
      expect(list.lastModel?.undo).not.toBeNull();
      expect(files.has(deletedKey("h1"))).toBe(true);

      list.listHandlers!.undo();
      await flush();
      expect(a.ctx.tourDocument.deleted()).toEqual([]);
      expect(a.ctx.placedPreviews.has("h1")).toBe(true);
      expect(files.has(deletedKey("h1")), "the tombstone is gone").toBe(false);
      expect(list.lastModel?.note).toMatch(/Restored "Gate"/);
      expect(list.lastModel?.undo).toBeNull();
      const log = logged(a, "tourAuthoring/objectDeleteUndone").at(-1)!.payload;
      expect(log["hosted"]).toBe(true);
    });

    it("undoes the delete of an edited hosted pin WITH its edit, and of a pin placed on this device with its record", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = await withHostedTour([hostedPin("h1", "Gate")], store);
      const list = a.dom.objectList;
      list.listHandlers!.editText("h1", "Mill");
      await flush();
      list.listHandlers!.remove("h1");
      await flush();
      list.listHandlers!.undo();
      await flush();
      expect(a.ctx.tourDocument.entries().map((p) => p.object)).toMatchObject([
        { id: "h1", caption: "Mill" },
      ]);
      expect(JSON.parse(files.get(objectKey("h1")) as string)).toMatchObject({
        block: {
          caption: "Mill",
        },
      });
      expect(files.has(deletedKey("h1"))).toBe(false);

      await a.mint();
      await a.placePin("Temp", [1, 0, 1]);
      const id = a.ctx.tourDocument.entries().at(-1)!.object.id;
      list.listHandlers!.remove(id);
      await flush();
      expect(files.has(objectKey(id))).toBe(false);
      list.listHandlers!.undo();
      await flush();
      expect(a.ctx.tourDocument.entries().map((p) => p.object.id)).toEqual([
        "h1",
        id,
      ]);
      expect(files.has(objectKey(id)), "its record is written back").toBe(true);
    });

    it("an Undo tapped after a later change takes back nothing (the review's LOW-1)", async () => {
      // Why: the button is withdrawn at the next render, but a change that
      // renders nothing (a settle's re-pose, a listener's edit) could land
      // before the tap - and the document's undo would take back THAT.
      const a = await withHostedTour([
        hostedPin("h1", "Gate"),
        hostedPin("h2", "Mill"),
      ]);
      // On the page: in AR the strip's persistent Undo takes the note's
      // place, so the note's Undo is the page's.
      a.endVisit();
      const list = a.dom.objectList;
      list.listHandlers!.remove("h1");
      await flush();
      expect(list.lastModel?.undo).not.toBeNull();
      const h2 = a.ctx.tourDocument
        .objects()
        .find((o) => o.object.id === "h2")!.object;
      a.ctx.tourDocument.edit(withCaption(h2, "Later"), "a later change");
      list.listHandlers!.undo();
      await flush();
      expect(a.ctx.tourDocument.deleted()).toEqual(["h1"]);
      expect(
        a.ctx.tourDocument.objects().find((o) => o.object.id === "h2")?.object,
      ).toMatchObject({ caption: "Later" });
      expect(list.lastModel?.undo).toBeNull();
    });

    // Why these tests matter: in AR the strip's
    // Undo is the one Undo - persistent, where the note's went after its
    // hold - and it takes back exactly the delete it names, through the
    // same path as the note's (`undoDelete`: the list, the scene, the
    // draft, the log).
    it("offers a delete in AR in the strip's Undo, past the note's hold, and a tap brings the pin back to the list, the scene, the draft and the log", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = await withHostedTour([hostedPin("h1", "Gate")], store);
      const list = a.dom.objectList;
      list.listHandlers!.remove("h1");
      await flush();
      expect(a.dom.undoLabel.textContent).toBe('Undo: delete "Gate"');
      expect(a.dom.undoButton.disabled).toBe(false);
      // One Undo in AR: the note says what happened, the strip undoes it.
      expect(list.lastModel?.note).toMatch(/^Deleted "Gate"/);
      expect(list.lastModel?.undo).toBeNull();
      a.fireTimers();
      a.setup.renderAuthorReadout();
      expect(a.dom.undoButton.disabled, "past the note's hold").toBe(false);

      a.dom.undoButton.click();
      await flush();
      expect(a.ctx.tourDocument.deleted()).toEqual([]);
      expect(a.ctx.placedPreviews.has("h1")).toBe(true);
      expect(files.has(deletedKey("h1")), "the tombstone is gone").toBe(false);
      expect(list.lastModel?.note).toMatch(/Restored "Gate"/);
      expect(logged(a, "tourAuthoring/objectDeleteUndone")).toHaveLength(1);
      // Single level: nothing further is offered.
      expect(a.dom.undoButton.disabled).toBe(true);
      expect(a.dom.undoLabel.textContent).toBe("Undo");
    });

    it("withdraws the strip's Undo of a delete once a later change is the last step, and a tap after an unrendered change takes back nothing", async () => {
      const a = await withHostedTour([
        hostedPin("h1", "Gate"),
        hostedPin("h2", "Mill"),
        hostedPin("h3", "Oak"),
      ]);
      const list = a.dom.objectList;
      list.listHandlers!.editText("h3", "Barn");
      await flush();
      expect(a.dom.undoButton.disabled, "an edit is not offered").toBe(true);
      list.listHandlers!.remove("h1");
      await flush();
      expect(a.dom.undoButton.disabled).toBe(false);
      list.listHandlers!.editText("h2", "Later");
      await flush();
      expect(a.dom.undoButton.disabled).toBe(true);
      expect(a.dom.undoLabel.textContent).toBe("Undo");

      list.listHandlers!.remove("h2");
      await flush();
      expect(a.dom.undoLabel.textContent).toBe('Undo: delete "Later"');
      const h3 = a.ctx.tourDocument
        .objects()
        .find((o) => o.object.id === "h3")!.object;
      // A change that renders nothing, then the tap.
      a.ctx.tourDocument.edit(withCaption(h3, "Shed"), "a later change");
      a.dom.undoButton.click();
      await flush();
      expect(a.ctx.tourDocument.deleted()).toEqual(["h1", "h2"]);
      expect(
        a.ctx.tourDocument.objects().find((o) => o.object.id === "h3")?.object,
      ).toMatchObject({ caption: "Shed" });
    });

    // Why: the async-UI rule (root CLAUDE.md) for the strip's tap - the
    // chip says it runs until the draft writes settle, then the note names
    // what was undone, and a write that did not land is said.
    it("shows Undoing… on the strip until the undo's draft writes land, then the outcome - and says so when they are refused", async () => {
      const slow = slowDraftStore();
      const a = await withHostedTour(
        [hostedPin("h1", "Gate"), hostedPin("h2", "Mill")],
        slow.store,
      );
      await slow.release();
      const list = a.dom.objectList;
      // Edited first, so the undo writes the pin's record back (a held
      // write); a hosted pin as the file has it only drops its tombstone.
      list.listHandlers!.editText("h1", "Gate 2");
      await slow.release();
      list.listHandlers!.remove("h1");
      await slow.release();
      a.dom.undoButton.click();
      await flush();
      expect(a.dom.undoLabel.textContent).toBe("Undoing…");
      expect(a.dom.undoButton.disabled).toBe(true);
      await slow.release();
      expect(a.dom.undoLabel.textContent).toBe("Undo");
      expect(list.lastModel?.note).toBe('Restored "Gate 2".');

      list.listHandlers!.editText("h2", "Mill 2");
      await slow.release();
      list.listHandlers!.remove("h2");
      await slow.release();
      slow.mode.refuse = true;
      a.dom.undoButton.click();
      await flush();
      expect(a.dom.undoLabel.textContent).toBe("Undoing…");
      await slow.release();
      expect(a.dom.undoLabel.textContent).toBe("Undo");
      expect(list.lastModel?.note).toMatch(
        /^Restored "Mill 2", but this device could not save a backup copy/,
      );
    });

    // Why: the document refuses an undo that brings back a photo whose
    // picture is not on this device (a Finish wrote the delete, and the
    // picture was never read). Through the strip the note must say why,
    // and the chip stays as it was - still offering the delete.
    it("says why the strip's Undo cannot bring back a deleted photo whose picture is gone, and keeps offering it", async () => {
      const a = await withHostedTour([hostedPhoto("f1")]);
      // The picture is never read: the zip's entry does not load.
      (
        a.ctx.session as unknown as { loadContentEntry: () => Promise<Blob> }
      ).loadContentEntry = () => Promise.reject(new Error("not cached"));
      a.dom.objectList.listHandlers!.remove("f1");
      await flush();
      expect(a.dom.undoLabel.textContent).toBe("Undo: delete the photo");
      // A Finish wrote the delete: the file no longer carries the photo.
      const doc = a.ctx.tourDocument;
      landWrite(a.ctx.store, doc, {
        written: tourOf([]),
        appliedDeletions: ["f1"],
        stationsAtStart: doc.state().stations,
      });
      a.setup.renderAuthorReadout();
      a.dom.undoButton.click();
      await flush();
      expect(a.dom.objectList.lastModel?.note).toBe(
        "the photo cannot come back: its picture is no longer on this device.",
      );
      expect(a.ctx.placedPreviews.has("f1"), "still deleted").toBe(false);
      expect(a.dom.undoButton.disabled).toBe(false);
      expect(a.dom.undoLabel.textContent).toBe("Undo: delete the photo");
    });

    // Why: the strip offers a delete at once, before its draft write
    // landed. A tap then says "Restoring ..."; the delete's own outcome,
    // arriving later, must not overwrite that with "Deleted ..." - the
    // creator would read that the pin is gone when it is back.
    it("does not let a delete's late outcome overwrite the strip's undo of it", async () => {
      const slow = slowDraftStore();
      const a = await withHostedTour([hostedPin("h1", "Gate")], slow.store);
      await slow.release();
      const list = a.dom.objectList;
      // Every note the list is drawn with, in order.
      const notes: string[] = [];
      const draw = list.render.bind(list);
      list.render = (model: ObjectListModel) => {
        notes.push(model.note);
        draw(model);
      };
      list.listHandlers!.remove("h1");
      await flush();
      expect(list.lastModel?.note).toBe('Deleting "Gate"…');
      a.dom.undoButton.click();
      await flush();
      await slow.release();
      expect(a.ctx.tourDocument.deleted()).toEqual([]);
      const restoring = notes.indexOf('Restoring "Gate"…');
      expect(restoring, "the undo said it runs").toBeGreaterThanOrEqual(0);
      expect(
        notes.slice(restoring).filter((n) => n.startsWith("Deleted")),
      ).toEqual([]);
      expect(list.lastModel?.note).toBe('Restored "Gate".');
    });

    // Why: the guard above keeps a late "Deleted ..." from overwriting
    // the undo, but a write that did not land is the creator's to know
    // whatever came after it: only the confirmation is dropped, never the
    // warning that the device holds no backup copy.
    it("still says a late delete's failed backup once the delete is no longer the last step", async () => {
      const slow = slowDraftStore();
      const a = await withHostedTour([hostedPin("h1", "Gate")], slow.store);
      await slow.release();
      const list = a.dom.objectList;
      const notes: string[] = [];
      const draw = list.render.bind(list);
      list.render = (model: ObjectListModel) => {
        notes.push(model.note);
        draw(model);
      };
      slow.mode.refuse = true;
      list.listHandlers!.remove("h1");
      await flush();
      a.dom.undoButton.click();
      await flush();
      await slow.release();
      const restoring = notes.indexOf('Restoring "Gate"…');
      expect(restoring).toBeGreaterThanOrEqual(0);
      const after = notes.slice(restoring);
      expect(after.filter((n) => n.startsWith("Deleted"))).toEqual([]);
      expect(after).toContain(
        `The delete of "Gate" could not be backed up: ${NOT_BACKED_UP}`,
      );
    });

    // Why: on the page there is no strip (the AR controls are the
    // session's), so the delete's outcome keeps its own Undo there.
    it("keeps the note's Undo beside a delete's outcome on the page", async () => {
      const a = await withHostedTour([hostedPin("h1", "Gate")]);
      a.endVisit();
      a.setup.renderAuthorReadout();
      a.dom.objectList.listHandlers!.remove("h1");
      await flush();
      expect(a.dom.objectList.lastModel?.undo).not.toBeNull();
      expect(a.dom.controls.hidden, "no strip on the page").toBe(true);
    });

    it(`withdraws Undo after ${String(OUTCOME_HOLD_MS)} ms, and an expired Undo restores nothing`, async () => {
      const a = await withHostedTour([hostedPin("h1", "Gate")]);
      // On the page: in AR the strip's persistent Undo takes the note's
      // place, so the note's Undo is the page's.
      a.endVisit();
      const list = a.dom.objectList;
      list.listHandlers!.remove("h1");
      await flush();
      expect(list.lastModel?.undo).not.toBeNull();
      expect(a.timers.at(-1)?.ms).toBe(OUTCOME_HOLD_MS);
      a.fireTimers();
      expect(list.lastModel?.undo).toBeNull();
      list.listHandlers!.undo();
      await flush();
      expect(a.ctx.tourDocument.deleted()).toEqual(["h1"]);
    });

    it("shows Deleting… until the draft write lands, then the outcome - and says so when the write is refused or throws", async () => {
      const slow = slowDraftStore();
      const a = await withHostedTour(
        [
          hostedPin("h1", "Gate"),
          hostedPin("h2", "Mill"),
          hostedPin("h3", "Oak"),
        ],
        slow.store,
      );
      await slow.release();
      const list = a.dom.objectList;
      list.listHandlers!.remove("h1");
      await flush();
      expect(list.lastModel?.note).toBe('Deleting "Gate"…');
      expect(list.lastModel?.undo, "no Undo before the outcome").toBeNull();
      await slow.release();
      expect(list.lastModel?.note).toMatch(
        /^Deleted "Gate" - it leaves the zip/,
      );

      slow.mode.refuse = true;
      list.listHandlers!.remove("h2");
      await flush();
      await slow.release();
      expect(list.lastModel?.note).toMatch(
        /^Deleted "Mill", but this device could not save a backup copy/,
      );

      slow.mode.refuse = false;
      slow.mode.reject = true;
      list.listHandlers!.remove("h3");
      await flush();
      await slow.release();
      expect(list.lastModel?.note).toMatch(
        /^Deleted "Oak", but this device could not save a backup copy/,
      );
    });

    it("shows Moving… on the row until the draft write lands, then the outcome - and says so when the write is refused", async () => {
      const slow = slowDraftStore();
      const a = await withHostedTour([hostedPin("h1", "Gate")], slow.store);
      await slow.release();
      await a.mint();
      await slow.release();
      const list = a.dom.objectList;
      a.pick.fn = () => "h1";
      a.setup.selectInView(null);
      a.setReticle([4, 0, 2]);
      list.listHandlers!.move("h1");
      await flush();
      const busy = list.lastModel!.rows[0]!;
      expect([busy.busy, busy.enabled]).toEqual(["Moving…", false]);
      await slow.release();
      expect(list.lastModel!.rows[0]?.busy).toBeNull();
      expect(list.lastModel?.note).toMatch(/^Moved "Gate" to the ring/);

      slow.mode.refuse = true;
      a.setReticle([5, 0, 2]);
      list.listHandlers!.move("h1");
      await flush();
      await slow.release();
      expect(list.lastModel?.note).toMatch(
        /^Moved "Gate", but this device could not save a backup copy/,
      );
    });

    // Why these tests matter: a picture, a sign or a model that stands
    // wrong is seen and put right in AR, exactly as a pin is. The ring says
    // only where it goes, so the way it faces must survive the move and the
    // settle; and the words must name what moved, never "the pin".
    describe("Move for every kind", () => {
      const facing70 = <T extends TourObject>(object: T): T => ({
        ...object,
        geo: turnedGeo(object.geo, 70),
      });
      const ITEMS: readonly (readonly [string, string, TourObject])[] = [
        ["a photo", "the photo", facing70(hostedPhoto("item"))],
        [
          // Drawn as a plane at its pose, so its turn shows.
          "a photo to look through that has no viewpoint yet",
          "the photo",
          facing70({ ...hostedPhoto("item"), view: "window" } as TourObject),
        ],
        [
          "a model",
          "the 3D model",
          facing70({
            id: "item",
            kind: "model",
            view: "placed",
            asset: "statue",
            sizeM: 2,
            createdAtIso: "2026-09-29T10:00:00.000Z",
            geo: hostedPhoto("item").geo,
          }),
        ],
        [
          "a sign",
          '"This way"',
          facing70({ ...hostedPin("item", "This way"), view: "sign" }),
        ],
      ];
      const itemOf = (a: ReturnType<typeof authoring>) =>
        a.ctx.tourDocument.objects().find((o) => o.object.id === "item")!
          .object;
      /** The hosted photo's picture as the tour's file answers for it. */
      const pictureReads = (
        a: ReturnType<typeof authoring>,
        load: () => Promise<Blob>,
      ) => {
        (
          a.ctx.session as unknown as { loadContentEntry: () => Promise<Blob> }
        ).loadContentEntry = load;
      };
      const JPEG = () => Promise.resolve(new Blob(["jpeg"]));
      const FAILED_MOVE = `The move of the photo could not be backed up: ${NOT_BACKED_UP}`;
      /** Reads that wait until the test settles them, all at once: the
       *  preview reads the picture too. */
      const slowReads = (a: ReturnType<typeof authoring>) => {
        const waiting: {
          readonly resolve: (blob: Blob) => void;
          readonly reject: (why: Error) => void;
        }[] = [];
        pictureReads(
          a,
          () =>
            new Promise((resolve, reject) => {
              waiting.push({ resolve, reject });
            }),
        );
        return {
          arrive: () => {
            for (const read of waiting) read.resolve(new Blob(["jpeg"]));
          },
          fail: () => {
            for (const read of waiting) read.reject(new Error("offline"));
          },
        };
      };

      for (const [what, name, item] of ITEMS) {
        it(`takes ${what} to the ring with its facing, and names it`, async () => {
          const a = await withHostedTour([item], memoryDraftStore());
          pictureReads(a, JPEG);
          await a.mint();
          const before = itemOf(a);
          a.pick.fn = () => "item";
          a.setup.selectInView(null);
          await flush();
          const list = a.dom.objectList;
          expect(list.lastModel!.rows[0]?.canMove).toBe(true);
          // Every note the list is drawn with: a report about an item not
          // shown (this tour carries no files) may follow the outcome.
          const notes: string[] = [];
          const draw = list.render.bind(list);
          list.render = (model: ObjectListModel) => {
            notes.push(model.note);
            draw(model);
          };
          a.setReticle([4, 0, 2]);
          list.listHandlers!.move("item");
          const moved = itemOf(a);
          expect(
            worldOf(moved.geo).distanceTo(new Vector3(4, 400, 2)),
          ).toBeLessThan(1e-2);
          expect(moved.geo.rotation).toEqual(before.geo.rotation);
          expect(moved.geo.headingDeg).toBe(before.geo.headingDeg);
          await vi.waitFor(() => {
            expect(notes).toContain(
              `Moved ${name} to the ring - it goes into the zip when you save the tour.`,
            );
          });
          const log = logged(a, "tourAuthoring/objectMoved").at(-1)!.payload;
          expect((log["after"] as TourObject).id).toBe("item");
          a.setAlignment(yawAlignment(15, [0, 400, 0]));
          a.endVisit();
          await flush();
          expect(itemOf(a).geo.rotation).toEqual(before.geo.rotation);
        });

        it(`names ${what} when nothing could be written`, async () => {
          const a = await withHostedTour([item]);
          pictureReads(a, JPEG);
          await a.mint();
          await a.placePin("Tower", [100, 0, 0]);
          a.pick.fn = () => "item";
          a.setup.selectInView(null);
          a.setReticle([102, 0, 2]);
          a.dom.objectList.listHandlers!.move("item");
          expect(a.dom.objectList.lastModel?.question).not.toBeNull();
          a.pick.fn = () => null;
          a.setup.selectInView(null);
          expect(a.dom.objectList.lastModel?.note).toBe(
            `${name.charAt(0).toUpperCase()}${name.slice(1)} was not moved.`,
          );
        });
      }

      // Why: a moved photo becomes a record of the draft, and a draft's
      // photo record without its picture is dropped when it is read back -
      // the move would be lost with a reload though the note said it is
      // saved. The picture is read when the photo is selected.
      it("backs a moved photo up with its picture", async () => {
        const store = memoryDraftStore();
        const a = await withHostedTour([hostedPhoto("item")], store);
        pictureReads(a, JPEG);
        await a.mint();
        a.pick.fn = () => "item";
        a.setup.selectInView(null);
        await flush();
        a.setReticle([4, 0, 2]);
        a.dom.objectList.listHandlers!.move("item");
        await flush();
        expect(store.files.has(objectKey("item"))).toBe(true);
        expect(store.files.has(photoKey("item"))).toBe(true);
      });

      // Why: a photo in a large zip takes seconds to read over a phone's
      // connection, and the creator taps Move at once. When the picture
      // arrives the move must reach the draft with it, and the note must
      // not go on saying that there is no backup copy.
      it.each(["the picture arrives", "it cannot be read after all"])(
        "backs up a photo moved before its picture was read: %s",
        async (how) => {
          const store = memoryDraftStore();
          const a = await withHostedTour([hostedPhoto("item")], store);
          const reads = slowReads(a);
          await a.mint();
          a.pick.fn = () => "item";
          a.setup.selectInView(null);
          await flush();
          a.setReticle([4, 0, 2]);
          a.dom.objectList.listHandlers!.move("item");
          await flush();
          const note = () => a.dom.objectList.lastModel?.note ?? "";
          expect(note()).toMatch(/^Moved the photo, but this device could not/);
          expect(store.files.has(photoKey("item"))).toBe(false);
          const arrives = how === "the picture arrives";
          if (arrives) reads.arrive();
          else reads.fail();
          // The read, then the record's writes, then the note.
          await flush();
          await flush();
          expect(store.files.has(photoKey("item"))).toBe(arrives);
          expect(note()).toMatch(
            arrives
              ? /^Moved the photo to the ring - it goes into the zip/
              : /^Moved the photo, but this device could not/,
          );
        },
      );

      // Why: the late word is the Move's own. Over a later change's note it
      // would say that the photo was moved after it was put back.
      it("does not say it over the note of what came after", async () => {
        const a = await withHostedTour(
          [hostedPhoto("item")],
          memoryDraftStore(),
        );
        const reads = slowReads(a);
        await a.mint();
        a.pick.fn = () => "item";
        a.setup.selectInView(null);
        await flush();
        a.setReticle([4, 0, 2]);
        a.dom.objectList.listHandlers!.move("item");
        await flush();
        a.dom.undoButton.click();
        await flush();
        const said = a.dom.objectList.lastModel?.note;
        expect(said).toBe("The photo is back where it stood.");
        reads.arrive();
        await flush();
        await flush();
        expect(a.dom.objectList.lastModel?.note).toBe(said);
      });

      // Why: the list offers no Move for it, but the action itself must not
      // write a pose that nothing on the screen follows either.
      it("writes nothing for a picture lined up from its viewpoint", async () => {
        const a = await withHostedTour(
          [
            {
              ...hostedPhoto("item"),
              view: "window",
              viewpoint: {
                position: [0, 1.6, 8],
                rotation: [0, 0, 0, 1],
                hfovDeg: 56,
                distanceM: 6,
              },
            } as unknown as TourObject,
          ],
          memoryDraftStore(),
        );
        pictureReads(a, JPEG);
        await a.mint();
        const before = itemOf(a);
        a.pick.fn = () => "item";
        a.setup.selectInView(null);
        await flush();
        a.setReticle([4, 0, 2]);
        a.dom.objectList.listHandlers!.move("item");
        await flush();
        expect(itemOf(a)).toEqual(before);
      });

      // Why: a note said after the outcome is the newer word, also when it
      // changed nothing in the tour: the creator has not read it yet.
      it("does not say it over a newer note that changed nothing", async () => {
        const a = await withHostedTour(
          [hostedPhoto("item")],
          memoryDraftStore(),
        );
        const reads = slowReads(a);
        await a.mint();
        a.pick.fn = () => "item";
        a.setup.selectInView(null);
        await flush();
        a.setReticle([4, 0, 2]);
        a.dom.objectList.listHandlers!.move("item");
        await flush();
        a.ctx.reticle = null;
        a.dom.objectList.listHandlers!.move("item");
        const said = a.dom.objectList.lastModel?.note;
        expect(said).toMatch(/^Point the phone at a surface/);
        reads.arrive();
        await flush();
        await flush();
        expect(a.dom.objectList.lastModel?.note).toBe(said);
      });

      // Why: with another change made before the Move was written, the note
      // says that the Move has no backup copy. Left standing once the
      // picture completed that copy, it sends the creator to a Finish that
      // nothing asks for.
      it.each([
        ["the picture arrives", ""],
        ["it cannot be read after all", FAILED_MOVE],
        ["the picture arrives after a newer note", "Newer."],
      ])(
        "a Move followed by another change is said to have no backup only until it has one: %s",
        async (how, stands) => {
          const slow = slowDraftStore();
          const a = await withHostedTour(
            [hostedPhoto("item"), hostedPin("h2", "Mill")],
            slow.store,
          );
          const reads = slowReads(a);
          await a.mint();
          await slow.release();
          a.pick.fn = () => "item";
          a.setup.selectInView(null);
          await flush();
          a.setReticle([4, 0, 2]);
          a.dom.objectList.listHandlers!.move("item");
          a.ctx.tourDocument.edit(hostedPin("h2", "Mill 2"), "the text");
          await slow.release();
          const note = () => a.dom.objectList.lastModel?.note;
          expect(note()).toBe(FAILED_MOVE);
          const newer = stands === "Newer.";
          if (newer) {
            a.ctx.reticle = null;
            a.dom.objectList.listHandlers!.move("item");
            stands = note()!;
          }
          expect(note()).toMatch(newer ? /^Point the phone/ : /^The move/);
          if (how.startsWith("the picture arrives")) reads.arrive();
          else reads.fail();
          await flush();
          await slow.release();
          expect(slow.files.has(photoKey("item"))).toBe(
            how.startsWith("the picture arrives"),
          );
          expect(note()).toBe(stands);
        },
      );

      // Why: on the page the note's Undo is the only way back from a delete.
      // The picture's arrival ends an older Move's note, not the delete.
      it("the picture's arrival leaves the Undo of a delete made since, until its hold ends", async () => {
        const slow = slowDraftStore();
        const a = await withHostedTour(
          [hostedPhoto("item"), hostedPin("h2", "Mill")],
          slow.store,
        );
        const reads = slowReads(a);
        await a.mint();
        await slow.release();
        a.pick.fn = () => "item";
        a.setup.selectInView(null);
        await flush();
        a.setReticle([4, 0, 2]);
        const list = a.dom.objectList;
        list.listHandlers!.move("item");
        a.endVisit();
        list.listHandlers!.remove("h2");
        await slow.release();
        expect(list.lastModel).toMatchObject({
          note: FAILED_MOVE,
          undo: expect.any(String),
        });
        reads.arrive();
        await flush();
        await slow.release();
        expect(list.lastModel).toMatchObject({
          note: "",
          undo: expect.any(String),
        });
        a.fireTimers();
        expect(list.lastModel?.undo).toBeNull();
      });

      it("says a moved photo is not backed up when its picture could not be read", async () => {
        const a = await withHostedTour(
          [hostedPhoto("item")],
          memoryDraftStore(),
        );
        pictureReads(a, () => Promise.reject(new Error("not cached")));
        await a.mint();
        a.pick.fn = () => "item";
        a.setup.selectInView(null);
        await flush();
        a.setReticle([4, 0, 2]);
        a.dom.objectList.listHandlers!.move("item");
        await flush();
        expect(a.dom.objectList.lastModel?.note).toMatch(
          /^Moved the photo, but this device could not save a backup copy/,
        );
      });
    });

    // Why these tests matter: on a slow disk an action's outcome comes long
    // after its tap. Said over a newer note, it takes a hint away that the
    // creator needs now; a backup that failed is theirs to know all the same.
    describe("a late outcome after a newer note", () => {
      type Authoring = Awaited<ReturnType<typeof withHostedTour>>;
      const noteOf = (a: Authoring) => a.dom.objectList.lastModel?.note;
      const HINT = /^Point the phone at a surface/;
      /** A tap on Move with no surface under the ring: refused, in words. */
      const refusedTap = (a: Authoring) => {
        const { reticle } = a.ctx;
        a.ctx.reticle = null;
        a.dom.objectList.listHandlers!.move("h2");
        a.ctx.reticle = reticle;
      };
      /** Two pins of the file and one placed 100 m off, the draft's writes
       *  held from here on. */
      async function onASlowDisk() {
        const slow = slowDraftStore();
        const a = await withHostedTour(
          [hostedPin("h1", "Gate"), hostedPin("h2", "Mill")],
          slow.store,
        );
        await slow.release();
        await a.placePin("Tower", [100, 0, 0]);
        a.setReticle([9, 0, 4]);
        // Selected, so that AR lists its row.
        a.pick.fn = (targets) => (targets.has("h1") ? "h1" : null);
        a.setup.selectInView(null);
        // Edited first, so an undo of its delete writes its record back.
        a.dom.objectList.listHandlers!.editText("h1", "Gate 2");
        await slow.release();
        await slow.release();
        return { a, slow, list: a.dom.objectList.listHandlers! };
      }
      type Bench = Awaited<ReturnType<typeof onASlowDisk>>;
      const ACTIONS: readonly {
        readonly what: string;
        readonly act: (b: Bench) => void | Promise<void>;
        readonly done: RegExp;
        readonly failed: RegExp;
      }[] = [
        {
          what: "a Move",
          act: ({ list }) => {
            list.move("h1");
          },
          done: /^Moved "Gate 2" to the ring/,
          failed: /^Moved "Gate 2", but this device could not/,
        },
        {
          what: "a change of station",
          act: ({ a, list }) => {
            a.setReticle([102, 0, 2]);
            list.move("h1");
            expect(a.dom.objectList.lastModel?.question).not.toBeNull();
            list.answer(true);
          },
          done: /is now in /,
          failed: /^Moved "Gate 2", but this device could not/,
        },
        {
          what: "a text",
          act: ({ list }) => {
            list.editText("h1", "Later");
          },
          done: /^Saved "Later"/,
          failed: /^Changed to "Later", but this device could not/,
        },
        {
          what: "a delete",
          act: ({ list }) => {
            list.remove("h1");
          },
          done: /^Deleted "Gate 2" - /,
          failed: /^Deleted "Gate 2", but this device could not/,
        },
        {
          what: "the undo of a delete",
          act: async ({ a, slow, list }) => {
            list.remove("h1");
            await slow.release();
            a.dom.undoButton.click();
          },
          done: /^Restored "Gate 2"\.$/,
          failed: /^Restored "Gate 2", but this device could not/,
        },
        {
          what: "the undo of a Move",
          act: async ({ a, slow, list }) => {
            list.move("h1");
            await slow.release();
            a.dom.undoButton.click();
          },
          done: /^"Gate 2" is back where it stood\.$/,
          failed: /^"Gate 2" is back where it stood, but this device could not/,
        },
      ];

      it.each(ACTIONS)("$what: said while its own note stands", async (of) => {
        const bench = await onASlowDisk();
        await of.act(bench);
        await bench.slow.release();
        await bench.slow.release();
        expect(noteOf(bench.a)).toMatch(of.done);
      });

      it.each(ACTIONS)("$what: the newer note stays", async (of) => {
        const bench = await onASlowDisk();
        await of.act(bench);
        await flush();
        refusedTap(bench.a);
        expect(noteOf(bench.a)).toMatch(HINT);
        await bench.slow.release();
        await bench.slow.release();
        expect(noteOf(bench.a)).toMatch(HINT);
        const rows = bench.a.dom.objectList.lastModel!.rows;
        expect(rows.filter((r) => r.busy !== null)).toEqual([]);
      });

      it.each(ACTIONS)("$what: a failed backup is said", async (of) => {
        const bench = await onASlowDisk();
        await of.act(bench);
        await flush();
        refusedTap(bench.a);
        bench.slow.mode.refuse = true;
        await bench.slow.release();
        await bench.slow.release();
        expect(noteOf(bench.a)).toMatch(of.failed);
      });

      // Why: of two texts under way the second one's outcome is the last
      // word; the first one's, said between them, must not silence it.
      it("says the outcome of the last of two actions under way", async () => {
        const { a, slow, list } = await onASlowDisk();
        list.editText("h1", "First");
        list.editText("h2", "Second");
        // A tap that only selects says nothing newer.
        a.setup.selectInView(null);
        await slow.release();
        await slow.release();
        expect(noteOf(a)).toMatch(/^Saved "Second"/);
      });

      // Why: a newer note that is gone from the screen hides nothing any more,
      // and an outcome held back for it would never be said.
      it("is said once the newer note was cleared", async () => {
        const { a, slow, list } = await onASlowDisk();
        list.move("h1");
        await flush();
        refusedTap(a);
        a.fireTimers();
        a.setup.selectInView(null);
        expect(noteOf(a)).toBe("");
        await slow.release();
        expect(noteOf(a)).toMatch(/^Moved "Gate 2" to the ring/);
      });

      // Why: "Deleting …" says that something runs. After a change that says
      // nothing in the list (a placement has its own line) no outcome comes
      // for it, and it would stand there for good.
      it("lets Deleting… go when another change followed the delete", async () => {
        const { a, slow, list } = await onASlowDisk();
        list.remove("h1");
        await flush();
        await a.placePin("Oak", [6, 0, 2]);
        expect(noteOf(a)).toBe('Deleting "Gate 2"…');
        await slow.release();
        await slow.release();
        expect(noteOf(a)).toBe("");
      });

      // Why: on the page the note's Undo is the only way back from a delete.
      // It comes with the outcome, so an outcome that is not said must not
      // take it along.
      it("offers the page's Undo of a delete beside the newer note", async () => {
        const { a, slow, list } = await onASlowDisk();
        a.endVisit();
        await slow.release();
        list.remove("h1");
        await flush();
        // An empty text is refused, in words.
        list.editText("h2", " ");
        const hint = noteOf(a);
        expect(hint).not.toBe("");
        await slow.release();
        expect(a.dom.objectList.lastModel).toMatchObject({
          note: hint,
          undo: expect.any(String),
        });
        expect(a.timers.filter((t) => !t.cancelled)).not.toEqual([]);
        list.undo();
        await slow.release();
        await slow.release();
        expect(noteOf(a)).toBe('Restored "Gate 2".');
        expect(a.ctx.tourDocument.deleted()).toEqual([]);
      });
    });

    // Why these tests matter: a picture seen from a viewpoint hangs where its
    // viewpoint says, and a stand-here video is watched from it. The settle
    // corrects an item by metres and degrees; a viewpoint made from where the
    // item stood in this visit and left out of the correction hangs the
    // picture at the uncorrected spot, and one measured elsewhere and taken
    // along loses the spot somebody measured.
    describe("a viewpoint through the visit's settle", () => {
      const CAMERA: Pose = { position: [1, 1.4, -2], rotation: yawQ(25) };
      const signed = (max: number) =>
        fc.double({ min: -max, max, noNaN: true });
      const alignment = fc
        .tuple(signed(180), signed(30), signed(4), signed(30))
        .map(([deg, n, u, e]) => yawAlignment(deg, [n, 400 + u, e]));

      /** A photo captured in this visit and switched to `view`. */
      async function photoSeenFrom(
        a: ReturnType<typeof authoring>,
        view: string,
      ): Promise<string> {
        a.tapPhoto(CAMERA);
        const photo = () =>
          a.ctx.tourDocument.entries().find((p) => p.object.kind === "picture");
        await vi.waitFor(() => {
          expect(photo()).toBeDefined();
        });
        const { id } = photo()!.object;
        switchView(a, id, view);
        return id;
      }

      // Sweeps the correction: 0 to 180 degrees and 0 to 40 m, over the
      // five views a picture is seen in from a stored place, the photo in a
      // station of its own or in one the settle anchors at another item.
      it("keeps the viewpoint made in the visit where it was, seen from the item, at any correction", async () => {
        await fc.assert(
          fc.asyncProperty(
            fc.constantFrom(...TOUR_PICTURE_VIEWPOINT_VIEWS),
            alignment,
            alignment,
            fc.boolean(),
            async (view, tap, end, pinFirst) => {
              const a = await withHostedTour([]);
              a.setAlignment(tap);
              if (pinFirst) await a.placePin("Gate", [4, 0, 3]);
              const id = await photoSeenFrom(a, view);
              const seen = viewpointFromItem(a, id);
              const stood = worldOf(itemOf(a, id).geo);
              a.setAlignment(end);
              a.endVisit();
              expect(
                worldOf(itemOf(a, id).geo).distanceTo(
                  stood.applyMatrix4(
                    new Matrix4()
                      .fromArray(end)
                      .multiply(new Matrix4().fromArray(tap).invert()),
                  ),
                ),
              ).toBeLessThan(1e-2);
              const off = gap(viewpointFromItem(a, id), seen);
              expect(off.m).toBeLessThan(1e-3);
              expect(off.deg).toBeLessThan(1e-2);
            },
          ),
          { numRuns: 30 },
        );
      });

      // Why: a recording answers "why is it there?" after the visit. With the
      // item's place alone, a viewpoint or an aim the settle turned the wrong
      // way leaves no trace in it.
      it("logs the corrected viewpoint and aim point with the item", async () => {
        const a = await withHostedTour([]);
        const id = await photoSeenFrom(a, TOUR_PICTURE_VIEWPOINT_VIEWS[0]);
        await a.placePin("Mill", [1, 0, -2]);
        await a.placePin("No point", [2, 0, -2]);
        const pinOf = (text: string) =>
          a.ctx.tourDocument
            .objects()
            .map((o) => o.object)
            .find((o) => o.kind === "shortText" && o.caption === text)!;
        a.ctx.tourDocument.edit(
          { ...pinOf("Mill"), pointsTo: [6, 1.5, -9] } as TourObject,
          "the aim",
        );
        const { viewpoint: before } = itemOf(a, id);
        a.setAlignment(yawAlignment(30, [5, 401, 5]));
        a.endVisit();
        const items = a.settledLogs().flatMap((l) => l.payload.objects);
        const logOf = (of: string) => items.find((o) => o.id === of);
        const { viewpoint } = itemOf(a, id);
        expect(viewpoint).not.toEqual(before);
        expect(logOf(id)).toMatchObject({ viewpoint });
        const mill = pinOf("Mill") as { id: string; pointsTo?: number[] };
        expect(mill.pointsTo).not.toEqual([6, 1.5, -9]);
        expect(logOf(mill.id)).toMatchObject({ pointsTo: mill.pointsTo });
        expect(logOf(pinOf("No point").id)).not.toHaveProperty("pointsTo");
      });

      it("logs them for an item that landed after its visit, as the tour has them then", async () => {
        const a = await withHostedTour(
          [hostedVideo("clip")],
          memoryDraftStore(),
        );
        a.ctx.store.draftGate.hold(() => undefined);
        a.setReticle([9, 0, 4]);
        a.dom.objectList.listHandlers!.move("clip");
        a.setAlignment(yawAlignment(30, [5, 401, 5]));
        a.endVisit();
        a.ctx.store.draftGate.release();
        await flush();
        const log = a.settledLogs().find((l) => l.payload.objects.length > 0)!;
        expect(log.payload.trigger).toBe("late-arrival");
        const { viewpoint } = itemOf(a, "clip");
        expect(log.payload.objects[0]).toMatchObject({ viewpoint });
      });

      // Why: an arrow is read by where it points. The spot it points to is
      // stored in its station's frame like a viewpoint, so the settle has
      // the same two cases: one set from where the text stood in the visit
      // goes with the text, and one from before the visit stays where it is.
      it("keeps an aim point made in the visit where it was, seen from the text, at any correction", async () => {
        await fc.assert(
          fc.asyncProperty(
            alignment,
            alignment,
            fc.boolean(),
            async (tap, end, pinFirst) => {
              const a = await withHostedTour([]);
              a.setAlignment(tap);
              if (pinFirst) await a.placePin("Gate", [4, 0, 3]);
              await a.placePin("Mill", [1, 0, -2]);
              const { object } = a.ctx.tourDocument
                .entries()
                .find(
                  (p) => "caption" in p.object && p.object.caption === "Mill",
                )!;
              a.ctx.tourDocument.edit(
                { ...object, pointsTo: [6, 1.5, -9] } as TourObject,
                "the aim",
              );
              const fromText = () =>
                aimInWorld(a, object.id).applyMatrix4(
                  frameAt(itemOf(a, object.id).geo).invert(),
                );
              const seen = fromText();
              a.setAlignment(end);
              a.endVisit();
              expect(fromText().distanceTo(seen)).toBeLessThan(1e-3);
            },
          ),
          { numRuns: 20 },
        );
      });

      it.each(["keeps its station", "joined a station the settle moves"])(
        "leaves an aim point from before the visit where it is in the world, through a Move and the settle: the text %s",
        async (how) => {
          const a = await withHostedTour([
            {
              ...hostedPin("arrow", "This way"),
              pointsTo: [6, 1.5, -9],
            },
          ]);
          a.setAlignment(yawAlignment(0, [60, 400, 0]));
          await a.placePin("Gate", [0, 0, 0]);
          a.setReticle([2, 0, 1]);
          const aim = aimInWorld(a, "arrow");
          a.dom.objectList.listHandlers!.move("arrow");
          // The spot is in the pin's station: the Move asks.
          a.dom.objectList.listHandlers!.answer(how !== "keeps its station");
          await flush();
          const moved = worldOf(itemOf(a, "arrow").geo);
          a.setAlignment(yawAlignment(30, [70, 401, 5]));
          a.endVisit();
          await flush();
          // The settle did correct the text.
          expect(
            worldOf(itemOf(a, "arrow").geo).distanceTo(moved),
          ).toBeGreaterThan(5);
          // 5 mm: two station frames 60 m apart measure a degree of
          // longitude differently.
          expect(aimInWorld(a, "arrow").distanceTo(aim)).toBeLessThan(5e-3);
        },
      );

      const joinFirst = (a: ReturnType<typeof authoring>, id: string) => {
        const first = a.ctx.tourDocument
          .entries()
          .find((p) => p.object.id !== id)!.object;
        a.ctx.tourDocument.move(
          { ...itemOf(a, id), geo: turnedGeo(first.geo, 15) },
          "the join",
          a.ctx.tourDocument.objects().find((o) => o.object.id === id)!.placed
            ?.placement,
          first.station,
        );
        return first.station!;
      };

      // Why: a stand-here video is watched from a spot somebody chose at
      // the place. A Move takes the video to the ring and leaves the spot,
      // as the format says it does, and the visit's correction says nothing
      // about a spot that was there before the visit.
      it("leaves a viewpoint from before the visit where it is in the world, through a Move and the settle", async () => {
        await fc.assert(
          fc.asyncProperty(alignment, alignment, async (tap, end) => {
            const a = await withHostedTour([hostedVideo("clip")]);
            const stood = viewpointInWorld(a, "clip");
            a.setAlignment(tap);
            a.setReticle([9, 0, 4]);
            a.dom.objectList.listHandlers!.move("clip");
            await flush();
            const moved = worldOf(itemOf(a, "clip").geo);
            expect(gap(viewpointInWorld(a, "clip"), stood).m).toBe(0);
            a.setAlignment(end);
            a.endVisit();
            await flush();
            expect(gap(viewpointInWorld(a, "clip"), stood).m).toBe(0);
            // The settle did correct the video.
            fc.pre(moved.distanceTo(worldOf(itemOf(a, "clip").geo)) > 0.1);
          }),
          { numRuns: 10 },
        );
      });

      // Why: the sheet lets a creator switch a picture that has a viewpoint
      // between its views, some of them seen from that viewpoint. Whether
      // the settle leaves the viewpoint alone was decided when the item was
      // put down; a switch before or after that must not undo it: the
      // picture is corrected, the spot somebody measured stays.
      it("leaves such a viewpoint where it is through switches of the view, a Move and the settle", async () => {
        await fc.assert(
          fc.asyncProperty(
            alignment,
            alignment,
            fc.constantFrom(...TOUR_PICTURE_VIEWPOINT_VIEWS),
            fc.array(
              fc.constantFrom("plane", ...TOUR_PICTURE_VIEWPOINT_VIEWS),
              { maxLength: 3 },
            ),
            async (tap, end, first, later) => {
              const a = await withHostedTour([
                {
                  ...hostedPhoto("photo"),
                  view: first,
                  viewpoint: VIEWPOINT,
                } as TourObject,
              ]);
              (
                a.ctx.session as unknown as {
                  loadContentEntry: () => Promise<Blob>;
                }
              ).loadContentEntry = () => Promise.resolve(new Blob(["jpeg"]));
              const commands = createArEditCommands({
                ctx: a.ctx,
                log: () => undefined,
                report: () => undefined,
                written: (writes) => writes,
                changed: a.setup.gestures.changed,
                pictureKept: a.setup.gestures.pictureKept,
              });
              const stood = viewpointInWorld(a, "photo");
              a.setAlignment(tap);
              // Seen from its viewpoint the picture cannot be moved.
              expect(commands.view("photo", "plane")).toBe("written");
              a.setReticle([9, 0, 4]);
              a.dom.objectList.listHandlers!.move("photo");
              await flush();
              const moved = worldOf(itemOf(a, "photo").geo);
              for (const view of later) commands.view("photo", view);
              expect(itemOf(a, "photo").view).toBe(later.at(-1) ?? "plane");
              expect(worldOf(itemOf(a, "photo").geo)).toEqual(moved);
              a.setAlignment(end);
              a.endVisit();
              await flush();
              expect(gap(viewpointInWorld(a, "photo"), stood).m).toBe(0);
              // The picture took the visit's correction.
              expect(
                worldOf(itemOf(a, "photo").geo).distanceTo(
                  moved.applyMatrix4(
                    new Matrix4()
                      .fromArray(end)
                      .multiply(new Matrix4().fromArray(tap).invert()),
                  ),
                ),
              ).toBeLessThan(1e-2);
            },
          ),
          { numRuns: 20 },
        );
      });

      // Why: the settle moves a station the visit started, and with it the
      // numbers of everything in its frame. An item that joined it with a
      // viewpoint from before the visit must not take that viewpoint along,
      // whether the visit placed the item or not.
      it.each(["placed in the visit too", "not placed in the visit"] as const)(
        "leaves such a viewpoint where it is when the item joined a station the settle moves: an item %s",
        async (how) => {
          const a = await withHostedTour([
            { ...hostedPhoto("photo"), viewpoint: VIEWPOINT } as TourObject,
          ]);
          a.setAlignment(yawAlignment(0, [60, 400, 0]));
          await a.placePin("Gate", [0, 0, 0]);
          if (how === "placed in the visit too") {
            a.setReticle([2, 0, 1]);
            a.dom.objectList.listHandlers!.move("photo");
            // The spot is in the pin's station: the Move asks.
            a.dom.objectList.listHandlers!.answer(false);
            await flush();
          }
          expect(
            a.ctx.tourDocument.entries().some((p) => p.object.id === "photo"),
          ).toBe(how === "placed in the visit too");
          const stood = viewpointInWorld(a, "photo");
          const home = joinFirst(a, "photo");
          const frame = () =>
            a.ctx.tourDocument.state().stations.find((s) => s.id === home)!;
          const before = frame().geo;
          // The change of station itself kept it (5 mm: two station frames
          // 60 m apart measure a degree of longitude differently).
          expect(gap(viewpointInWorld(a, "photo"), stood).m).toBeLessThan(5e-3);
          a.setAlignment(yawAlignment(30, [70, 401, 5]));
          a.endVisit();
          await flush();
          expect(
            worldOf(frame().geo).distanceTo(worldOf(before)),
          ).toBeGreaterThan(5);
          const off = gap(viewpointInWorld(a, "photo"), stood);
          expect(off.m).toBeLessThan(5e-3);
          expect(off.deg).toBeLessThan(1e-2);
        },
      );
    });

    // Why these tests matter: a move the creator did not mean is taken back
    // with one tap, and then nothing of it may be left: not the pose, not
    // where the settle re-poses the item from, not the moment it settles
    // at. Any of them left behind shows only after the visit's end, when
    // the item has moved again on its own.
    describe("the undo of a Move", () => {
      const byId = (a: ReturnType<typeof authoring>, id: string) =>
        a.ctx.tourDocument.objects().find((o) => o.object.id === id)!;

      /** The item after the visit's settle, with a Move and its undo in the
       *  middle of the visit or without them. The alignment differs at every
       *  step, and the extent grows by 15 m at each change, so with 20 m at
       *  the move the item's pick matures while the move stands. */
      async function settledItem(
        kind: "placed pin" | "hosted photo",
        extentM: number,
        changes: number,
        how: "settle alone" | "move and undo" | "dropped move",
      ) {
        const a = await withHostedTour([facing70Photo()]);
        const align = (metres: number, deg: number) => {
          a.setWalk(walked(metres));
          a.setAlignment(yawAlignment(deg, [deg / 3, 400, -deg / 5]));
          a.setZero(ZERO);
        };
        align(5, 0);
        let id = "photo";
        if (kind === "placed pin") {
          await a.placePin("Gate", [2, 0, -1]);
          id = a.ctx.tourDocument.entries()[0]!.object.id;
        }
        align(extentM, 7);
        // From 40 m on the item's pick is mature by now, and this later
        // alignment is one that only the move's own would take.
        align(extentM + 10, 31);
        const before = byId(a, id);
        if (how === "dropped move") {
          a.ctx.store.draftGate.hold(() => undefined);
        }
        if (how !== "settle alone") {
          a.setReticle([9, 0, 4]);
          a.dom.objectList.listHandlers!.move(id);
          await flush();
        }
        for (let i = 1; i <= changes; i += 1) {
          align(extentM + 15 * i, 7 + 11 * i);
        }
        if (how === "move and undo") {
          expect(byId(a, id).object.geo).not.toEqual(before.object.geo);
          expect(a.dom.undoButton.disabled).toBe(false);
          a.dom.undoButton.click();
          await flush();
          expect(logged(a, "tourAuthoring/objectMoveUndone")).toHaveLength(1);
        }
        if (how === "dropped move") {
          expect(a.ctx.store.draftGate.drop()).toBe(1);
          await flush();
          // The question is answered: the settle's own change is not to wait.
          a.ctx.store.draftGate.release();
          expect(logged(a, "tourAuthoring/objectMoved")).toEqual([]);
        }
        const back = byId(a, id);
        expect(back.object.geo).toEqual(before.object.geo);
        expect(back.placed?.placement).toEqual(before.placed?.placement);
        align(extentM + 75, -13);
        a.endVisit();
        await flush();
        return byId(a, id).object.geo;
      }
      const facing70Photo = (): TourObject => {
        const photo = hostedPhoto("photo");
        return { ...photo, geo: turnedGeo(photo.geo, 70) };
      };

      for (const kind of ["placed pin", "hosted photo"] as const) {
        for (const extentM of [20, 40, 80]) {
          for (const changes of [0, 1, 2, 3]) {
            it(`leaves the settle as if it had never been: a ${kind}, ${String(extentM)} m of GPS, ${String(changes)} alignment changes between`, async () => {
              expect(
                await settledItem(kind, extentM, changes, "move and undo"),
              ).toEqual(
                await settledItem(kind, extentM, changes, "settle alone"),
              );
            });
          }
        }
      }

      // Why: a move that waits for the draft question may never land, and
      // its item then settles at its own moment, not at that of a move the
      // document never took.
      it("leaves the settle as if it had never been when the Move waited and was dropped", async () => {
        expect(await settledItem("placed pin", 40, 2, "dropped move")).toEqual(
          await settledItem("placed pin", 40, 2, "settle alone"),
        );
      });

      // Why: a pin placed on 20 m of GPS and moved on 80 m already stands
      // where the visit's end settles it, so that settle can leave the Move
      // as the document's last step. Taken back in the next visit, it would
      // bring back the geo of the first tap, from 20 m of GPS, and no
      // settle corrects a placement of a visit that is over.
      it.each([
        "the visit ends",
        "a Finish ends it",
        "a hosted pin's visit ends",
        "a hosted pin's Move lands after the end",
        // The pin joins the hosted pin's station, so no station settles
        // with it and the visit's end can leave the Move the last step.
        "the visit of a pin placed into a standing station ends",
      ])("is offered in its own visit only: %s", async (how) => {
        const hosted = how.startsWith("a hosted pin");
        const joins = how.includes("into a standing station");
        const a = await withHostedTour(
          hosted
            ? [hostedPin("h1", "Gate")]
            : joins
              ? [hostedPin("h2", "Mill")]
              : [],
          memoryDraftStore(),
        );
        a.setWalk(walked(20));
        a.setAlignment(yawAlignment(7, [2, 400, -1]));
        a.setZero(ZERO);
        if (!hosted) await a.placePin("Gate", [2, 0, -1]);
        const { id } = a.ctx.tourDocument
          .objects()
          .find((o) => o.object.id !== "h2")!.object;
        expect(a.ctx.tourDocument.manifest()?.stations).toHaveLength(1);
        a.setWalk(walked(80));
        a.setAlignment(yawAlignment(31, [9, 400, -5]));
        a.setZero(ZERO);
        const lands = how.endsWith("lands after the end");
        if (lands) a.ctx.store.draftGate.hold(() => undefined);
        a.setReticle([9, 0, 4]);
        a.dom.objectList.listHandlers!.move(id);
        await flush();
        expect(a.dom.undoLabel.textContent).toBe(
          lands ? "Undo" : 'Undo: move "Gate"',
        );
        const moved = byId(a, id).object.geo;
        if (how === "a Finish ends it") {
          a.dom.finishButton.click();
          await finished(a.ctx);
        } else {
          a.endVisit();
        }
        if (lands) a.ctx.store.draftGate.release();
        await flush();
        // The premise: the visit's end moved nothing after the Move (a
        // Finish reads it back from the zip, rounded).
        const settled = byId(a, id).object.geo;
        const driftDeg = lands ? 0 : Math.abs(settled.lat - moved.lat);
        expect(driftDeg).toBeLessThan(1e-10);
        a.beginVisit();
        await flush();
        expect(a.dom.undoLabel.textContent).toBe("Undo");
        expect(a.dom.undoButton.disabled).toBe(true);
      });

      // Why: a scan in AR opens a tour whose draft is undecided, and the Move
      // of an item from its file waits. The visit's settle does not see that
      // item, so without its own settle it stays where the tap put it, by the
      // first metres of GPS, for good.
      it("a hosted pin's Move that waited stands where the settle puts one that did not wait", async () => {
        const movedAt = async (waits: boolean) => {
          const a = await withHostedTour(
            [hostedPin("h1", "Gate"), hostedPin("h2", "Mill", 40, 30)],
            memoryDraftStore(),
          );
          a.setAlignment(yawAlignment(7, [2, 400, -1]));
          if (waits) a.ctx.store.draftGate.hold(() => undefined);
          a.setReticle([9, 0, 4]);
          a.dom.objectList.listHandlers!.move("h1");
          await flush();
          a.setAlignment(yawAlignment(20, [15, 401, -8]));
          a.endVisit();
          expect(a.ctx.store.draftGate.waiting()).toBe(waits);
          a.ctx.store.draftGate.release();
          await flush();
          // The outcome follows the draft's writes.
          await flush();
          const late = a
            .settledLogs()
            .filter((l) => l.payload.trigger === "late-arrival")
            .flatMap((l) => l.payload.objects.map((o) => o.geo));
          return {
            late,
            geo: byId(a, "h1").object.geo,
            other: byId(a, "h2").object.geo,
            stations: a.ctx.tourDocument.state().stations.map((s) => s.geo),
            note: a.dom.objectList.lastModel?.note,
          };
        };
        const waited = await movedAt(true);
        const direct = await movedAt(false);
        expect(
          worldOf(waited.geo).distanceTo(worldOf(direct.geo)),
        ).toBeLessThan(1e-3);
        expect(waited.stations).toHaveLength(direct.stations.length);
        waited.stations.forEach((geo, i) => {
          expect(
            worldOf(geo).distanceTo(worldOf(direct.stations[i]!)),
          ).toBeLessThan(1e-3);
        });
        expect(waited.other).toEqual(direct.other);
        // Once in the recording, and said as any Move is.
        expect(direct.late).toEqual([]);
        expect(waited.late).toEqual([waited.geo]);
        expect(waited.note).toMatch(/^Moved "Gate" to the ring - /);
      });

      // Why: "Delete it" may be answered after the visit. The change that
      // waited lands then, behind the deletion, and its late settle writes
      // the same item once more. The draft must end with that last position:
      // the deletion taking either write, or the first write landing last,
      // would bring the item back wrong, or not at all, after a reload.
      it.each(["a move of an item the old draft has", "a new pin"])(
        "%s, waiting for Delete it, is in the draft where its late settle put it",
        async (what) => {
          const store = memoryDraftStore();
          const file = [
            hostedPin("h1", "Gate"),
            hostedPin("h2", "Mill", 40, 30),
          ];
          const before = await withHostedTour(file, store);
          before.dom.objectList.listHandlers!.editText("h1", "Old draft");
          await flush();
          before.endVisit();

          const a = await withHostedTour(file, store);
          expect(a.ctx.store.draftGate.holding()).toBe(true);
          a.setAlignment(yawAlignment(7, [2, 400, -1]));
          const known = new Set(
            a.ctx.tourDocument.objects().map((o) => o.object.id),
          );
          if (what === "a new pin") {
            await a.placePin("New", [9, 0, 4]);
          } else {
            a.setReticle([9, 0, 4]);
            a.dom.objectList.listHandlers!.move("h1");
            await flush();
          }
          const tapped = a.ctx.tourDocument.objects().map((o) => o.object.geo);
          a.setAlignment(yawAlignment(20, [15, 401, -8]));
          a.endVisit();
          await flush();
          expect(a.ctx.store.draftGate.waiting()).toBe(true);
          a.dom.draftDiscard.click();
          await flush();
          await flush();
          expect(a.ctx.store.draftGate.holding()).toBe(false);

          const id =
            what === "a new pin"
              ? a.ctx.tourDocument
                  .objects()
                  .map((o) => o.object.id)
                  .find((o) => !known.has(o))!
              : "h1";
          const stands = byId(a, id).object;
          expect(tapped).not.toContainEqual(stands.geo);
          expect(
            a.settledLogs().filter((l) => l.payload.trigger === "late-arrival"),
          ).toHaveLength(1);
          const draft = (await readDraft(store))?.draft;
          expect(draft?.objects.map((o) => [o.id, o.geo])).toEqual([
            [id, stands.geo],
          ]);
          expect(JSON.stringify(draft?.objects)).not.toContain("Old draft");
        },
      );

      // Why: the visit's end settles what stands then, so an item deleted
      // before it keeps the position of the tap, from 20 m of GPS. An Undo
      // that comes after that end would bring it back there for good, metres
      // off, with nothing left to correct it.
      it.each([
        ["a pin placed in the visit", false],
        ["a hosted pin moved in the visit", false],
        ["a pin whose waiting delete lands after the visit", false],
        ["a pin whose delete is written after the visit", false],
        ["a hosted pin the visit did not touch", true],
      ])("the undo of a delete, after the visit: %s", async (what, stays) => {
        const hosted = what.startsWith("a hosted pin");
        const slow = slowDraftStore();
        const a = await withHostedTour(
          hosted ? [hostedPin("h1", "Gate")] : [],
          slow.store,
        );
        await slow.release();
        a.setWalk(walked(20));
        a.setAlignment(yawAlignment(7, [2, 400, -1]));
        a.setZero(ZERO);
        if (!hosted) await a.placePin("Gate", [2, 0, -1]);
        const { id } = a.ctx.tourDocument.objects()[0]!.object;
        const { listHandlers } = a.dom.objectList;
        if (what.includes("moved")) {
          a.setReticle([9, 0, 4]);
          listHandlers!.move(id);
        }
        await slow.release();
        a.setWalk(walked(80));
        a.setAlignment(yawAlignment(31, [9, 400, -5]));
        a.setZero(ZERO);
        const lands = what.includes("waiting delete");
        if (lands) a.ctx.store.draftGate.hold(() => undefined);
        listHandlers!.remove(id);
        if (!what.includes("written after")) await slow.release();
        const offered = 'Undo: delete "Gate"';
        // In its visit it is offered: the item then settles with the rest.
        // One that waits has not happened: the last step is the placing.
        expect(a.dom.undoLabel.textContent).toBe(
          lands ? 'Undo: placing the pin "Gate"' : offered,
        );
        a.endVisit();
        if (lands) a.ctx.store.draftGate.release();
        await flush();
        await slow.release();
        expect(a.ctx.tourDocument.objects()).toEqual([]);
        // The page's own Undo, beside the outcome of a late write.
        expect(a.dom.objectList.lastModel?.undo).toBeNull();
        a.beginVisit();
        await flush();
        expect(a.dom.undoLabel.textContent).toBe(stays ? offered : "Undo");
        expect(a.dom.undoButton.disabled).toBe(!stays);
        if (!stays) return;
        a.dom.undoButton.click();
        await slow.release();
        expect(byId(a, id).object.geo).toEqual(hostedPin("h1", "Gate").geo);
      });

      it("is offered by name, taken back from the strip, said and logged; any later step withdraws it", async () => {
        const a = await withHostedTour(
          [hostedPin("h1", "Gate"), hostedPin("h2", "Mill")],
          memoryDraftStore(),
        );
        const list = a.dom.objectList;
        const before = byId(a, "h1").object;
        a.setReticle([9, 0, 4]);
        list.listHandlers!.move("h1");
        await flush();
        const after = byId(a, "h1").object;
        expect(a.dom.undoLabel.textContent).toBe('Undo: move "Gate"');
        a.dom.undoButton.click();
        await flush();
        expect(byId(a, "h1").object.geo).toEqual(before.geo);
        expect(list.lastModel?.note).toBe('"Gate" is back where it stood.');
        expect(a.dom.undoLabel.textContent).toBe("Undo");
        const log = logged(a, "tourAuthoring/objectMoveUndone");
        expect(log).toHaveLength(1);
        expect(log[0]!.payload).toMatchObject({
          before: { id: "h1", geo: after.geo },
          after: { id: "h1", geo: before.geo },
          arVisitIndex: a.ctx.arSessionGeneration,
        });

        list.listHandlers!.move("h1");
        await flush();
        expect(a.dom.undoButton.disabled).toBe(false);
        list.listHandlers!.editText("h2", "Later");
        await flush();
        expect(a.dom.undoButton.disabled).toBe(true);
        expect(a.dom.undoLabel.textContent).toBe("Undo");
      });

      // Why: the document has the undo before the scene is drawn. An error
      // of the drawing must not take the outcome away, least of all that the
      // undo has no backup copy.
      it.each([
        [false, /^"Gate 2" is back where it stood\.$/],
        [true, /^"Gate 2" is back where it stood, but this device could not/],
      ])(
        "is said though the scene cannot be drawn (backup refused: %s)",
        async (refuse, said) => {
          const slow = slowDraftStore();
          const a = await withHostedTour([hostedPin("h1", "Gate")], slow.store);
          await slow.release();
          // An edited one: its undone Move writes its record again.
          a.dom.objectList.listHandlers!.editText("h1", "Gate 2");
          await slow.release();
          a.setReticle([9, 0, 4]);
          a.dom.objectList.listHandlers!.move("h1");
          await flush();
          await slow.release();
          slow.mode.refuse = refuse;
          a.drawing.fails = () => {
            throw new Error("the scene is gone");
          };
          const spy = vi
            .spyOn(console, "error")
            .mockImplementation(() => undefined);
          a.dom.undoButton.click();
          a.drawing.fails = () => undefined;
          expect(spy, "the error is logged").toHaveBeenCalled();
          spy.mockRestore();
          await slow.release();
          expect(a.dom.objectList.lastModel?.note).toMatch(said);
          expect(a.dom.undoLabel.textContent).toBe("Undo");
        },
      );

      // Why: the async-UI rule. The chip runs until the draft's writes
      // landed, a refused write is said, and the move's own outcome,
      // arriving after the undo, must not claim that the item moved.
      it("says when its backup failed, and a Move's late outcome does not overwrite it", async () => {
        const slow = slowDraftStore();
        const a = await withHostedTour([hostedPin("h1", "Gate")], slow.store);
        await slow.release();
        const list = a.dom.objectList;
        list.listHandlers!.editText("h1", "Gate 2");
        await slow.release();
        const notes: string[] = [];
        const draw = list.render.bind(list);
        list.render = (model: ObjectListModel) => {
          notes.push(model.note);
          draw(model);
        };
        a.setReticle([9, 0, 4]);
        list.listHandlers!.move("h1");
        await flush();
        slow.mode.refuse = true;
        a.dom.undoButton.click();
        await flush();
        expect(a.dom.undoLabel.textContent).toBe("Undoing…");
        await slow.release();
        await slow.release();
        expect(a.dom.undoLabel.textContent).toBe("Undo");
        expect(list.lastModel?.note).toMatch(
          /^"Gate 2" is back where it stood, but this device could not save a backup copy/,
        );
        expect(notes.filter((n) => n.startsWith("Moved"))).toEqual([]);
      });

      // Why: a change that waits for the draft question carries the item as
      // it stood. A second one of the same item would write over the first
      // once both are let through, or say that it saved an item that the
      // first deleted, so the row's actions wait with it.
      for (const [first, busy] of [
        ["editText", "Saving…"],
        ["move", "Moving…"],
        ["remove", "Deleting…"],
      ] as const) {
        for (const answer of ["release", "drop"] as const) {
          it(`a row whose ${first} waits is locked until the answer (${answer})`, async () => {
            const a = await withHostedTour(
              [hostedPin("h1", "Gate"), hostedPin("h2", "Mill")],
              memoryDraftStore(),
            );
            const list = a.dom.objectList;
            /** Tapped in AR, where only the selected item has a row. */
            const row = () => {
              a.pick.fn = (targets) => (targets.has("h1") ? "h1" : null);
              a.setup.selectInView(null);
              return list.lastModel!.rows.map((r) => [r.enabled, r.busy]);
            };
            expect(row()).toEqual([[true, null]]);
            a.setReticle([9, 0, 4]);
            a.ctx.store.draftGate.hold(() => undefined);
            list.listHandlers![first]("h1", "Later");
            await flush();
            expect(row()).toEqual([[false, busy]]);
            a.ctx.store.draftGate[answer]();
            const gone = first === "remove" && answer === "release";
            await vi.waitFor(() => {
              expect(row()).toEqual(gone ? [] : [[true, null]]);
            });
          });
        }
      }

      // Why: "Saved" said of a text that Restore or "Not now" dropped sends
      // the creator home without it, and a recording that holds it replays
      // work the tour never had.
      for (const { action, log, dropped, landed, undo } of [
        {
          action: "editText",
          log: "tourAuthoring/objectEdited",
          dropped: 'The text of "Gate" was not changed.',
          landed: /^Saved "Later" - /,
          undo: "Undo",
        },
        {
          action: "remove",
          log: "tourAuthoring/objectDeleted",
          dropped: '"Gate" was not deleted.',
          landed: /^Deleted "Gate" - it leaves the zip/,
          undo: 'Undo: delete "Gate"',
        },
      ] as const) {
        it(`${action}: says that one that waited and was dropped was not made, and logs one only when it lands`, async () => {
          const a = await withHostedTour(
            [hostedPin("h1", "Gate"), hostedPin("h2", "Mill")],
            memoryDraftStore(),
          );
          const list = a.dom.objectList;
          const { draftGate } = a.ctx.store;
          draftGate.hold(() => undefined);
          list.listHandlers![action]("h1", "Later");
          await flush();
          expect(a.dom.undoLabel.textContent).toBe("Undo");
          draftGate.drop();
          await flush();
          expect(list.lastModel?.note).toBe(dropped);
          expect(a.dom.undoLabel.textContent).toBe("Undo");
          expect(logged(a, log)).toEqual([]);

          list.listHandlers![action]("h1", "Later");
          await flush();
          expect(logged(a, log)).toEqual([]);
          draftGate.release();
          await vi.waitFor(() => expect(list.lastModel?.note).toMatch(landed));
          expect(logged(a, log)).toHaveLength(1);
          expect(a.dom.undoLabel.textContent).toBe(undo);
        });
      }

      it("a delete that landed before another waiting change offers no Undo: it would take back the other", async () => {
        const a = await withHostedTour(
          [hostedPin("h1", "Gate"), hostedPin("h2", "Mill")],
          memoryDraftStore(),
        );
        const { draftGate } = a.ctx.store;
        draftGate.hold(() => undefined);
        a.dom.objectList.listHandlers!.remove("h1");
        a.dom.objectList.listHandlers!.editText("h2", "Later");
        await flush();
        draftGate.release();
        await vi.waitFor(() =>
          expect(logged(a, "tourAuthoring/objectEdited")).toHaveLength(1),
        );
        await flush();
        expect(logged(a, "tourAuthoring/objectDeleted")).toHaveLength(1);
        expect(a.ctx.tourDocument.objects().map((o) => o.object.id)).toEqual([
          "h2",
        ]);
        expect(a.dom.undoLabel.textContent).toBe("Undo");
        expect(a.dom.objectList.lastModel?.undo).toBeNull();
      });

      // Why: what waited together lands together, and a Move that lands after
      // its visit is settled then, which is one more step of the tour. The
      // creator made no change after the last one that waited: its outcome is
      // theirs to read. A delete then offers no Undo: the tour's last step is
      // the settle, and taken back it leaves the moved item at the place of the
      // tap, metres off.
      describe("a change that waited with a Move of a visit that is over", () => {
        async function landed(second: "remove" | "move", first = "a Move") {
          const a = await withHostedTour(
            [
              hostedPin("h1", "Gate"),
              hostedPin("h2", "Mill", 40, 30),
              hostedPin("h3", "Oak", 8, 3),
            ],
            memoryDraftStore(),
          );
          a.setAlignment(yawAlignment(7, [2, 400, -1]));
          const { draftGate } = a.ctx.store;
          const list = a.dom.objectList;
          draftGate.hold(() => undefined);
          a.setReticle([9, 0, 4]);
          if (first === "a placement") await a.placePin("New", [5, 0, 1]);
          else list.listHandlers!.move("h1");
          if (first === "two Moves") {
            a.setReticle([7, 0, 1]);
            list.listHandlers!.move("h3");
          }
          a.setReticle([38, 0, 28]);
          list.listHandlers![second]("h2");
          await flush();
          a.setAlignment(yawAlignment(20, [15, 401, -8]));
          a.endVisit();
          const revision = a.ctx.tourDocument.revision();
          draftGate.release();
          await flush();
          await flush();
          const steps = a.ctx.tourDocument.revision() - revision;
          return { a, list, steps };
        }

        // Why: the scene is drawn as a change lands. An error there must not
        // leave the row on its busy label for good, nor cost the item its
        // settle: it would keep the place of the tap, metres off, unsaid.
        it.each([
          ["move", /^Moved "Gate" to the ring/],
          ["remove", /^Deleted "Gate" - /],
          ["editText", /^Saved "Later"/],
        ] as const)(
          "an error as a %s lands is logged, and the row is free",
          async (action, said) => {
            const settledAt = async (fails: boolean) => {
              const a = await withHostedTour(
                [hostedPin("h1", "Gate"), hostedPin("h2", "Mill", 40, 30)],
                memoryDraftStore(),
              );
              a.setAlignment(yawAlignment(7, [2, 400, -1]));
              const { draftGate } = a.ctx.store;
              draftGate.hold(() => undefined);
              a.setReticle([9, 0, 4]);
              a.dom.objectList.listHandlers![action]("h1", "Later");
              a.setAlignment(yawAlignment(20, [15, 401, -8]));
              a.endVisit();
              // The next visit has a scene, where the previews are drawn.
              a.beginVisit();
              await flush();
              const errors: unknown[][] = [];
              const spy = vi
                .spyOn(console, "error")
                .mockImplementation((...args: unknown[]) => {
                  errors.push(args);
                });
              const { size } = a.ctx.placedPreviews;
              expect(size, "drawn").toBe(2);
              let thrown = 0;
              if (fails) {
                a.drawing.fails = () => {
                  if (thrown > 0) return;
                  thrown += 1;
                  throw new Error("the scene is gone");
                };
              }
              draftGate.release();
              await flush();
              await flush();
              spy.mockRestore();
              expect(thrown).toBe(fails ? 1 : 0);
              expect(errors.length > 0).toBe(fails);
              a.pick.fn = (targets) => (targets.has("h1") ? "h1" : null);
              const { note } = a.dom.objectList.lastModel!;
              a.setup.selectInView(null);
              const { rows } = a.dom.objectList.lastModel!;
              return {
                note,
                busy: rows.filter((r) => r.busy !== null),
                geo: a.ctx.tourDocument
                  .objects()
                  .find((o) => o.object.id === "h1")?.object.geo,
              };
            };
            const failed = await settledAt(true);
            expect(failed).toEqual(await settledAt(false));
            expect(failed.note).toMatch(said);
            expect(failed.busy).toEqual([]);
          },
        );

        // Why: a scene that fails at every draw must not cost a landed item its
        // settle, nor have the creator told that it stands uncorrected when
        // it was settled.
        it.each(["a Move", "a placement"])(
          "a scene that throws at every draw: %s is settled, and not called uncorrected",
          async (what) => {
            const settled = async (broken: boolean) => {
              const a = await withHostedTour(
                [
                  hostedPin("h1", "Gate"),
                  hostedPin("h2", "Mill", 40, 30),
                  hostedPin("h3", "Oak", 8, 3),
                ],
                memoryDraftStore(),
              );
              a.setAlignment(yawAlignment(7, [2, 400, -1]));
              const { draftGate } = a.ctx.store;
              draftGate.hold(() => undefined);
              if (what === "a placement") await a.placePin("New", [9, 0, 4]);
              else {
                a.setReticle([9, 0, 4]);
                a.dom.objectList.listHandlers!.move("h1");
              }
              // Drawn again as they land, one by each draw that throws.
              for (const id of ["h2", "h3"]) {
                const { object } = byId(a, id);
                a.ctx.tourDocument.edit(
                  { ...object, caption: "Later" } as TourObject,
                  "a text",
                );
              }
              a.setAlignment(yawAlignment(20, [15, 401, -8]));
              a.endVisit();
              a.beginVisit();
              await flush();
              expect(a.ctx.placedPreviews.size, "drawn").toBe(3);
              let thrown = 0;
              if (broken) {
                a.drawing.fails = () => {
                  thrown += 1;
                  throw new Error("the scene is gone");
                };
              }
              const spy = vi
                .spyOn(console, "error")
                .mockImplementation(() => undefined);
              draftGate.release();
              await flush();
              await flush();
              const errors = spy.mock.calls.length;
              spy.mockRestore();
              expect(errors > 0).toBe(broken);
              const item = a.ctx.tourDocument
                .objects()
                .map((o) => o.object)
                .find((o) =>
                  what === "a placement"
                    ? o.kind === "shortText" && o.caption === "New"
                    : o.id === "h1",
                )!;
              return {
                thrown,
                geo: item.geo,
                uncorrected: /could not be corrected/.test(
                  a.ctx.placementNote ?? "",
                ),
              };
            };
            const broken = await settled(true);
            // The landing's own draw, and the late settle's.
            expect(broken.thrown).toBeGreaterThan(1);
            expect(broken).toEqual({
              ...(await settled(false)),
              thrown: broken.thrown,
            });
            expect(broken.uncorrected).toBe(false);
          },
        );

        // Why: the scene can fail at the tap already. The change is made or
        // waits all the same, and somebody has to follow it to its end.
        it.each([
          ["move", true, /^Moved "Gate" to the ring/],
          ["move", false, /^Moved "Gate", but this device could not/],
          ["editText", false, /^Changed to "Later", but this device could not/],
        ] as const)(
          "an error at the tap of a %s (waits: %s) leaves its outcome and its settle",
          async (action, waits, said) => {
            const ended = async (broken: boolean) => {
              const slow = slowDraftStore();
              const a = await withHostedTour(
                [hostedPin("h1", "Gate"), hostedPin("h2", "Mill", 40, 30)],
                slow.store,
              );
              await slow.release();
              a.setAlignment(yawAlignment(7, [2, 400, -1]));
              const { draftGate } = a.ctx.store;
              if (waits) {
                a.ctx.tourDocument.edit(
                  hostedPin("h2", "Mill 2", 40, 30),
                  "it",
                );
                draftGate.hold(() => undefined);
              }
              a.setReticle([9, 0, 4]);
              let draws = 0;
              a.drawing.fails = () => {
                draws += 1;
                if (broken) throw new Error("the scene is gone");
              };
              const spy = vi
                .spyOn(console, "error")
                .mockImplementation(() => undefined);
              a.dom.objectList.listHandlers![action]("h1", "Later");
              spy.mockRestore();
              expect(draws, "the drawings are looked through at the tap").toBe(
                1,
              );
              a.drawing.fails = () => undefined;
              if (waits) {
                a.setAlignment(yawAlignment(20, [15, 401, -8]));
                a.endVisit();
                draftGate.release();
              } else slow.mode.refuse = true;
              await flush();
              await slow.release();
              const { geo } = byId(a, "h1").object;
              const undo = a.dom.undoLabel.textContent;
              return { note: a.dom.objectList.lastModel?.note, geo, undo };
            };
            const broken = await ended(true);
            expect(broken.note).toMatch(said);
            expect(broken).toEqual(await ended(false));
          },
        );

        it("a second Move: its outcome is said", async () => {
          const { list, steps } = await landed("move");
          expect(steps, "each Move and its settle").toBe(4);
          expect(list.lastModel?.note).toMatch(/^Moved "Mill" to the ring/);
        });

        it.each([
          ["a Move", 3],
          ["two Moves", 5],
          ["a placement", 3],
        ])("a delete after %s: said, with no Undo", async (first, count) => {
          const { a, list, steps } = await landed("remove", first);
          // The premise: the settle came after the delete.
          expect(steps).toBe(count);
          expect(list.lastModel?.note).toMatch(/^Deleted "Mill" - /);
          expect(list.lastModel?.undo).toBeNull();
          expect(a.dom.undoLabel.textContent).toBe("Undo");
          const revision = a.ctx.tourDocument.revision();
          list.listHandlers!.undo();
          a.dom.undoButton.click();
          await flush();
          expect(a.ctx.tourDocument.revision()).toBe(revision);
        });
      });

      it("says a Move that waited and was dropped was not made, and logs and offers one that lands only then", async () => {
        const a = await withHostedTour(
          [hostedPin("h1", "Gate")],
          memoryDraftStore(),
        );
        const list = a.dom.objectList;
        const { draftGate } = a.ctx.store;
        draftGate.hold(() => undefined);
        a.setReticle([9, 0, 4]);
        list.listHandlers!.move("h1");
        await flush();
        expect(a.dom.undoButton.disabled).toBe(true);
        draftGate.drop();
        await flush();
        expect(list.lastModel?.note).toBe('"Gate" was not moved.');
        expect(a.dom.undoButton.disabled).toBe(true);

        list.listHandlers!.move("h1");
        await flush();
        expect(logged(a, "tourAuthoring/objectMoved")).toEqual([]);
        draftGate.release();
        await vi.waitFor(() =>
          expect(list.lastModel?.note).toMatch(/^Moved "Gate" to the ring/),
        );
        expect(logged(a, "tourAuthoring/objectMoved")).toHaveLength(1);
        expect(a.dom.undoLabel.textContent).toBe('Undo: move "Gate"');
      });
    });

    // Why: window.confirm does not exist in an XR session, so AR's question
    // stands in the list, and while it stands nothing may be half applied:
    // a reload then finds the pin where it was. Each way out has its end
    // state: Yes, No, and a tour or a selection that moved on under it.
    describe("a Move into another station's circle", () => {
      const stationOfH1 = (a: Awaited<ReturnType<typeof withHostedTour>>) =>
        a.ctx.tourDocument.objects().find((o) => o.object.id === "h1")?.object
          .station;

      async function asked() {
        const a = await withHostedTour(
          [hostedPin("h1", "Gate")],
          memoryDraftStore(),
        );
        await a.mint();
        await a.placePin("Tower", [100, 0, 0]);
        const list = a.dom.objectList;
        const home = stationOfH1(a);
        const revision = a.ctx.tourDocument.state().revision;
        a.pick.fn = () => "h1";
        a.setup.selectInView(null);
        a.setReticle([102, 0, 2]);
        list.listHandlers!.move("h1");
        await flush();
        return { a, list, home, revision };
      }

      it("asks and writes nothing until the answer", async () => {
        const { a, list, revision } = await asked();
        expect(list.lastModel?.question?.text).toContain("Change");
        expect(a.ctx.tourDocument.state().revision).toBe(revision);
        const row = list.lastModel!.rows.find((r) => r.busy !== null);
        expect(row?.busy).toBe("Asking…");
        // Its other actions, Close and Delete among them, wait for the
        // answer: the question names this pin.
        expect(row?.enabled).toBe(false);
        expect(
          logged(a, "tourAuthoring/objectMoved").filter(
            (e) => e.payload["id"] === "h1",
          ),
        ).toEqual([]);
      });

      it("changes the station on a yes, in one step, and says so", async () => {
        const { a, list, home, revision } = await asked();
        list.listHandlers!.answer(true);
        await flush();
        expect(list.lastModel?.question).toBeNull();
        expect(stationOfH1(a)).not.toBe(home);
        expect(a.ctx.tourDocument.state().revision).toBe(revision + 1);
        expect(list.lastModel?.note).toMatch(/is now in /);
      });

      it("keeps its station on a no, where the reticle put it, and says so", async () => {
        const { a, list, home, revision } = await asked();
        list.listHandlers!.answer(false);
        await flush();
        expect(stationOfH1(a)).toBe(home);
        expect(a.ctx.tourDocument.state().revision).toBe(revision + 1);
        expect(list.lastModel?.note).toMatch(/outside its circle/);
      });

      it("withdraws the Move, unwritten, when the selection or the tour moves on", async () => {
        const first = await asked();
        first.a.pick.fn = () => null;
        first.a.setup.selectInView(null);
        expect(first.list.lastModel?.question).toBeNull();
        expect(first.a.ctx.tourDocument.state().revision).toBe(first.revision);

        const second = await asked();
        const h1 = second.a.ctx.tourDocument
          .objects()
          .find((o) => o.object.id === "h1")!.object;
        second.a.ctx.tourDocument.edit(
          { ...h1, caption: "Renamed" } as typeof h1,
          "a text",
        );
        second.list.listHandlers!.answer(true);
        await flush();
        expect(stationOfH1(second.a)).toBe(second.home);
        expect(second.list.lastModel?.note).toMatch(/was not moved/);
      });
    });

    // Why these tests matter: a finger writes with one touch, over a camera
    // picture, what the desktop asks a mouse for. What the finger let go of
    // must be what is drawn, what is stored and what the visit's end makes
    // of it; one tap on Undo must leave nothing of it; and a refused edit
    // must say so and leave the item where it was, or the creator walks off
    // believing in a pose that nobody keeps.
    describe("a finger's edit of an item", () => {
      const GROUND = { groundY: -0.4, edgeM: 0 };
      type Authoring = Awaited<ReturnType<typeof withHostedTour>>;
      const entryOf = (a: Authoring, id: string) =>
        a.ctx.tourDocument.objects().find((o) => o.object.id === id)!;
      const note = (a: Authoring) => a.dom.objectList.lastModel?.note;
      const poseOf = (a: Authoring, id: string) =>
        overGround(itemIn(a, id), GROUND);

      /** The page's own wiring of the edit commands. */
      const commandsOf = (a: Authoring, reports: string[]) =>
        createArEditCommands({
          ctx: a.ctx,
          log: (action) => {
            a.dispatched.push(action);
          },
          report: (r) => {
            reports.push(r.text);
          },
          written: async (writes, outcome) => {
            const ok = await writes;
            const { text } = outcome(ok);
            if (text !== "") reports.push(text);
            return ok;
          },
          changed: a.setup.gestures.changed,
          pictureKept: a.setup.gestures.pictureKept,
          offerUndo: a.setup.gestures.offerUndo,
        });

      /** The page's own wiring of the writer, as short as it gets. */
      function writerOf(a: Authoring) {
        const { gestures } = a.setup;
        const reports: string[] = [];
        const commands = commandsOf(a, reports);
        const write = createArGestureWriter({ host: gestures, commands });
        return {
          reports,
          write: (id: string, edit: ArEdit) => write(id, edit, GROUND),
        };
      }

      /** One edit of each kind, by an amount that shows. */
      const EDITS = {
        move: (p: ArItemPose): ArEdit => ({
          kind: "move",
          x: p.x + 3,
          z: p.z - 5,
        }),
        turn: (p: ArItemPose): ArEdit => ({
          kind: "turn",
          headingDeg: (p.headingDeg + 200) % 360,
        }),
        lift: (p: ArItemPose): ArEdit => ({
          kind: "lift",
          liftM: p.liftM + 0.7,
        }),
        size: (p: ArItemPose): ArEdit => ({ kind: "size", sizeM: p.sizeM * 2 }),
      } as const;
      const KINDS = ["move", "turn", "lift", "size"] as const;
      const NAMED = {
        move: "move the photo",
        turn: "turn the photo",
        lift: "change the height of the photo",
        size: "the width of a photo",
      } as const;

      const align = (a: Authoring, metres: number, deg: number) => {
        a.setWalk(walked(metres));
        a.setAlignment(yawAlignment(deg, [deg / 3, 400, -deg / 5]));
        a.setZero(ZERO);
      };

      /** A photo of the opened file, or one placed in this visit's
       *  odometry, in a visit under way; with a stored code or without. */
      async function withPhoto(
        how: { placed?: boolean; code?: boolean } = {},
        store?: DraftFileStore,
        photo: TourObject = hostedPhoto("photo"),
      ) {
        const a = await withHostedTour(
          [{ ...photo, geo: turnedGeo(photo.geo, 70) }],
          store,
        );
        (
          a.ctx.session as unknown as { loadContentEntry: () => Promise<Blob> }
        ).loadContentEntry = () => Promise.resolve(new Blob(["jpeg"]));
        if (how.code === true) {
          align(a, 60, 5);
          await a.mint();
          a.endVisit();
          await flush();
          a.beginVisit();
          await flush();
          align(a, 60, 40);
          a.seeTheCode();
          await flush();
        } else align(a, 40, 5);
        if (how.placed === true) {
          a.setReticle([1, 0.2, 2]);
          a.dom.objectList.listHandlers!.move("photo");
          await flush();
        }
        a.setup.selectInView(null);
        return a;
      }
      // Why: the item must not jump when a finger takes it.
      it.each([
        { placed: false, code: false },
        { placed: true, code: false },
        { placed: false, code: true },
        { placed: true, code: true },
      ])(
        "gives the finger the item where the scene draws it (placed in this visit: $placed, a stored code: $code)",
        async (how) => {
          const a = await withPhoto(how, undefined, hostedPin("photo", "Gate"));
          expect(entryOf(a, "photo").placed?.placement !== undefined).toBe(
            how.placed,
          );
          expectHeldWhereDrawn(a, "Gate");
        },
      );

      // Why: how deep an item stands is told by one number of its record. The
      // ring, an Undo and the visit's end each write that record anew.
      it("keeps how deep an item stands in the ground: moved to the ring, taken back, settled", async () => {
        const a = await withPhoto({ placed: true });
        const { write } = writerOf(a);
        const depth = () => entryOf(a, "photo").object.groundM;
        const lift = (liftM: number) => write("photo", { kind: "lift", liftM });
        expect(lift(-0.3)).toBe("written");
        expect(depth()).toBeCloseTo(0.3, 9);
        a.setReticle([4, 1, 2]);
        a.dom.objectList.listHandlers!.move("photo");
        await flush();
        expect(depth()).toBeCloseTo(0.3, 9);
        // The ring lies on the ground, so its foot is that far under it.
        expect(itemIn(a, "photo").foot.y).toBeCloseTo(1 - 0.3, 6);
        // Drawn three times as large by its folder it is three times as deep.
        const tour = a.ctx.tourDocument.manifest()!;
        const manifest = vi
          .spyOn(a.ctx.tourDocument, "manifest")
          .mockReturnValue({
            ...tour,
            stations: tour.stations.map((s) => ({
              ...s,
              children: [
                { id: "f", kind: "folder", scale: 3, children: s.children },
              ],
            })) as unknown as typeof tour.stations,
          });
        a.dom.objectList.listHandlers!.move("photo");
        manifest.mockRestore();
        await flush();
        expect(itemIn(a, "photo").foot.y).toBeCloseTo(1 - 0.9, 6);
        expect(depth()).toBeCloseTo(0.3, 9);
        expect(lift(0)).toBe("written");
        expect(depth()).toBeUndefined();
        expect(a.ctx.tourDocument.undo().kind).toBe("undone");
        expect(depth()).toBeCloseTo(0.3, 9);
        a.endVisit();
        await flush();
        expect(depth()).toBeCloseTo(0.3, 9);
      });

      // Why: an arrow lies on the ground, so an item switched to it comes up
      // out of the ground. One placed in this visit stands where the visit put
      // it: raised in its record alone it stays drawn under the ground, and
      // the visit's end writes that low height for every visitor.
      it.each([
        { placed: true, turned: false },
        { placed: false, turned: false },
        { placed: false, turned: true },
      ])(
        "raises an item onto its ground for a view that lies on it (placed in this visit: $placed, turned at its place: $turned)",
        async ({ placed, turned }) => {
          const pin = hostedPin("photo", "Gate");
          const a = await withPhoto({ placed }, undefined, pin);
          const { write } = writerOf(a);
          if (turned) write("photo", EDITS.turn(poseOf(a, "photo")));
          await flush();
          // Pushed in until its foot is 0.3 m under the ground.
          const groundY = itemIn(a, "photo").foot.y - 0.2;
          const lift = { liftM: -0.5, groundM: 0.3 };
          a.setup.gestures.editPose("photo", lift, "lift");
          await flush();
          const height = () => itemIn(a, "photo").foot.y;
          const alt = () => entryOf(a, "photo").object.geo.alt;
          const low = alt();
          expect(height()).toBeCloseTo(groundY - 0.3, 3);
          commandsOf(a, []).view("photo", "ground");
          await flush();
          expect(entryOf(a, "photo").object.groundM).toBeUndefined();
          expect(height()).toBeCloseTo(groundY, 3);
          expect(alt()).toBeCloseTo(low + 0.3, 3);
          expect(a.ctx.tourDocument.undo().kind).toBe("undone");
          expect(height()).toBeCloseTo(groundY - 0.3, 3);
          commandsOf(a, []).view("photo", "ground");
          a.endVisit();
          await flush();
          expect(alt()).toBeCloseTo(low + 0.3, 3);
        },
      );

      // Why: from the turn on the item faces the room, as the creator set
      // it, but its place is still the stored one, which only a better
      // alignment or the code shows rightly. Drawn at a fixed spot it would
      // not follow the code; turned with every new fix it would no longer be
      // what the creator let go of.
      it("draws an item turned at its geo with that turn, at its stored place, as the alignment and the code's frame change", async () => {
        const a = await withPhoto({}, undefined, hostedPin("photo", "Gate"));
        const { write } = writerOf(a);
        write("photo", EDITS.turn(poseOf(a, "photo")));
        await flush();
        expectHeldWhereDrawn(a, "Gate");
        const { headingDeg } = itemIn(a, "photo");
        const { geo } = entryOf(a, "photo").object;
        const node = () =>
          [...a.labels].reverse().find((o) => o.name === "Gate")!;
        const drawnNodes = a.labels.length;
        for (const deg of [35, -60]) {
          align(a, 60, deg);
          a.setup.tickStations();
          expectHeldWhereDrawn(a, "Gate");
          expect(itemIn(a, "photo").headingDeg).toBeCloseTo(headingDeg, 4);
          a.scene.updateMatrixWorld(true);
          expect(
            node().getWorldPosition(new Vector3()).distanceTo(worldOf(geo)),
          ).toBeLessThan(1e-3);
        }
        // Lifted, it rises where it stands and keeps its turn.
        const { foot } = itemIn(a, "photo");
        write("photo", EDITS.lift(poseOf(a, "photo")));
        await flush();
        expectHeldWhereDrawn(a, "Gate");
        expect(itemIn(a, "photo").headingDeg).toBeCloseTo(headingDeg, 4);
        expect(itemIn(a, "photo").foot.y).toBeCloseTo(foot.y + 0.7, 3);
        // One drawing for the first, one for the turn, one for the lift.
        expect(a.labels.length - drawnNodes).toBe(1);
      });

      it("hangs an item turned at its geo at the place the code gives it, once the code is seen", async () => {
        const a = await withPhoto({}, undefined, hostedPin("photo", "Gate"));
        await a.mint();
        a.endVisit();
        await flush();
        a.beginVisit();
        await flush();
        align(a, 60, 40);
        const { write } = writerOf(a);
        write("photo", EDITS.turn(poseOf(a, "photo")));
        await flush();
        const plain = a.inWorldGroup("Gate");
        const { headingDeg } = itemIn(a, "photo");
        a.seeTheCode();
        await flush();
        expect(a.inWorldGroup("Gate").distanceTo(plain)).toBeGreaterThan(1);
        expectHeldWhereDrawn(a, "Gate");
        expect(itemIn(a, "photo").headingDeg).toBeCloseTo(headingDeg, 4);
      });

      const CASES = [
        { placed: false, code: false },
        { placed: true, code: false },
        { placed: false, code: true },
        { placed: true, code: true },
      ].flatMap((how) => KINDS.map((kind) => ({ ...how, kind })));

      it.each(CASES)(
        "$kind (placed in this visit: $placed, a stored code: $code): what is written is what the finger let go of, and the visit settles that",
        async ({ kind, ...how }) => {
          const a = await withPhoto(how);
          const { write } = writerOf(a);
          const shown = poseOf(a, "photo");
          const edit = EDITS[kind](shown);
          expect(write("photo", edit)).toBe("written");
          await flush();
          const wanted = editedPose(shown, edit);
          const now = poseOf(a, "photo");
          expect(Math.hypot(now.x - wanted.x, now.z - wanted.z)).toBeLessThan(
            1e-3,
          );
          expect(now.liftM).toBeCloseTo(wanted.liftM, 3);
          expect(now.sizeM).toBe(wanted.sizeM);
          expect(
            Math.abs(angleDiffDeg(now.headingDeg, wanted.headingDeg)),
          ).toBeLessThan(1e-2);
          // The end of the visit, through another alignment: a photo with a
          // placement stands where that alignment puts the pose the finger
          // left; one without keeps the geo that was written.
          // One turned where it stands, against the room, keeps that place
          // and turns with the room. Before, its turn was written into the
          // geo and never looked at again, crooked by the visit's error.
          const { geo } = entryOf(a, "photo").object;
          const { placed } = entryOf(a, "photo");
          align(a, 90, 25);
          const held = placed?.placement;
          const local = held?.local;
          const stays = held === undefined || held.place === "geo";
          expect(stays).toBe(how.placed !== true && kind !== "move");
          expect(held === undefined).toBe(
            how.placed !== true &&
              kind !== "move" &&
              !(kind === "turn" && how.code !== true),
          );
          a.endVisit();
          await flush();
          const settled = entryOf(a, "photo").object.geo;
          const { basis, usedAlignment } =
            a
              .settledLogs()
              .at(-1)
              ?.payload.objects.find((o) => o.id === "photo") ?? {};
          const there = stays
            ? worldOf(geo)
            : new Vector3(...local!.position).applyMatrix4(
                new Matrix4().fromArray(usedAlignment!),
              );
          expect(worldOf(settled).distanceTo(there)).toBeLessThan(5e-3);
          /** The heading that the end's alignment gives the drawn turn. */
          const roomHeading = () => {
            const turned = new Quaternion(...local!.rotation).premultiply(
              new Quaternion().setFromRotationMatrix(
                new Matrix4().fromArray(usedAlignment!),
              ),
            );
            return headingOfGeo({ ...settled, rotation: turned.toArray() });
          };
          expect(
            Math.abs(
              angleDiffDeg(
                headingOfGeo(settled),
                held?.facing === "room" ? roomHeading() : headingOfGeo(geo),
              ),
            ),
          ).toBeLessThan(1e-2);
          const settledThrough = how.code
            ? "code-corrected"
            : "visit-alignment";
          expect({ basis, kept: local === undefined ? settled : null }).toEqual(
            local === undefined
              ? { basis: undefined, kept: geo }
              : { basis: settledThrough, kept: null },
          );
        },
      );

      it.each(CASES)(
        "$kind (placed in this visit: $placed, a stored code: $code), then one Undo: the visit ends as if no finger had been",
        async ({ kind, ...how }) => {
          const ended = async (touched: boolean) => {
            const a = await withPhoto(how);
            const before = entryOf(a, "photo");
            align(a, 55, 12);
            const untouched = a.dom.undoLabel.textContent;
            if (touched) {
              const { write } = writerOf(a);
              write("photo", EDITS[kind](poseOf(a, "photo")));
              await flush();
            }
            expect(a.dom.undoLabel.textContent).toBe(
              touched ? `Undo: ${NAMED[kind]}` : untouched,
            );
            align(a, 70, 33);
            if (touched) a.dom.undoButton.click();
            await flush();
            expect(entryOf(a, "photo").object).toEqual(before.object);
            expect(entryOf(a, "photo").placed?.placement).toEqual(
              before.placed?.placement,
            );
            align(a, 90, -13);
            a.endVisit();
            await flush();
            const { stations } = a.ctx.tourDocument.state();
            return {
              geo: entryOf(a, "photo").object,
              stations: stations.map((s) => s.geo),
            };
          };
          expect(await ended(true)).toEqual(await ended(false));
        },
      );

      // Why: the ring lies on what the mesh shows under the item. A mesh
      // point taken for the gestures' own frame would lie off by the whole
      // alignment, and by a turn.
      it("asks the mesh in the gestures' own frame, and gets nothing without one", async () => {
        const a = await withPhoto({ placed: true });
        expect(a.setup.gestures.surfaceAt({ x: 0, y: 0 })).toBeNull();
        const { foot } = itemIn(a, "photo");
        a.scene.updateMatrixWorld(true);
        const asked: unknown[] = [];
        a.ctx.surfacePick = (ndc) => {
          asked.push(ndc);
          return {
            position: a.world.localToWorld(
              new Vector3(-foot.z, foot.y - 1.2, foot.x),
            ),
            normal: new Vector3(0, 1, 0),
          };
        };
        const hit = a.setup.gestures.surfaceAt({ x: 0.25, y: -0.5 })!;
        expect(asked).toEqual([{ x: 0.25, y: -0.5 }]);
        expect(hit.x).toBeCloseTo(foot.x, 6);
        expect(hit.y).toBeCloseTo(foot.y - 1.2, 6);
        expect(hit.z).toBeCloseTo(foot.z, 6);
        expect(hit.up).toBeCloseTo(1, 9);
        a.ctx.surfacePick = () => null;
        expect(a.setup.gestures.surfaceAt({ x: 0, y: 0 })).toBeNull();
      });

      // Why: the pose the finger left was read through the alignment of
      // that moment. Settled through the one of the item's placing, it would
      // stand off by all the drift between the two.
      it.each(["move", "turn", "lift"] as const)(
        "a %s of an item of this visit settles at its own moment, not at that of its placing",
        async (kind) => {
          const through = async (touched: boolean) => {
            const a = await withPhoto({ placed: true });
            align(a, 60, 40);
            if (touched) {
              writerOf(a).write("photo", EDITS[kind](poseOf(a, "photo")));
              await flush();
            }
            align(a, 90, -13);
            a.endVisit();
            await flush();
            return a
              .settledLogs()
              .at(-1)!
              .payload.objects.find((o) => o.id === "photo")!.usedAlignment;
          };
          expect(await through(true)).toEqual(
            yawAlignment(40, [40 / 3, 400, -8]),
          );
          expect(await through(false)).toEqual(
            yawAlignment(5, [5 / 3, 400, -1]),
          );
        },
      );

      // Why: after its visit no settle corrects what this Undo puts back. A
      // size went through no alignment, so its Undo may stay.
      it.each([
        ["move", "Undo"],
        ["turn", "Undo"],
        ["lift", "Undo"],
        ["size", "Undo: the width of a photo"],
      ] as const)(
        "the Undo of a %s in the next visit: %s",
        async (kind, label) => {
          const a = await withPhoto({ placed: true });
          align(a, 60, 40);
          writerOf(a).write("photo", EDITS[kind](poseOf(a, "photo")));
          await flush();
          const { revision } = a.ctx.tourDocument.state();
          a.endVisit();
          await flush();
          // The premise: the visit's end was no later step, which would have
          // withdrawn the offer by itself.
          expect(a.ctx.tourDocument.state().revision).toBe(revision);
          a.beginVisit();
          await flush();
          expect(a.dom.undoLabel.textContent).toBe(label);
        },
      );

      it("one Undo after two edits takes back the last one alone", async () => {
        const a = await withPhoto();
        const { write } = writerOf(a);
        write("photo", EDITS.move(poseOf(a, "photo")));
        await flush();
        const moved = entryOf(a, "photo");
        write("photo", EDITS.turn(poseOf(a, "photo")));
        await flush();
        expect(entryOf(a, "photo").object).not.toEqual(moved.object);
        a.dom.undoButton.click();
        await flush();
        expect(entryOf(a, "photo").object).toEqual(moved.object);
        expect(entryOf(a, "photo").placed?.placement).toEqual(
          moved.placed?.placement,
        );
        expect(a.dom.undoLabel.textContent).toBe("Undo");
      });

      // Why: a turn gives an item of the file a placement that holds its
      // heading alone, a move one that holds its spot. Taken back across the
      // two, a spot left behind would move the item at the visit's end, and
      // a heading left behind would turn it.
      it.each([
        ["turn", "move"],
        ["move", "turn"],
        ["turn", "lift"],
        ["turn", "turn"],
      ] as const)(
        "a %s and then a %s taken back: the visit ends as after the first alone",
        async (first, second) => {
          const ended = async (both: boolean) => {
            const a = await withPhoto();
            const { write } = writerOf(a);
            write("photo", EDITS[first](poseOf(a, "photo")));
            await flush();
            const placement = entryOf(a, "photo").placed?.placement;
            align(a, 55, 12);
            if (both) {
              write("photo", EDITS[second](poseOf(a, "photo")));
              await flush();
              align(a, 70, 33);
              a.dom.undoButton.click();
              await flush();
            } else align(a, 70, 33);
            expect(entryOf(a, "photo").placed?.placement).toEqual(placement);
            align(a, 90, -13);
            a.endVisit();
            await flush();
            return entryOf(a, "photo").object;
          };
          expect(await ended(true)).toEqual(await ended(false));
        },
      );

      // Why: what the creator reads is all they have to go by.
      it.each([
        [
          "move",
          "Moved the photo - it goes into the zip when you save the tour.",
          "The photo is back where it stood.",
        ],
        [
          "turn",
          "Turned the photo - it goes into the zip when you save the tour.",
          "The photo faces as it did before.",
        ],
        [
          "lift",
          "Changed the height of the photo - it goes into the zip when you save the tour.",
          "The photo is back at its old height.",
        ],
      ] as const)(
        "%s: says what was done and what was taken back",
        async (kind, done, back) => {
          const a = await withPhoto({ placed: true }, memoryDraftStore());
          a.pick.fn = () => "photo";
          a.setup.selectInView(null);
          await flush();
          writerOf(a).write("photo", EDITS[kind](poseOf(a, "photo")));
          await vi.waitFor(() => {
            expect(note(a)).toBe(done);
          });
          a.dom.undoButton.click();
          await vi.waitFor(() => {
            expect(note(a)).toBe(back);
          });
        },
      );

      it("a size: the same, in the words of the edit commands", async () => {
        const a = await withPhoto({}, memoryDraftStore());
        const { write, reports } = writerOf(a);
        write("photo", EDITS.size(poseOf(a, "photo")));
        await vi.waitFor(() => {
          expect(reports.at(-1)).toMatch(/^Saved the width of /);
        });
        a.dom.undoButton.click();
        await vi.waitFor(() => {
          expect(reports.at(-1)).toBe("Undone: the width of a photo.");
        });
        expect(entryOf(a, "photo").object).toMatchObject({ widthM: 1 });
      });

      // Why: a delete and a size outlive the visit, so a Finish can write
      // them before they are taken back. The zip saved then still has the
      // change, and a creator who reads only that it is undone would hand
      // that zip out.
      it.each([
        ["a delete", false],
        ["a delete", true],
        ["a size", false],
        ["a size", true],
      ] as const)(
        "the undo of %s says that the next Finish has to save it, if one wrote that (%s)",
        async (which, finish) => {
          const store = memoryDraftStore();
          const a = await (which === "a delete"
            ? withHostedTour([hostedPin("photo", "Gate")], store)
            : withPhoto({}, store));
          await a.mint();
          a.endVisit();
          await flush();
          const reports: string[] = [];
          if (which === "a delete") {
            a.dom.objectList.listHandlers!.remove("photo");
          } else {
            commandsOf(a, reports).scene({
              kind: "extent",
              ref: { kind: "block", id: "photo" },
              value: 2,
            });
          }
          await flush();
          if (finish) {
            a.dom.finishButton.click();
            await finished(a.ctx);
          }
          expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
          a.beginVisit();
          a.setup.renderAuthorReadout();
          expect(a.dom.undoButton.disabled).toBe(false);
          a.dom.undoButton.click();
          await flush();
          const back =
            which === "a delete"
              ? 'Restored "Gate".'
              : "Undone: the width of a photo.";
          await vi.waitFor(() => {
            expect(which === "a delete" ? note(a) : reports.at(-1)).toBe(
              finish ? `${back} The next Finish saves this in the zip.` : back,
            );
          });
        },
      );

      // Why: a replay rebuilds a written pose from these, and has to tell a
      // turn from a move that went nowhere.
      // (A turn made against the room carries them since it settles; a lift
      // of an item at its geo went through no alignment.)
      it("logs an edit that went through an alignment with its raw inputs and its kind, a lift at the geo as an edit", async () => {
        const placed = await withPhoto({ placed: true });
        const moves = () => logged(placed, "tourAuthoring/objectMoved");
        const first = moves().length;
        for (const kind of ["turn", "lift", "move"] as const) {
          writerOf(placed).write("photo", EDITS[kind](poseOf(placed, "photo")));
        }
        expect(
          moves()
            .slice(first)
            .map((m) => m.payload["edit"]),
        ).toEqual(["turn", "lift", undefined]);
        const hosted = await withPhoto();
        writerOf(hosted).write("photo", EDITS.lift(poseOf(hosted, "photo")));
        expect(logged(hosted, "tourAuthoring/objectMoved")).toEqual([]);
        expect(logged(hosted, "tourAuthoring/objectEdited")).toHaveLength(1);
        writerOf(hosted).write("photo", EDITS.turn(poseOf(hosted, "photo")));
        expect(
          logged(hosted, "tourAuthoring/objectMoved").map((m) => m.payload),
        ).toEqual([expect.objectContaining({ edit: "turn", keptPlace: true })]);
        expect(moves().every((m) => !("keptPlace" in m.payload))).toBe(true);
      });

      it("that changes nothing: no step, no log, no words, no Undo", async () => {
        const a = await withPhoto({ placed: true });
        await flush();
        a.fireTimers();
        const { write } = writerOf(a);
        const pose = poseOf(a, "photo");
        const label = a.dom.undoLabel.textContent;
        const revision = a.ctx.tourDocument.revision();
        const [said, steps] = [note(a), a.dispatched.length];
        expect(write("photo", { kind: "move", x: pose.x, z: pose.z })).toBe(
          "unchanged",
        );
        expect(write("photo", { kind: "lift", liftM: pose.liftM })).toBe(
          "unchanged",
        );
        expect(a.ctx.tourDocument.revision()).toBe(revision);
        expect(a.dispatched).toHaveLength(steps);
        expect(note(a)).toBe(said);
        expect(a.dom.undoLabel.textContent).toBe(label);
      });

      describe("refused in words, the item where it stood:", () => {
        const REFUSALS = {
          "the draft question is open": {
            now: (a: Authoring) => {
              a.ctx.store.draftGate.hold(() => undefined);
            },
            says: /Try again in a moment|Leave AR and choose Restore/,
          },
          "a Finish runs": {
            now: (a: Authoring) => {
              a.ctx.tourDocument.finishClaimed();
            },
            says: /Wait until the zip is rebuilt/,
          },
          "AR ended under the finger": {
            now: (a: Authoring) => {
              a.device.live = false;
            },
            says: /needs the AR setup running/,
          },
        } as const;
        const cases = Object.keys(REFUSALS).flatMap((why) =>
          KINDS.map((kind) => ({
            why: why as keyof typeof REFUSALS,
            kind,
          })),
        );
        it.each(cases)("$kind while $why", async ({ why, kind }) => {
          const a = await withPhoto({ placed: true });
          const { write } = writerOf(a);
          const pose = poseOf(a, "photo");
          const before = entryOf(a, "photo");
          const steps = a.dispatched.length;
          REFUSALS[why].now(a);
          const wrote = write("photo", EDITS[kind](pose));
          expect(wrote).toBe("refused");
          expect(note(a)).toMatch(REFUSALS[why].says);
          expect(entryOf(a, "photo").object).toEqual(before.object);
          expect(entryOf(a, "photo").placed?.placement).toEqual(
            before.placed?.placement,
          );
          expect(a.dispatched).toHaveLength(steps);
          a.device.live = true;
          expect(poseOf(a, "photo")).toEqual(pose);
        });

        it.each(KINDS)(
          "%s of an item deleted under the finger",
          async (kind) => {
            const a = await withPhoto();
            const { write } = writerOf(a);
            const edit = EDITS[kind](poseOf(a, "photo"));
            a.ctx.tourDocument.remove("photo", "the delete");
            const revision = a.ctx.tourDocument.revision();
            expect(write("photo", edit)).toBe("refused");
            expect(note(a)).toBe("That item is no longer in this tour.");
            expect(a.ctx.tourDocument.revision()).toBe(revision);
          },
        );
      });

      // Why: a creator's second gesture often comes before the first one's
      // backup is written. The row's buttons act on the tour as it stands: a
      // Delete let in by the first one's end would leave the question about
      // an item that is gone, or run into the second one's backup.
      it.each([
        {
          second: "lift",
          edit: { kind: "lift", liftM: 3 },
          told: "written",
          busy: "Changing the height…",
        },
        {
          second: "move that asks",
          edit: { kind: "move", x: 2, z: -102 },
          told: "asking",
          busy: "Asking…",
        },
      ] as const)(
        "keeps the row locked for a $second made while a turn is still being backed up",
        async ({ edit, told, busy }) => {
          const slow = slowDraftStore();
          const a = await withHostedTour([hostedPin("h1", "Gate")], slow.store);
          await slow.release();
          await a.placePin("Tower", [100, 0, 0]);
          await slow.release();
          a.pick.fn = () => "h1";
          a.setup.selectInView(null);
          await flush();
          const row = () => {
            const shown = a.dom.objectList.lastModel!.rows[0]!;
            return [shown.id, shown.busy, shown.enabled];
          };
          const { write } = writerOf(a);
          expect(write("h1", EDITS.turn(poseOf(a, "h1")))).toBe("written");
          await flush();
          expect(row()).toEqual(["h1", "Turning…", false]);
          expect(write("h1", edit)).toBe(told);
          await flush();
          expect(row()).toEqual(["h1", busy, false]);

          await slow.releaseHeld();
          expect(row()).toEqual(["h1", busy, false]);

          if (told === "asking") a.dom.objectList.listHandlers!.answer(false);
          await slow.release();
          expect(row()).toEqual(["h1", null, true]);
        },
      );

      describe("a move into another station's circle", () => {
        /** The pin of the opened file, moved next to a pin 100 m away that
         *  has a station of its own. */
        async function asked() {
          const a = await withHostedTour(
            [hostedPin("h1", "Gate")],
            memoryDraftStore(),
          );
          await a.placePin("Tower", [100, 0, 0]);
          a.pick.fn = () => "h1";
          a.setup.selectInView(null);
          await flush();
          const stood = poseOf(a, "h1");
          const revision = a.ctx.tourDocument.revision();
          const { write } = writerOf(a);
          expect(write("h1", { kind: "move", x: 2, z: -102 })).toBe("asking");
          await flush();
          return { a, write, stood, revision, list: a.dom.objectList };
        }
        const drawn = (a: Authoring) => a.inWorldGroup("Gate");

        it("asks once the finger is up, writes nothing, and shows the item at its new place", async () => {
          const { a, write, revision, list } = await asked();
          expect(list.lastModel?.question?.text).toContain("Change");
          expect(a.ctx.tourDocument.revision()).toBe(revision);
          expect(poseOf(a, "h1")).toMatchObject({ x: 2, z: -102 });
          expect(drawn(a).x).toBeCloseTo(102, 3);
          expect(drawn(a).z).toBeCloseTo(2, 3);
          // The next gesture waits for the answer: it would be written from
          // a place the tour does not have.
          expect(write("h1", EDITS.turn(poseOf(a, "h1")))).toBe("refused");
          expect(note(a)).toBe('Answer the question about "Gate" first.');
          expect(list.lastModel?.question).not.toBeNull();
        });

        // Why: the list's own Move would replace the question. The item then
        // stays drawn where the finger let it go, though the tour never got
        // that move, and nothing is left that would take it back.
        it.each(["Tower", "Gate"])(
          'holds the ring\'s Move of "%s" off until it is answered',
          async (label) => {
            const { a, revision, list } = await asked();
            const { id } = a.ctx.tourDocument
              .objects()
              .find(
                ({ object: o }) =>
                  o.kind === "shortText" && o.caption === label,
              )!.object;
            const question = list.lastModel?.question;
            a.setReticle([5, 0, 5]);
            list.listHandlers!.move(id);
            await flush();
            expect(note(a)).toBe('Answer the question about "Gate" first.');
            expect(a.ctx.tourDocument.revision()).toBe(revision);
            expect(list.lastModel?.question).toEqual(question);
            expect(drawn(a).x).toBeCloseTo(102, 3);
            list.listHandlers!.answer(false);
            await flush();
            expect(a.ctx.tourDocument.revision()).toBe(revision + 1);
            expect(poseOf(a, "h1")).toMatchObject({ x: 2, z: -102 });
          },
        );

        it.each([true, false])(
          "stands at its new place after the answer (yes: %s), one step, one Undo",
          async (yes) => {
            const { a, revision, stood, list } = await asked();
            const home = entryOf(a, "h1").object.station;
            list.listHandlers!.answer(yes);
            await flush();
            expect(poseOf(a, "h1")).toMatchObject({ x: 2, z: -102 });
            expect(drawn(a).x).toBeCloseTo(102, 3);
            expect(entryOf(a, "h1").object.station === home).toBe(!yes);
            expect(a.ctx.tourDocument.revision()).toBe(revision + 1);
            a.dom.undoButton.click();
            await flush();
            expect(poseOf(a, "h1")).toEqual(stood);
            expect(entryOf(a, "h1").object.station).toBe(home);
          },
        );

        // A changed tour and another selection withdraw the move at once,
        // answered or not. The draft question does so at the answer.
        it.each([
          ["another selection", true],
          ["a tour that changed", true],
          ["an open draft question", false],
        ])(
          "is withdrawn by %s: said, and the item is drawn where it stood",
          async (by, atOnce) => {
            const { a, stood, list } = await asked();
            const moved = poseOf(a, "h1");
            expect(moved).not.toEqual(stood);
            if (by === "another selection") {
              a.pick.fn = () => null;
              a.setup.selectInView(null);
            } else {
              if (by === "a tour that changed") {
                const other = a.ctx.tourDocument
                  .objects()
                  .find((o) => o.object.id !== "h1")!.object;
                a.ctx.tourDocument.edit(
                  { ...other, caption: "Renamed" } as typeof other,
                  "a text",
                );
              } else a.ctx.store.draftGate.hold(() => undefined);
            }
            expect(poseOf(a, "h1")).toEqual(atOnce ? stood : moved);
            list.listHandlers!.answer(true);
            await flush();
            expect(note(a)).toMatch(
              by === "an open draft question"
                ? /Try again in a moment|Leave AR and choose Restore/
                : /was not moved/,
            );
            expect(poseOf(a, "h1")).toEqual(stood);
            expect(drawn(a).x).toBeCloseTo(-stood.z, 3);
          },
        );

        // Why: a creator who lowers the phone at the question believes the
        // item stands where they saw it last.
        it("is withdrawn by the end of the visit, and says so", async () => {
          const { a, list } = await asked();
          const { geo } = entryOf(a, "h1").object;
          a.endVisit();
          await flush();
          expect(entryOf(a, "h1").object.geo).toEqual(geo);
          expect(list.lastModel?.question).toBeNull();
          expect(note(a)).toBe('"Gate" was not moved.');
        });
      });
    });

    it(`keeps an outcome through a tap that only selects, for ${String(OUTCOME_HOLD_MS)} ms`, async () => {
      const a = await withHostedTour(
        [hostedPin("h1", "Gate"), hostedPin("h2", "Mill")],
        memoryDraftStore(),
      );
      const list = a.dom.objectList;
      list.listHandlers!.editText("h1", "The old mill");
      await flush();
      expect(list.lastModel?.note).toMatch(/Saved "The old mill"/);
      // The creator's next tap in AR selects something else at once.
      a.pick.fn = () => "h2";
      a.setup.selectInView(null);
      expect(list.lastModel?.note).toMatch(/Saved "The old mill"/);
      a.fireTimers();
      a.setup.selectInView(null);
      expect(list.lastModel?.note).toBe("");
    });
  },
);

describe(
  "the code's saved position, decided at the settle (UI round 1, U3)",
  { timeout: SLOW_MS },
  () => {
    // Why these tests matter: the measure and replace buttons are gone, so
    // the settle alone decides whether this visit's view of a STORED code
    // replaces its saved position. A wrong replace turns the whole tour for
    // every visitor placed by GPS (seen in a field recording: a standing
    // re-measure turned it 41 degrees); a replace that leaves the nearby
    // pins behind shifts them against the poster; a real move must leave
    // the pins at their landmarks (D19).
    const T0 = 1_756_150_000_000;

    /** `n` one-second device fixes spread `spanM` north (the extent the
     *  rule reads), in the store's own shape. */
    function walkOf(n: number, spanM: number) {
      const fixes = Array.from({ length: n }, (_, i) => ({
        id: `fix-${String(i)}`,
        timestamp: T0 + i * 1000,
        coordinates: [(spanM * i) / Math.max(1, n - 1), 0, 0],
        latitude: ZERO.lat,
        longitude: ZERO.lon,
      }));
      // The device walks the same line: the extent is bounded by how far
      // the device itself moved, so a still device would never count.
      return {
        fixes,
        odometry: fixes.map((_, i) => [(spanM * i) / Math.max(1, n - 1), 0, 0]),
      };
    }

    /**
     * A first visit measures the code and places a pin next to it and one
     * 60 m away; the second visit sees the stored code through an
     * alignment `yawDeg` turned and `northM` shifted, at `accuracyM`, and
     * walks `walkM`.
     */
    async function secondVisit(opts: {
      yawDeg: number;
      northM: number;
      walkM: number;
      accuracyM?: number;
      /** The stored level as a build before F2 wrote it: no printed text. */
      storedWithoutText?: boolean;
      /** Before the second visit sees the code. */
      unseen?: (a: ReturnType<typeof authoring>) => void;
      /** A draft store, the tour's draft opened on it before the mint. */
      store?: DraftFileStore;
    }) {
      const a = authoring(
        opts.store === undefined ? {} : { store: opts.store },
      );
      if (opts.store !== undefined) {
        a.setup.presentDraftForTour("https://example.test/tour.zip");
        await flush();
      }
      await a.mint();
      await a.placePin("near", [2, 0, -1]);
      await a.placePin("far", [60, 0, 0]);
      a.endVisit();
      if (opts.storedWithoutText === true) {
        const level = a.codes.inHand()!;
        const data = JSON.parse(level.json) as { qr: Record<string, unknown> };
        delete data.qr["printed"];
        a.codes.saveLevel({ id: level.id, json: JSON.stringify(data) });
      }
      const stored = a.codes.inHand()!;
      const pins = () =>
        new Map(
          a.ctx.tourDocument
            .entries()
            .map((p) => [
              p.object.kind === "shortText" ? p.object.caption : p.object.id,
              p.object.geo,
            ]),
        );
      const before = pins();
      a.beginVisit();
      a.setAccuracy(opts.accuracyM ?? 5);
      a.setAlignment(yawAlignment(opts.yawDeg, [opts.northM, 400, 0]));
      a.setWalk(walkOf(30, opts.walkM));
      opts.unseen?.(a);
      a.seeTheCode();
      await flush();
      a.setup.renderAuthorReadout();
      return { a, stored, before, pins };
    }

    function codePosition(a: ReturnType<typeof authoring>) {
      const settled = a.dispatched.filter(
        (x) => x.type === "tourAuthoring/settled",
      );
      return (
        settled.at(-1)?.payload as {
          codePosition?: {
            decision: { kind: string; reason?: string };
            applied: boolean;
            movedWithCode: { id: string }[];
          };
        }
      ).codePosition;
    }

    /** Every code-position decision of the last settle (M5c). */
    function codePositions(a: ReturnType<typeof authoring>) {
      const settled = a.dispatched.filter(
        (x) => x.type === "tourAuthoring/settled",
      );
      return (
        (
          settled.at(-1)?.payload as {
            codePositions?: {
              levelId: string;
              decision: { kind: string };
              applied: boolean;
              movedWithCode: { id: string }[];
            }[];
          }
        ).codePositions ?? []
      );
    }

    /**
     * A first visit measures A, places "near A" and "between" (2 m from A,
     * 18 m from B), then B 20 m east with "near B"; the second visit sees
     * both stored codes through an alignment 20 degrees turned and 3 m
     * shifted, after a reliable 30 m walk.
     */
    async function twoStoredCodesSeenAgain(options: { onlyA?: boolean } = {}) {
      const a = authoring();
      await a.mint();
      await a.placePin("near A", [2, 0, -1]);
      // Near the bisector of A and B (about 10 m from A, 11 m from B): A's
      // correction can carry it past the bisector (M5c review #1).
      await a.placePin("between", [-2, 0, 9.5]);
      const twentyAway = new Matrix4().makeTranslation(20, 0, 0);
      const SECOND_TEXT = "https://gps.csutil.com/tour/?qr=second";
      await a.mint(twentyAway, SECOND_TEXT, 10_000);
      await a.placePin("near B", [2, 0, 21]);
      a.endVisit();
      const pins = () =>
        new Map(
          a.ctx.tourDocument
            .entries()
            .map((p) => [
              p.object.kind === "shortText" ? p.object.caption : p.object.id,
              p.object.geo,
            ]),
        );
      const before = pins();
      a.beginVisit();
      a.setAccuracy(5);
      a.setAlignment(yawAlignment(20, [3, 400, 0]));
      a.setWalk(walkOf(30, 30));
      a.seeTheCode(undefined, TEXT, 20_000);
      if (options.onlyA !== true) {
        a.seeTheCode(twentyAway, SECOND_TEXT, 30_000);
      }
      await flush();
      return { a, before, pins };
    }

    // Why: each earlier item hangs in the frame of the code nearest it, and
    // the settle would choose the code seen last. Where the phone drifted
    // between the two codes these differ, and a pose taken from the
    // settle's choice makes the item jump by that drift under the finger.
    it("gives a finger each earlier item where it is drawn, though the code seen last is another one", async () => {
      const { a } = await twoStoredCodesSeenAgain();
      const drifted = new Matrix4().makeTranslation(21, 0, 0.5);
      a.seeTheCode(drifted, "https://gps.csutil.com/tour/?qr=second", 60_000);
      await flush();
      const spots = ["near A", "near B"].map((label) => {
        const { id } = a.ctx.tourDocument
          .entries()
          .find(
            (p) => p.object.kind === "shortText" && p.object.caption === label,
          )!.object;
        const { foot } = itemIn(a, id);
        const drawn = a.inWorldGroup(label);
        expect(
          Math.hypot(foot.x - drawn.z, foot.y - drawn.y, foot.z + drawn.x),
        ).toBeLessThan(1e-3);
        return foot;
      });
      // The premise: the two codes put their items apart by the drift.
      const [nearA, nearB] = spots;
      const apart = Math.hypot(nearA!.x - nearB!.x, nearA!.z - nearB!.z);
      expect(Math.abs(apart - 21)).toBeGreaterThan(0.2);
    });

    /**
     * A later visit in which the phone's tracking turned by `apartDeg`
     * between two stored codes, B seen last: the item near A is drawn
     * through A, the settle would go through B. A reads the room as the
     * first visit did, so a heading in the room is A's heading in the tour.
     */
    async function betweenTwoCodes(
      apartDeg: number,
      unseen: (a: ReturnType<typeof authoring>, id: string) => void = () =>
        undefined,
    ) {
      const second = "https://gps.csutil.com/tour/?qr=second";
      const a = authoring();
      await a.mint();
      await a.placePin("near A", [2, 0, -1]);
      const twentyAway = new Matrix4().makeTranslation(20, 0, 0);
      await a.mint(twentyAway, second, 10_000);
      a.endVisit();
      a.beginVisit();
      a.setAlignment(yawAlignment(20, [3, 400, 0]));
      const { id } = a.ctx.tourDocument.entries()[0]!.object;
      unseen(a, id);
      a.seeTheCode(undefined, TEXT, 20_000);
      const turned = new Matrix4().makeRotationY((apartDeg * Math.PI) / 180);
      a.seeTheCode(twentyAway.multiply(turned), second, 30_000);
      await flush();
      const geo = () => itemOf(a, id).geo;
      return { a, id, geo, drawnDeg: () => itemIn(a, id).headingDeg };
    }

    // Why these tests matter: the creator sets an item by eye, and what they
    // saw when the finger let go is what they meant. Settled through another
    // code than the one it is drawn through, it stood turned by what the two
    // disagree.
    it.each([2, 5, 10, 20, 30])(
      "keeps the heading of an item turned while drawn through one code, though another was seen last: codes %s degrees apart",
      async (apartDeg) => {
        const { a, id, geo, drawnDeg } = await betweenTwoCodes(
          apartDeg,
          // Turned plainly first, so it has a turn of this visit's already.
          (at, item) => {
            at.setup.gestures.editPose(item, { turnDeg: 15 }, "turn");
          },
        );
        const { lat, lon, alt } = geo();
        const was = drawnDeg();
        a.setup.gestures.editPose(id, { turnDeg: 40 }, "turn");
        const seen = drawnDeg();
        expect(angleDiffDeg(seen, was + 40)).toBeCloseTo(0, 2);
        a.endVisit();
        await flush();
        expect(angleDiffDeg(headingOfGeo(geo()), seen)).toBeCloseTo(0, 1);
        expect(geo()).toMatchObject({ lat, lon, alt });
      },
    );

    it.each([2, 5, 10, 20, 30])(
      "draws an item that faces by compass as before when a Move ends, another code in hand: codes %s degrees apart",
      async (apartDeg) => {
        const { a, id, geo, drawnDeg } = await betweenTwoCodes(apartDeg);
        const facing = headingOfGeo(geo());
        const was = drawnDeg();
        for (const position of [
          [3, 0, -2],
          [1, 0, 1],
        ] as const) {
          a.setup.gestures.editPose(
            id,
            { to: { position: [...position] } },
            "move",
          );
          expect(angleDiffDeg(drawnDeg(), was)).toBeCloseTo(0, 2);
        }
        a.endVisit();
        await flush();
        expect(angleDiffDeg(headingOfGeo(geo()), facing)).toBeCloseTo(0, 2);
      },
    );

    // Why: an item that faces by compass is drawn through the code whose frame
    // it hung in. Moved beside another code, its next Move took the turn from
    // that one: under the finger the sign turned by what the two disagree, and
    // back again on the way back. The heading the tour stores never changed.
    it.each([2, 5, 10, 20, 30])(
      "draws an item that faces by compass as before when it is moved beside another code, again there, and back: codes %s degrees apart",
      async (apartDeg) => {
        const { a, id, geo, drawnDeg } = await betweenTwoCodes(apartDeg);
        const facing = headingOfGeo(geo());
        const was = drawnDeg();
        for (const position of [
          [1, 0, 19],
          [3, 0, 21],
          [2, 0, -1],
          [1, 0, 1],
        ] as const) {
          a.setup.gestures.editPose(
            id,
            { to: { position: [...position] } },
            "move",
          );
          expect(
            angleDiffDeg(drawnDeg(), was),
            `at ${position.join(" ")}`,
          ).toBeCloseTo(0, 2);
          expect(angleDiffDeg(headingOfGeo(geo()), facing)).toBeCloseTo(0, 2);
          // A lift between two Moves is no reason to turn either.
          a.setup.gestures.editPose(id, { liftM: 0.2 }, "lift");
          expect(angleDiffDeg(drawnDeg(), was)).toBeCloseTo(0, 2);
        }
        a.endVisit();
        await flush();
        expect(angleDiffDeg(headingOfGeo(geo()), facing)).toBeCloseTo(0, 2);
      },
    );

    // Why: a tracking reset turns the odometry, so a turn drawn before it says
    // nothing in the new one. Kept, the sign would be drawn turned by the whole
    // reset after the creator put it back.
    it("takes the drawn turn of such an item anew when it is moved after a tracking reset", async () => {
      const { a, id, geo, drawnDeg } = await betweenTwoCodes(10);
      const move = (position: [number, number, number]) => {
        a.setup.gestures.editPose(id, { to: { position } }, "move");
      };
      move([1, 0, 1]);
      const facing = headingOfGeo(geo());
      a.resetTracking();
      // The codes, seen again where the new origin has them.
      const reset = new Matrix4().makeRotationY(Math.PI / 2);
      a.setAlignment(yawAlignment(-70, [3, 400, 0]));
      a.seeTheCode(reset, TEXT, 50_000);
      await flush();
      move([1, 0, 1]);
      const there = new Quaternion()
        .setFromRotationMatrix(
          new Matrix4().fromArray(
            a.setup.gestures.drawn(id)!.drawnThrough as number[],
          ),
        )
        .multiply(
          new Quaternion(
            ...a.setup.gestures.drawn(id)!.placement!.local.rotation,
          ),
        );
      expect(
        angleDiffDeg(
          headingOfGeo({ ...geo(), rotation: there.toArray() }),
          facing,
        ),
      ).toBeCloseTo(0, 1);
      expect(Number.isFinite(drawnDeg())).toBe(true);
    });

    // Why this test matters (code book plan M5c): the position of a stored
    // code was decided for the code IN HAND only, so a creator who walked
    // past two posters improved one of them. Every stored code the visit
    // saw gets its own decision.
    it("decides the saved position of every stored code the visit saw, and takes each earlier pin along with one improved code only", async () => {
      const { a } = await twoStoredCodesSeenAgain();
      a.endVisit();
      const decisions = codePositions(a);
      expect(decisions).toHaveLength(2);
      expect(decisions.map((d) => d.decision.kind)).toEqual([
        "replace",
        "replace",
      ]);
      expect(decisions.every((d) => d.applied)).toBe(true);
      // Each re-minted through its OWN sighting and pick in one reliable
      // alignment: still the 20 m apart they hang (M5c review #5 - a wrong
      // sighting or pick would not keep this).
      const levels = a.settledLogs().at(-1)!.payload.levels ?? [];
      expect(levels).toHaveLength(2);
      expect(
        codeWorldOf(levels[0]!.json).distanceTo(codeWorldOf(levels[1]!.json)),
      ).toBeCloseTo(20, 0);
      // Why: with two improved codes a pin within
      // reach of both was taken along twice. Each object goes with the one
      // code it belongs to (the nearest, before the settle).
      const moved = decisions.flatMap((d) => d.movedWithCode.map((m) => m.id));
      expect(new Set(moved).size).toBe(moved.length);
      const between = a.ctx.tourDocument
        .entries()
        .find(
          (p) =>
            p.object.kind === "shortText" && p.object.caption === "between",
        )!.object.id;
      expect(moved.filter((id) => id === between)).toHaveLength(1);
    });

    // Why this test matters (M5c; my wording choice): with several codes
    // the result screen says which code's position changed.
    // Why this test matters (M5c review #2): the line named its code only
    // when two codes decided - in a tour of several codes where one
    // improved, the creator could not tell which.
    it("names the code on the result screen whenever the tour has several, even if one decided", async () => {
      const { a } = await twoStoredCodesSeenAgain({ onlyA: true });
      await openFinishableTour(a);
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(a.dom.finishStatus.textContent).toMatch(/Code \d: /);
    });

    // Why (the 2026-10-08 field test, F3; owner decision D-F3): the stored
    // code's direction disagreed with the visit's GPS by 104 degrees; the
    // visit was turned that much to fit it, and the result screen said only
    // that the walk was too short. It now says that the two disagree.
    // 70 degrees: above the warning's 60, below what a 10 m walk at 5 m
    // can be off by (about 80, field test 3's limit), so the code still
    // corrects the visit.
    it("says on the result screen when the visit was turned a lot to fit the code", async () => {
      const { a } = await secondVisit({ yawDeg: 70, northM: 3, walkM: 10 });
      await openFinishableTour(a);
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(a.dom.finishStatus.textContent).toMatch(
        /disagree by about 70 degrees/,
      );
    });

    // Why this test matters (field test 3, F6; owner decisions D-F6a and
    // D-F6b): the stored code's heading was about 100 degrees off, the
    // walk short of the position rule, and the Finish turned the whole
    // visit to fit the code - a pin placed 13 m away moved 24 m. Beyond
    // what the visit's GPS heading can be off by, the code is replaced and
    // the visit's own pins stay where they were placed.
    it("replaces a code whose stored heading the visit's GPS cannot explain, and leaves the visit's pins where they were placed", async () => {
      const { a, stored } = await secondVisit({
        yawDeg: 100,
        northM: 3,
        walkM: 10,
      });
      await a.placePin("bank", [10, 0, -8]);
      const placed = a.ctx.tourDocument
        .entries()
        .find(
          (p) => p.object.kind === "shortText" && p.object.caption === "bank",
        )!.object.geo;
      a.endVisit();
      const decision = codePosition(a)?.decision as {
        kind: string;
        turnedDeg?: number;
      };
      expect(decision.kind).toBe("replace");
      expect(decision.turnedDeg).toBeCloseTo(100, 0);
      expect(codePosition(a)?.applied).toBe(true);
      expect(a.codes.inHand()?.json).not.toBe(stored.json);
      const bank = a.ctx.tourDocument
        .entries()
        .find(
          (p) => p.object.kind === "shortText" && p.object.caption === "bank",
        )!.object.geo;
      expect(worldOf(bank).distanceTo(worldOf(placed))).toBeLessThan(0.1);
      await openFinishableTour(a);
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(a.dom.finishStatus.textContent).toMatch(
        /saved direction was corrected: this visit's GPS disagreed with it by about 100 degrees/,
      );
      expect(a.dom.finishStatus.textContent).not.toMatch(/disagree by about/);
    });

    // Why this test matters: a station this visit started stands at its
    // first item, which the settle put through this visit's alignment -
    // the improved code's already. Taken along by the code as well, it
    // would move off its items, which the settle puts back.
    it("leaves a station this visit started at its first item, though the improved code reaches it", async () => {
      const { a } = await secondVisit({ yawDeg: 20, northM: 3, walkM: 30 });
      // About 28 m from the code and 29 m from the near pin's station: a
      // station of its own, within the code's reach.
      await a.placePin("new", [-28, 0, -12]);

      a.endVisit();
      expect(codePosition(a)?.decision).toEqual({ kind: "replace" });
      expect(codePosition(a)?.applied).toBe(true);
      const pin = a.ctx.tourDocument
        .objects()
        .find(
          (o) => o.object.kind === "shortText" && o.object.caption === "new",
        )!.object;
      const station = a.ctx.tourDocument
        .state()
        .stations.find((f) => f.id === pin.station)!;
      const near = a.ctx.tourDocument
        .objects()
        .find(
          (o) => o.object.kind === "shortText" && o.object.caption === "near",
        )!.object;
      expect(station.id).not.toBe(near.station);
      expect(station.geo).toMatchObject({
        lat: pin.geo.lat,
        lon: pin.geo.lon,
        alt: pin.geo.alt,
      });
      expect(codePosition(a)?.movedWithCode.map((m) => m.id)).toEqual([
        near.id,
      ]);
    });

    // Why: a pin turned in this visit still stands at the place stored
    // beside the code. Left out of the code's move it would stand metres off
    // the poster it belongs to; turned with that move, though the visit's
    // end had settled its heading through the improved code already, it
    // would stand crooked by the code's own error.
    it("takes a pin that was only turned in this visit along with the improved code, and leaves its turn", async () => {
      const visit = async (turned: boolean) => {
        const { a, pins } = await secondVisit({
          yawDeg: 20,
          northM: 3,
          walkM: 30,
          unseen: (at) => {
            if (!turned) return;
            const { id } = at.ctx.tourDocument
              .entries()
              .find(
                (p) =>
                  p.object.kind === "shortText" && p.object.caption === "near",
              )!.object;
            at.setup.gestures.editPose(id, { turnDeg: 50 }, "turn");
          },
        });
        const near = () => a.ctx.tourDocument.entries()[0]!;
        const { placement } = near();
        a.endVisit();
        expect(codePosition(a)?.decision).toEqual({ kind: "replace" });
        return {
          geo: pins().get("near")!,
          placement,
          along: codePosition(a)?.movedWithCode.map(
            (m) => m.id === near().object.id,
          ),
          used: a.settledLogs().at(-1)!.payload.usedAlignment,
        };
      };
      const plain = await visit(false);
      const turned = await visit(true);
      expect([plain.along, turned.along]).toEqual([[true], [true]]);
      expect(worldOf(turned.geo).distanceTo(worldOf(plain.geo))).toBeLessThan(
        1e-3,
      );
      const { local, place } = turned.placement!;
      expect(place).toBe("geo");
      const rotation = new Quaternion(...local.rotation)
        .premultiply(
          new Quaternion().setFromRotationMatrix(
            new Matrix4().fromArray(turned.used),
          ),
        )
        .toArray();
      expect(
        Math.abs(
          angleDiffDeg(
            headingOfGeo(turned.geo),
            headingOfGeo({ ...turned.geo, rotation }),
          ),
        ),
      ).toBeLessThan(1e-2);
    });

    // Why: a Finish's settle that fails writes nothing, and the visit's end
    // settles anew. A code counted as improved by the failed one was moved
    // then without what stands beside it: the tour's own pins there stayed
    // metres off, unsaid.
    it("takes the hosted pin beside an improved code along when the Finish's settle failed first", async () => {
      const visit = async (fails: boolean) => {
        const { a, stored } = await secondVisit({
          yawDeg: 20,
          northM: 3,
          walkM: 30,
        });
        const near = a.ctx.tourDocument
          .entries()
          .find(
            (p) => p.object.kind === "shortText" && p.object.caption === "near",
          )!.object;
        hostInstead(a, tourOf([near]));
        await openFinishableTour(a);
        if (fails) await failFinishSettle(a);
        a.endVisit();
        const code = codeWorldOf(a.codes.inHand()!.json);
        expect(code.distanceTo(codeWorldOf(stored.json))).toBeGreaterThan(1);
        const pin = worldOf(itemOf(a, near.id).geo);
        return {
          code,
          pin,
          movedM: pin.distanceTo(worldOf(near.geo)),
          logged: codePosition(a)?.movedWithCode.map((m) => m.id),
          hosted: near.id,
        };
      };
      const plain = await visit(false);
      expect(plain.movedM).toBeGreaterThan(1);
      const failed = await visit(true);
      expect(failed.code.distanceTo(plain.code)).toBeLessThan(1e-3);
      expect(failed.pin.distanceTo(plain.pin)).toBeLessThan(1e-3);
      expect(failed.logged).toEqual([failed.hosted]);
    });

    // Why: a Finish that improves a code and then fails leaves the creator in
    // AR beside the items of the file that went along with the code. Drawn
    // through the code's old pose they stand turned by its correction, and a
    // "Move to the ring" then turns the item away from what the creator saw.
    // Swept, as the error is the code's turn.
    it.each(
      [0, 5, 10, 20, 30].flatMap((yawDeg) =>
        ["photo", "pin"].map((what) => ({ yawDeg, what })),
      ),
    )(
      "a failed Finish and a Move after it leave a hosted $what facing as before: code turned $yawDeg degrees",
      async ({ yawDeg, what }) => {
        const { a, stored } = await secondVisit({
          yawDeg,
          northM: 3,
          walkM: 30,
        });
        const near = a.ctx.tourDocument
          .entries()
          .find(
            (p) => p.object.kind === "shortText" && p.object.caption === "near",
          )!.object;
        const photo = {
          id: near.id,
          kind: "picture",
          view: "plane",
          image: "x",
          widthM: 1,
          imageAsset: {
            id: "x",
            path: "content/x.jpg",
            kind: "image",
            width: 4,
            height: 3,
          },
          geo: near.geo,
        } as unknown as TourObject;
        hostInstead(a, tourOf([what === "photo" ? photo : near]));
        await openFinishableTour(a);
        a.setup.renderAuthorReadout();
        // As the headset sees it: in the visit's odometry.
        const facing = () => {
          a.scene.updateMatrixWorld(true);
          const turn = a.ctx.placedPreviews
            .get(near.id)!
            .root.getWorldQuaternion(new Quaternion())
            .premultiply(a.world.getWorldQuaternion(new Quaternion()).invert());
          const v = new Vector3(0, 0, 1).applyQuaternion(turn);
          return (Math.atan2(v.z, v.x) * 180) / Math.PI;
        };
        const before = facing();
        const read = vi
          .spyOn(a.ctx.session!, "readWholeArchive")
          .mockRejectedValue(new Error("offline"));
        tourManifestIs(a.ctx, "settled");
        a.dom.finishButton.click();
        await finished(a.ctx);
        read.mockRestore();
        expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
        expect(a.codes.savedText(stored.id)).not.toBe(stored.json);
        expect(
          Math.abs(angleDiffDeg(facing(), before)),
          "after the failed Finish",
        ).toBeLessThan(1e-2);

        a.setReticle([4, 0, 1]);
        a.dom.objectList.listHandlers!.move(near.id);
        await flush();
        if (a.dom.objectList.lastModel?.question != null) {
          a.dom.objectList.listHandlers!.answer(true);
          await flush();
        }
        expect(itemOf(a, near.id).geo, "the Move landed").not.toEqual(near.geo);
        expect(
          Math.abs(angleDiffDeg(facing(), before)),
          "after the Move",
        ).toBeLessThan(1e-2);
      },
    );

    // Why: the result screen speaks of what was done. A settle that failed
    // improved nothing, and a creator who reads that it did checks nothing.
    it.each([false, true])(
      "says that the code was improved only when its settle went through (failed: %s)",
      async (fails) => {
        const { a, stored } = await secondVisit({
          yawDeg: 20,
          northM: 3,
          walkM: 30,
        });
        await openFinishableTour(a);
        const broken = fails
          ? vi
              .spyOn(a.ctx.tourDocument, "settleBatch")
              .mockImplementation(() => {
                throw new Error("broken");
              })
          : null;
        let threw = false;
        try {
          a.endVisit();
        } catch {
          threw = true;
        }
        expect(threw).toBe(fails);
        broken?.mockRestore();
        expect(a.codes.inHand()!.json === stored.json).toBe(fails);
        a.device.live = false;
        a.dom.finishButton.click();
        await finished(a.ctx);
        expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
        expect(/improved/.test(a.dom.finishStatus.textContent ?? "")).toBe(
          !fails,
        );
      },
    );

    // Why this test matters: an improved code takes an earlier station
    // along, and the visit's own photo in it is put back at its settled
    // spot. A viewpoint made from that photo in this visit is a set of
    // numbers in the station's frame: left as they are, they would go with
    // the station and leave the photo.
    it("keeps a new photo's viewpoint with the photo when the improved code moves the station they are in", async () => {
      const { a } = await secondVisit({ yawDeg: 20, northM: 3, walkM: 30 });
      a.tapPhoto({ position: [1, 1.4, -2], rotation: yawQ(25) });
      const photo = () =>
        a.ctx.tourDocument.objects().find((o) => o.object.kind === "picture")!
          .object;
      await vi.waitFor(() => {
        expect(photo()).toBeDefined();
      });
      const { id, station } = photo();
      switchView(a, id, "thenNow");
      const seen = viewpointFromItem(a, id);
      const frame = () =>
        a.ctx.tourDocument.state().stations.find((s) => s.id === station)!.geo;
      const before = frame();
      a.endVisit();
      expect(codePosition(a)?.applied).toBe(true);
      expect(worldOf(frame()).distanceTo(worldOf(before))).toBeGreaterThan(0.5);
      const off = gap(viewpointFromItem(a, id), seen);
      expect(off.m).toBeLessThan(1e-3);
      expect(off.deg).toBeLessThan(1e-2);
    });

    it("says nothing of a turn when the visit fits the code within the threshold", async () => {
      const { a } = await secondVisit({ yawDeg: 20, northM: 3, walkM: 10 });
      await openFinishableTour(a);
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(a.dom.finishStatus.textContent).not.toMatch(/disagree/);
    });

    it("names each code on the result screen when the tour has several", async () => {
      const { a } = await twoStoredCodesSeenAgain();
      await openFinishableTour(a);
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(a.dom.finishStatus.textContent).toMatch(/Code 1: /);
      expect(a.dom.finishStatus.textContent).toMatch(/Code 2: /);
    });

    // Why (r834 milestone review #1): a code measured before F2 is kept as
    // the stored reference when it is measured again, so the fresh level
    // that carried the text was dropped and the re-mint carried nothing -
    // F2 then never reached the tours it was written for. The re-mint
    // writes the measurement's own text when the level has none.
    it("writes the printed text on a code measured before F2 when a re-measure re-mints it", async () => {
      const { a, stored } = await secondVisit({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
        storedWithoutText: true,
      });
      expect(readPrintedText(stored.json)).toBeNull();
      a.endVisit();
      expect(codePosition(a)?.decision).toEqual({ kind: "replace" });
      expect(a.codes.inHand()?.json).not.toBe(stored.json);
      expect(readPrintedText(a.codes.inHand()!.json)).toBe(TEXT);
    });

    it("replaces a stored position of unknown quality after a reliable walk, and takes the pin next to the code along", async () => {
      const { a, stored, before, pins } = await secondVisit({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
      });
      a.endVisit();
      expect(a.codes.inHand()?.id).toBe(stored.id);
      expect(a.codes.inHand()?.json).not.toBe(stored.json);
      expect(codePosition(a)?.decision).toEqual({ kind: "replace" });
      expect(codePosition(a)?.applied).toBe(true);
      const after = pins();
      // The near pin keeps its place relative to the code...
      const oldCode = codeWorldOf(stored.json);
      const newCode = codeWorldOf(a.codes.inHand()!.json);
      const near0 = worldOf(before.get("near")!).sub(oldCode);
      const near1 = worldOf(after.get("near")!).sub(newCode);
      expect(near1.length()).toBeCloseTo(near0.length(), 2);
      expect(
        worldOf(after.get("near")!).distanceTo(worldOf(before.get("near")!)),
      ).toBeGreaterThan(0.5);
      // ...and the pin 60 m away keeps its GPS position (the owner's 40 m).
      expect(after.get("far")).toEqual(before.get("far"));
      expect(codePosition(a)?.movedWithCode).toHaveLength(1);
    });

    /** The station frame the pin labelled `label` stands in. */
    function stationOf(a: ReturnType<typeof authoring>, label: string) {
      const pin = a.ctx.tourDocument
        .entries()
        .find(
          (p) => p.object.kind === "shortText" && p.object.caption === label,
        )!;
      return a.ctx.tourDocument
        .state()
        .stations.find((s) => s.id === pin.object.station)!;
    }

    // Why these tests matter (characterization before the codes move into
    // the store, plan 2026-10-20-1159 M3a/M3b): a settle that improves a
    // code saves the code in the code book (`saveLevel`,
    // creator-settle.ts:1028-1031) and moves the stations it takes along
    // through the document (`moveStationsAlong`, :1385-1398), whose undo
    // history the code book is not part of. An undo of that settle's last
    // step puts the station back - that half holds today and must keep
    // holding.
    it("an undo of the settle puts the station back, takes the code's improvement back and lets the hand go of it, and keeps its book measurement", async () => {
      const { a, stored } = await secondVisit({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
      });
      const before = stationOf(a, "near").geo;
      a.endVisit();
      expect(codePosition(a)?.applied).toBe(true);
      expect(a.codes.savedText(stored.id), "the code improved").not.toBe(
        stored.json,
      );
      expect(stationOf(a, "near").geo, "the code took it along").not.toEqual(
        before,
      );
      expect(a.codes.inHand()?.id).toBe(stored.id);
      const visits = [0, 1, 2, 3, 4, 5].filter((v) =>
        a.codes.measuredIn(stored.id, v),
      );
      expect(visits, "measured in a visit of this page").not.toEqual([]);
      expect(a.ctx.tourDocument.undo().kind).toBe("undone");
      expect(stationOf(a, "near").geo).toEqual(before);
      // Why: the hand held the improved text, and the hand's
      // text wins at every later change of the book - so an undo that only
      // put the book back would see the improvement return at the next
      // write. The undo makes the hand let go of the code it took back, its
      // measurement with it.
      expect(a.codes.inHand()).toBeNull();
      expect(a.codes.measurement()).toBeNull();
      // Why: the code keeps its BOOK measurement (the step holds
      // the texts only), so the visit that measured it still lists it for
      // a settle redone after a failed Finish.
      for (const v of visits) {
        expect(a.codes.measuredIn(stored.id, v)).toBe(true);
        expect(a.codes.visitCodes(v).map((c) => c.level.id)).toContain(
          stored.id,
        );
      }
      // This used to be a known divergence: the same undo left the improved
      // code in place, so the station was back at the old code's spot while
      // the code book still held - and the next Finish wrote - the new one.
      // The undo takes the code's improvement back too, and the earlier
      // text stays at the next render and in what the next Finish and the
      // draft write.
      a.setup.renderAuthorReadout();
      expect(a.codes.savedText(stored.id)).toBe(stored.json);
      a.codes.finished([]);
      expect(a.codes.savedText(stored.id)).toBe(stored.json);
      for (const written of [a.codes.toWrite(), a.codes.notHosted()]) {
        expect(written.find((l) => l.id === stored.id)?.json).toBe(stored.json);
      }
      // Changed live: a restored draft's text for the code does not win.
      a.codes.restoreLevels([{ id: stored.id, json: '{"from":"a draft"}' }]);
      expect(a.codes.savedText(stored.id)).toBe(stored.json);
    });

    // Why this test matters (plan M3b, Q-D): the settle moved
    // each station and object as a document action of its own - one undo
    // step and one draft write round each - so an undo took back the last
    // station only. A settle that improves a code takes two steps, the
    // visit's correction and the code's improvement, in one write round
    // (still several writes, so not crash-atomic).
    it("takes two undo steps and one draft write round for a settle that improves a code and moves its stations", async () => {
      const { a, stored } = await secondVisit({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
      });
      // A pin of this visit too: the settle re-poses it besides the
      // station the improved code takes along.
      await a.placePin("this visit", [3, 0, -2]);
      const past = a.ctx.tourDocument.state().past.length;
      let follows = 0;
      // Counted with the draft listener's own predicate
      // (`creator-document.ts`): the draft follows an edit OR a change of
      // the codes, so a code saved apart from the settle's step is a
      // second write round as well.
      a.ctx.store.listenToDocument({
        predicate: isAnyOf(isDocumentEdit, isCodeChange),
        effect: () => {
          follows += 1;
        },
      });
      a.endVisit();
      expect(a.codes.savedText(stored.id), "the code improved").not.toBe(
        stored.json,
      );
      expect(a.ctx.tourDocument.state().past.length - past).toBe(2);
      expect(follows, "the draft follows the settle once").toBe(1);
    });

    // Why this test matters (plan M3b): a redo of the settle's step puts
    // the improved text back, but NOT the hand. Intended: the undo let the
    // hand go of the code (its measurement too), and the step keeps the
    // codes' texts only - the hand is the creator's live state, and a redo
    // never re-takes a code the creator no longer holds. Pinned so a
    // change that makes the redo re-take it is a decision, not an accident.
    it("restores the improved text at a redo of the settle, but not the hand", async () => {
      const { a, stored } = await secondVisit({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
      });
      a.endVisit();
      const improved = a.codes.savedText(stored.id);
      expect(improved).not.toBe(stored.json);
      a.ctx.tourDocument.undo();
      expect(a.codes.inHand()).toBeNull();
      a.ctx.store.dispatch(tourDocumentActions.redone());
      expect(a.codes.savedText(stored.id), "the text is redone").toBe(improved);
      expect(a.codes.inHand(), "the hand stays empty").toBeNull();
      expect(a.codes.measurement()).toBeNull();
    });

    // Why these tests matter: the one-step undo
    // of a settle (Q-D) had no button. The settle lands at the visit's
    // end, so the strip offers it in the next visit, named by what it
    // takes back, and ONE tap takes back the code's improvement, the
    // station it took along and the pins it moved - and the hand lets go.
    it("offers a settle's code improvement in the strip's Undo at the next visit, and one tap takes back the code, its station and the pins it moved", async () => {
      const { a, stored, before, pins } = await secondVisit({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
      });
      const station = stationOf(a, "near").geo;
      const settledIn = a.ctx.arSessionGeneration;
      a.endVisit();
      expect(codePosition(a)?.decision).toEqual({ kind: "replace" });
      expect(a.codes.savedText(stored.id)).not.toBe(stored.json);
      expect(stationOf(a, "near").geo).not.toEqual(station);
      expect(pins()).not.toEqual(before);
      a.beginVisit();
      a.setup.renderAuthorReadout();
      expect(a.dom.undoLabel.textContent).toBe("Undo: the code's improvement");
      expect(a.dom.undoButton.disabled).toBe(false);
      const steps = a.ctx.tourDocument.state().past.length;

      a.dom.undoButton.click();
      await flush();
      expect(a.ctx.tourDocument.state().past.length, "one step").toBe(
        steps - 1,
      );
      expect(a.codes.savedText(stored.id)).toBe(stored.json);
      expect(stationOf(a, "near").geo).toEqual(station);
      expect(pins()).toEqual(before);
      expect(a.codes.inHand(), "the hand lets go").toBeNull();
      expect(a.dom.objectList.lastModel?.note).toBe(
        "Undone: the code's improvement - the code and everything that moved with it are back where they were.",
      );
      expect(a.dom.undoButton.disabled).toBe(true);
      expect(a.dom.undoLabel.textContent).toBe("Undo");
      const log = a.dispatched.filter(
        (x) => x.type === "tourAuthoring/settleUndone",
      );
      expect(log).toHaveLength(1);
      // A replay pairs the undo with the `settled` action it takes back:
      // the visit that settled, beside the visit the tap was made in.
      expect(settledIn).not.toBe(a.ctx.arSessionGeneration);
      expect(log[0]?.payload).toMatchObject({
        levelIds: [stored.id],
        settledVisitIndex: settledIn,
        arVisitIndex: a.ctx.arSessionGeneration,
      });
    });

    /** The geo of the item `caption`, as the document has it now. */
    const geoOf = (a: ReturnType<typeof authoring>, caption: string) =>
      a.ctx.tourDocument
        .objects()
        .find((o) => "caption" in o.object && o.object.caption === caption)!
        .object.geo;

    /** A tap on the strip's Undo in the next visit. */
    async function undoNextVisit(a: ReturnType<typeof authoring>) {
      a.beginVisit();
      a.setup.renderAuthorReadout();
      expect(a.dom.undoButton.disabled).toBe(false);
      a.dom.undoButton.click();
      await flush();
    }

    /** `secondVisit` with a pin of its own, tapped before its GPS came
     *  right: its tap-time geo is metres off. */
    async function visitWithPin(
      opts: Parameters<typeof secondVisit>[0] & {
        pin?: [number, number, number];
      },
    ) {
      const visit = await secondVisit(opts);
      const { a } = visit;
      a.setAlignment(yawAlignment(5, [-2, 400, 3]));
      await a.placePin("this visit", opts.pin ?? [3, 0, -2]);
      a.setAlignment(yawAlignment(opts.yawDeg, [opts.northM, 400, 0]));
      return visit;
    }

    // Why: the creator takes back the code, not the correction of what the
    // visit placed. An item left where the tap put it stands metres off and
    // nothing corrects it again; one left where the improved code had put it
    // no longer stands beside the code as the creator saw it. The oracle is
    // the same visit with a walk too short to improve the code. Swept, as
    // both errors grow with the code's move and the item's distance.
    it.each(
      [0.5, 3, 10].flatMap((northM) =>
        [0, 15, 30].flatMap((yawDeg) =>
          [1, 5, 20].map((distanceM) => ({ northM, yawDeg, distanceM })),
        ),
      ),
    )(
      "puts the visit's own pin where a settle that kept the code puts it: code moved $northM m and $yawDeg degrees, pin $distanceM m from it",
      async ({ northM, yawDeg, distanceM }) => {
        const pin: [number, number, number] = [
          distanceM * 0.8,
          0,
          -distanceM * 0.6,
        ];
        const kept = await visitWithPin({ yawDeg, northM, walkM: 5, pin });
        kept.a.endVisit();
        expect(codePosition(kept.a)?.applied).toBe(false);
        const { a, stored, before } = await visitWithPin({
          yawDeg,
          northM,
          walkM: 30,
          pin,
        });
        a.endVisit();
        expect(codePosition(a)?.decision).toEqual({ kind: "replace" });
        await undoNextVisit(a);
        expect(a.codes.savedText(stored.id)).toBe(stored.json);
        const [mine, oracle] = [a, kept.a].map((x) => geoOf(x, "this visit"));
        expect(worldOf(mine!).distanceTo(worldOf(oracle!))).toBeLessThan(1e-3);
        expect(
          Math.abs(angleDiffDeg(headingOfGeo(mine!), headingOfGeo(oracle!))),
        ).toBeLessThan(1e-2);
        // What went along with the code goes back with it, exactly.
        for (const caption of ["near", "far"]) {
          expect(geoOf(a, caption)).toEqual(before.get(caption));
        }
        expect(a.dom.objectList.lastModel?.note).toBe(
          "Undone: the code's improvement - the code and everything that moved with it are back where they were.",
        );
      },
    );

    // Why: the settle waits while the question about older work is open, and
    // Restore drops it. The result screen, the visit log and the file must
    // then agree: none of them has the code improved.
    it.each([
      ["Restore", false],
      ["Delete it", true],
    ] as const)(
      "says and logs that the code was improved only once its waiting settle lands (%s)",
      async (answer, lands) => {
        const store = memoryDraftStore();
        const page = async (levels: { id: string; json: string }[]) => {
          const a = authoring({ store });
          await openFinishableTour(a, { levels });
          setLevels(
            a.ctx,
            new Map(
              levels.map((l) => [
                l.id,
                parseQrLevel(JSON.parse(l.json) as unknown),
              ]),
            ),
          );
          setLevelTexts(a.ctx, new Map(levels.map((l) => [l.id, l.json])));
          a.setup.presentDraftForTour("https://example.test/tour.zip");
          await flush();
          return a;
        };
        const earlier = await page([]);
        await earlier.mint();
        await earlier.placePin("near", [2, 0, -1]);
        earlier.endVisit();
        await flush();
        const stored = earlier.codes.inHand()!;

        const a = await page([stored]);
        a.beginVisit();
        a.setAccuracy(5);
        a.setAlignment(yawAlignment(20, [3, 400, 0]));
        a.setWalk(walkOf(30, 30));
        // A fresh page derives the code's id at the first look (a hash).
        a.seeTheCode();
        await qrCodeId(TEXT);
        await new Promise((resolve) => setTimeout(resolve, 0));
        a.seeTheCode(undefined, TEXT, 30_000);
        await flush();
        a.endVisit();
        await flush();
        expect(codePosition(a)?.decision).toEqual({ kind: "replace" });
        expect(a.ctx.store.draftGate.waiting()).toBe(true);
        const logged = async () =>
          [...(await readDraft(store))!.visits]
            .sort((x, y) => x.atMs - y.atMs)
            .at(-1)!
            .codes.find((c) => c.levelId === stored.id)!;
        expect((await logged()).savedGeo, "while it waits").toBeUndefined();

        (lands ? a.dom.draftDiscard : a.dom.draftRestore).click();
        await flush();
        await flush();
        expect(a.ctx.store.draftGate.holding()).toBe(false);
        const now = a.codes.savedText(stored.id) ?? stored.json;
        expect(now === stored.json).toBe(!lands);
        expect((await logged()).savedGeo).toEqual(
          lands ? storedGeo(now) : undefined,
        );
        a.dom.finishButton.click();
        await finished(a.ctx);
        expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
        expect(/improved/.test(a.dom.finishStatus.textContent ?? "")).toBe(
          lands,
        );
      },
    );

    // Why: the creator can take the code's improvement back only through the
    // strip's Undo. A settle that waited for the question about older work
    // must offer it once it lands, and one that was dropped must not: there
    // is nothing to take back, or another step would go. Swept, as the offer
    // rests on the code's change.
    it.each(
      [0.5, 3, 10].flatMap((northM) =>
        [true, false].map((lands) => ({ northM, lands })),
      ),
    )(
      "offers the Undo of a settle that waited only once it landed (code moved $northM m, lands: $lands)",
      async ({ northM, lands }) => {
        const { a, stored } = await secondVisit({
          yawDeg: 20,
          northM,
          walkM: 30,
        });
        const { draftGate } = a.ctx.store;
        draftGate.hold(() => undefined);
        a.endVisit();
        await flush();
        const label = () => a.dom.undoLabel.textContent;
        expect(draftGate.waiting()).toBe(true);
        expect(label(), "while it waits").toBe("Undo");
        draftGate[lands ? "release" : "drop"]();
        await flush();
        a.beginVisit();
        a.setup.renderAuthorReadout();
        expect(label()).toBe(lands ? "Undo: the code's improvement" : "Undo");
        expect(a.dom.undoButton.disabled).toBe(!lands);
        if (!lands) return;
        expect(a.codes.savedText(stored.id)).not.toBe(stored.json);

        a.dom.undoButton.click();
        await flush();
        expect(a.codes.savedText(stored.id)).toBe(stored.json);
        expect(a.dom.objectList.lastModel?.note).toBe(
          "Undone: the code's improvement - the code and everything that moved with it are back where they were.",
        );
      },
    );

    // Why: a recording is read to find out what a visit did. A settle that
    // waits and is then dropped changed no code, so the recording must not
    // say that it was applied, and must say it once it lands.
    it.each([true, false])(
      "records a settle that waited as applied only once it landed (%s)",
      async (lands) => {
        const { a } = await secondVisit({ yawDeg: 20, northM: 3, walkM: 30 });
        const { draftGate } = a.ctx.store;
        draftGate.hold(() => undefined);
        const count = () =>
          a.dispatched.filter((x) => x.type === "tourAuthoring/settled").length;
        const before = count();
        a.endVisit();
        await flush();
        const last = () =>
          a.dispatched.filter((x) => x.type === "tourAuthoring/settled").at(-1)
            ?.payload;
        expect(last()).toMatchObject({
          waits: true,
          codePosition: { decision: { kind: "replace" }, applied: false },
          codePositions: [{ applied: false }],
        });
        draftGate[lands ? "release" : "drop"]();
        await flush();
        expect(count()).toBe(before + (lands ? 2 : 1));
        expect(codePosition(a)?.applied).toBe(lands);
        expect(Object.hasOwn(last() as object, "waits")).toBe(!lands);
      },
    );

    // Why: a failed Finish's settle and the visit's end are two steps. An
    // undo of the second leaves the code where the first put it, so an offer
    // of "the code's improvement" would promise what it does not do. With
    // the question about older work open it is as without it.
    it.each([true, false])(
      "offers no Undo of the settle after a failed Finish (it waited: %s)",
      async (waits) => {
        const { a, stored } = await secondVisit({
          yawDeg: 20,
          northM: 3,
          walkM: 30,
        });
        await openFinishableTour(a);
        const { draftGate } = a.ctx.store;
        if (waits) draftGate.hold(() => undefined);
        const read = vi
          .spyOn(a.ctx.session!, "readWholeArchive")
          .mockRejectedValue(new Error("offline"));
        tourManifestIs(a.ctx, "settled");
        a.dom.finishButton.click();
        await finished(a.ctx);
        read.mockRestore();
        a.endVisit();
        await flush();
        expect(draftGate.waiting()).toBe(waits);
        draftGate.release();
        await flush();
        expect(a.codes.savedText(stored.id)).not.toBe(stored.json);
        a.beginVisit();
        a.setup.renderAuthorReadout();
        expect(a.dom.undoLabel.textContent).toBe("Undo");
      },
    );

    // Why: a failed Finish leaves its settle to be made again, so an Undo of
    // it would be reversed without a word when the visit ends. That holds too
    // when the settle waited and lands after the failure, still in the visit.
    it.each([0.5, 3, 10])(
      "offers no Undo of a waiting settle that lands after its Finish failed (code moved %s m)",
      async (northM) => {
        const { a, stored } = await secondVisit({
          yawDeg: 20,
          northM,
          walkM: 30,
        });
        await openFinishableTour(a);
        const { draftGate } = a.ctx.store;
        draftGate.hold(() => undefined);
        const read = vi
          .spyOn(a.ctx.session!, "readWholeArchive")
          .mockRejectedValue(new Error("offline"));
        tourManifestIs(a.ctx, "settled");
        a.dom.finishButton.click();
        await finished(a.ctx);
        read.mockRestore();
        draftGate.release();
        await flush();
        a.setup.renderAuthorReadout();
        expect(a.codes.savedText(stored.id)).not.toBe(stored.json);
        expect(a.dom.undoLabel.textContent).toBe("Undo");
      },
    );

    /** As {@link secondVisit}, of a tour that a Finish can write. */
    async function secondVisitOfTour(yawDeg: number, northM: number) {
      const a = authoring();
      await openFinishableTour(a);
      await a.mint();
      await a.placePin("near", [2, 0, -1]);
      a.endVisit();
      tourManifestIs(a.ctx, "settled");
      const stored = a.codes.inHand()!;
      a.beginVisit();
      a.setAccuracy(5);
      a.setAlignment(yawAlignment(yawDeg, [northM, 400, 0]));
      a.setWalk(walkOf(30, 30));
      a.seeTheCode();
      await flush();
      return { a, stored };
    }

    // Why: the zip has the visit's items where its Finish settled them. A
    // stored code first scanned after it, judged through that alignment, was
    // moved by the alignment's error, and took those items along.
    it.each([1, 3, 8])(
      "leaves a stored code first scanned after a failed Finish, and the pin beside it, where the zip has them (alignment %s m off)",
      async (offM) => {
        const a = authoring();
        await openFinishableTour(a);
        await a.mint();
        a.endVisit();
        tourManifestIs(a.ctx, "settled");
        const stored = a.codes.inHand()!;
        a.beginVisit();
        a.setAccuracy(5);
        a.setAlignment(yawAlignment(0, [offM, 400, 0]));
        a.setWalk(walkOf(30, 30));
        await a.placePin("near", [2, 0, -1]);
        a.device.refusesEnd = true;
        a.dom.finishButton.click();
        await finished(a.ctx);
        a.device.refusesEnd = false;
        expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
        expect(a.ctx.tourDocument.entries(), "in the zip").toHaveLength(0);
        const near = itemsBy(a, "near");

        a.setAlignment(yawAlignment(0, [0, 400, 0]));
        a.seeTheCode();
        await flush();
        a.endVisit();
        await flush();

        expect(a.codes.savedText(stored.id) ?? stored.json).toBe(stored.json);
        expect(itemsBy(a, "near")).toEqual(near);
        // The recording says why it stayed.
        expect(codePosition(a)).toMatchObject({
          decision: { kind: "keep", reason: "zip-written" },
          applied: false,
        });
      },
    );

    // Why: the zip's items stand where the scanned code put them, not where
    // GPS did. What comes later, too far walked to share that scan, stood
    // beside them off by the whole GPS error.
    it.each([
      [0, 3],
      [0, 8],
      [15, 5],
    ])(
      "keeps a pin and a code added far on after a failed Finish in step with the scanned code (GPS turned %s degrees, %s m off)",
      async (turnDeg, offM) => {
        const a = authoring();
        await openFinishableTour(a);
        await a.mint();
        a.endVisit();
        tourManifestIs(a.ctx, "settled");
        const first = a.codes.inHand()!.id;
        a.beginVisit();
        a.setAlignment(yawAlignment(turnDeg, [offM, 400, 0]));
        a.setWalk(walkOf(5, 5));
        a.seeTheCode();
        await flush();
        await a.placePin("Gate", [2, 0, -1]);
        a.device.refusesEnd = true;
        a.dom.finishButton.click();
        await finished(a.ctx);
        a.device.refusesEnd = false;
        expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();

        a.setWalk(walkOf(100, 100));
        await a.placePin("Far", [90, 0, 0]);
        await a.mint(
          new Matrix4().makeTranslation(6, 0, 0),
          "https://gps.csutil.com/tour/?qr=second",
          10_000,
        );
        a.endVisit();
        await flush();

        // The first visit's odometry is the room.
        expect(
          worldOf(itemsBy(a, "Far")).distanceTo(new Vector3(90, 400, 0)),
        ).toBeLessThan(0.05);
        const codes = a.codes.references();
        const at = (which: (id: string) => boolean) =>
          worldOf(codes.find((c) => which(c.levelId))!.geo!);
        expect(
          at((id) => id !== first)
            .sub(at((id) => id === first))
            .distanceTo(new Vector3(0, 0, 6)),
        ).toBeLessThan(0.05);
      },
    );

    // Why: a settle that waited for the question about older work moves the
    // earlier pins with their code while the visit goes on. Not drawn again,
    // they keep the old frame under their new place, and a finger takes hold
    // of them off by the code's move. Swept, as that is the code's move.
    it.each(
      [0.5, 3, 10].flatMap((northM) => [
        { northM, yawDeg: 0 },
        { northM, yawDeg: 20 },
      ]),
    )(
      "draws the earlier pins again when a settle that waited lands in the visit (code moved $northM m, $yawDeg degrees)",
      async ({ northM, yawDeg }) => {
        const { a, stored } = await secondVisitOfTour(yawDeg, northM);
        const { draftGate } = a.ctx.store;
        draftGate.hold(() => undefined);
        vi.spyOn(a.ctx.session!, "readWholeArchive").mockRejectedValue(
          new Error("offline"),
        );
        a.dom.finishButton.click();
        await finished(a.ctx);
        expectHeldWhereDrawn(a, "near");
        const stood = a.inWorldGroup("near");
        draftGate.release();
        await flush();
        expect(a.codes.savedText(stored.id)).not.toBe(stored.json);
        expectHeldWhereDrawn(a, "near");
        // The room did not change: it stands where the creator saw it.
        expect(a.inWorldGroup("near").distanceTo(stood)).toBeLessThan(0.05);
      },
    );

    // Why: the tour has the settle when the scene is drawn again. An error of
    // the drawing that counted as the settle's would tell the creator that
    // nothing was corrected, leave the settle out of the recording, and stop
    // the Finish.
    it.each(["visit-end", "finish"] as const)(
      "keeps the settle though drawing the pins it moved throws (%s)",
      async (trigger) => {
        const { a, stored } = await secondVisitOfTour(20, 3);
        const errors = vi
          .spyOn(console, "error")
          .mockImplementation(() => undefined);
        const revision = a.ctx.tourDocument.revision();
        let threw = 0;
        a.drawing.fails = () => {
          if (threw > 0 || a.ctx.tourDocument.revision() === revision) return;
          threw += 1;
          throw new Error("no scene");
        };
        if (trigger === "finish") a.dom.finishButton.click();
        else a.endVisit();
        if (trigger === "finish") await finished(a.ctx);
        expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
        expect((a.ctx.saves?.newest() ?? null) !== null).toBe(
          trigger === "finish",
        );
        expect(threw).toBe(1);
        expect(errors).toHaveBeenCalled();
        errors.mockRestore();
        expect(a.codes.savedText(stored.id)).not.toBe(stored.json);
        expect(codePosition(a)).toMatchObject({ applied: true });
        expect(a.dom.status.textContent).not.toMatch(/could not be corrected/);
      },
    );

    // Why: the Undo takes back the tour's last step. A change that waited
    // behind the settle lands after it, so an offer named after the code
    // would take that change back instead.
    it("offers no Undo of a settle that waited when a later change landed with it", async () => {
      const { a } = await secondVisit({ yawDeg: 20, northM: 3, walkM: 30 });
      const { draftGate } = a.ctx.store;
      draftGate.hold(() => undefined);
      a.endVisit();
      await flush();
      const far = a.ctx.tourDocument
        .objects()
        .find((o) => o.object.kind === "shortText")!.object;
      a.ctx.tourDocument.edit(
        { ...far, caption: "Gate" } as TourObject,
        'the text of "Gate"',
      );
      draftGate.release();
      await flush();
      a.beginVisit();
      a.setup.renderAuthorReadout();
      expect(a.dom.undoLabel.textContent).toBe("Undo");
    });

    // Why: a settle that waits for the question about older work turns the
    // stations an improved code takes along when it lands, with a pin of the
    // visit that landed in one just before. That pin faces as its creator saw
    // it: as after the same visit without the question. Swept, as the turn is
    // the code's.
    it.each(
      ["a new pin", "a hosted pin's Move"].flatMap((what) =>
        [0.5, 3, 10].flatMap((northM) =>
          [0, 15, 30].map((yawDeg) => ({ what, northM, yawDeg })),
        ),
      ),
    )(
      "turns $what that waited as it does without the question: code moved $northM m and $yawDeg degrees",
      async ({ what, northM, yawDeg }) => {
        const settled = async (waits: boolean) => {
          const { a, stored } = await secondVisit({
            yawDeg,
            northM,
            walkM: 30,
          });
          const near = a.ctx.tourDocument
            .entries()
            .find(
              (e) =>
                e.object.kind === "shortText" && e.object.caption === "near",
            )!.object;
          hostInstead(a, tourOf([near]));
          if (waits) a.ctx.store.draftGate.hold(() => undefined);
          a.setAlignment(yawAlignment(5, [-2, 400, 3]));
          if (what === "a new pin") {
            await a.placePin("this visit", [3, 0, -2]);
          } else {
            a.setReticle([3, 0, -2]);
            a.dom.objectList.listHandlers!.move(near.id);
            await flush();
          }
          a.setAlignment(yawAlignment(yawDeg, [northM, 400, 0]));
          a.endVisit();
          expect(a.ctx.store.draftGate.waiting()).toBe(waits);
          a.ctx.store.draftGate.release();
          await flush();
          expect(a.codes.savedText(stored.id)).not.toBe(stored.json);
          return ["near", ...(what === "a new pin" ? ["this visit"] : [])].map(
            (caption) => geoOf(a, caption),
          );
        };
        const direct = await settled(false);
        const waited = await settled(true);
        waited.forEach((geo, i) => {
          const wanted = direct[i]!;
          expect(worldOf(geo).distanceTo(worldOf(wanted))).toBeLessThan(1e-3);
          expect(
            Math.abs(angleDiffDeg(headingOfGeo(geo), headingOfGeo(wanted))),
          ).toBeLessThan(1e-2);
        });
      },
    );

    // Why: a code that is kept changes nothing, so its sentence waits for no
    // answer: it belongs to the Finish that kept it.
    it.each([true, false])(
      "says at the Finish that a code was kept (the question about older work open: %s)",
      async (waits) => {
        const a = authoring();
        await openFinishableTour(a);
        await a.mint();
        await a.placePin("near", [2, 0, -1]);
        a.endVisit();
        tourManifestIs(a.ctx, "settled");
        a.beginVisit();
        if (waits) a.ctx.store.draftGate.hold(() => undefined);
        a.setAccuracy(5);
        a.setAlignment(yawAlignment(5, [1, 400, 0]));
        a.setWalk(walkOf(30, 5));
        a.seeTheCode();
        await flush();
        await a.placePin("first", [3, 0, -2]);
        await a.mint(
          new Matrix4().makeTranslation(20, 0, 0),
          "https://gps.csutil.com/tour/?qr=second",
          10_000,
        );
        a.dom.finishButton.click();
        await finished(a.ctx);
        expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
        expect(a.ctx.store.draftGate.waiting()).toBe(waits);
        expect(a.dom.finishStatus.textContent).toMatch(
          /Code 1: .*saved position was kept/,
        );
      },
    );

    // Why: a Finish while the question is open settles once, and the visit's
    // end settles again: two settles wait. A pin placed between them never
    // had the first one's turn, and a pin that waits is in no file, so a
    // Finish that wrote one must not take away what corrects the pin.
    it.each(
      ["fails", "writes the tour"].flatMap((finish) =>
        [
          [1, 8],
          [3, 20],
          [10, 30],
        ].map(([northM, yawDeg]) => ({ finish, northM, yawDeg })),
      ),
    )(
      "puts pins that waited where they go without the question when a Finish between $finish: code moved $northM m and $yawDeg degrees",
      async ({ finish, northM, yawDeg }) => {
        const settled = async (waits: boolean) => {
          const a = authoring();
          await openFinishableTour(a);
          await a.mint();
          // The station that the improved code takes along.
          await a.placePin("near", [2, 0, -1]);
          a.endVisit();
          tourManifestIs(a.ctx, "settled");
          const stored = a.codes.savedText(a.codes.inHand()!.id);
          a.beginVisit();
          if (waits) a.ctx.store.draftGate.hold(() => undefined);
          a.setAccuracy(5);
          a.setAlignment(yawAlignment(yawDeg!, [northM!, 400, 0]));
          a.setWalk(walkOf(30, 30));
          a.seeTheCode();
          await flush();
          const code = a.codes.inHand()!.id;
          await a.placePin("first", [3, 0, -2]);
          await a.mint(
            new Matrix4().makeTranslation(20, 0, 0),
            "https://gps.csutil.com/tour/?qr=second",
            10_000,
          );
          const session = a.ctx.session as unknown as {
            readWholeArchive: () => Promise<Blob>;
          };
          if (finish === "fails") {
            session.readWholeArchive = () =>
              Promise.reject(new Error("offline"));
          }
          a.dom.finishButton.click();
          await finished(a.ctx);
          expect(finishErrorLine(a.ctx.tourDocument.state()) === null).toBe(
            finish !== "fails",
          );
          if (finish === "fails") await a.placePin("second", [2, 0, 1]);
          a.endVisit();
          expect(a.ctx.store.draftGate.waiting()).toBe(waits);
          a.ctx.store.draftGate.release();
          await flush();
          expect(a.codes.savedText(code)).not.toBe(stored);
          return ["first", ...(finish === "fails" ? ["second"] : [])].map(
            (caption) =>
              a.ctx.tourDocument
                .objects()
                .find(
                  ({ object: o }) =>
                    o.kind === "shortText" && o.caption === caption,
                )!.object.geo,
          );
        };
        const direct = await settled(false);
        const waited = await settled(true);
        waited.forEach((geo, i) => {
          const wanted = direct[i]!;
          expect(worldOf(geo).distanceTo(worldOf(wanted))).toBeLessThan(1e-3);
          expect(
            Math.abs(angleDiffDeg(headingOfGeo(geo), headingOfGeo(wanted))),
          ).toBeLessThan(1e-2);
        });
      },
    );

    // Why: an item placed far from every look at the code was settled by the
    // visit's own GPS. The code's move says nothing about it, so taking the
    // code back must not touch it.
    it("leaves the correction of a pin placed far from the code's sighting alone", async () => {
      const { a } = await secondVisit({ yawDeg: 20, northM: 3, walkM: 30 });
      // 90 m more, there and back: far from the sighting in metres walked,
      // while the walk is still too small to fix the pin's own alignment.
      const there = walkOf(120, 0);
      a.setWalk({
        ...there,
        odometry: there.odometry.map((_, i) => [
          30 - Math.abs(30 - (i % 60)),
          0,
          0,
        ]),
      });
      a.setAlignment(yawAlignment(5, [-2, 400, 3]));
      await a.placePin("this visit", [80, 0, 0]);
      const tapped = geoOf(a, "this visit");
      a.setAlignment(yawAlignment(20, [3, 400, 0]));
      a.endVisit();
      expect(codePosition(a)?.applied).toBe(true);
      const settled = geoOf(a, "this visit");
      expect(worldOf(settled).distanceTo(worldOf(tapped))).toBeGreaterThan(1);
      await undoNextVisit(a);
      expect(geoOf(a, "this visit")).toEqual(settled);
    });

    // Why: an item that the visit only turned gets its heading corrected
    // too, and keeps the place stored beside the code.
    it("gives a pin the visit only turned the heading of a settle that kept the code", async () => {
      const visit = async (walkM: number) => {
        const made = await secondVisit({
          yawDeg: 20,
          northM: 3,
          walkM,
          unseen: (at) => {
            // Turned before the visit's GPS came right.
            at.setAlignment(yawAlignment(5, [3, 400, 0]));
            const { id } = at.ctx.tourDocument
              .entries()
              .find(
                (e) =>
                  e.object.kind === "shortText" && e.object.caption === "near",
              )!.object;
            at.setup.gestures.editPose(id, { turnDeg: 50 }, "turn");
            at.setAlignment(yawAlignment(20, [3, 400, 0]));
          },
        });
        const left = geoOf(made.a, "near");
        made.a.endVisit();
        return { ...made, left };
      };
      const kept = geoOf((await visit(5)).a, "near");
      const { a, left } = await visit(30);
      expect(codePosition(a)?.applied).toBe(true);
      await undoNextVisit(a);
      const now = geoOf(a, "near");
      expect(
        Math.abs(angleDiffDeg(headingOfGeo(now), headingOfGeo(kept))),
      ).toBeLessThan(1e-2);
      expect(worldOf(now).distanceTo(worldOf(left))).toBeLessThan(1e-3);
    });

    // Why: with two codes improved and one measured new, the Undo takes back
    // the automatic changes alone. The new code was only refined from this
    // visit's own measurement; back at its tap-time pose it would stand
    // metres from the items settled beside it.
    it("keeps the refined position of a code this visit measured when the improvement of another is taken back", async () => {
      const { a, stored } = await secondVisit({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
      });
      a.setAlignment(yawAlignment(5, [-2, 400, 3]));
      const text = "https://gps.csutil.com/tour/?qr=second";
      await a.mint(new Matrix4().makeTranslation(20, 0, 0), text, 10_000);
      const second = a.codes.ids().find((id) => id !== stored.id)!;
      const minted = a.codes.savedText(second);
      a.setAlignment(yawAlignment(20, [3, 400, 0]));
      a.endVisit();
      const refined = a.codes.savedText(second);
      expect(refined).not.toBe(minted);
      expect(a.codes.savedText(stored.id)).not.toBe(stored.json);
      await undoNextVisit(a);
      expect(a.codes.savedText(stored.id)).toBe(stored.json);
      expect(a.codes.savedText(second)).toBe(refined);
    });

    // Why: a page that dies comes back from its draft. The settle reaches
    // it in one round of writes, so there is no moment at which the draft
    // was handed the items settled for the kept code beside the improved
    // one, or the other way round: after the settle it holds the improved
    // code with its items, after the Undo the kept one with its own.
    it("hands the draft the improved code with its items, and after the Undo the kept code with its own, never a mix", async () => {
      const store = memoryDraftStore();
      const puts: string[] = [];
      const { a, stored } = await visitWithPin({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
        store: {
          ...store,
          put: (key, data) => {
            puts.push(key);
            return store.put(key, data);
          },
        },
      });
      await flush();
      const { id } = a.ctx.tourDocument
        .objects()
        .find(
          (o) => "caption" in o.object && o.object.caption === "this visit",
        )!.object;
      /** The restored draft against the page's document. */
      const drafted = async () => {
        await flush();
        const { draft } = (await readDraft(store))!;
        expect(draft.objects.find((o) => o.id === id)?.geo).toEqual(
          geoOf(a, "this visit"),
        );
        const json = draft.levels.find((l) => l.id === stored.id)?.json;
        expect(json).toBe(a.codes.savedText(stored.id));
        return json;
      };
      puts.length = 0;
      a.endVisit();
      expect(await drafted()).not.toBe(stored.json);
      // One round: no record is written twice.
      expect(new Set(puts).size).toBe(puts.length);
      const improved = geoOf(a, "this visit");
      await undoNextVisit(a);
      expect(await drafted()).toBe(stored.json);
      expect(geoOf(a, "this visit")).not.toEqual(improved);
    });

    // Why: a redo leads back to what the settle made, to the last digit, and
    // a second undo step after the Undo is the correction itself.
    it("redoes the improvement with its items, and undoes the visit's correction as a step of its own", async () => {
      const { a } = await visitWithPin({ yawDeg: 20, northM: 3, walkM: 30 });
      const tapped = geoOf(a, "this visit");
      a.endVisit();
      const settled = geoOf(a, "this visit");
      a.ctx.tourDocument.undo();
      const kept = geoOf(a, "this visit");
      expect(kept).not.toEqual(settled);
      expect(kept).not.toEqual(tapped);
      a.ctx.store.dispatch(tourDocumentActions.redone());
      expect(geoOf(a, "this visit")).toEqual(settled);
      a.ctx.tourDocument.undo();
      expect(geoOf(a, "this visit")).toEqual(kept);
      a.ctx.tourDocument.undo();
      expect(geoOf(a, "this visit")).toEqual(tapped);
    });

    // Why: the pin of the undone visit is an earlier item for the next one,
    // whose own improvement of the code must take it along like any other.
    it("takes the pin along when the next visit improves the code again", async () => {
      const { a, stored } = await visitWithPin({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
      });
      a.endVisit();
      await undoNextVisit(a);
      const code = codeWorldOf(stored.json);
      const beside = worldOf(geoOf(a, "this visit")).distanceTo(code);
      a.setAlignment(yawAlignment(-10, [4, 400, 0]));
      a.setWalk(walkOf(30, 30));
      a.seeTheCode();
      await flush();
      a.endVisit();
      expect(codePosition(a)?.applied).toBe(true);
      const moved = codeWorldOf(a.codes.savedText(stored.id)!);
      expect(moved.distanceTo(code)).toBeGreaterThan(1);
      expect(worldOf(geoOf(a, "this visit")).distanceTo(moved)).toBeCloseTo(
        beside,
        2,
      );
    });

    // Why: the settle keeps what it decided per code for the Finish's
    // result line, and an undo of the settle takes that with it - or after
    // the creator took the improvement back the result would still say
    // "the code's saved position was improved by this walk", a false
    // statement about the zip they are about to publish.
    it("says nothing of the improvement on the Finish's result once the strip's Undo took it back", async () => {
      /** The Finish's result line after the settle, the undo tapped or not. */
      const finishLine = async (tap: boolean) => {
        const { a } = await secondVisit({ yawDeg: 20, northM: 3, walkM: 30 });
        a.endVisit();
        a.beginVisit();
        a.setup.renderAuthorReadout();
        if (tap) a.dom.undoButton.click();
        await flush();
        a.endVisit();
        await openFinishableTour(a);
        tourManifestIs(a.ctx, "settled");
        a.dom.finishButton.click();
        await finished(a.ctx);
        expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
        return a.dom.finishStatus.textContent;
      };
      // The control: without the tap the line does report it.
      expect(await finishLine(false)).toMatch(/improved/);
      expect(await finishLine(true)).not.toMatch(/improved/);
    });

    it("withdraws the settle's Undo once the creator places something after it", async () => {
      const { a } = await secondVisit({ yawDeg: 20, northM: 3, walkM: 30 });
      a.endVisit();
      a.beginVisit();
      a.setup.renderAuthorReadout();
      expect(a.dom.undoButton.disabled).toBe(false);
      await a.placePin("after", [1, 0, 1]);
      expect(a.dom.undoLabel.textContent).toBe('Undo: placing the pin "after"');
    });

    // Why: a visit that only measured a new code re-mints it through the
    // end alignment - a refinement of its own measurement, no automatic
    // change of a stored code (Q-D's scope) - so nothing is offered.
    it("offers no Undo for a settle that only refined this visit's own measurement", async () => {
      const a = authoring();
      await a.mint();
      await a.placePin("near", [2, 0, -1]);
      const steps = a.ctx.tourDocument.state().past.length;
      a.endVisit();
      expect(
        a.ctx.tourDocument.state().past.length,
        "the settle took a step",
      ).toBe(steps + 1);
      a.beginVisit();
      a.setup.renderAuthorReadout();
      expect(a.dom.undoButton.disabled).toBe(true);
      expect(a.dom.undoLabel.textContent).toBe("Undo");
    });

    // Why: the async-UI rule for the settle's tap, success and failure.
    it("shows Undoing… until a settle's undo is backed up, and says so when its draft writes are refused", async () => {
      const slow = slowDraftStore();
      const { a, stored } = await secondVisit({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
        store: slow.store,
      });
      a.endVisit();
      await slow.release();
      a.beginVisit();
      a.setup.renderAuthorReadout();
      slow.mode.refuse = true;
      a.dom.undoButton.click();
      await flush();
      expect(a.dom.undoLabel.textContent).toBe("Undoing…");
      await slow.release();
      expect(a.dom.undoLabel.textContent).toBe("Undo");
      expect(a.codes.savedText(stored.id)).toBe(stored.json);
      expect(a.dom.objectList.lastModel?.note).toMatch(
        /^Undone: the code's improvement, but this device could not save a backup copy/,
      );
    });

    // Why: a settle's undo has an outcome to come like any action. A report
    // said while it is written stands for a moment only, and nobody reads it;
    // and the outcome must not take a newer hint away, unless it says that
    // this device holds no backup.
    describe("the undo of a settle, being written", () => {
      const UNDONE = /^Undone: the code's improvement/;
      const HINT = /^Point the phone at a surface/;
      async function undoing() {
        const slow = slowDraftStore();
        const { a } = await secondVisit({
          yawDeg: 20,
          northM: 3,
          walkM: 30,
          store: slow.store,
        });
        a.endVisit();
        await slow.release();
        a.beginVisit();
        await slow.release();
        a.setup.renderAuthorReadout();
        a.dom.undoButton.click();
        await flush();
        expect(a.dom.undoLabel.textContent).toBe("Undoing…");
        const note = () => a.dom.objectList.lastModel?.note;
        return { a, slow, note };
      }

      it("a report waits for its outcome", async () => {
        const { a, slow, note } = await undoing();
        const before = note();
        // An item that cannot be drawn is reported.
        await a.placePin("Broken", [3, 0, 1]);
        expect(note()).toBe(before);
        await slow.release();
        await slow.release();
        expect(note()).toMatch(UNDONE);
        a.fireTimers();
        expect(note()).toMatch(/^"Broken" is not shown in AR/);
      });

      it.each([
        ["a newer note stays", false, HINT],
        ["a failed backup is said over a newer note", true, UNDONE],
      ])("%s", async (_what, refuse, stands) => {
        const { a, slow, note } = await undoing();
        const { id } = a.ctx.tourDocument.entries()[0]!.object;
        a.ctx.reticle = null;
        a.dom.objectList.listHandlers!.move(id);
        expect(note()).toMatch(HINT);
        slow.mode.refuse = refuse;
        await slow.release();
        await slow.release();
        expect(note()).toMatch(stands);
      });
    });

    // Why this test matters (plan M3b): what the undo puts back must reach
    // the draft too, or a reload after the undo restores the improved code
    // the creator took back. The codes record follows the undo and the
    // hand letting go: it keeps the earlier text, and names no hand.
    it("writes the earlier text into the draft's codes at an undo of the settle", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const { a, stored } = await secondVisit({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
        store,
      });
      a.endVisit();
      await flush();
      const codes = () =>
        JSON.parse(files.get(CODES_KEY) as string) as {
          level: { id: string; json: string } | null;
          levels: { id: string; json: string }[];
        };
      const improved = codes().levels.find((l) => l.id === stored.id)?.json;
      expect(improved, "the settle wrote the improved code").not.toBe(
        stored.json,
      );
      a.ctx.tourDocument.undo();
      await flush();
      expect(codes().level).toBeNull();
      expect(codes().levels.find((l) => l.id === stored.id)?.json).toBe(
        stored.json,
      );
    });

    // Why this test matters (code book plan M4b, the owner's choice after
    // the M3 sweep): an improved code took every pin within 40 m along,
    // including pins that belong to ANOTHER code nearby - dragging them off
    // that code. A pin nearer another code of the tour stays put.
    it("leaves a pin nearer another code of the tour where it is", async () => {
      const { a, stored, before, pins } = await secondVisit({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
      });
      // A second code of the tour stands right at the near pin.
      setLevels(
        a.ctx,
        new Map([
          [
            "other0000001",
            {
              version: 1,
              qr: {
                text: "https://example.invalid/?qr=other",
                physicalSizeM: 0.16,
                geo: { ...before.get("near")!, rotation: [0, 0, 0, 1] },
              },
            } as never,
          ],
        ]),
      );
      a.endVisit();
      expect(a.codes.inHand()?.json).not.toBe(stored.json);
      expect(codePosition(a)?.applied).toBe(true);
      expect(pins().get("near")).toEqual(before.get("near"));
      expect(codePosition(a)?.movedWithCode).toHaveLength(0);
    });

    it("moves a pin the hosted zip carries too, as an edit by id the Finish writes", async () => {
      // Why: in the field the pins near the code come from the tour file,
      // not from this page's earlier visits; they must move the same way.
      const { a, before } = await secondVisit({
        yawDeg: 20,
        northM: 3,
        walkM: 30,
      });
      const hosted = a.ctx.tourDocument
        .entries()
        .find(
          (p) => p.object.kind === "shortText" && p.object.caption === "near",
        )!.object;
      hostInstead(a, tourOf([hosted]));
      a.endVisit();
      const edit = a.ctx.tourDocument
        .entries()
        .find((p) => p.object.id === hosted.id);
      expect(edit, "an edit by id in the page's work").toBeDefined();
      expect(edit!.object.geo).not.toEqual(before.get("near"));
      expect(edit!.placement).toBeUndefined();
    });

    // Why (tour editor plan 2026-10-17-1816, D17, the owner's condition):
    // in version 3 an improved code moves the whole STATION a hosted pin
    // sits in, atomically. The pin's local pose is never rewritten - not by
    // the settle, and not by the Finish that writes the move.
    it("moves the station of a hosted pin with an improved code, and the Finish keeps the pin's local pose", async () => {
      const { a } = await secondVisit({ yawDeg: 20, northM: 3, walkM: 30 });
      const hosted = a.ctx.tourDocument
        .entries()
        .find(
          (p) => p.object.kind === "shortText" && p.object.caption === "near",
        )!.object;
      const opened = tourOf([hosted]);
      hostInstead(a, opened);
      const [station] = opened.stations;
      a.endVisit();
      expect(codePosition(a)?.applied).toBe(true);
      const moved = a.ctx.tourDocument.manifest()!;
      const [after] = moved.stations;
      expect(after!.geo).not.toEqual(station!.geo);
      // The blocks as they were: the same local poses, re-expressed in no
      // frame (the station moved, they ride along).
      expect(stationBlocks(after!)).toEqual(stationBlocks(station!));
      // The page's edit is the pin where its moved station puts it.
      const edit = a.ctx.tourDocument
        .entries()
        .find((p) => p.object.id === hosted.id);
      expect(edit!.object.geo).toEqual(tourObjects(moved)[0]!.geo);
      expect(codePosition(a)?.movedWithCode.map((m) => m.id)).toEqual([
        hosted.id,
      ]);

      // The page's tour stays the moved one (the archive only gains a
      // file to rebuild from).
      await openFinishableTour(a);
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
      const written = parseTourManifest(
        JSON.parse(serializeTourManifest(a.ctx.tourDocument.manifest()!)),
      );
      const home = written.stations.find((s) => s.id === station!.id)!;
      expect(stationBlocks(home).map((i) => i.pose)).toEqual(
        stationBlocks(station!).map((i) => i.pose),
      );
      expect(home.geo).toEqual(after!.geo);
    });

    it("keeps the stored position for a standing re-measure (R1: too little walking for the GPS accuracy)", async () => {
      const { a, stored, before, pins } = await secondVisit({
        yawDeg: 41,
        northM: 0.9,
        walkM: 6,
        accuracyM: 7,
      });
      a.endVisit();
      expect(a.codes.inHand()).toEqual(stored);
      expect(codePosition(a)?.decision).toMatchObject({
        kind: "keep",
        reason: "not-walked",
      });
      expect(pins()).toEqual(before);
    });

    it("keeps a stored position whose own walk was good, however well this visit walked", async () => {
      const { a, stored } = await secondVisit({
        yawDeg: 10,
        northM: 2,
        walkM: 30,
      });
      a.endVisit();
      const improved = a.codes.inHand()!;
      expect(improved.json).not.toBe(stored.json);
      // A third visit: the improved position recorded its walk (D31) and
      // stays.
      a.beginVisit();
      a.setAlignment(yawAlignment(-10, [1, 400, 0]));
      a.setWalk(walkOf(30, 30));
      a.seeTheCode();
      await flush();
      a.endVisit();
      expect(a.codes.inHand()).toEqual(improved);
      expect(codePosition(a)?.decision).toEqual({
        kind: "keep",
        reason: "stored-good",
      });
    });

    // Why this test matters (code book plan M4 milestone review #2): since
    // M4c-3 a stored code is solved at the size the tour stores for it, but
    // a replaced position was re-minted at the size FIELD's value. A tour
    // printed at 0.30 m, opened in a page whose field says 0.16, got a pose
    // solved at 0.30 written into a level labelled 0.16 - and visitors
    // solving at 0.16 put the code at about half its true distance.
    it("re-mints a replaced stored code at the size it was solved at, not the size field's", async () => {
      const first = authoring();
      await first.mint();
      first.endVisit();
      const earlier = first.codes.inHand()!;
      const parsed = JSON.parse(earlier.json) as {
        qr: { physicalSizeM: number };
      };
      parsed.qr.physicalSizeM = 0.3;
      const hosted = { id: earlier.id, json: JSON.stringify(parsed) };

      const a = authoring();
      await openFinishableTour(a, { levels: [hosted] });
      setLevels(a.ctx, new Map([[hosted.id, parseQrLevel(parsed)]]));
      expect(a.ctx.activeSizeM).not.toBeCloseTo(0.3, 3);
      a.setAccuracy(5);
      a.setAlignment(yawAlignment(20, [3, 400, 0]));
      a.setWalk(walkOf(30, 30));
      await a.mint();
      a.endVisit();

      expect(codePosition(a)?.decision).toEqual({ kind: "replace" });
      const replaced = parseQrLevel(
        JSON.parse(a.codes.inHand()!.json) as unknown,
      );
      expect(replaced.qr.physicalSizeM).toBeCloseTo(0.3, 9);
    });

    it("says on the result screen why the position was kept", async () => {
      const a = authoring();
      await openFinishableTour(a);
      await a.mint();
      a.endVisit();
      a.beginVisit();
      a.setAccuracy(5);
      a.setWalk(walkOf(30, 4));
      a.seeTheCode();
      await flush();
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
      expect(a.dom.finishStatus.textContent).toMatch(
        // 4 m walked against the 24 m that 5 m accuracy needs.
        /The code's saved position was kept: this visit's walk was about 20 m too short for the GPS accuracy to improve it\./,
      );
    });
  },
);

describe(
  "the summary after Finish: every visit kept page-side and in the draft (authoring plan 2026-09-28-0953 M3b)",
  { timeout: SLOW_MS },
  () => {
    // Why these tests matter: the store wipes a visit's walk and alignment
    // at its end, so unless the settle copies them out the summary after
    // Finish has nothing to judge - and the owner's question ("should I go
    // back and scan more?") is answered from ONE visit at best. The code
    // must reach the log through each visit's OWN alignment: the settle's
    // code-corrected one would just repeat the stored pose and fake an
    // agreement between visits.
    const TOUR = "https://example.test/tour.zip";

    /** A walk 30 m North and back, one device fix per metre, 3-7 m GPS. */
    function walk(): { fixes: unknown[]; odometry: number[][] } {
      const fixes: unknown[] = [];
      const odometry: number[][] = [];
      for (let i = 0; i <= 60; i += 1) {
        const n = i <= 30 ? i : 60 - i;
        fixes.push({
          latitude: ZERO.lat + (n / 6_371_000) * (180 / Math.PI),
          longitude: ZERO.lon,
          latLongAccuracy: 3 + (i % 5),
        });
        odometry.push([n, 0, 0]);
      }
      return { fixes, odometry };
    }

    function summaryFake() {
      const shown: SummaryModel[] = [];
      let hidden = 0;
      return {
        shown,
        hidden: () => hidden,
        show: (model: SummaryModel) => {
          shown.push(model);
        },
        hide: () => {
          hidden += 1;
        },
      };
    }

    /** The code's geo through `alignment`, as a visit's log must hold it. */
    function codeThrough(alignment: number[], origin?: Matrix4) {
      const world = throughAlignment(
        odomNueFromWebXr(inOrigin(TRUE_CODE, origin)),
        alignment,
      )!;
      return mintQrGeoPose({
        worldNuePosition: {
          x: world.position[0],
          y: world.position[1],
          z: world.position[2],
        },
        worldNueRotation: [...world.rotation],
        zero: ZERO,
      });
    }

    it("logs each visit at its settle, through its own alignment, into the draft, and the Finish summarises both", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const summary = summaryFake();
      const a = authoring({ store, summary });
      await openFinishableTour(a);
      a.setup.presentDraftForTour(TOUR);
      await flush();
      a.setWalk(walk());

      // Visit 1 measures the code and places a pin.
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      const first = a.codes.inHand();
      a.endVisit();
      await flush();

      // Visit 2: its own odometry origin and another GPS alignment; it
      // only SEES the code, so its settle is code-corrected - but its log
      // must hold the code through its PLAIN alignment.
      const origin = new Matrix4().makeRotationY(0.4).setPosition(5, 0, 2);
      const second = yawAlignment(12, [6, 400, -3]);
      a.setAlignment(second);
      a.beginVisit();
      expect(summary.hidden()).toBeGreaterThan(0);
      for (let i = 0; i < 8; i += 1) {
        captured.configs.at(-1)?.onDetection?.(detection(i, origin));
      }
      await flush();
      a.endVisit();
      await flush();

      const keys = [...files.keys()].filter((k) => k.startsWith(visitKey("")));
      expect(keys).toHaveLength(2);
      const entries = keys
        .map((k) => parseVisitLogEntry(files.get(k) as string)!)
        .sort((x, y) => x.atMs - y.atMs || x.visitId.localeCompare(y.visitId));
      expect(entries.map((e) => e.codes[0]?.levelId)).toEqual([
        first?.id,
        first?.id,
      ]);
      expect(entries[0]?.gpsAccuracyM).toBe(5);
      expect(entries[0]?.baselineM).toBeGreaterThan(27);
      const expected = codeThrough(second, origin);
      expect(entries[1]?.codes[0]?.geo.lat).toBeCloseTo(expected.lat, 7);
      expect(entries[1]?.codes[0]?.geo.lon).toBeCloseTo(expected.lon, 7);

      // A reload: a new read of the same files brings both back.
      expect((await readDraft(store))?.visits).toHaveLength(2);

      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
      const model = summary.shown.at(-1);
      expect(model?.tracks).toHaveLength(2);
      expect(model?.codes).toHaveLength(1);
      expect(model?.codes[0]?.levelId).toBe(first?.id);
      // What visitors get is graded by the visit that saved the stored
      // pose (M3a/M3b review #2); what the visits suggest combines both.
      expect(model?.codes[0]?.verdict.numbers?.visitCount).toBe(1);
      expect(model?.codes[0]?.reference?.ringM).toBe(5);
      expect(model?.codes[0]?.estimateVerdict?.numbers?.visitCount).toBe(2);
      expect(model?.objects.map((o) => o.label)).toEqual(["Gate"]);
    });

    // Why these tests matter: walks of a whole page, in which the hosted file
    // changes between two loads. Each once lost the phone's own work.
    describe("the draft over a tour file that changed since", () => {
      /** A pin the hosted zip carries. */
      function hosted(id: string, label: string): TourObject {
        return mintPin({
          id,
          label,
          worldNuePosition: { x: 4, y: 400, z: 2 },
          zero: ZERO,
          nowIso: "2026-09-29T10:00:00.000Z",
        })!;
      }

      /** One page load: the tour as hosted now, the draft presented;
       *  `undefined` is a phone without a draft store. */
      async function load(
        store: DraftFileStore | undefined,
        objects: TourObject[],
      ): Promise<ReturnType<typeof authoring>> {
        const a = authoring(store === undefined ? {} : { store });
        await openFinishableTour(a);
        a.ctx.tourDocument.open(tourOf(objects));
        a.setup.presentDraftForTour(TOUR);
        await flush();
        return a;
      }

      it("offers a placement moved after a download-only Finish (review #2)", async () => {
        const store = memoryDraftStore();
        const a = await load(store, []);
        a.setWalk(walk());
        await a.mint();
        await a.placePin("Gate", [2, 0, -1]);
        a.endVisit();
        await flush();
        a.device.live = false;
        a.dom.finishButton.click();
        await finished(a.ctx);
        // The page's manifest now holds the pin; the hosted zip does not.
        const id = tourObjects(a.ctx.tourDocument.manifest()!)[0]!.id;
        a.dom.objectList.listHandlers!.editText(id, "Gate, edited");
        await flush();
        // The zip was never uploaded: the reload sees the tour without it.
        const b = await load(store, []);
        await vi.waitFor(() => {
          expect(b.dom.draftOfferText.textContent).not.toBe("");
        });
        expect(b.dom.draftOfferText.textContent).toMatch(/1 thing you placed/);
      });

      it("offers a later edit of an object the phone itself published (review #1)", async () => {
        const store = memoryDraftStore();
        const a0 = hosted("h1", "Gate");
        const a = await load(store, [a0]);
        a.setWalk(walk());
        await a.mint();
        a.endVisit();
        await flush();
        a.dom.objectList.listHandlers!.editText("h1", "Gate, phone 1");
        await flush();
        // The creator uploaded that edit: the next load opens it hosted.
        const a1 = { ...a0, caption: "Gate, phone 1" } as TourObject;
        const b = await load(store, [a1]);
        // The visits are offered: answered first, since an edit made over
        // the undecided draft would wait and Restore would drop it.
        await vi.waitFor(() => {
          expect(b.dom.draftOfferText.textContent).not.toBe("");
        });
        b.dom.draftRestore.click();
        await flush();
        b.dom.objectList.listHandlers!.editText("h1", "Gate, phone 2");
        await flush();
        // The tab dies before a Finish: the reload, still hosted at A1.
        const c = await load(store, [a1]);
        await vi.waitFor(() => {
          expect(c.dom.draftOfferText.textContent).not.toBe("");
        });
        expect(c.dom.draftOfferText.textContent).toMatch(/1 change/);
      });

      // Why: the creator uploads this page's own Finish from the same tab and
      // edits again. The upload has the first edit, and only the draft has
      // the later one.
      it("offers an edit made after the creator uploaded this page's own Finish", async () => {
        const store = memoryDraftStore();
        const a = await load(store, [hosted("h1", "Gate")]);
        a.setWalk(walk());
        await a.mint();
        a.endVisit();
        await flush();
        a.dom.objectList.listHandlers!.editText("h1", "Gate, phone 1");
        await flush();
        a.device.live = false;
        a.dom.finishButton.click();
        await finished(a.ctx);
        // As the next open reads it: parsed from the written file, not the
        // page's in-memory object.
        const uploaded = tourObjects(
          parseTourManifest(
            JSON.parse(serializeTourManifest(a.ctx.tourDocument.manifest()!)),
          ),
        ).find((o) => o.id === "h1")!;
        // Uploaded from this tab; the page stays open and edits again.
        a.dom.objectList.listHandlers!.editText("h1", "Gate, phone 2");
        await flush();
        const c = await load(store, [uploaded]);
        await vi.waitFor(() => {
          expect(c.dom.draftOfferText.textContent).not.toBe("");
        });
        expect(c.dom.draftOfferText.textContent).toMatch(/1 change/);
      });

      // Why: an edit made while the draft is still opening waits for the
      // answer; Restore drops it and says to make it again, and the edit made
      // again over the desktop's version must be offered at the next load.
      it("keeps an edit made while the draft opens, over a desktop edit", async () => {
        const store = memoryDraftStore();
        const a0 = hosted("h1", "Gate");
        const a = await load(store, [a0]);
        a.setWalk(walk());
        await a.mint();
        a.endVisit();
        await flush();
        a.dom.objectList.listHandlers!.editText("h1", "Gate, phone");
        await flush();
        const desk = { ...a0, caption: "Gate, desk" } as TourObject;
        let open!: () => void;
        const b = authoring({
          store,
          storeOpens: new Promise<void>((r) => {
            open = r;
          }),
        });
        await openFinishableTour(b);
        b.ctx.tourDocument.open(tourOf([desk]));
        b.setup.presentDraftForTour(TOUR);
        b.dom.objectList.listHandlers!.editText("h1", "Gate, phone again");
        await flush();
        open();
        await flush();
        // The edit waited for the answer; Restore dropped it.
        await vi.waitFor(() => {
          expect(b.dom.draftOfferText.textContent).not.toBe("");
        });
        b.dom.draftRestore.click();
        await flush();
        expect(b.ctx.placementNote).toContain(DRAFT_EDIT_MAKE_AGAIN);
        b.dom.objectList.listHandlers!.editText("h1", "Gate, phone again");
        await flush();
        const c = await load(store, [desk]);
        await vi.waitFor(() => {
          expect(c.dom.draftOfferText.textContent).not.toBe("");
        });
        expect(c.dom.draftOfferText.textContent).toMatch(/1 change/);
      });
    });

    it("brings a restored draft's visits back into the summary after a reload", async () => {
      const store = memoryDraftStore();
      const a = authoring({ store });
      await openFinishableTour(a);
      a.setup.presentDraftForTour(TOUR);
      await flush();
      a.setWalk(walk());
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      a.endVisit();
      await flush();

      // The page reloads: a new setup over the same draft files.
      const summary = summaryFake();
      const b = authoring({ store, summary });
      await openFinishableTour(b);
      b.setup.presentDraftForTour(TOUR);
      await vi.waitFor(() => {
        // The fake elements start visible: wait for the offer's words.
        expect(b.dom.draftOfferText.textContent).not.toBe("");
      });
      b.dom.draftRestore.click();
      b.device.live = false;
      b.dom.finishButton.click();
      await finished(b.ctx);
      expect(finishErrorLine(b.ctx.tourDocument.state())).toBeNull();
      expect(summary.shown.at(-1)?.tracks).toHaveLength(1);
      expect(summary.shown.at(-1)?.codes[0]?.verdict.numbers?.visitCount).toBe(
        1,
      );
      // The restored visit still says which pose it saved.
      expect(summary.shown.at(-1)?.codes[0]?.reference?.ringM).not.toBeNull();
    });

    // Why this test matters: a visit that only re-scans
    // a hosted code leaves a draft with no object, no deletion and no new
    // measurement. Its file is the summary's only evidence for that code, and
    // no zip carries it, so it stays until the author discards it.
    it("keeps a draft that holds only AR visits across a reload, offers them, and drops them only on a discard", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = authoring({ store });
      await openFinishableTour(a);
      a.setup.presentDraftForTour(TOUR);
      await flush();
      a.setWalk(walk());
      // A visit that only SEES the code: nothing measured, nothing placed.
      a.seeTheCode();
      await flush();
      a.endVisit();
      await flush();
      const visitFiles = () =>
        [...files.keys()].filter((k) => k.startsWith(visitKey("")));
      expect(visitFiles()).toHaveLength(1);

      // The page reloads: a new setup over the same draft files.
      const b = authoring({ store });
      await openFinishableTour(b);
      b.setup.presentDraftForTour(TOUR);
      await vi.waitFor(() => {
        expect(b.dom.draftOfferText.textContent).toMatch(/1 AR visit/);
      });
      await flush();
      expect(visitFiles()).toHaveLength(1);

      b.dom.draftDiscard.click();
      await vi.waitFor(() => {
        expect(visitFiles()).toHaveLength(0);
      });
    });

    // Why this test matters (M3a/M3b review #6): only the code in hand got
    // a visit record, so every other stored code of the tour said "scan
    // it again" forever, however often it was seen. A stable sighting of
    // any stored code is that code's visit, through the visit's PLAIN
    // alignment like every visit record - and it must not take the code in
    // hand, which would change what the settle corrects through.
    it("logs a stable sighting of the tour's other stored code as that code's visit, without taking it in hand", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = authoring({ store });
      await openFinishableTour(a);
      a.setup.presentDraftForTour(TOUR);
      await flush();
      a.setWalk(walk());
      const alignment = yawAlignment(12, [6, 400, -3]);
      a.setAlignment(alignment);
      await a.mint();
      const inHand = a.codes.inHand()!;
      const otherText = `${TEXT}&n=2`;
      const otherId = await qrCodeId(otherText);
      setLevels(
        a.ctx,
        new Map([[otherId, parseQrLevel(JSON.parse(inHand.json) as unknown)]]),
      );
      for (let i = 0; i < 8; i += 1) {
        captured.configs.at(-1)?.onDetection?.({
          ...detection(i),
          text: otherText,
        });
      }
      await vi.waitFor(() => {
        expect(a.ctx.lastDetectedText).toBe(otherText);
      });
      // The setup derives the new text's level id with an async hash
      // (`identify`) before it can log the sighting; one more hash of the
      // same text, started after it, and a turn, outlast it.
      await qrCodeId(otherText);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await flush();
      expect(a.codes.inHand()).toEqual(inHand);
      a.endVisit();
      await flush();

      const key = [...files.keys()].find((k) => k.startsWith(visitKey("")))!;
      const entry = parseVisitLogEntry(files.get(key) as string)!;
      expect(entry.codes.map((c) => c.levelId).sort()).toEqual(
        [inHand.id, otherId].sort(),
      );
      const other = entry.codes.find((c) => c.levelId === otherId)!;
      const expected = codeThrough(alignment);
      expect(other.geo.lat).toBeCloseTo(expected.lat, 7);
      expect(other.geo.lon).toBeCloseTo(expected.lon, 7);
      // The other code's record is a sighting, never the pose saved here.
      expect(other.savedGeo).toBeUndefined();
      expect(
        entry.codes.find((c) => c.levelId === inHand.id)?.savedGeo,
      ).toBeDefined();
    });

    // Why this test matters (code book plan M5b): the summary numbered its
    // codes in an order that put the code in hand first, so after a second
    // code took the hand the first one became "Code 2". It numbers them as
    // every label does: the tour's codes, then this page's, in the order
    // they were taken.
    it("numbers the codes in the order they were taken, not by the hand", async () => {
      const summary = summaryFake();
      const a = authoring({ summary });
      await openFinishableTour(a);
      await a.mint();
      const first = a.codes.inHand()!;
      await a.mint(
        new Matrix4().makeTranslation(20, 0, 0),
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      const second = a.codes.inHand()!;
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
      expect(summary.shown.at(-1)?.codes.map((c) => c.levelId)).toEqual([
        first.id,
        second.id,
      ]);
    });

    it("drops the summary and the visits when the tour closes", async () => {
      const summary = summaryFake();
      const a = authoring({ summary });
      a.setWalk(walk());
      await a.mint();
      a.endVisit();
      a.setup.resetFinishStep();
      expect(summary.hidden()).toBeGreaterThan(0);
      await openFinishableTour(a);
      a.codes.setInHand({ id: "lvl", json: "{}" }, null);
      a.device.live = false;
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(summary.shown.at(-1)?.tracks).toEqual([]);
    });
  },
);

describe(
  "the settle at each object's own moment (D33)",
  { timeout: SLOW_MS },
  () => {
    // Why these tests matter: the pure planner is tested on its own; these
    // pin the WIRING - the creator setup feeds the picks the session's GPS
    // extent and the alignment at each moment, so a pin placed after the
    // session matured settles through the alignment at its placement, and
    // the drift folded into the alignment by the visit's end never reaches
    // it. A visit that never matures still falls back to the end alignment.

    /** Twelve device fixes spanning `spanM` m North, with the coordinates
     *  the GPS extent reads. */
    function walkSpanning(spanM: number): {
      fixes: unknown[];
      odometry: number[][];
    } {
      const fixes = Array.from({ length: 12 }, (_, i) => {
        const n = (spanM * i) / 11;
        return {
          id: `gps-${String(i)}`,
          timestamp: 1_000 * i,
          coordinates: [n, 400, 0],
          latitude: ZERO.lat + (n / 6_371_000) * (180 / Math.PI),
          longitude: ZERO.lon,
          latLongAccuracy: 4,
        };
      });
      return { fixes, odometry: fixes.map((_, i) => [(spanM * i) / 11, 0, 0]) };
    }

    const atPlacement = yawAlignment(0, [0, 400, 0]);
    const drifted = yawAlignment(9, [6, 400, -3]);

    it("settles a pin placed after the session matured through the alignment at its placement", async () => {
      const a = authoring();
      a.setWalk(walkSpanning(100));
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      // By the visit's end the alignment has the walk's drift folded in.
      a.setAlignment(drifted);
      a.endVisit();
      const log = a.settledLogs().at(-1)!.payload;
      expect(log.objects[0]!.usedAlignment).toEqual(atPlacement);
      expect(log.levelAlignment).toEqual(atPlacement);
      const pin = a.ctx.tourDocument.entries()[0]!.object;
      const expected = throughAlignment(
        { position: [2, 0, -1], rotation: [0, 0, 0, 1] },
        atPlacement,
      )!.position;
      expect(
        new Vector3(...objectPoseNue(pin.geo, ZERO).positionNue).distanceTo(
          new Vector3(...expected),
        ),
      ).toBeLessThan(1e-3);
    });

    it("does not count GPS fixes spread over 100 m as mature while the device stood still", async () => {
      // Why: one far-off fix spreads the GPS fixes over tens of metres while
      // the device has not moved, and that alignment's yaw is noise. Counted
      // mature, a pin would be fixed through it for good; the device's own
      // odometry extent bounds the maturity, so the pin waits for the end.
      const a = authoring();
      const spread = walkSpanning(100);
      a.setWalk({
        fixes: spread.fixes,
        odometry: spread.odometry.map(() => [0, 0, 0]),
      });
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      a.setAlignment(drifted);
      a.endVisit();
      const log = a.settledLogs().at(-1)!.payload;
      expect(log.objects[0]!.usedAlignment).toEqual(drifted);
    });

    it("falls back to the end alignment when the session never matures", async () => {
      const a = authoring();
      a.setWalk(walkSpanning(30));
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      a.setAlignment(drifted);
      a.endVisit();
      const log = a.settledLogs().at(-1)!.payload;
      expect(log.objects[0]!.usedAlignment).toEqual(drifted);
      expect(log.levelAlignment).toEqual(drifted);
    });
  },
);

describe(
  "characterization before the split (code book plan M1: a sampled mutation pass found these unpinned)",
  { timeout: SLOW_MS },
  () => {
    // Why these tests matter: M2 moves creator-setup.ts into modules and is
    // verified by the composed tests passing unchanged. A sampled mutation
    // pass (twelve hand-made mutants, 2026-10-06) found four behaviours no
    // test could notice; each is pinned here so the split cannot drop one
    // (Finish held during a measurement: fused-pose-wiring.test.ts, which
    // can hold the identity hash).

    it("does not retry a measurement the mint refused on every render (once per visit and code)", async () => {
      // No zero yet: the gate is open, the mint refuses. Retrying it on
      // every frame would rewrite the note at frame rate and never stop.
      const a = authoring();
      a.setZero(null);
      a.seeTheCode();
      await flush();
      expect(a.ctx.placementNote).toMatch(/GPS alignment/);
      a.ctx.placementNote = null;
      a.seeTheCode();
      a.setup.renderAuthorReadout();
      await flush();
      expect(a.ctx.placementNote).toBeNull();
      // Positive control (M1 review #7): in the NEXT visit the code is tried
      // again - so the silence above is the once-per-visit rule, not a
      // retry that merely had not landed yet.
      a.endVisit();
      a.beginVisit();
      a.seeTheCode();
      await flush();
      expect(a.ctx.placementNote).toMatch(/GPS alignment/);
    });

    // Why: the visit's end renders the readout at every change it makes (the
    // settle, the selection going), and each render measures a code whose
    // gate is open. A measurement started there outlives its visit: it
    // reads a session that is being torn down, and keeps the next visit
    // from measuring until it settles.
    it.each([
      ["not measured yet", false],
      ["whose measurement was refused earlier in the visit", true],
    ])(
      "starts no measurement of a code %s while the visit ends",
      async (_, tried) => {
        const a = authoring({ oneStore: true });
        await openFinishableTour(a);
        if (tried) {
          a.setZero(null);
          a.seeTheCode();
          await flush();
          a.setZero(ZERO);
        }
        await a.placePin("Gate", [2, 0, -1]);
        // Too few GPS fixes for the gate, until the visit's last moment.
        a.setWalk({ fixes: [], odometry: [] });
        a.seeTheCode();
        await flush();
        a.ctx.placementNote = null;
        a.setWalk(walked(20));
        const measured = () =>
          a.dispatched.filter((x) => x.type === "tourAuthoring/codeMeasured")
            .length;
        expect(measured()).toBe(0);
        const started = a.ctx.mintGeneration;
        a.setup.endAuthorVisit();
        expect(a.ctx.mintGeneration).toBe(started);
        a.endVisit();
        await flush();
        expect(measured()).toBe(0);
        // The next visit measures it as ever.
        a.beginVisit();
        await a.mint();
        expect(measured()).toBe(1);
      },
    );

    // Why: a visit's end that throws leaves the visit's number as it was, so
    // the next visit starts under it. Its codes must be measured all the
    // same, or the creator walks a whole visit with nothing measured.
    it("measures in the next visit after a visit's end that threw", async () => {
      const a = authoring({ oneStore: true });
      await openFinishableTour(a);
      const broken = vi
        .spyOn(a.ctx.tourDocument, "finishWaits")
        .mockImplementation(() => {
          throw new Error("broken");
        });
      expect(() => {
        a.setup.endAuthorVisit();
      }).toThrow("broken");
      broken.mockRestore();
      endQrPipeline(a.ctx);
      a.beginVisit();
      await a.mint();
      expect(
        a.dispatched.filter((x) => x.type === "tourAuthoring/codeMeasured"),
      ).toHaveLength(1);
    });

    // Why: the visit's Undo puts an item back where the settle would have
    // to correct it, so it must not outlive its visit, and an arm left on
    // would start a station in the next one. Neither may hang on whether
    // the settle went through.
    it("ends the visit's Undo and its armed station though the settle throws", async () => {
      const a = authoring({ oneStore: true });
      await openFinishableTour(a);
      await a.placePin("Gate", [2, 0, -1]);
      const { id } = a.ctx.tourDocument.entries()[0]!.object;
      a.dom.objectList.listHandlers!.remove(id);
      await flush();
      a.dom.newStationButton.click();
      expect(a.dom.undoLabel.textContent).toBe('Undo: delete "Gate"');
      expect(a.ctx.tourDocument.newStationArmed()).toBe(true);
      const broken = vi
        .spyOn(a.ctx.tourDocument, "stationPlacements")
        .mockImplementation(() => {
          throw new Error("broken");
        });
      expect(() => {
        a.setup.endAuthorVisit();
      }).toThrow("broken");
      broken.mockRestore();
      expect(a.dom.undoLabel.textContent).toBe("Undo");
      expect(a.dom.undoButton.disabled).toBe(true);
      expect(a.ctx.tourDocument.newStationArmed()).toBe(false);
    });

    // Why: a Finish that wrote its zip ends the session, and the visit is
    // settled by then. An error between the two leaves the session running
    // with a settled visit: what the creator places next would keep the
    // position of its tap for good, unsaid. It is settled through what the
    // zip's items went through, so the two stay as far apart as in the room.
    it("settles what is placed after a Finish whose session keeps running", async () => {
      const a = authoring({ oneStore: true });
      await openFinishableTour(a);
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      await a.placePin("Gate", [2, 0, -1]);
      const broken = vi.spyOn(a.codes, "finished").mockImplementation(() => {
        throw new Error("broken");
      });
      a.dom.finishButton.click();
      await finished(a.ctx);
      broken.mockRestore();
      expect(a.device.live).toBe(true);
      expect(a.dom.finishBlock.hidden).toBe(false);
      const written = itemsBy(a, "Gate");
      a.setAlignment(yawAlignment(20, [15, 401, -8]));
      await a.placePin("Mill", [4, 0, 1]);
      a.endVisit();
      await flush();
      expect(
        worldOf(itemsBy(a, "Mill")).distanceTo(new Vector3(4, 400, 1)),
      ).toBeLessThan(1e-2);
      // What the zip has already stays as it was written.
      expect(itemsBy(a, "Gate")).toEqual(written);
    });

    // Why: a tracking reset gives the odometry a new origin. The alignment the
    // zip's items went through says nothing about it: a pin placed since,
    // settled through it, stood off by the whole reset.
    it.each([
      [0, 2],
      [30, 10],
      [170, 40],
    ])(
      "settles a pin placed after a failed Finish and a tracking reset through the new origin's alignment (turned %s degrees, moved %s m)",
      async (turnDeg, shiftM) => {
        const a = authoring();
        await openFinishableTour(a);
        await a.mint();
        await a.placePin("Gate", [2, 0, -1]);
        a.device.refusesEnd = true;
        a.dom.finishButton.click();
        await finished(a.ctx);
        a.device.refusesEnd = false;
        expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
        expect(a.ctx.tourDocument.entries(), "in the zip").toHaveLength(0);
        const gate = itemsBy(a, "Gate");
        const code = a.codes.inHand()!.json;

        a.resetTracking();
        const recovered = yawAlignment(turnDeg, [shiftM, 400, -shiftM]);
        a.setAlignment(recovered);
        await a.placePin("Mill", [30, 0, 4]);
        a.endVisit();
        await flush();

        expect(
          worldOf(itemsBy(a, "Mill")).distanceTo(
            new Vector3(30, 0, 4).applyMatrix4(
              new Matrix4().fromArray(recovered),
            ),
          ),
        ).toBeLessThan(1e-2);
        expect(itemsBy(a, "Gate"), "in the zip as it was").toEqual(gate);
        expect(
          codeWorldOf(a.codes.inHand()!.json).distanceTo(codeWorldOf(code)),
          "the code stays beside it",
        ).toBeLessThan(1e-3);
      },
    );

    /** Where `alignment` puts an odometry point. */
    const through = (
      alignment: number[],
      at: readonly [number, number, number],
    ) => new Vector3(...at).applyMatrix4(new Matrix4().fromArray(alignment));
    /** A turn and a shift of the odometry's origin by a tracking reset. */
    const RESETS = [
      [2, 1],
      [10, 5],
      [30, 10],
      [170, 40],
    ] as const;

    // Why: a tracking reset gives the odometry a new origin. What a code
    // measured before it says of the room is said in the old one: a pin placed
    // after it, a few steps on, stood off by the whole reset, and a code still
    // waiting for a better alignment was moved by it.
    describe.each(RESETS)(
      "a tracking reset in the visit (turned %s degrees, moved %s m)",
      (turnDeg, shiftM) => {
        const recovered = yawAlignment(turnDeg, [shiftM, 400, -shiftM]);

        // Walked 5 m the alignment is still open, 60 m it is settled.
        it.each([5, 60])(
          "leaves what was measured and placed before it, and settles what comes after through the new origin (walked %s m)",
          async (walkedM) => {
            const a = authoring();
            const before = yawAlignment(0, [0, 400, 0]);
            a.setWalk(walked(walkedM));
            a.setAlignment(before);
            await a.mint();
            const code = codeWorldOf(a.codes.inHand()!.json);
            await a.placePin("Gate", [2, 0, -1]);

            a.resetTracking();
            a.setAlignment(recovered);
            await a.placePin("Mill", [4, 0, 4]);
            a.endVisit();
            await flush();

            expect(
              worldOf(itemsBy(a, "Mill")).distanceTo(
                through(recovered, [4, 0, 4]),
              ),
              "placed after it",
            ).toBeLessThan(1e-2);
            expect(
              worldOf(itemsBy(a, "Gate")).distanceTo(
                through(before, [2, 0, -1]),
              ),
              "placed before it",
            ).toBeLessThan(1e-2);
            expect(
              codeWorldOf(a.codes.inHand()!.json).distanceTo(code),
              "the code",
            ).toBeLessThan(1e-2);
          },
        );

        // Stamped by a walk of 60 m the stored code keeps its place, by none
        // it is improved.
        it.each([60, 0])(
          "settles a pin and a late photo after it by the new origin, though a stored code was seen just before (stamped by a walk of %s m)",
          async (stampM) => {
            const a = authoring();
            if (stampM > 0) a.setWalk(walked(stampM));
            a.setAlignment(yawAlignment(0, [0, 400, 0]));
            await a.mint();
            a.endVisit();
            await flush();
            a.beginVisit();
            a.setWalk(walked(60));
            // The visit's GPS is 1 m off what the code says.
            a.setAlignment(yawAlignment(0, [1, 400, 0]));
            a.seeTheCode(undefined, TEXT, 20_000);
            await flush();
            a.resetTracking();
            a.setAlignment(recovered);
            await a.placePin("Mill", [4, 0, 4]);
            a.encodes.hold = true;
            const pose: Pose = { position: [1, 1.5, 2], rotation: yawQ(0) };
            a.tapPhoto(pose);
            a.endVisit();
            for (const land of a.encodes.waiting.splice(0)) land();
            await flush();
            await flush();
            expect(
              worldOf(itemsBy(a, "Mill")).distanceTo(
                through(recovered, [4, 0, 4]),
              ),
              "the pin",
            ).toBeLessThan(1e-2);
            const photo = a.ctx.tourDocument
              .entries()
              .find((e) => e.object.kind === "picture")!;
            expect(
              worldOf(photo.object.geo).distanceTo(
                through(recovered, odomNueFromWebXr(pose).position),
              ),
              "the photo",
            ).toBeLessThan(1e-2);
          },
        );

        // Why: how far was walked between two odometry frames is unknown, so
        // a code seen before the reset can look nearer to a pin than the one
        // the pin really stands by. Chosen, it left the pin to its own GPS, off
        // from its code.
        it("settles a pin after it beside the code seen after it, though one from before looks nearer", async () => {
          const a = authoring();
          a.setWalk(walked(5));
          a.setAlignment(yawAlignment(0, [0, 400, 0]));
          await a.mint();
          a.resetTracking();
          a.setWalk(walked(15));
          a.setAlignment(recovered);
          await a.placePin("Mill", [4, 0, 4]);
          // The pin's own alignment settles; the code is measured through a
          // later one.
          a.setWalk(walked(50));
          // A store change, as a fix's.
          a.setZero(ZERO);
          a.setWalk(walked(53));
          const later = yawAlignment(turnDeg, [shiftM + 2, 400, -shiftM]);
          a.setAlignment(later);
          await a.mint(
            new Matrix4(),
            "https://gps.csutil.com/tour/?qr=second",
            40_000,
          );
          a.endVisit();
          await flush();
          expect(
            worldOf(itemsBy(a, "Mill")).distanceTo(through(later, [4, 0, 4])),
          ).toBeLessThan(1e-2);
        });

        // Why: the origin moves before the first fix after it. A pin placed in
        // that second counted as one of the old odometry and never followed
        // the new one's alignment.
        it("settles a pin placed before the first fix after it by the new origin", async () => {
          const a = authoring();
          a.setAlignment(yawAlignment(0, [0, 400, 0]));
          await a.placePin("Gate", [2, 0, -1]);
          a.resetTracking();
          await a.placePin("Mill", [4, 0, 4]);
          a.setAlignment(recovered);
          a.endVisit();
          await flush();
          expect(
            worldOf(itemsBy(a, "Mill")).distanceTo(
              through(recovered, [4, 0, 4]),
            ),
          ).toBeLessThan(1e-2);
        });

        // Why: what is placed between a Finish that wrote its zip and a reset
        // stands in the odometry of the zip's items. It followed the new
        // origin's alignment, tens of metres from them.
        it("keeps a pin placed between a failed Finish and the reset beside the zip's items", async () => {
          const a = authoring();
          await openFinishableTour(a);
          a.setAlignment(yawAlignment(0, [0, 400, 0]));
          await a.mint();
          a.endVisit();
          await flush();
          a.beginVisit();
          a.setAlignment(yawAlignment(3, [2, 400, 1]));
          a.seeTheCode(undefined, TEXT, 20_000);
          await flush();
          await a.placePin("Gate", [2, 0, -1]);
          a.device.refusesEnd = true;
          a.dom.finishButton.click();
          await finished(a.ctx);
          a.device.refusesEnd = false;
          expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
          const gate = itemsBy(a, "Gate");

          await a.placePin("Mill", [4, 0, 4]);
          a.resetTracking();
          a.setAlignment(recovered);
          a.endVisit();
          await flush();

          expect(itemsBy(a, "Gate"), "in the zip as it was").toEqual(gate);
          const apart = worldOf(itemsBy(a, "Mill")).sub(worldOf(gate));
          expect(apart.distanceTo(new Vector3(2, 0, 5))).toBeLessThan(1e-2);
        });
      },
    );

    // Why these tests matter: a settle that throws leaves the visit's items
    // where the first metres of GPS put them, metres off. Unsaid, the
    // creator publishes a tour that sends its visitors to the wrong spots.
    describe("a settle that throws", () => {
      const TEXT = /could not be corrected/;
      /** Breaks the settle before it has a record (`stationPlacements`),
       *  or once it has one (`settleBatch`). */
      const breakSettle = (
        a: ReturnType<typeof authoring>,
        where: "stationPlacements" | "settleBatch" = "stationPlacements",
      ) =>
        vi.spyOn(a.ctx.tourDocument, where).mockImplementation(() => {
          throw new Error("broken");
        });
      const visit = async () => {
        const a = authoring({ oneStore: true });
        await openFinishableTour(a);
        a.setAlignment(yawAlignment(0, [0, 400, 0]));
        await a.placePin("Gate", [2, 0, -1]);
        return a;
      };

      it("is said on the page as the visit ends", async () => {
        const a = await visit();
        const broken = breakSettle(a);
        expect(a.endVisit).toThrow("broken");
        broken.mockRestore();
        expect(a.dom.status.textContent).toMatch(TEXT);
      });

      // Why: these land once the question on the page is answered, after
      // the note may have gone; nothing settles them any more either.
      it.each(["a pin that waited", "a Move that waited", "a photo"])(
        "is said again for what lands later: %s",
        async (what) => {
          const a = await visit();
          if (what === "a photo") {
            a.encodes.hold = true;
            a.tapPhoto({ position: [1, 1.4, -2], rotation: yawQ(25) });
          } else {
            a.ctx.store.draftGate.hold(() => undefined);
          }
          if (what === "a pin that waited") await a.placePin("Mill", [4, 0, 1]);
          if (what === "a Move that waited") {
            a.setReticle([9, 0, 4]);
            const { id } = a.ctx.tourDocument.entries()[0]!.object;
            a.dom.objectList.listHandlers!.move(id);
          }
          const broken = breakSettle(a);
          expect(a.endVisit).toThrow("broken");
          broken.mockRestore();
          a.ctx.placementNote = null;
          // The next visit's alignment is not this one's.
          a.setAlignment(yawAlignment(90, [50, 400, 50]));
          a.ctx.store.draftGate.release();
          for (const land of a.encodes.waiting.splice(0)) land();
          await flush();
          expect(a.dom.status.textContent).toMatch(TEXT);
          // Nothing is lost: it stands where the tap put it.
          const { object } = a.ctx.tourDocument.entries().at(-1)!;
          const tapped = {
            "a pin that waited": [4, 400, 1],
            "a Move that waited": [9, 400, 4],
            "a photo": [2, 401.4, 1],
          }[what]!;
          expect(
            worldOf(object.geo).distanceTo(new Vector3().fromArray(tapped)),
          ).toBeLessThan(1e-2);
        },
      );

      // Why: a settle that failed after it knew its alignment can still
      // correct what lands later. Left out as settled already, a Move of an
      // item it had listed kept the position of its tap, unsaid; and the
      // visit's other items are still uncorrected, which has to be said
      // again.
      it.each(["a pin that waited", "a Move that waited", "a photo"])(
        "corrects what lands later when it failed as it wrote, and says the rest again: %s",
        async (what) => {
          const a = await visit();
          await a.placePin("Mill", [6, 0, 3]);
          const end = yawAlignment(20, [15, 401, -8]);
          const { id } = a.ctx.tourDocument.entries()[0]!.object;
          if (what === "a photo") {
            a.encodes.hold = true;
            a.tapPhoto({ position: [1, 1.4, -2], rotation: yawQ(25) });
          } else {
            a.ctx.store.draftGate.hold(() => undefined);
          }
          if (what === "a pin that waited") await a.placePin("Yard", [4, 0, 1]);
          if (what === "a Move that waited") {
            a.setReticle([9, 0, 4]);
            a.dom.objectList.listHandlers!.move(id);
          }
          a.setAlignment(end);
          const broken = breakSettle(a, "settleBatch");
          expect(a.endVisit).toThrow("broken");
          broken.mockRestore();
          a.ctx.placementNote = null;
          a.setAlignment(yawAlignment(90, [50, 400, 50]));
          a.ctx.store.draftGate.release();
          for (const land of a.encodes.waiting.splice(0)) land();
          await flush();
          const landed =
            what === "a Move that waited"
              ? itemOf(a, id)
              : a.ctx.tourDocument.entries().at(-1)!.object;
          const local = {
            "a pin that waited": [4, 0, 1],
            "a Move that waited": [9, 0, 4],
            "a photo": [2, 1.4, 1],
          }[what]!;
          expect(
            worldOf(landed.geo).distanceTo(
              new Vector3()
                .fromArray(local)
                .applyMatrix4(new Matrix4().fromArray(end)),
            ),
          ).toBeLessThan(1e-2);
          expect(a.dom.status.textContent).toMatch(TEXT);
        },
      );

      // Why: the item's own settle runs behind the answer on the page. An
      // error there would leave the item's row locked, its work unsaid.
      it.each(["pin", "Move"])(
        "is said when it is the late settle of what waited: a %s",
        async (what) => {
          const a = await visit();
          const pin = mintPin({
            id: "h1",
            label: "Hosted",
            worldNuePosition: { x: 4, y: 400, z: 2 },
            zero: ZERO,
            nowIso: "2026-09-29T10:00:00.000Z",
          })!;
          a.ctx.tourDocument.open(tourOf([pin]));
          a.ctx.store.draftGate.hold(() => undefined);
          if (what === "pin") await a.placePin("Mill", [4, 0, 1]);
          else {
            a.setReticle([9, 0, 4]);
            a.dom.objectList.listHandlers!.move("h1");
          }
          a.endVisit();
          expect(a.dom.status.textContent).not.toMatch(TEXT);
          const broken = breakSettle(a, "settleBatch");
          a.ctx.store.draftGate.release();
          await flush();
          await flush();
          broken.mockRestore();
          expect(a.dom.status.textContent).toMatch(TEXT);
          expect(a.dom.objectList.lastModel?.rows.map((r) => r.busy)).toEqual(
            what === "pin" ? [null, null] : [null],
          );
        },
      );

      // Why: after a failed Finish its error holds the line, in AR and on
      // the page. Behind it, the creator never read that the retry saved
      // nothing either, or that the items stand uncorrected, and the next
      // Finish clears the note.
      it.each(["the retry in AR", "the visit's end"])(
        "is said before the error of a Finish that failed earlier: %s",
        async (when) => {
          const a = await visit();
          const read = vi
            .spyOn(a.ctx.session!, "readWholeArchive")
            .mockRejectedValue(new Error("offline"));
          a.dom.finishButton.click();
          await finished(a.ctx);
          read.mockRestore();
          const error = finishErrorLine(a.ctx.tourDocument.state())!;
          expect(a.dom.status.textContent).toBe(error);
          const broken = breakSettle(a);
          let threw = false;
          try {
            if (when === "the retry in AR") a.dom.finishButton.click();
            else a.endVisit();
          } catch {
            threw = true;
          }
          expect(threw).toBe(when === "the visit's end");
          await flush();
          broken.mockRestore();
          const said = a.dom.status.textContent ?? "";
          expect(said).toMatch(
            when === "the retry in AR"
              ? /^The tour was not saved: .*could not be corrected/
              : /^The positions of this visit's items could not be corrected/,
          );
          expect(said.endsWith(error)).toBe(true);
          expect(a.dom.finishButton.disabled).toBe(false);
        },
      );

      // Why: the AR line shows only its start. A photo that lands while the
      // zip is rebuilt leaves a note older than the failure, and that one
      // pushed the failure out of sight; what is noted after it is news.
      it("leaves the error of a failed Finish first when the note is older, and follows a newer one", async () => {
        const a = await visit();
        a.encodes.hold = true;
        a.tapPhoto({ position: [1, 1.4, -2], rotation: yawQ(25) });
        let fail: (err: Error) => void = () => undefined;
        vi.spyOn(a.ctx.session!, "readWholeArchive").mockReturnValue(
          new Promise((_, reject) => {
            fail = reject;
          }),
        );
        a.dom.finishButton.click();
        await flush();
        for (const land of a.encodes.waiting.splice(0)) land();
        await flush();
        const older = a.ctx.placementNote;
        expect(older).toMatch(/^Photo placed/);
        fail(new Error("offline"));
        await finished(a.ctx);
        const error = finishErrorLine(a.ctx.tourDocument.state())!;
        expect(a.dom.status.textContent).toBe(`${error} · ${older}`);
        await a.placePin("Mill", [4, 0, 1]);
        const newer = a.ctx.placementNote;
        expect(newer).toMatch(/^Pin "Mill" placed/);
        expect(a.dom.status.textContent).toBe(`${newer} · ${error}`);
      });

      // Why: a Finish that went on would write the uncorrected positions
      // into the zip. It writes nothing and says so, and the visit's end
      // still gets to settle them.
      it.each(["stationPlacements", "settleBatch"] as const)(
        "stops the Finish it runs for, and the visit's end settles after all (%s)",
        async (where) => {
          const a = await visit();
          const downloads = vi.spyOn(a.seams, "downloadZip");
          a.setAlignment(yawAlignment(20, [15, 401, -8]));
          const broken = breakSettle(a, where);
          a.dom.finishButton.click();
          await flush();
          broken.mockRestore();
          expect(a.dom.status.textContent).toMatch(
            /^The tour was not saved: .*could not be corrected/,
          );
          expect(downloads).not.toHaveBeenCalled();
          a.endVisit();
          const { geo } = a.ctx.tourDocument.entries()[0]!.object;
          const settled = new Vector3(2, 0, -1).applyMatrix4(
            new Matrix4().fromArray(yawAlignment(20, [15, 401, -8])),
          );
          expect(worldOf(geo).distanceTo(settled)).toBeLessThan(1e-2);
        },
      );
    });

    it("says that nothing is backed up ONCE, however many writes cannot be made", async () => {
      // A creator mid-walk cannot act on it more often, and repeating it
      // would push the live readout off the line.
      const a = authoring();
      await openFinishableTour(a);
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      expect(a.ctx.placementNote).toContain("not saving a backup copy");
      a.ctx.placementNote = null;
      // Another write that cannot be made: the visit's log at its end (a
      // visit with a fix IS logged, so the write is really attempted).
      a.setWalk({
        fixes: [{ latitude: ZERO.lat, longitude: ZERO.lon, timestamp: 1 }],
        odometry: [[0, 0, 0]],
      });
      a.endVisit();
      await flush();
      expect(a.ctx.placementNote).toBeNull();
    });

    it("measures a new code once the code in hand was written by a Finish", async () => {
      // Each Finish writes one code, so a new code waits for one ("Finish
      // first"); once it ran, the code in hand is saved and the new code is
      // measured (the hosted zip still lacks it until the creator uploads).
      const a = authoring();
      await openFinishableTour(a);
      await a.mint();
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
      a.beginVisit();
      for (let i = 0; i < 8; i += 1) {
        captured.configs.at(-1)?.onDetection?.({
          ...detection(i),
          text: `${TEXT}&n=2`,
        });
      }
      await vi.waitFor(() => {
        expect(
          a.dispatched.filter((x) => x.type === "tourAuthoring/codeMeasured"),
        ).toHaveLength(2);
      });
    });

    // Why: the error of a failed Finish holds the line until the next one.
    // A code seen meanwhile was never measured, in this visit or the next,
    // and nothing said that it is missing from the file.
    it("measures a new code while the line shows a failed Finish", async () => {
      const a = authoring();
      await openFinishableTour(a);
      await a.mint();
      vi.spyOn(a.ctx.session!, "readWholeArchive").mockRejectedValueOnce(
        new Error("offline"),
      );
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
      for (let i = 0; i < 8; i += 1) {
        captured.configs.at(-1)?.onDetection?.({
          ...detection(i),
          text: `${TEXT}&n=2`,
        });
      }
      await vi.waitFor(() => {
        expect(
          a.dispatched.filter((x) => x.type === "tourAuthoring/codeMeasured"),
        ).toHaveLength(2);
      });
      expect(a.dom.status.textContent).toContain("offline");
    });

    // Why: a Finish waits for a measurement in flight, so a tap on the retry
    // did nothing then. An enabled button that does nothing reads as broken.
    it("keeps the retry of a failed Finish off while a code is measured, and on after it", async () => {
      const a = authoring();
      await openFinishableTour(a);
      await a.mint();
      vi.spyOn(a.ctx.session!, "readWholeArchive").mockRejectedValueOnce(
        new Error("offline"),
      );
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(a.dom.finishButton.disabled).toBe(false);
      let release: () => void = () => undefined;
      // The first id call sees the code, the second one measures it.
      idHold.pass = 1;
      idHold.gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      try {
        a.seeTheCode(undefined, `${TEXT}&n=2`);
        await vi.waitFor(() => {
          expect(idHold.held).toBeGreaterThan(0);
        });
        a.setup.renderAuthorReadout();
        expect(a.dom.finishButton.disabled).toBe(true);
        idHold.gate = null;
        release();
        await vi.waitFor(() => {
          expect(a.dom.finishButton.disabled).toBe(false);
        });
        expect(a.dom.status.textContent).toContain("offline");
      } finally {
        idHold.gate = null;
        idHold.held = 0;
        idHold.pass = 0;
        release();
      }
    });

    it("keeps a visit with no fix and no code out of the visit log", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = authoring({ store });
      await openFinishableTour(a);
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      a.setWalk({ fixes: [], odometry: [] });
      a.endVisit();
      await flush();
      const visitFiles = () =>
        [...files.keys()].filter((k) => k.startsWith(visitKey("")));
      expect(visitFiles()).toEqual([]);
      // Positive control (M1 review #7): the next visit, with one fix, IS
      // logged - so the empty list above is the rule, not a write that had
      // not landed yet.
      a.beginVisit();
      a.setWalk({
        fixes: [{ latitude: ZERO.lat, longitude: ZERO.lon, timestamp: 1 }],
        odometry: [[0, 0, 0]],
      });
      a.endVisit();
      await flush();
      expect(visitFiles()).toHaveLength(1);
    });
  },
);

describe(
  "placement waits for its gate (code book plan M2)",
  { timeout: SLOW_MS },
  () => {
    // Why these tests matter: placement is allowed only in a RUNNING
    // session with this session's fixes solved in (the mint gate's floor -
    // the matrix alone is the identity from the first fix, M4 review #2).
    // A pin placed outside that gate is minted through an alignment that
    // describes nothing, and lands metres from where the creator stood.
    // No unit test held either half until the M2 split's sampled mutants
    // showed both surviving.
    it("refuses a pin while the session is not running, and places it once it runs", async () => {
      const a = authoring();
      a.codes.setInHand({ id: "lvl", json: "{}" }, null);
      a.device.live = false;
      await a.placePin("Gate", [2, 0, -1]);
      expect(a.ctx.tourDocument.entries()).toEqual([]);
      a.device.live = true;
      await a.placePin("Gate", [2, 0, -1]);
      expect(a.ctx.tourDocument.entries()).toHaveLength(1);
    });

    it("refuses a pin before this session's fixes reach the alignment floor", async () => {
      const a = authoring();
      a.codes.setInHand({ id: "lvl", json: "{}" }, null);
      // One fix of the store's was there before this session started.
      a.ctx.gpsSamplesAtSessionStart = 1;
      await a.placePin("Gate", [2, 0, -1]);
      expect(a.ctx.tourDocument.entries()).toEqual([]);
      a.ctx.gpsSamplesAtSessionStart = 0;
      await a.placePin("Gate", [2, 0, -1]);
      expect(a.ctx.tourDocument.entries()).toHaveLength(1);
    });

    // Why these tests matter (field test 2, F5; owner, 2026-10-09):
    // placing an object in the AR world is GPS and tracking only - a tour
    // builder without codes must place exactly as this one does. The gate
    // used to need a measured code too, so "Use 15.3 cm" emptied the hand
    // 20 m into the walk and greyed the place buttons for the rest of the
    // loop outside, with nothing on screen saying why.
    it("places a pin and a photo with no code measured or stored", async () => {
      const a = authoring();
      expect(a.codes.inHand()).toBeNull();
      a.setup.renderAuthorReadout();
      expect(a.dom.addButton.disabled).toBe(false);
      await a.placePin("Gate", [2, 0, -1]);
      a.tapPhoto({ position: [0, 1.4, 0], rotation: [0, 0, 0, 1] });
      await flush();
      expect(a.ctx.tourDocument.entries().map((p) => p.object.kind)).toEqual([
        "shortText",
        "picture",
      ]);
      // The settle has no code to correct them through: the visit's own
      // GPS alignment places them.
      a.endVisit();
      expect(a.settledLogs().at(-1)?.payload.basis).toBe("visit-alignment");
    });

    it("places a pin after the code in hand's print size is adopted", async () => {
      const a = authoring();
      await a.mint();
      a.ctx.printSizeCheck = {
        ...a.ctx.printSizeCheck!,
        offer: () => ({ text: TEXT, sizeM: 0.153 }),
        answer: () => undefined,
      };
      a.dom.sizeOfferUse.click();
      expect(a.codes.inHand()).toBeNull();
      await a.placePin("Outside", [30, 0, -5]);
      expect(a.ctx.tourDocument.entries().map((p) => p.object.kind)).toEqual([
        "shortText",
      ]);
    });
  },
);

describe(
  "two new codes in one visit (code book plan M4c-2, the owner's case)",
  { timeout: SLOW_MS },
  () => {
    // Why this test matters: the owner's case - two codes printed 20 m
    // apart, both measured in ONE visit. With one slot the second showed
    // "Finish first" and was never measured; now both are measured, both
    // re-minted by the settle, and the draft keeps both levels for the
    // Finish.
    // Why this test matters (code book plan M5a; M4 milestone review #6):
    // the settled log named one re-minted level, so a replay of a visit
    // that measured two codes could not see the second one's new pose.
    it("logs every level the settle re-minted", async () => {
      const a = authoring();
      await a.mint();
      const first = a.codes.inHand()!;
      await a.mint(
        new Matrix4().makeTranslation(20, 0, 0),
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      const second = a.codes.inHand()!;
      a.endVisit();
      const settled = a.settledLogs().at(-1)!.payload;
      expect(settled.levels?.map((l) => l.id).sort()).toEqual(
        [first.id, second.id].sort(),
      );
      for (const level of settled.levels ?? []) {
        expect(level.alignment, level.id).toHaveLength(16);
      }
    });

    it("measures both codes, and the draft keeps both levels", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = authoring({ store });
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      await a.mint();
      const first = a.codes.inHand()!;
      // Code B: its own print, 20 m away.
      const twentyAway = new Matrix4().makeTranslation(20, 0, 0);
      await a.mint(
        twentyAway,
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      const second = a.codes.inHand()!;
      expect(second.id).not.toBe(first.id);
      a.endVisit();
      await flush();
      const codes = JSON.parse(files.get(CODES_KEY) as string) as {
        levels: { id: string }[];
      };
      expect(codes.levels.map((l) => l.id)).toEqual([first.id, second.id]);
    });

    // Why this test matters (code book plan M4e, found by the two-code
    // e2e): the visit log recorded the code in hand's measurement only, so
    // the first of two codes measured in one visit had no visit record and
    // no saved pose in it - the summary after Finish could not say where it
    // is, or grade its saved pose by the visit it came from.
    it("logs both codes measured in the visit, each with the pose its settle saved", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = authoring({ store });
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      await a.mint();
      const first = a.codes.inHand()!;
      await a.mint(
        new Matrix4().makeTranslation(20, 0, 0),
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      const second = a.codes.inHand()!;
      a.endVisit();
      await flush();
      const key = [...files.keys()].find((k) => k.startsWith(visitKey("")))!;
      const entry = parseVisitLogEntry(files.get(key) as string)!;
      expect(entry.codes.map((c) => c.levelId).sort()).toEqual(
        [first.id, second.id].sort(),
      );
      for (const code of entry.codes) {
        expect(code.savedGeo, code.levelId).toBeDefined();
      }
    });

    // Why: the visit log and the tour must tell the same story. The settle
    // corrects every code measured in the visit; when only the code in hand
    // was saved, the other one kept the pose of its first measurement, and
    // a visitor starting at it got a tour that stands off by the correction.
    it("saves every code measured in the visit where its settle put it, not only the one in hand", async () => {
      const a = authoring();
      await a.mint();
      const first = a.codes.inHand()!;
      await a.mint(
        new Matrix4().makeTranslation(20, 0, 0),
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      const second = a.codes.inHand()!;
      a.setAlignment(yawAlignment(12, [8, 400, -3]));
      a.setZero(ZERO);
      a.endVisit();
      await flush();
      const settled = a.settledLogs().at(-1)!.payload.levels!;
      for (const measured of [first, second]) {
        const { json } = settled.find((l) => l.id === measured.id)!;
        expect(
          codeWorldOf(json).distanceTo(codeWorldOf(measured.json)),
        ).toBeGreaterThan(5);
        expect(a.codes.savedText(measured.id)).toBe(json);
      }
    });

    // Why this test matters (webxr PR #556 review; M4 milestone review
    // #7): "Use this size" for the code in hand empties the hand, and the
    // settle then took the old one-code path - every OTHER code the visit
    // measured was dropped from it: not re-minted through its own pick,
    // no saved pose in the visit log, while its notes still settled. The
    // visit's other codes are settled with an empty hand too, and none of
    // them takes the hand.
    it("settles the visit's other measured codes when the hand is empty", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = authoring({ store });
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      await a.mint();
      const first = a.codes.inHand()!;
      await a.mint(
        new Matrix4().makeTranslation(20, 0, 0),
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      // The hand emptied by writing the session fields - an emulation: a
      // size adoption also drops the cleared code's measurement (so here
      // the second code is still measured and re-minted, which production
      // would not do). The assertion is about the FIRST code, either way.
      a.codes.setInHand(null, null);
      a.endVisit();
      await flush();
      const key = [...files.keys()].find((k) => k.startsWith(visitKey("")))!;
      const entry = parseVisitLogEntry(files.get(key) as string)!;
      const firstCode = entry.codes.find((c) => c.levelId === first.id);
      expect(firstCode?.savedGeo, "the first code was settled").toBeDefined();
      expect(a.codes.inHand()).toBeNull();
    });

    // Why this test matters: each code keeps its OWN measurement pick
    // (M4c-2). With one pick, the second code's replaced the first's, and
    // the first code was re-minted through the wrong moment's alignment -
    // here 3 m and 8 degrees off where it was measured.
    it("re-mints each code through the alignment of its own measurement", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = authoring({ store });
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      // A walk wide enough for the alignment to be mature from the start,
      // so each pick freezes at its own moment.
      const fixes = Array.from({ length: 60 }, (_, i) => ({
        id: `fix-${String(i)}`,
        timestamp: 1_000 + i * 1000,
        coordinates: [i, 0, 0],
        latitude: ZERO.lat,
        longitude: ZERO.lon,
      }));
      // The device walks the line too: maturity is bounded by its own
      // odometry extent.
      a.setWalk({ fixes, odometry: fixes.map((_, i) => [i, 0, 0]) });
      const atA = yawAlignment(0, [0, 400, 0]);
      a.setAlignment(atA);
      a.setZero(ZERO);
      await a.mint();
      const first = a.codes.inHand()!;
      // The alignment moves before code B is measured.
      a.setAlignment(yawAlignment(8, [3, 400, 0]));
      a.setZero(ZERO);
      await a.mint(
        new Matrix4().makeTranslation(20, 0, 0),
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      a.endVisit();
      await flush();
      const codes = JSON.parse(files.get(CODES_KEY) as string) as {
        levels: { id: string; json: string }[];
      };
      const settledA = codes.levels.find((l) => l.id === first.id)!;
      // Re-minted through A's own pick: where it was measured.
      expect(
        codeWorldOf(settledA.json).distanceTo(codeWorldOf(first.json)),
      ).toBeLessThan(0.01);
    });

    // Why this test matters (code book plan M4e; the sampled mutant "other
    // codes' sightings not noted", filed at M4c-2): a stored code seen while
    // ANOTHER code is in hand is a code event the settle ties notes to (D2).
    // Without it the pin placed beside the stored code is tied to the code in
    // hand instead, and settled through this visit's GPS - here 20 m and 30
    // degrees off - rather than corrected through the stored code it was
    // placed next to.
    it("ties a pin to the stored code it was placed beside, though another code is in hand", async () => {
      const a = authoring();
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      await a.mint();
      const stored = a.codes.inHand()!;
      a.endVisit();
      // Code A is the tour's now, as a hosted level.
      setLevels(
        a.ctx,
        new Map([
          [stored.id, parseQrLevel(JSON.parse(stored.json) as unknown)],
        ]),
      );

      a.beginVisit();
      // Walked distances must be known for the nearest-code rule. The GPS
      // spans 59 m with the device standing still, so no pick is mature
      // (the device's own extent bounds it); the tie does not depend on it.
      const fixes = Array.from({ length: 60 }, (_, i) => ({
        id: `fix-${String(i)}`,
        timestamp: 1_000 + i * 1000,
        coordinates: [i, 0, 0],
        latitude: ZERO.lat,
        longitude: ZERO.lon,
      }));
      a.setWalk({ fixes, odometry: fixes.map(() => [0, 0, 0]) });
      a.setAlignment(yawAlignment(30, [20, 401, -8]));
      a.setZero(ZERO);
      // Code B, new, measured first: it takes the hand.
      await a.mint(
        new Matrix4().makeTranslation(20, 0, 0),
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      expect(a.codes.inHand()?.id).not.toBe(stored.id);
      // Then code A is seen again, and a pin placed beside it.
      a.seeTheCode(undefined, TEXT, 20_000);
      await flush();
      await a.placePin("Beside A", [3, 0, 1]);
      a.endVisit();

      const pin = a.ctx.tourDocument
        .entries()
        .find(
          (p) =>
            p.object.kind === "shortText" && p.object.caption === "Beside A",
        )!.object;
      const settled = a.settledLogs().at(-1)!.payload;
      expect(settled.objects.find((o) => o.id === pin.id)?.basis).toBe(
        "code-corrected",
      );
    });
  },
);

describe(
  "a mature per-moment pick with the nearest-code tie",
  { timeout: SLOW_MS },
  () => {
    /**
     * The settled alignment of a pin placed beside stored code A while
     * code B is in hand, the device having walked `walkM` before the
     * visit's events (then standing still, so the tie is as in the test
     * above), with the GPS alignment drifting after the pin when `drift`.
     */
    async function pinBesideStoredCode(walkM: number, drift: boolean) {
      const a = authoring();
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      await a.mint();
      const stored = a.codes.inHand()!;
      a.endVisit();
      setLevels(
        a.ctx,
        new Map([
          [stored.id, parseQrLevel(JSON.parse(stored.json) as unknown)],
        ]),
      );
      a.beginVisit();
      const fixes = Array.from({ length: 60 }, (_, i) => ({
        id: `fix-${String(i)}`,
        timestamp: 1_000 + i * 1000,
        coordinates: [i, 0, 0],
        latitude: ZERO.lat,
        longitude: ZERO.lon,
      }));
      a.setWalk({
        fixes,
        odometry: fixes.map((_, i) => [Math.min(i, walkM), 0, 0]),
      });
      a.setAlignment(yawAlignment(30, [20, 401, -8]));
      a.setZero(ZERO);
      await a.mint(
        new Matrix4().makeTranslation(20, 0, 0),
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      a.seeTheCode(undefined, TEXT, 20_000);
      await flush();
      await a.placePin("Beside A", [3, 0, 1]);
      if (drift) a.setAlignment(yawAlignment(38, [26, 401, -3]));
      a.endVisit();
      const pin = a.ctx.tourDocument
        .entries()
        .find(
          (p) =>
            p.object.kind === "shortText" && p.object.caption === "Beside A",
        )!.object;
      return a
        .settledLogs()
        .at(-1)!
        .payload.objects.find((o) => o.id === pin.id)!;
    }

    // Why this test matters: the fixtures above keep the device standing
    // still, so their picks are never mature and the settle falls back to
    // the end alignment. A device that walked past the maturity floor
    // makes the pick at the pin's own moment mature: the pin stays tied to
    // the stored code beside it and settles through that pick, not
    // through the drift that came after it.
    it("ties a pin to the stored code beside it through its mature pick", async () => {
      const steady = await pinBesideStoredCode(45, false);
      const drifted = await pinBesideStoredCode(45, true);
      expect(drifted.basis).toBe("code-corrected");
      expect(drifted.usedAlignment).toEqual(steady.usedAlignment);
      // Immature (the device stood still), the drift after the pin does
      // reach it: the mature pick is what kept it out above.
      const stillSteady = await pinBesideStoredCode(0, false);
      const stillDrifted = await pinBesideStoredCode(0, true);
      expect(stillDrifted.basis).toBe("code-corrected");
      expect(stillDrifted.usedAlignment).not.toEqual(stillSteady.usedAlignment);
    });
  },
);

describe(
  "the automatic code spots at the settle (code book plan M6 v5.1)",
  { timeout: SLOW_MS },
  () => {
    // Why these tests matter (owner decisions before the AFK days: the
    // system decides by itself whether a poster moved, one reliable walk is
    // enough, a code seen again at its OLD spot was a second copy and the
    // move is undone): the pure rule and the fit are tested on their own;
    // this pins the WIRING - the visit's own fixes reach the fit, a move
    // keeps the spot it left, an undo restores that spot exactly before the
    // visit's objects settle, and a second print changes nothing - across
    // visits, through the level file, as a creator would live it.

    const R = 6_371_000;
    const latOf = (northM: number) => ZERO.lat + (northM / R) * (180 / Math.PI);

    /**
     * Walk 40 m north past the code over two minutes centred on now (the
     * fit's window is centred on the sighting): each fix where the
     * alignment `yawAlignment(0, [northM, 400, 0])` puts its odometry, so
     * the visit's GPS reads the code `northM` north of the odometry's
     * origin. Reliable at 5 m accuracy (40 m of spread).
     */
    function walkThrough(
      a: ReturnType<typeof authoring>,
      northM: number,
      lengthM = 40,
      accuracyM = 5,
    ) {
      a.setAccuracy(accuracyM);
      const now = Date.now();
      const fixes: unknown[] = [];
      const odometry: number[][] = [];
      for (let i = 0; i <= lengthM; i += 1) {
        const n = i - 20;
        fixes.push({
          id: `spot-walk-${String(i)}`,
          latitude: latOf(n + northM),
          longitude: ZERO.lon,
          latLongAccuracy: accuracyM,
          timestamp: now - 60_000 + i * 3_000,
          coordinates: [n + northM, 0, 0],
        });
        odometry.push([n, 0, 0]);
      }
      a.setWalk({ fixes, odometry });
      a.setup.renderAuthorReadout();
    }

    /** A visit that sees the code where the GPS puts it `northM` north. */
    async function visitSeeing(
      a: ReturnType<typeof authoring>,
      northM: number,
    ): Promise<void> {
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [northM, 400, 0]));
      a.seeTheCode();
      await flush();
      walkThrough(a, northM);
      a.endVisit();
      await flush();
    }

    const spotsOf = (a: ReturnType<typeof authoring>) =>
      readCodeSpots(a.codes.inHand()!.json)!;
    const northOf = (geo: { lat: number }) =>
      ((geo.lat - ZERO.lat) * Math.PI * R) / 180;

    async function storedCode() {
      const a = authoring();
      await a.mint();
      a.endVisit();
      const original = spotsOf(a).current;
      return { a, original };
    }

    it("moves a code seen 30 m from its saved spot after one reliable walk, keeping the spot it left", async () => {
      const { a, original } = await storedCode();
      await visitSeeing(a, 30);
      const spots = spotsOf(a);
      expect(northOf(spots.current.geo) - northOf(original.geo)).toBeCloseTo(
        30,
        0,
      );
      expect(spots.previous).toEqual(original);
      expect(spots.copies).toEqual([]);
      expect(a.settledLogs().at(-1)!.payload).toMatchObject({
        codePositions: [
          expect.objectContaining({
            decision: { kind: "move" },
            applied: true,
          }),
        ],
      });
    });

    // Why: a poster that was really moved leaves the items where they are, so
    // a zip written before it was seen speaks against nothing. Held back, a
    // pin placed beside it would go to the spot it left.
    it("moves a poster first seen after a Finish that failed with its zip written", async () => {
      const a = authoring();
      await openFinishableTour(a);
      await a.mint();
      a.endVisit();
      tourManifestIs(a.ctx, "settled");
      const original = spotsOf(a).current;
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [30, 400, 0]));
      walkThrough(a, 30);
      await a.placePin("near", [2, 0, -1]);
      a.device.refusesEnd = true;
      a.dom.finishButton.click();
      await finished(a.ctx);
      a.device.refusesEnd = false;
      expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
      const near = itemsBy(a, "near");
      a.seeTheCode();
      await flush();
      walkThrough(a, 30);
      a.endVisit();
      await flush();
      const { current, previous } = spotsOf(a);
      expect(northOf(current.geo) - northOf(original.geo)).toBeCloseTo(30, 0);
      expect(previous).toEqual(original);
      expect(itemsBy(a, "near")).toEqual(near);
    });

    // Why (M6 follow-ups #6): a code NOT in hand is moved and undone
    // through the book (`saveLevel`), not through the hand - a path no
    // composed test walked. Code A is put down when code B takes the hand.
    it("moves and undoes a code that is not in hand", async () => {
      const { a, original } = await storedCode();
      const first = a.codes.inHand()!.id;
      a.beginVisit();
      await a.mint(
        new Matrix4().makeTranslation(6, 0, 0),
        "https://gps.csutil.com/tour/?qr=second",
        10_000,
      );
      a.endVisit();
      await flush();
      expect(a.codes.inHand()!.id).not.toBe(first);
      const spotsOfFirst = () => readCodeSpots(a.codes.savedText(first)!)!;
      await visitSeeing(a, 30);
      const moved = spotsOfFirst();
      expect(northOf(moved.current.geo) - northOf(original.geo)).toBeCloseTo(
        30,
        0,
      );
      expect(moved.previous).toEqual(original);
      await visitSeeing(a, 0);
      const undone = spotsOfFirst();
      expect(undone.current).toEqual(original);
      expect(undone.previous).toBeNull();
      expect(undone.copies).toEqual([moved.current]);
    });

    // Under the floor it is the same spot: U3 may still IMPROVE a weakly
    // saved pose (its 15 m cap), but nothing is remembered as moved.
    it("does not move a code seen 12 m off (under the floor)", async () => {
      const { a } = await storedCode();
      await visitSeeing(a, 12);
      expect(spotsOf(a).previous).toBeNull();
      expect(
        a.settledLogs().at(-1)!.payload as { codePositions?: unknown[] },
      ).not.toMatchObject({
        codePositions: [
          expect.objectContaining({ decision: { kind: "move" } }),
        ],
      });
    });

    it("undoes the move when the code is seen back at its old spot, and keeps the new spot as a second print", async () => {
      const { a, original } = await storedCode();
      await visitSeeing(a, 30);
      const moved = spotsOf(a).current;
      await visitSeeing(a, 0);
      const spots = spotsOf(a);
      // Exactly the old pose and quality, not a re-mint of this visit.
      expect(spots.current).toEqual(original);
      expect(spots.previous).toBeNull();
      expect(spots.copies).toEqual([moved]);
    });

    it("changes nothing when the code is seen at its second print", async () => {
      const { a } = await storedCode();
      await visitSeeing(a, 30);
      await visitSeeing(a, 0);
      const before = a.codes.inHand()!.json;
      await visitSeeing(a, 30);
      expect(a.codes.inHand()!.json).toBe(before);
    });

    it("decides nothing in a visit whose odometry frame changed", async () => {
      const { a, original } = await storedCode();
      a.beginVisit();
      a.ctx.frameEpochAtSessionStart = -1;
      a.setAlignment(yawAlignment(0, [30, 400, 0]));
      a.seeTheCode();
      await flush();
      walkThrough(a, 30);
      a.endVisit();
      await flush();
      expect(spotsOf(a).current.geo).toEqual(original.geo);
      expect(spotsOf(a).previous).toBeNull();
    });

    // Why (M6 v5.1): the store's fix list spans every visit of the page, and
    // an earlier visit's odometry has another origin. A re-entry inside the
    // fit's window would mix the two frames and read a move that is not
    // there.
    it("fits only this visit's fixes, not an earlier visit's still in the store", async () => {
      const { a, original } = await storedCode();
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      a.seeTheCode();
      await flush();
      a.setAccuracy(5);
      const now = Date.now();
      // An earlier visit, minutes ago: its GPS 60 m off this visit's
      // odometry (another origin), many fixes.
      const fixes: unknown[] = [];
      const odometry: number[][] = [];
      for (let i = 0; i < 120; i += 1) {
        fixes.push({
          id: `earlier-${String(i)}`,
          latitude: latOf(60 + (i % 40) - 20),
          longitude: ZERO.lon,
          latLongAccuracy: 5,
          timestamp: now - 200_000 + i * 1_000,
          coordinates: [60 + (i % 40) - 20, 0, 0],
        });
        odometry.push([(i % 40) - 20, 0, 0]);
      }
      a.ctx.gpsSamplesAtSessionStart = fixes.length;
      for (let i = 0; i <= 40; i += 1) {
        fixes.push({
          id: `this-${String(i)}`,
          latitude: latOf(i - 20),
          longitude: ZERO.lon,
          latLongAccuracy: 5,
          timestamp: now - 60_000 + i * 3_000,
          coordinates: [i - 20, 0, 0],
        });
        odometry.push([i - 20, 0, 0]);
      }
      a.setWalk({ fixes, odometry });
      a.endVisit();
      await flush();
      expect(spotsOf(a).previous).toBeNull();
      // Seen at home (U3 may still re-mint the same spot, to the float).
      expect(
        (a.settledLogs().at(-1)!.payload as { codeSpots?: unknown }).codeSpots,
      ).toEqual([
        {
          levelId: a.codes.inHand()!.id,
          decision: { kind: "none", reason: "at-current" },
        },
      ]);
      expect(
        Math.abs(northOf(spotsOf(a).current.geo) - northOf(original.geo)),
      ).toBeLessThan(1);
    });

    // Why (M6 v5 review #3): a second print 22 m from the saved spot is
    // inside the correction's bound (about 26 m at 5 m accuracy), so a visit
    // there used to correct its objects through the SAVED pose - 22 m off.
    it("corrects nothing through a code seen at its second print", async () => {
      const { a } = await storedCode();
      await visitSeeing(a, 22);
      await visitSeeing(a, 0);
      expect(spotsOf(a).copies).toHaveLength(1);
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [22, 400, 0]));
      a.seeTheCode();
      await flush();
      walkThrough(a, 22);
      await a.placePin("at the copy", [3, 0, 1]);
      a.endVisit();
      await flush();
      const pin = a.ctx.tourDocument
        .entries()
        .find(
          (p) =>
            p.object.kind === "shortText" && p.object.caption === "at the copy",
        )!.object;
      const settled = a.settledLogs().at(-1)!.payload;
      expect(settled.objects.find((o) => o.id === pin.id)?.basis).not.toBe(
        "code-corrected",
      );
    });

    // Why (M6 v5 review #3): the live view drew a visit's earlier objects
    // through every sighted code; a sighting at a second print 22 m away is
    // inside the correction's bound, so the creator saw every earlier note
    // shifted 22 m while standing at the copy.
    it("draws earlier objects plainly, not through the saved pose, while the code is seen at its second print", async () => {
      const a = authoring();
      await a.mint();
      await a.placePin("home pin", [3, 0, 1]);
      a.endVisit();
      await visitSeeing(a, 22);
      await visitSeeing(a, 0);
      expect(spotsOf(a).copies).toHaveLength(1);
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [22, 400, 0]));
      walkThrough(a, 22);
      a.seeTheCode();
      await flush();
      const pin = a.ctx.tourDocument
        .entries()
        .find(
          (p) =>
            p.object.kind === "shortText" && p.object.caption === "home pin",
        )!.object;
      // Plainly: through this visit's alignment (a 22 m north shift).
      const plain = worldOf(pin.geo).sub(new Vector3(22, 400, 0));
      expect(a.inWorldGroup("home pin").distanceTo(plain)).toBeLessThan(0.5);
      // And a finger takes it there, not 22 m away.
      expectHeldWhereDrawn(a, "home pin");
    });

    // Why: a move is written through the settle's choice of now. Through
    // the code at its second print that geo stood 22 m off until the visit's
    // end put it right, and for good where that end never came.
    it("writes a move made at the code's second print where the ring is, through the visit's own alignment", async () => {
      const a = authoring();
      await a.mint();
      await a.placePin("home pin", [3, 0, 1]);
      a.endVisit();
      await visitSeeing(a, 22);
      await visitSeeing(a, 0);
      expect(spotsOf(a).copies).toHaveLength(1);
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [22, 400, 0]));
      walkThrough(a, 22);
      a.seeTheCode();
      await flush();
      a.setReticle([5, 0, -2]);
      const pin = () => a.ctx.tourDocument.entries()[0]!.object;
      a.dom.objectList.listHandlers!.move(pin().id);
      await flush();
      const there = new Vector3(27, 400, -2);
      expect(worldOf(pin().geo).distanceTo(there)).toBeLessThan(0.5);
      a.endVisit();
      await flush();
      expect(worldOf(pin().geo).distanceTo(there)).toBeLessThan(0.5);
    });

    // Why (M5c review #4, v3 review #12): an improved code takes the objects
    // near it along - unless an object is nearer another code. A pin next to
    // this code's own SECOND print belongs to that print, not to the spot
    // being improved 22 m away, and used to ride along with it.
    it("leaves a pin by the code's second print where it is when the code's position is improved", async () => {
      const a = authoring();
      await a.mint();
      // A copy 30 m away: an improvement of 5 m stays more than the floor
      // from it (M6 milestone review #2 keeps one that would not).
      await a.placePin("by the copy", [30, 0, 0]);
      a.endVisit();
      await visitSeeing(a, 30);
      await visitSeeing(a, 0);
      expect(spotsOf(a).copies).toHaveLength(1);
      const pinBefore = a.ctx.tourDocument
        .entries()
        .find(
          (p) =>
            p.object.kind === "shortText" && p.object.caption === "by the copy",
        )!.object.geo;
      // Seen 5 m off its (weakly saved) spot after a reliable walk: improved.
      await visitSeeing(a, 5);
      expect(
        (a.settledLogs().at(-1)!.payload as { codePositions?: unknown })
          .codePositions,
      ).toEqual([
        expect.objectContaining({
          decision: { kind: "replace" },
          applied: true,
        }),
      ]);
      const pinAfter = a.ctx.tourDocument
        .entries()
        .find(
          (p) =>
            p.object.kind === "shortText" && p.object.caption === "by the copy",
        )!.object.geo;
      expect(worldOf(pinAfter).distanceTo(worldOf(pinBefore))).toBeLessThan(
        1e-6,
      );
    });

    // Why (M6 milestone review #1): an undo visit that also saw ANOTHER
    // second print kept that sighting, and a pin placed by it could settle
    // through the restored spot - 30 m off. This held before the fix too
    // (one code corrects through its latest sighting, and the visit log
    // keeps only that one); it pins the defensive exclusion.
    it("an undo corrects nothing through another second print the same visit saw", async () => {
      const { a, original } = await storedCode();
      await visitSeeing(a, 30); // moved to B
      await visitSeeing(a, 0); // undone: B is a second print
      await visitSeeing(a, -30); // moved to C, previous A, copies [B]
      expect(spotsOf(a).previous?.geo).toEqual(original.geo);
      expect(spotsOf(a).copies).toHaveLength(1);
      // Two sightings of one code merge into one run within a second
      // (`SIGHTING_SPACING_MS`): the clock moves on between the prints.
      const visitStartMs = Date.now();
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(visitStartMs);
        a.beginVisit();
        a.setAlignment(yawAlignment(0, [0, 400, 0]));
        walkThrough(a, 0);
        // The print at B, 30 m north, with a pin beside it; then the code
        // at A.
        a.seeTheCode(new Matrix4().makeTranslation(0, 0, -30));
        await flush();
        await a.placePin("by B", [31, 0, 1]);
        vi.setSystemTime(visitStartMs + 5_000);
        a.seeTheCode();
        await flush();
        a.endVisit();
        await flush();
      } finally {
        vi.useRealTimers();
      }
      // Undone back to A.
      expect(spotsOf(a).current.geo).toEqual(original.geo);
      const pin = a.ctx.tourDocument
        .entries()
        .find(
          (p) => p.object.kind === "shortText" && p.object.caption === "by B",
        )!.object;
      expect(Math.abs(worldOf(pin.geo).x - 31)).toBeLessThan(2);
    });

    // Why (M6 milestone review #2): a silent improvement may shift the saved
    // spot by up to 15 m; toward a known second print it would leave two
    // spots closer than the floor, and every later sighting would flip
    // between them.
    it("never improves the saved spot to within the floor of a known second print", async () => {
      const { a, original } = await storedCode();
      await visitSeeing(a, 22);
      await visitSeeing(a, 0);
      expect(spotsOf(a).copies).toHaveLength(1);
      // Seen 8 m off its weakly saved spot after a reliable walk: an
      // improvement, 14 m from the second print.
      await visitSeeing(a, 8);
      expect(
        (a.settledLogs().at(-1)!.payload as { codePositions?: unknown })
          .codePositions,
      ).toEqual([
        expect.objectContaining({ decision: { kind: "keep", reason: "far" } }),
      ]);
      expect(spotsOf(a).current.geo).toEqual(original.geo);
    });

    // Why (M6 milestone review #3): the move prompt used to tell a creator
    // whose walk was too short to walk farther; without it, a poster that
    // really moved got no word at all.
    it("says so when a code is seen far off in a visit that cannot judge it", async () => {
      const { a } = await storedCode();
      a.beginVisit();
      a.ctx.frameEpochAtSessionStart = -1;
      a.setAlignment(yawAlignment(0, [30, 400, 0]));
      a.seeTheCode();
      await flush();
      walkThrough(a, 30);
      a.endVisit();
      await flush();
      const positions = (
        a.settledLogs().at(-1)!.payload as {
          codePositions?: { decision: { kind: string; reason?: string } }[];
        }
      ).codePositions;
      expect(positions?.[0]?.decision).toMatchObject({
        kind: "keep",
        reason: "far-unjudged",
      });
    });

    // Why (M6 milestone review #4, v5.1 #4): a failed Finish unsettles its
    // visit, which settles again at its end. Judged again against the level
    // the first settle already restored, the undo would be lost or doubled.
    it("re-applies an undo after a failed Finish, exactly once", async () => {
      const store = memoryDraftStore();
      const a = authoring({ store });
      await openFinishableTour(a);
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      await a.mint();
      a.endVisit();
      const original = spotsOf(a).current;
      await visitSeeing(a, 30);
      const moved = spotsOf(a).current;
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      a.seeTheCode();
      await flush();
      walkThrough(a, 0);
      (
        a.ctx.session as unknown as { readWholeArchive: () => Promise<Blob> }
      ).readWholeArchive = () => Promise.reject(new Error("offline"));
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
      expect(spotsOf(a).current).toEqual(original);
      expect(spotsOf(a).copies).toEqual([moved]);
      a.endVisit();
      await flush();
      expect(spotsOf(a).current).toEqual(original);
      expect(spotsOf(a).copies).toEqual([moved]);
      expect(spotsOf(a).previous).toBeNull();
    });

    // Why (the sampled mutant "applied decision not kept for a re-settle",
    // whose killing test went with the move question in M6c): a failed
    // Finish unsettles its visit, which settles again at its end. Planned
    // again from the level the first settle already re-minted, the move
    // would read as a keep - the result and the log would contradict what
    // was written.
    it("re-applies a move after a failed Finish, as the same decision", async () => {
      const store = memoryDraftStore();
      const a = authoring({ store });
      await openFinishableTour(a);
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      await a.mint();
      a.endVisit();
      const original = spotsOf(a).current;
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [30, 400, 0]));
      a.seeTheCode();
      await flush();
      walkThrough(a, 30);
      (
        a.ctx.session as unknown as { readWholeArchive: () => Promise<Blob> }
      ).readWholeArchive = () => Promise.reject(new Error("offline"));
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
      const moved = spotsOf(a);
      expect(moved.previous).toEqual(original);
      a.endVisit();
      await flush();
      // The same pose, re-minted at the second settle's time.
      expect(spotsOf(a).current.geo).toEqual(moved.current.geo);
      expect(spotsOf(a).previous).toEqual(original);
      expect(spotsOf(a).copies).toEqual(moved.copies);
      expect(
        (a.settledLogs().at(-1)!.payload as { codePositions?: unknown })
          .codePositions,
      ).toEqual([expect.objectContaining({ decision: { kind: "move" } })]);
    });

    // Why: the spot a move left is what a later visit can take the move back
    // to. The Finish's failed settle wrote none, so the one at the visit's
    // end has to.
    it("keeps the spot an automatic move left when the Finish's settle failed first", async () => {
      const { a, original } = await storedCode();
      await openFinishableTour(a);
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [30, 400, 0]));
      a.seeTheCode();
      await flush();
      walkThrough(a, 30);
      await failFinishSettle(a);
      expect(spotsOf(a).current).toEqual(original);
      a.endVisit();
      await flush();
      expect(
        northOf(spotsOf(a).current.geo) - northOf(original.geo),
      ).toBeCloseTo(30, 0);
      expect(spotsOf(a).previous).toEqual(original);
    });

    // Why (M6 milestone review #4): the confirmation's clock and write are
    // wiring, not rule - a sign flipped on the day, or a write dropped,
    // would pass the rule's own tests.
    it("confirms a move a day later: the spot it left becomes a second print", async () => {
      const { a, original } = await storedCode();
      await visitSeeing(a, 30);
      // The same day: nothing changes.
      await visitSeeing(a, 30);
      expect(spotsOf(a).previous).toEqual(original);
      const sameDayMs = Date.now();
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(sameDayMs + 25 * 3_600_000);
        await visitSeeing(a, 30);
      } finally {
        vi.useRealTimers();
      }
      expect(spotsOf(a).previous).toBeNull();
      expect(spotsOf(a).copies).toEqual([original]);
    });

    // Why (the strip's Undo): the confirmation writes the code book with
    // no step of its own, so the document's last step is still the move.
    // Its undo would take back the move's stations and objects but not the
    // code, which no longer holds the text the move set - and say the code
    // is back. The offer goes instead.
    it("withdraws the strip's Undo of a move once a later visit's confirmation rewrote the code", async () => {
      const { a, original } = await storedCode();
      await visitSeeing(a, 30);
      a.beginVisit();
      a.setup.renderAuthorReadout();
      expect(a.dom.undoLabel.textContent).toBe("Undo: the code's move");
      a.endVisit();
      const sameDayMs = Date.now();
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
        vi.setSystemTime(sameDayMs + 25 * 3_600_000);
        await visitSeeing(a, 30);
      } finally {
        vi.useRealTimers();
      }
      expect(spotsOf(a).copies, "confirmed").toEqual([original]);
      a.beginVisit();
      a.setup.renderAuthorReadout();
      expect(a.dom.undoButton.disabled).toBe(true);
      expect(a.dom.undoLabel.textContent).toBe("Undo");
    });

    // Why: a Finish that already wrote the change into the zip keeps it
    // there - the undo changes the tour on this device, until the next
    // Finish saves it. The note says so, or the creator would think the
    // saved zip is already back.
    it("says the undo is saved at the next Finish when a Finish already wrote the change", async () => {
      const a = authoring();
      await openFinishableTour(a);
      await a.mint();
      a.endVisit();
      await visitSeeing(a, 30);
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
      a.beginVisit();
      a.setup.renderAuthorReadout();
      expect(a.dom.undoLabel.textContent).toBe("Undo: the code's move");
      a.dom.undoButton.click();
      await flush();
      expect(a.dom.objectList.lastModel?.note).toBe(
        "Undone: the code's move - the code and everything that moved with it are back where they were. The next Finish saves this in the zip.",
      );
    });

    // Why: defensive wording - an undo of a settle that took back none of
    // the codes it named (one changed between the chip's check and the
    // document's undo) must not say the code is back.
    it("says the code keeps its newer position when an undo of a settle took back none of its codes", async () => {
      const { a } = await storedCode();
      await visitSeeing(a, 30);
      const level = a.codes.inHand()!;
      a.codes.saveLevel({ id: level.id, json: `${level.json} ` });
      const said: string[] = [];
      await undoSettle({
        tour: a.ctx.tourDocument,
        target: "the code's move",
        visit: a.ctx.arSessionGeneration,
        settledVisit: a.ctx.arSessionGeneration,
        written: false,
        log: () => undefined,
        changed: () => undefined,
        say: (text) => said.push(text),
        sayWritten: async (writes, outcome) => {
          const ok = await writes;
          said.push(outcome(ok).text);
          return ok;
        },
      });
      expect(said).toEqual([
        "Undone: the code's move - the stations and objects it moved are back, but the code changed since and keeps its newer position.",
      ]);
    });

    // Why: a failed Finish forgets its visit's settle, which settles again
    // at the visit's end and re-applies the decisions it made. The first
    // settle's offer must go with the unsettle (its records are re-applied,
    // not taken back), and the re-settle is no new automatic change to
    // offer - an Undo of it would drop the first settle's line while the
    // change stays in the document.
    it("withdraws a settle's Undo when a failed Finish unsettles it, and offers none for the re-settle", async () => {
      const store = memoryDraftStore();
      const a = authoring({ store });
      await openFinishableTour(a);
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      await a.mint();
      a.endVisit();
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [30, 400, 0]));
      a.seeTheCode();
      await flush();
      walkThrough(a, 30);
      (
        a.ctx.session as unknown as { readWholeArchive: () => Promise<Blob> }
      ).readWholeArchive = () => Promise.reject(new Error("offline"));
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
      a.setup.renderAuthorReadout();
      expect(a.dom.undoButton.disabled, "withdrawn with the unsettle").toBe(
        true,
      );
      a.endVisit();
      await flush();
      a.beginVisit();
      a.setup.renderAuthorReadout();
      expect(a.dom.undoButton.disabled, "no offer for the re-settle").toBe(
        true,
      );
      expect(a.dom.undoLabel.textContent).toBe("Undo");
    });

    // Why: the visit log outlives the Undo, in the draft too. A move that
    // was taken back would still hide every earlier visit of the code from
    // the summary, and an improvement taken back would still be named as
    // the pose that the tour stores.
    it.each([
      ["a move", 30, true],
      ["an improvement", 5, undefined],
    ] as const)(
      "takes %s out of the visit log when its Undo puts the code back",
      async (_what, offsetM, moved) => {
        const store = memoryDraftStore();
        const a = authoring({ store });
        await openFinishableTour(a);
        a.setup.presentDraftForTour("https://example.test/tour.zip");
        await flush();
        await a.mint();
        a.endVisit();
        await visitSeeing(a, offsetM);
        const { id } = a.codes.inHand()!;
        const seen = async () => {
          const visits = (await readDraft(store))!.visits;
          return [...visits]
            .sort((x, y) => x.atMs - y.atMs)
            .map((v) => v.codes.find((c) => c.levelId === id)!);
        };
        const [first, last] = await seen();
        expect(last!.savedGeo).toBeDefined();
        expect(last!.moved).toBe(moved);
        a.beginVisit();
        a.setup.renderAuthorReadout();
        a.dom.undoButton.click();
        await flush();
        expect(await seen()).toEqual([first, { levelId: id, geo: last!.geo }]);
      },
    );

    // Why: a settle redone after a failed Finish applies the first one's
    // change to a code again and may change another code. Its Undo takes back
    // the second change alone, so the first code still stands where the log
    // says; without those marks the summary no longer knows it.
    it("leaves the visit log of a code alone whose change the Undo does not take back", async () => {
      const store = memoryDraftStore();
      const a = authoring({ store });
      await openFinishableTour(a);
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      const there = new Matrix4().makeTranslation(20, 0, 0);
      const text = "https://gps.csutil.com/tour/?qr=second";
      await a.mint();
      const first = a.codes.inHand()!.id;
      await a.mint(there, text, 10_000);
      const second = a.codes.inHand()!.id;
      a.endVisit();
      await flush();
      const saved = () => [first, second].map((id) => a.codes.savedText(id));
      const before = saved();
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [30, 400, 0]));
      a.seeTheCode();
      await flush();
      walkThrough(a, 30);
      const session = a.ctx.session as unknown as {
        readWholeArchive: () => Promise<Blob>;
      };
      const readWholeArchive = session.readWholeArchive;
      session.readWholeArchive = () => Promise.reject(new Error("offline"));
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
      const moved = saved();
      expect(moved[0]).not.toBe(before[0]);
      expect(moved[1]).toBe(before[1]);
      a.seeTheCode(there, text);
      await flush();
      walkThrough(a, 30);
      a.endVisit();
      await flush();
      const logged = async () => {
        const { visits } = (await readDraft(store))!;
        const { codes } = [...visits].sort((x, y) => y.atMs - x.atMs)[0]!;
        return [first, second].map((id) => codes.find((c) => c.levelId === id));
      };
      const [firstLog, secondLog] = await logged();
      expect(firstLog).toMatchObject({ moved: true });
      expect(secondLog).toMatchObject({ moved: true });
      a.beginVisit();
      a.setup.renderAuthorReadout();
      a.dom.undoButton.click();
      await flush();
      expect(saved()[1]).toBe(before[1]);
      expect(saved()[0]).not.toBe(before[0]);
      expect(await logged()).toEqual([
        firstLog,
        { levelId: second, geo: secondLog!.geo },
      ]);
      // The result line of the Finish that writes it names it as well.
      session.readWholeArchive = readWholeArchive;
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
      expect(a.dom.finishStatus.textContent).toMatch(/Code 1: /);
      expect(a.dom.finishStatus.textContent).not.toMatch(/Code 2: /);
    });

    /** A tour open with its draft on `store`, its code measured. */
    async function draftedCode(store: DraftFileStore) {
      const a = authoring({ store });
      await openFinishableTour(a);
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      await a.mint();
      return a;
    }

    /** The draft's visits as they log the code `id`, oldest first. */
    const loggedVisits = async (store: DraftFileStore, id: string) =>
      [...(await readDraft(store))!.visits]
        .sort((x, y) => x.atMs - y.atMs)
        .map((v) => v.codes.find((c) => c.levelId === id));

    /** The Finish's result line, the tour saved. */
    async function resultLine(a: ReturnType<typeof authoring>) {
      a.device.live = false;
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).toBeNull();
      return a.dom.finishStatus.textContent ?? "";
    }

    /** A Finish tapped in AR whose file cannot be read. */
    async function failOffline(a: ReturnType<typeof authoring>) {
      const read = vi
        .spyOn(a.ctx.session!, "readWholeArchive")
        .mockRejectedValue(new Error("offline"));
      tourManifestIs(a.ctx, "settled");
      a.dom.finishButton.click();
      await finished(a.ctx);
      read.mockRestore();
      expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
    }

    /** A visit's end whose settle throws before its step. */
    function failEndSettle(a: ReturnType<typeof authoring>) {
      const broken = vi
        .spyOn(a.ctx.tourDocument, "settleBatch")
        .mockImplementation(() => {
          throw new Error("broken");
        });
      expect(() => {
        a.endVisit();
      }).toThrow("broken");
      broken.mockRestore();
      return Promise.resolve();
    }

    // Why: a code logged as moved hides every earlier visit of it from the
    // summary. A settle that threw saved no new pose, so the code still
    // stands where those visits measured it.
    it.each([
      ["a Finish", failFinishSettle],
      ["the visit's end", failEndSettle],
    ] as const)(
      "logs no move when the settle of %s throws",
      async (_when, throwing) => {
        const store = memoryDraftStore();
        const a = await draftedCode(store);
        const code = a.codes.inHand()!;
        await a.placePin("near the code", [2, 0, -1]);
        a.endVisit();
        a.beginVisit();
        a.setAlignment(yawAlignment(0, [30, 400, 0]));
        a.seeTheCode();
        await a.placePin("this visit", [3, 0, -2]);
        walkThrough(a, 30);
        await throwing(a);
        await flush();
        const stands = storedGeo(a.codes.savedText(code.id)!);
        const visits = await loggedVisits(store, code.id);
        // The visit saw the code: that stays, and is all it says.
        expect(visits).toHaveLength(2);
        expect(visits[0]!.savedGeo).toEqual(stands);
        expect(Object.keys(visits[1]!).sort()).toEqual(["geo", "levelId"]);
      },
    );

    // Why: a page that dies between two writes comes back from its draft. A
    // log that says "moved" beside the code's old pose would hide its
    // measurements, so the code is written first.
    it("hands the draft the moved code before the log that says so", async () => {
      const files = memoryDraftStore();
      const puts: string[] = [];
      const store: DraftFileStore = {
        ...files,
        put: (key, data) => {
          puts.push(
            key.startsWith(visitKey("")) &&
              typeof data === "string" &&
              data.includes('"moved"')
              ? "moved"
              : key,
          );
          return files.put(key, data);
        },
      };
      const a = await draftedCode(store);
      a.endVisit();
      await flush();
      puts.length = 0;
      await visitSeeing(a, 30);
      expect(puts.filter((key) => key === "moved")).toHaveLength(1);
      expect(puts.at(-1)).toBe("moved");
      expect(puts.length).toBeGreaterThan(1);
    });

    // Why: the spot a code goes back to is saved before the settle's step.
    // A Finish that then throws and the visit's end settle one visit: the
    // creator must read of it once, and a replay find it once.
    it("says and records an undo of a move once when the Finish's settle threw after it", async () => {
      const store = memoryDraftStore();
      const a = await draftedCode(store);
      const { id } = a.codes.inHand()!;
      a.endVisit();
      const original = spotsOf(a).current;
      await visitSeeing(a, 30);
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      a.seeTheCode();
      await a.placePin("this visit", [3, 0, -2]);
      walkThrough(a, 0);
      await failFinishSettle(a);
      expect(spotsOf(a).current).toEqual(original);
      expect((await loggedVisits(store, id)).at(-1)?.moved).toBe(true);
      a.endVisit();
      await flush();
      expect((await loggedVisits(store, id)).at(-1)?.moved).toBe(true);
      const undos = a
        .settledLogs()
        .flatMap(
          ({ payload }) =>
            (payload as { codeSpots?: { decision: { kind: string } }[] })
              .codeSpots ?? [],
        )
        .filter((s) => s.decision.kind === "undo");
      expect(undos).toHaveLength(1);
      const line = await resultLine(a);
      expect(line.match(/back at its earlier spot/g)).toHaveLength(1);
    });

    const there = new Matrix4().makeTranslation(20, 0, 0);
    const SECOND = "https://gps.csutil.com/tour/?qr=second";

    // Why: the strip's Undo takes back the change of one code. Another code
    // that went back to its earlier spot by itself in the same visit stays
    // there, and the result line has to say so still.
    it("still says that a code went back by itself after the Undo of another code's change", async () => {
      const store = memoryDraftStore();
      const a = await draftedCode(store);
      const first = a.codes.inHand()!.id;
      a.endVisit();
      await visitSeeing(a, 30);
      const moved = a.codes.savedText(first);
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      await a.mint(there, SECOND, 10_000);
      const second = a.codes.inHand()!.id;
      a.endVisit();
      const measured = a.codes.savedText(second);
      // Sees the first code back at its old spot, and the second one 30 m off.
      a.beginVisit();
      a.setAlignment(yawAlignment(0, [0, 400, 0]));
      a.seeTheCode();
      a.seeTheCode(new Matrix4().makeTranslation(20, 0, -30), SECOND, 10_000);
      await flush();
      walkThrough(a, 0);
      a.endVisit();
      await flush();
      expect(a.codes.savedText(first)).not.toBe(moved);
      expect(a.codes.savedText(second)).not.toBe(measured);
      a.beginVisit();
      a.setup.renderAuthorReadout();
      a.dom.undoButton.click();
      await flush();
      expect(a.codes.savedText(second)).toBe(measured);
      a.endVisit();
      expect(await resultLine(a)).toMatch(/Code 1: .*back at its earlier spot/);
    });

    // Why: a settle redone after a failed Finish writes the first one's
    // change again. Its Undo takes back the second code alone: a note or a
    // recording that names both tells of a move that did not happen, and a
    // visit log with another pose than the tour's loses the visit's grade.
    // Swept over how far the GPS shifted between the two settles. At 10 m
    // accuracy the 40 m at which a sighting takes its alignment are too
    // short a walk to judge a code by, so the first code is written through
    // the visit's end again, the later settle's: it shifts along.
    it.each(
      [5, 10].flatMap((accuracyM) =>
        [0, 0.5, 2].flatMap((shiftM) =>
          [false, true].map((inHand) => ({ accuracyM, shiftM, inHand })),
        ),
      ),
    )(
      "names in the Undo only the code it puts back after a failed Finish (accuracy $accuracyM m, GPS shifted by $shiftM m since, the first in hand: $inHand)",
      async ({ accuracyM, shiftM, inHand }) => {
        const store = memoryDraftStore();
        const a = await draftedCode(store);
        const measured = a.codes.inHand()!.id;
        await a.mint(there, SECOND, 10_000);
        const held = a.codes.inHand()!.id;
        const [first, second] = inHand ? [held, measured] : [measured, held];
        const see = (id: string, atMs: number) => {
          if (id === held) a.seeTheCode(there, SECOND, atMs);
          else a.seeTheCode(undefined, TEXT, atMs);
        };
        await a.placePin("near", [2, 0, 21]);
        a.endVisit();
        const before = a.codes.savedText(second);
        a.beginVisit();
        a.setAlignment(yawAlignment(0, [5, 400, 0]));
        see(first, 20_000);
        await flush();
        await a.placePin("this visit", [3, 0, -2]);
        walkThrough(a, 5, 40, accuracyM);
        // A store change, as every fix is: the sighting's walk ends here.
        a.setZero(ZERO);
        walkThrough(a, 5, 60, accuracyM);
        const kept = a.codes.savedText(first);
        await failOffline(a);
        const once = a.codes.savedText(first)!;
        expect(once).not.toBe(kept);
        a.setAlignment(yawAlignment(0, [5 + shiftM, 400, 0]));
        see(second, 30_000);
        await flush();
        walkThrough(a, 5 + shiftM, 60, accuracyM);
        a.endVisit();
        await flush();
        const improved = a.codes.savedText(first)!;
        expect(
          northOf(storedGeo(improved)!) - northOf(storedGeo(once)!),
        ).toBeCloseTo(accuracyM > 5 ? shiftM : 0, 3);
        expect(a.codes.savedText(second)).not.toBe(before);
        a.beginVisit();
        a.setup.renderAuthorReadout();
        expect(a.dom.undoLabel.textContent).toBe(
          "Undo: the code's improvement",
        );
        a.dom.undoButton.click();
        await flush();
        expect(a.codes.savedText(second)).toBe(before);
        expect(a.codes.savedText(first)).toBe(improved);
        expect(a.dom.objectList.lastModel?.note).toBe(
          "Undone: the code's improvement - the code and everything that moved with it are back where they were.",
        );
        expect(
          a.dispatched.find((x) => x.type === "tourAuthoring/settleUndone")
            ?.payload,
        ).toMatchObject({ levelIds: [second] });
        expect((await loggedVisits(store, first)).at(-1)?.savedGeo).toEqual(
          storedGeo(improved),
        );
      },
    );

    // Why (M6 milestone review #4; D19, §7j #12): a real move leaves the
    // pins where they are, and is the visit log's boundary for the code.
    it("a move takes no pin along and marks the move in the visit log", async () => {
      const store = memoryDraftStore();
      const { files } = store;
      const a = authoring({ store });
      await openFinishableTour(a);
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      await a.mint();
      await a.placePin("near the code", [2, 0, -1]);
      a.endVisit();
      await flush();
      const pinBefore = a.ctx.tourDocument
        .entries()
        .find((p) => p.object.kind === "shortText")!.object.geo;
      await visitSeeing(a, 30);
      const pinAfter = a.ctx.tourDocument
        .entries()
        .find((p) => p.object.kind === "shortText")!.object.geo;
      expect(pinAfter).toEqual(pinBefore);
      const entries = [...files.keys()]
        .filter((k) => k.startsWith(visitKey("")))
        .map((k) => parseVisitLogEntry(files.get(k) as string)!)
        .sort((x, y) => x.atMs - y.atMs);
      expect(
        entries.at(-1)!.codes.find((c) => c.levelId === a.codes.inHand()!.id)
          ?.moved,
      ).toBe(true);
    });
  },
);

describe(
  "the photo button while a photo is captured",
  { timeout: SLOW_MS },
  () => {
    // Why: the shutter disables the button for the encode, but the
    // "Capturing..." note re-renders the buttons, which enabled it again at
    // once - so a second tap could put a second photo in flight. The button
    // must stay disabled for the whole encode, through any render, and come
    // back after it, whether the encode landed or failed.
    const CAMERA: Pose = { position: [0.5, 1.4, -0.2], rotation: yawQ(90) };

    for (const outcome of ["lands", "fails"] as const) {
      it(`stays disabled for the whole encode, and is enabled again when it ${outcome}`, async () => {
        const a = authoring();
        await a.mint();
        a.encodes.hold = true;
        a.encodes.fail = outcome === "fails";
        a.tapPhoto(CAMERA);
        expect(a.dom.photoButton.disabled).toBe(true);
        // Any render meanwhile (a fix, a frame, a note) keeps it disabled.
        a.setup.renderAuthorReadout();
        expect(a.dom.photoButton.disabled).toBe(true);
        for (const land of a.encodes.waiting.splice(0)) land();
        await flush();
        expect(a.dom.photoButton.disabled).toBe(false);
        expect(a.ctx.placementNote).toMatch(
          outcome === "lands" ? /^Photo placed/ : /^Capturing failed/,
        );
      });
    }
  },
);

describe(
  "'New station here' and a photo: the arm is taken at the shutter tap (D8)",
  { timeout: SLOW_MS },
  () => {
    // Why: a photo is committed at its shutter tap, but it reaches the
    // document only when its encode lands. Read then, the arm missed a
    // photo whose visit ended meanwhile (the visit's end disarms) and went
    // to a photo shot BEFORE the creator armed. The photo takes the arm at
    // the tap, and gives it back when it is not placed, while its visit
    // still runs.
    const CAMERA: Pose = { position: [0.5, 1.4, -0.2], rotation: yawQ(90) };

    function lastPhoto(a: ReturnType<typeof authoring>) {
      const photo = a.ctx.tourDocument.entries().at(-1)!.object;
      expect(photo.kind).toBe("picture");
      return photo;
    }

    /** A pin a metre from the camera, placed before anything is armed:
     *  the station the rule alone would seat the photo in. */
    async function stationNearby(a: ReturnType<typeof authoring>) {
      await a.placePin("Nearby", [1, 0, 0]);
      const station = a.ctx.tourDocument.entries().at(-1)!.object.station;
      expect(station).toBeDefined();
      return station;
    }

    it("an armed photo starts its own station; the arm goes at the tap, not at the encode's end", async () => {
      const a = authoring();
      await a.mint();
      const nearby = await stationNearby(a);
      a.dom.newStationButton.click();
      expect(a.ctx.tourDocument.newStationArmed()).toBe(true);
      a.encodes.hold = true;
      a.tapPhoto(CAMERA);
      expect(a.ctx.tourDocument.newStationArmed()).toBe(false);
      expect(a.dom.newStationButton.attributes["aria-pressed"]).toBe("false");
      for (const land of a.encodes.waiting.splice(0)) land();
      await flush();
      expect(lastPhoto(a).station).toBeDefined();
      expect(lastPhoto(a).station).not.toBe(nearby);
      expect(a.ctx.placementNote).toMatch(/^Photo placed/);
      expect(a.ctx.tourDocument.newStationArmed()).toBe(false);
    });

    // Why: the photo is in the tour before it is drawn. With "Capturing…"
    // left standing the creator would take it a second time.
    it("a photo is said to be placed though the scene cannot be drawn", async () => {
      const a = authoring();
      await a.mint();
      a.encodes.hold = true;
      a.tapPhoto(CAMERA);
      a.drawing.fails = () => {
        throw new Error("the scene is gone");
      };
      const spy = vi
        .spyOn(console, "error")
        .mockImplementation(() => undefined);
      for (const land of a.encodes.waiting.splice(0)) land();
      await flush();
      expect(spy, "the error is logged").toHaveBeenCalled();
      spy.mockRestore();
      expect(lastPhoto(a)).toBeDefined();
      expect(a.ctx.placementNote).toMatch(/^Photo placed/);
    });

    it("armed at the tap, the photo starts its station even when the AR visit ends during its encode", async () => {
      const a = authoring();
      await a.mint();
      const nearby = await stationNearby(a);
      a.dom.newStationButton.click();
      a.encodes.hold = true;
      a.tapPhoto(CAMERA);
      a.endVisit();
      for (const land of a.encodes.waiting.splice(0)) land();
      await flush();
      expect(lastPhoto(a).station).toBeDefined();
      expect(lastPhoto(a).station).not.toBe(nearby);
      expect(a.ctx.tourDocument.newStationArmed()).toBe(false);
    });

    it("armed during 'Capturing...', the arm goes to the NEXT item, not to the photo being encoded", async () => {
      const a = authoring();
      await a.mint();
      a.encodes.hold = true;
      a.tapPhoto(CAMERA);
      a.dom.newStationButton.click();
      expect(a.ctx.tourDocument.newStationArmed()).toBe(true);
      for (const land of a.encodes.waiting.splice(0)) land();
      await flush();
      // The photo is seated by the station rule (every object names a
      // station), and the arm still waits.
      const photoStation = lastPhoto(a).station;
      expect(photoStation).toBeDefined();
      expect(a.ctx.tourDocument.newStationArmed()).toBe(true);
      // A few metres from the photo, where the rule alone would put the pin
      // into the photo's station: the arm makes it start its own.
      await a.placePin("Next", [3, 0, 1]);
      const next = a.ctx.tourDocument.entries().at(-1)!.object;
      expect(next.kind).toBe("shortText");
      expect(next.station).toBeDefined();
      expect(next.station).not.toBe(photoStation);
      expect(a.ctx.tourDocument.newStationArmed()).toBe(false);
    });

    it("a photo that is not placed gives the arm back while its visit runs", async () => {
      const a = authoring();
      await a.mint();
      a.dom.newStationButton.click();
      a.encodes.fail = true;
      a.tapPhoto(CAMERA);
      await flush();
      expect(a.ctx.placementNote).toMatch(/^Capturing failed/);
      expect(a.ctx.tourDocument.newStationArmed()).toBe(true);
      expect(a.dom.newStationButton.attributes["aria-pressed"]).toBe("true");
    });

    it("but not into a visit that ended: the visit's end disarmed it for good", async () => {
      const a = authoring();
      await a.mint();
      a.dom.newStationButton.click();
      a.encodes.hold = true;
      a.encodes.fail = true;
      a.tapPhoto(CAMERA);
      a.endVisit();
      for (const land of a.encodes.waiting.splice(0)) land();
      await flush();
      expect(a.ctx.placementNote).toMatch(/^Capturing failed/);
      expect(a.ctx.tourDocument.newStationArmed()).toBe(false);
    });

    // Why: a placement that waits for the draft question (a tour a scan
    // opened while AR runs) is not refused - it lands once the draft is
    // decided, with the station the arm started. Giving the arm back
    // would let the next item start a second station for one tap, and
    // the waiting pin would still take the first.
    it("a placement that waits for the draft question keeps the arm taken", async () => {
      const a = authoring();
      await a.mint();
      const nearby = await stationNearby(a);
      a.ctx.store.draftGate.hold(() => undefined);
      a.dom.newStationButton.click();
      await a.placePin("Waits", [1, 0, 1]);
      expect(a.ctx.store.draftGate.waiting()).toBe(true);
      expect(a.ctx.tourDocument.newStationArmed()).toBe(false);
      expect(a.ctx.store.draftGate.release()).toBe(1);
      const waited = a.ctx.tourDocument.entries().at(-1)!.object;
      expect(waited.kind).toBe("shortText");
      expect(waited.station).toBeDefined();
      expect(waited.station).not.toBe(nearby);
      expect(a.ctx.tourDocument.newStationArmed()).toBe(false);
    });

    // Why: a placement that waited is a placement like any other once it
    // lands. Unlogged, a replay of the recording lacks the item, and a text
    // left in the field is saved a second time by the next tap. The log
    // holds what the TAP saw: at the landing the phone is elsewhere, the
    // GPS has moved on, and the visit may be over.
    describe("a placement that waited, once it lands", () => {
      type Authoring = ReturnType<typeof authoring>;
      const placedLogs = (a: Authoring) =>
        a.dispatched.filter((x) => x.type === "tourAuthoring/objectPlaced") as {
          payload: { atMs: number; object: TourObject };
        }[];

      /** Place "Gate" (or a photo), and log and note as they are once it
       *  is in the tour; `waits`: it waited for the draft question while
       *  the visit went on. */
      async function placed(
        what: "pin" | "photo",
        waits: boolean,
        visitEnds: boolean,
      ) {
        const a = authoring();
        await a.mint();
        if (waits) a.ctx.store.draftGate.hold(() => undefined);
        const before = Date.now();
        if (what === "pin") {
          await a.placePin("Gate", [2, 0, -1]);
        } else {
          a.tapPhoto(CAMERA);
          await flush();
        }
        const after = Date.now();
        const landedAtOnce = placedLogs(a).length;
        expect(landedAtOnce).toBe(waits ? 0 : 1);
        if (waits) {
          a.setReticle([9, 0, 9]);
          a.setAlignment(yawAlignment(40, [50, 400, 50]));
          a.ctx.lastDetectedText = null;
          if (visitEnds) a.endVisit();
          while (Date.now() <= after) await flush();
          a.ctx.store.draftGate.release();
          await flush();
        }
        const logs = placedLogs(a);
        expect(logs).toHaveLength(1);
        const { atMs, object, ...raw } = logs[0]!.payload;
        expect(atMs).toBeGreaterThanOrEqual(before);
        expect(atMs).toBeLessThanOrEqual(after);
        const now = a.ctx.tourDocument.entries().at(-1)!.object;
        // The object as the document took it: it names its station.
        expect(object.station).toBeDefined();
        expect(object.station).toBe(now.station);
        return { a, raw, geo: object.geo, note: a.ctx.placementNote };
      }

      it.each([
        ["pin", false],
        ["pin", true],
        ["photo", false],
        ["photo", true],
      ] as const)(
        "is logged with what the tap saw, and said (%s, its visit over: %s)",
        async (what, visitEnds) => {
          const waited = await placed(what, true, visitEnds);
          const direct = await placed(what, false, false);
          expect(waited.raw).toEqual(direct.raw);
          expect(waited.geo).toEqual(direct.geo);
          expect(waited.note).toBe(direct.note);
          expect(waited.note).toMatch(/placed/);
          expect(waited.a.dom.pinLabel.value).toBe("");
          // A photo's tap never opened the field.
          expect(what === "photo" || waited.a.dom.pinLabel.hidden).toBe(true);
        },
      );

      // Why: in AR the question is answered after the visit, so what waited
      // lands behind its visit's settle. Not corrected then, it keeps the
      // position of the tap from the first metres of GPS, for good.
      it.each([
        "pin",
        "photo",
        "pin in its own station",
        "pin beside another that waited, in its station",
        "move",
      ])(
        "stands where the visit's settle puts one that did not wait (%s)",
        async (what) => {
          const settledAt = async (waits: boolean) => {
            const a = authoring();
            await a.mint();
            await a.placePin("First", [1, 0, 1]);
            if (waits) a.ctx.store.draftGate.hold(() => undefined);
            if (what === "photo") {
              a.tapPhoto(CAMERA);
              await flush();
            } else if (what === "move") {
              const { id } = a.ctx.tourDocument.entries()[0]!.object;
              a.setReticle([6, 0, -4]);
              a.dom.objectList.listHandlers!.move(id);
              await flush();
            } else {
              if (what !== "pin") a.dom.newStationButton.click();
              await a.placePin("Gate", [2, 0, -1]);
              if (what.startsWith("pin beside")) {
                await a.placePin("Mill", [3, 0, -1]);
              }
            }
            a.setAlignment(yawAlignment(20, [15, 401, -8]));
            a.setZero(ZERO);
            a.endVisit();
            expect(a.ctx.store.draftGate.waiting()).toBe(waits);
            a.ctx.store.draftGate.release();
            await flush();
            const late = a
              .settledLogs()
              .filter((l) => l.payload.trigger === "late-arrival")
              .flatMap((l) => l.payload.objects.map((o) => o.geo));
            const items = a.ctx.tourDocument.entries().map((e) => e.object.geo);
            const anchors = a.ctx.tourDocument
              .state()
              .stations.map((s) => s.geo);
            return { late, items, spots: [...items, ...anchors].map(worldOf) };
          };
          const waited = await settledAt(true);
          const direct = await settledAt(false);
          expect(waited.spots).toHaveLength(direct.spots.length);
          waited.spots.forEach((spot, i) => {
            expect(spot.distanceTo(direct.spots[i]!), String(i)).toBeLessThan(
              1e-3,
            );
          });
          // The recording has the settled position of each item that waited.
          expect(direct.late).toEqual([]);
          expect(waited.late).toEqual(
            what === "move" ? [] : waited.items.slice(1),
          );
        },
      );

      // Why: a photo whose encode ended after its visit is settled by its
      // mint already. Settled again as it lands, it would cost the creator
      // an undo step that changes nothing, and be in the recording twice.
      it("settles a photo that its settled visit minted once only", async () => {
        const a = authoring();
        await a.mint();
        a.ctx.store.draftGate.hold(() => undefined);
        a.encodes.hold = true;
        a.tapPhoto(CAMERA);
        a.setAlignment(yawAlignment(20, [15, 401, -8]));
        a.setZero(ZERO);
        a.endVisit();
        for (const land of a.encodes.waiting.splice(0)) land();
        await flush();
        expect(a.ctx.tourDocument.entries()).toEqual([]);
        a.ctx.store.draftGate.release();
        await flush();
        const { object } = a.ctx.tourDocument.entries()[0]!;
        const late = a
          .settledLogs()
          .filter((l) => l.payload.trigger === "late-arrival");
        expect(late).toHaveLength(1);
        expect(late[0]!.payload.objects.map((o) => o.geo)).toEqual([
          object.geo,
        ]);
      });

      // Why: the alignment turns and shifts as the visit goes on. What
      // waited is put through the visit's last one; through that of its tap,
      // or the first one with enough walk behind it, it lands metres off and
      // looks as well settled as the rest.
      it.each(["placed", "moved"])(
        "goes through the alignment the visit ended with, not an earlier one (%s)",
        async (how) => {
          const a = authoring();
          await openFinishableTour(a);
          const pin = mintPin({
            id: "h1",
            label: "Gate",
            worldNuePosition: { x: 4, y: 400, z: 2 },
            zero: ZERO,
            nowIso: "2026-09-29T10:00:00.000Z",
          })!;
          a.ctx.tourDocument.open(tourOf(how === "moved" ? [pin] : []));
          const visit = [
            [5, yawAlignment(0, [0, 400, 0])],
            [60, yawAlignment(6, [4, 400, -3])],
            [90, yawAlignment(-9, [-6, 400, 7])],
            [120, yawAlignment(20, [15, 401, -8])],
          ] as const;
          const spot: [number, number, number] = [12, 0, -5];
          for (const [i, [metres, alignment]] of visit.entries()) {
            a.setWalk(walked(metres));
            a.setAlignment(alignment);
            a.setZero(ZERO);
            if (i > 0) continue;
            a.ctx.store.draftGate.hold(() => undefined);
            if (how === "placed") {
              await a.placePin("Gate", spot);
            } else {
              a.setReticle(spot);
              a.dom.objectList.listHandlers!.move("h1");
            }
          }
          a.endVisit();
          a.ctx.store.draftGate.release();
          await flush();
          const stands = worldOf(a.ctx.tourDocument.entries()[0]!.object.geo);
          const through = visit.map(([, alignment]) =>
            stands.distanceTo(
              new Vector3(...spot).applyMatrix4(
                new Matrix4().fromArray(alignment),
              ),
            ),
          );
          expect(through[3]).toBeLessThan(1e-2);
          // The premise: every other alignment is told apart.
          expect(Math.min(...through.slice(0, 3))).toBeGreaterThan(5);
        },
      );

      // Why: the visit settled its other stations each at its own moment.
      // Put through the visit's end with the late item, a station would
      // leave the item it is anchored at, and its visitors look elsewhere.
      it("leaves the visit's other stations at their first items", async () => {
        const a = authoring();
        await openFinishableTour(a);
        a.ctx.tourDocument.open(tourOf([]));
        const at = (m: number, alignment: number[]) => {
          a.setWalk(walked(m));
          a.setAlignment(alignment);
          a.setZero(ZERO);
        };
        at(5, yawAlignment(0, [0, 400, 0]));
        await a.placePin("First", [12, 0, -5]);
        at(60, yawAlignment(6, [4, 400, -3]));
        at(90, yawAlignment(-9, [-6, 400, 7]));
        a.ctx.store.draftGate.hold(() => undefined);
        a.dom.newStationButton.click();
        await a.placePin("Late", [1, 0, 1]);
        at(120, yawAlignment(20, [15, 401, -8]));
        a.endVisit();
        a.ctx.store.draftGate.release();
        await flush();
        const { stations } = a.ctx.tourDocument.state();
        const items = a.ctx.tourDocument.entries().map((e) => e.object);
        expect(stations).toHaveLength(2);
        for (const { station, geo } of items) {
          const anchor = stations.find((s) => s.id === station)!.geo;
          expect(worldOf(anchor).distanceTo(worldOf(geo))).toBeLessThan(1e-3);
        }
      });

      it("leaves the text of the next pin, typed meanwhile, in the field", async () => {
        const a = authoring();
        await a.mint();
        a.ctx.store.draftGate.hold(() => undefined);
        await a.placePin("Gate", [2, 0, -1]);
        a.setup.adds.startText("pin");
        a.dom.pinLabel.value = "Mill";
        a.ctx.store.draftGate.release();
        await flush();
        expect(placedLogs(a)).toHaveLength(1);
        expect(a.dom.pinLabel.value).toBe("Mill");
        expect(a.dom.pinLabel.hidden).toBe(false);
      });

      it("keeps the text of one that was dropped, and logs nothing", async () => {
        const a = authoring();
        await a.mint();
        a.ctx.store.draftGate.hold(() => undefined);
        await a.placePin("Gate", [2, 0, -1]);
        a.ctx.store.draftGate.drop();
        await flush();
        expect(placedLogs(a)).toEqual([]);
        expect(a.dom.pinLabel.value).toBe("Gate");
      });
    });
  },
);

describe(
  "an item whose preview fails is said in the object list's note",
  { timeout: SLOW_MS },
  () => {
    // Why this test matters: the previews report a failed item, but only
    // the page's wiring puts it in front of the creator; without it the
    // item is missing from AR with no word, and every unit test of the
    // previews stays green.
    it("names the pin that could not be drawn", async () => {
      const a = authoring();
      a.codes.setInHand({ id: "lvl", json: "{}" }, null);
      await a.placePin("Broken", [2, 0, -1]);
      await flush();
      // Any Undo held beside the placement's outcome ends first.
      a.fireTimers();
      await flush();
      expect(a.dom.objectList.lastModel?.note).toBe(
        '"Broken" is not shown in AR: it could not be drawn.',
      );
    });
  },
);

describe(
  "the sheet that edits an item in AR, and what ends it",
  { timeout: SLOW_MS },
  () => {
    // Why these tests matter: the sheet writes the text still being typed
    // when it closes. A Finish or a visit's end that read the tour first
    // would save it without that text, and a text a rule refused would be
    // gone with the session and nobody told.

    const noFingers: ArEditPart["createArGestureLayer"] = () => ({
      follow: () => undefined,
      frame: () => undefined,
      end: () => undefined,
      heightAtRing: () => null,
    });

    /** A creator with a placed pin, its sheet open; `onClose` runs once
     *  when the store says it is closed, as the real one writes then. */
    async function withOpenSheet(
      onClose: (host: ArSheetHost) => void,
      store?: DraftFileStore,
    ) {
      const page = { holds: false };
      let shown = false;
      const part: ArEditPart = {
        createArAddList: noAdd,
        createArSheet: (host) => ({
          holdsText: () => page.holds,
          follow: () => {
            const open =
              selectCreatorSheet(host.ctx.store.getState()) === "open";
            const closes = shown && !open;
            shown = open;
            if (closes) onClose(host);
          },
        }),
        createArGestureLayer: noFingers,
      };
      const a = authoring({
        oneStore: true,
        arEditPart: Promise.resolve(part),
        ...(store === undefined ? {} : { store }),
      });
      await openFinishableTour(a, { holdArchive: true });
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await flush();
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      const { id } = a.ctx.tourDocument.entries().at(-1)!.object;
      const openAgain = async () => {
        a.setup.selectInView(null);
        a.pick.fn = () => id;
        a.setup.selectInView(null);
        a.dom.objectList.listHandlers!.edit();
        await flush();
      };
      await openAgain();
      expect(sheetOf(a)).toBe("open");
      return { a, id, page, openAgain };
    }
    const sheetOf = (a: ReturnType<typeof authoring>) =>
      selectCreatorSheet(a.ctx.store.getState());
    const note = (a: ReturnType<typeof authoring>) =>
      a.dom.objectList.lastModel?.note ?? "";
    // True for a text over its limit and for one refused while the question
    // about earlier work was open, and it names the way back to it: another
    // item may be selected by then, or none.
    const TYPED =
      "A text you typed is not saved. It is still in its field: in AR, tap Edit on that item or station, or Add for a new pin.";

    it("says Opening on the card until the sheet is there", async () => {
      const { a } = await withOpenSheet(() => undefined);
      a.setup.selectInView(null);
      a.dom.objectList.listHandlers!.deselect();
      expect(sheetOf(a)).toBe("closed");
      a.setup.selectInView(null);
      a.dom.objectList.listHandlers!.edit();
      expect(a.dom.objectList.lastModel?.rows[0]?.main).toEqual({
        label: "Opening…",
        enabled: false,
      });
      await flush();
      expect(a.dom.objectList.lastModel?.rows[0]?.main?.label).toBe("Edit");
    });

    it("opens for the station its line names, and lets it go when it closes", async () => {
      // Why this test matters: the line is a station's one way into the
      // sheet. A move question left open under it would be answered for an
      // item nobody sees, and a station still selected afterwards would keep
      // the place buttons away.
      const { a, id } = await withOpenSheet(() => undefined);
      a.ctx.store.dispatch(creatorSelectionActions.sheetClosed());
      await a.placePin("Tower", [100, 0, 0]);
      a.setReticle([102, 0, 2]);
      const list = a.dom.objectList;
      list.listHandlers!.move(id);
      expect(list.lastModel?.question).not.toBeNull();
      a.setReticle([2, 0, -1]);
      const { edit } = a.stationLine;
      a.seams.getArPose = () => ({ position: { x: 0, y: 0, z: 0 } });
      a.setup.tickStations();
      expect(edit.hidden).toBe(false);
      expect(edit.textContent).toMatch(/^In Station 1/);
      edit.click();
      expect(list.lastModel?.question).toBeNull();
      expect(note(a)).toBe('"Gate" was not moved.');
      a.setup.tickStations();
      expect(edit).toMatchObject({ textContent: "Opening…", disabled: true });
      // Its code can take long on a weak signal: placing goes on meanwhile.
      expect(a.dom.addButton.hidden).toBe(false);
      expect(a.dom.photoButton.hidden).toBe(false);
      await flush();
      expect(sheetOf(a)).toBe("open");
      expect(a.dom.addButton.hidden).toBe(true);
      const station = a.ctx.tourDocument.state().stations[0]!.id;
      expect(a.ctx.store.getState().creatorSelection.selected).toBe(
        `station:${station}`,
      );
      a.ctx.store.dispatch(creatorSelectionActions.sheetClosed());
      a.setup.tickStations();
      expect(edit).toMatchObject({ disabled: false });
      expect(a.dom.addButton.hidden).toBe(false);
    });

    it("does not open over a pin's form that was opened meanwhile", async () => {
      // Why this test matters: the station's sheet can come many seconds
      // after its tap. By then the creator types a pin, and the sheet would
      // take the form away in mid word.
      const { a } = await withOpenSheet(() => undefined);
      a.ctx.store.dispatch(creatorSelectionActions.selected({ id: null }));
      a.seams.getArPose = () => ({ position: { x: 0, y: 0, z: 0 } });
      a.setup.tickStations();
      a.stationLine.edit.click();
      expect(sheetOf(a)).toBe("opening");
      a.setup.adds.startText("pin");
      expect(sheetOf(a)).toBe("closed");
      await flush();
      expect(sheetOf(a)).toBe("closed");
      expect(a.dom.pinLabel.hidden).toBe(false);
    });

    // Why: Edit is tapped outdoors, often without a connection, and works
    // there only when its code is on the phone already. A visitor never
    // edits, and a desktop has no AR: neither pays for it.
    it.each([
      ["a creator's phone", {}, 1],
      ["a creator's desktop", { noAr: true }, 0],
      ["a visitor's phone", { mode: "visitor" as const }, 0],
    ])("loads the sheet's code when a tour opens on %s", (_on, on, times) => {
      const ahead = vi.fn();
      const a = authoring({
        ...on,
        arEditPart: new Promise(() => {}),
        arEditAhead: ahead,
      });
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      expect(ahead).toHaveBeenCalledTimes(times);
    });

    it("tries that again with each item tapped, not with a tap beside them", async () => {
      // Why this test matters: one try at the visit's start may fall into a
      // dead spot, and the next chance would be the Edit that fails.
      const ahead = vi.fn();
      const a = authoring({
        arEditPart: new Promise(() => {}),
        arEditAhead: ahead,
      });
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      const { id } = a.ctx.tourDocument.entries().at(-1)!.object;
      ahead.mockClear();
      a.setup.selectInView(null);
      expect(ahead).not.toHaveBeenCalled();
      a.pick.fn = () => id;
      a.setup.selectInView(null);
      expect(ahead).toHaveBeenCalledTimes(1);
    });

    it("writes what is typed before a Done reads the tour", async () => {
      const seen: boolean[] = [];
      const { a, id } = await withOpenSheet((host) => {
        seen.push(finishRunning(host.ctx.tourDocument.state()));
        host.ctx.tourDocument.rename("Typed last");
      });
      expect(a.setup.finishNow()).toBe(true);
      expect(seen).toEqual([false]);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(true);
      expect(sheetOf(a)).toBe("closed");
      expect(a.ctx.tourDocument.entries().map((e) => e.object.id)).toEqual([
        id,
      ]);
    });

    it("writes what is typed before the visit's end settles it", async () => {
      const settles: number[] = [];
      const { a } = await withOpenSheet(() => {
        settles.push(a.settledLogs().length);
      });
      a.endVisit();
      expect(settles).toEqual([0]);
      expect(a.settledLogs()).toHaveLength(1);
      expect(sheetOf(a)).toBe("closed");
    });

    it("keeps the creator once on a Done over a refused text, and says so", async () => {
      const { a, page, openAgain } = await withOpenSheet(() => undefined);
      page.holds = true;
      expect(a.setup.finishNow()).toBe(true);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(false);
      expect(sheetOf(a)).toBe("closed");
      expect(note(a)).toBe(TYPED);
      // Back in the sheet it asks again; from the card it goes.
      await openAgain();
      expect(a.setup.finishNow()).toBe(true);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(false);
      expect(a.setup.finishNow()).toBe(true);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(true);
    });

    // Why: leaving the tour asks about words in a new pin's form too. A Done
    // that said nothing of them left that question without a reason.
    it("keeps the creator once on a Done over a new pin's words as well", async () => {
      const { a } = await withOpenSheet(() => undefined);
      a.setup.selectInView(null);
      a.ctx.store.dispatch(creatorSelectionActions.selected({ id: null }));
      a.setup.adds.startText("pin");
      a.dom.pinLabel.value = "Mill";
      expect(a.setup.finishNow()).toBe(true);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(false);
      expect(note(a)).toBe(TYPED);
      // Back in the form it asks again; from the page it goes.
      a.setup.adds.startText("pin");
      a.dom.pinLabel.value = "Bridge";
      expect(a.setup.finishNow()).toBe(true);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(false);
      expect(a.setup.finishNow()).toBe(true);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(true);
    });

    // Why: a Finish that failed in AR brings its button back beside the Done.
    // Tapped over a new pin's words, it wrote the file without the pin and
    // said nothing of it.
    it("keeps the creator once on the Finish button of a failed Finish too, in AR", async () => {
      const { a } = await withOpenSheet(() => undefined);
      vi.spyOn(a.ctx.session!, "readWholeArchive").mockRejectedValueOnce(
        new Error("offline"),
      );
      expect(a.setup.finishNow()).toBe(true);
      await finished(a.ctx);
      expect(finishErrorLine(a.ctx.tourDocument.state())).not.toBeNull();
      expect(a.dom.finishButton.hidden).toBe(false);
      a.setup.selectInView(null);
      a.ctx.store.dispatch(creatorSelectionActions.selected({ id: null }));
      a.setup.adds.startText("pin");
      a.dom.pinLabel.value = "Mill";
      a.dom.finishButton.click();
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(false);
      expect(note(a)).toBe(TYPED);
      a.dom.finishButton.click();
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(true);
    });

    it("holds a save that waited for a code's measurement over a refused text", async () => {
      // Why this test matters: this save starts by itself, seconds after the
      // Done, when the creator may be back in the sheet.
      const { a, page, openAgain } = await withOpenSheet(() => undefined);
      let release: () => void = () => undefined;
      idHold.pass = 1;
      idHold.gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      try {
        a.seeTheCode(
          new Matrix4().makeTranslation(1, 0, 0),
          "https://gps.csutil.com/tour/?qr=second",
        );
        await vi.waitFor(() => {
          expect(idHold.held).toBeGreaterThan(0);
        });
        expect(a.setup.finishNow()).toBe(true);
        await openAgain();
        expect(sheetOf(a)).toBe("open");
        page.holds = true;
        idHold.gate = null;
        release();
        await vi.waitFor(() => {
          expect(sheetOf(a)).toBe("closed");
        });
        await flush();
        expect(note(a)).toBe(TYPED);
        expect(finishRunning(a.ctx.tourDocument.state())).toBe(false);
        expect(a.ctx.saves?.newest() ?? null).toBeNull();
      } finally {
        idHold.gate = null;
        idHold.held = 0;
        idHold.pass = 0;
        release();
      }
    });

    it("leaves the failure of a newer action standing when an edit's backup ends late", async () => {
      // Why this test matters: the note is the one place that says a change
      // has no backup copy. "Saved ..." of the edit before would take that
      // warning away unread.
      let host: ArSheetHost | null = null;
      const slow = slowDraftStore();
      const a = authoring({
        store: slow.store,
        arEditPart: Promise.resolve({
          createArAddList: noAdd,
          createArSheet: (given) => {
            host = given;
            return { holdsText: () => false, follow: () => undefined };
          },
          createArGestureLayer: noFingers,
        }),
      });
      await openFinishableTour(a);
      a.setup.presentDraftForTour("https://example.test/tour.zip");
      await slow.release();
      await a.mint();
      await slow.release();
      await a.placePin("Gate", [2, 0, -1]);
      await a.placePin("Mill", [6, 0, -1]);
      await slow.release();
      const [gate = "", mill = ""] = a.ctx.tourDocument
        .entries()
        .map((e) => e.object.id);
      const list = a.dom.objectList;
      a.pick.fn = () => gate;
      a.setup.selectInView(null);
      list.listHandlers!.edit();
      await flush();
      const { say, sayWritten, changed } = host!;
      let kept: (ok: boolean) => void = () => undefined;
      const commands = createArEditCommands({
        ctx: a.ctx,
        log: () => undefined,
        report: ({ text }) => {
          say(text);
        },
        written: sayWritten,
        changed,
        pictureKept: () =>
          new Promise((resolve) => {
            kept = resolve;
          }),
      });
      expect(commands.text(gate, "North gate")).toBe("written");
      expect(note(a)).toBe('Saving the text of "North gate"…');
      await slow.release();

      slow.mode.refuse = true;
      a.pick.fn = () => mill;
      a.setup.selectInView(null);
      a.setReticle([4, 0, 2]);
      list.listHandlers!.move(mill);
      await flush();
      await slow.release();
      const failed = /^Moved "Mill", but this device could not save a backup/;
      expect(note(a)).toMatch(failed);
      kept(true);
      await flush();
      expect(note(a)).toMatch(failed);
    });

    it("says on the page that a text typed in AR was refused", async () => {
      const { a, page } = await withOpenSheet(() => undefined);
      page.holds = true;
      a.endVisit();
      expect(note(a)).toBe(TYPED);
    });

    // Why these tests matter: X closes the sheet and keeps the refused text,
    // which nothing on the card shows. Whoever forgets it there would leave
    // AR, and the page, without a word about it.
    async function withTextLeftBehind(store?: DraftFileStore) {
      const set = await withOpenSheet(() => undefined, store);
      set.page.holds = true;
      set.a.ctx.store.dispatch(creatorSelectionActions.sheetClosed());
      expect(sheetOf(set.a)).toBe("closed");
      return set;
    }

    it("says it at the visit's end too when the sheet was closed before", async () => {
      const { a } = await withTextLeftBehind();
      a.endVisit();
      expect(note(a)).toBe(TYPED);
    });

    it("keeps the creator once on a Done over it too, in each visit", async () => {
      const { a, page } = await withTextLeftBehind();
      expect(a.setup.finishNow()).toBe(true);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(false);
      expect(note(a)).toBe(TYPED);
      a.endVisit();
      a.beginVisit();
      expect(a.setup.finishNow()).toBe(true);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(false);
      expect(a.setup.finishNow()).toBe(true);
      expect(finishRunning(a.ctx.tourDocument.state())).toBe(true);
      expect(page.holds).toBe(true);
    });

    it("asks before the page is left, while it is kept", async () => {
      const { a, page } = await withTextLeftBehind(memoryDraftStore());
      a.endVisit();
      await flush();
      expect(a.setup.leaveNeedsConfirm()).toBe(true);
      expect(a.setup.leaveQuestion()).toMatch(/^A text you typed in AR/);
      // The draft has everything else.
      page.holds = false;
      expect(a.setup.leaveNeedsConfirm()).toBe(false);
    });
  },
);

describe(
  "the fingers on the selected item, as the page wires them",
  { timeout: SLOW_MS },
  () => {
    // Why these tests matter: the layer is tested on a played page. What the
    // real one hands it decides whether a finger moves the item that is
    // drawn there, and whether a visit's end still writes.

    /** A creator in AR with two placed pins, the first selected, and the
     *  layer's page as it was handed over. */
    async function withFingers() {
      let fingers: ArGestureLayerHost | null = null;
      const calls: string[] = [];
      const a = authoring({
        oneStore: true,
        arEditPart: Promise.resolve({
          createArAddList: noAdd,
          createArSheet: () => ({
            holdsText: () => false,
            follow: () => undefined,
          }),
          createArGestureLayer: (host) => {
            fingers = host;
            return {
              follow: () => undefined,
              frame: (dtS) => {
                calls.push(`frame ${dtS}`);
              },
              heightAtRing: (id, ringY) => (id === gate ? ringY + 1.5 : null),
              end: () => {
                const { placement } = host.drawn(gate) ?? {};
                calls.push(`end, placed here: ${placement !== undefined}`);
              },
            };
          },
        }),
      });
      await openFinishableTour(a);
      await a.mint();
      await a.placePin("Gate", [2, 0, -1]);
      await a.placePin("Mill", [6, 0, -1]);
      await flush();
      const [gate = "", mill = ""] = a.ctx.tourDocument
        .entries()
        .map((e) => e.object.id);
      a.pick.fn = () => gate;
      a.setup.selectInView(null);
      a.setup.tickGestures(0.01);
      await flush();
      return { a, gate, mill, calls, fingers: fingers! };
    }
    type Set = Awaited<ReturnType<typeof withFingers>>;
    const selection = ({ a }: Set) =>
      a.ctx.store.getState().creatorSelection.selected;
    const ringOn = ({ a }: Set, id: string) =>
      a.ctx.placedPreviews
        .get(id)
        ?.root.getObjectByName(SELECTION_MARK_NAME) !== undefined;

    // Why: the layer alone knows how high the item hung over the ground. A
    // picture put at the ring's height is half under the floor.
    it("moves the item to the ring at the height the layer says", async () => {
      const { a, gate } = await withFingers();
      a.setup.tickGestures(0.02);
      a.setReticle([4, 0.5, 2]);
      a.dom.objectList.listHandlers!.move(gate);
      await flush();
      const { placement } = a.setup.gestures.drawn(gate)!;
      const [north, up, east] = placement!.local.position;
      expect([north, east]).toEqual([4, 2]);
      expect(up).toBeCloseTo(2, 6);
    });

    it("hands it the item that is drawn, and takes its taps", async () => {
      const set = await withFingers();
      const { a, gate, mill, fingers, calls } = set;
      a.setup.tickGestures(0.02);
      expect(calls).toEqual(["frame 0.02"]);
      expect(fingers.rootOf(gate)).toBe(a.ctx.placedPreviews.get(gate)!.root);
      const taps: unknown[] = [];
      a.pick.fn = (targets, tap) => {
        taps.push(tap);
        return targets.has(mill) ? mill : null;
      };
      expect(fingers.pick({ x: 0.5, y: -0.25 })).toBe(mill);
      expect(taps).toEqual([{ ndc: { x: 0.5, y: -0.25 } }]);
      fingers.select(mill);
      expect(selection(set)).toBe(mill);
      fingers.select(null);
      expect(selection(set)).toBeNull();
    });

    // Why: two rings around one item, and a card over the place the item is
    // carried to.
    it("steps aside for it: no ring of its own, and the card fades", async () => {
      const set = await withFingers();
      const { a, gate } = set;
      expect(ringOn(set, gate)).toBe(true);
      const { fingersReady, itemHeld } = creatorSelectionActions;
      a.ctx.store.dispatch(fingersReady({ ready: true }));
      expect(ringOn(set, gate)).toBe(false);
      a.ctx.store.dispatch(itemHeld({ held: true }));
      expect(a.dom.panel.dataset["held"]).toBe("true");
      a.ctx.store.dispatch(itemHeld({ held: false }));
      expect(a.dom.panel.dataset["held"]).toBe("false");
      a.ctx.store.dispatch(fingersReady({ ready: false }));
      expect(ringOn(set, gate)).toBe(true);
    });

    it("lets go before the visit settles", async () => {
      const { a, calls } = await withFingers();
      a.endVisit();
      expect(calls).toEqual(["end, placed here: true"]);
    });
  },
);
