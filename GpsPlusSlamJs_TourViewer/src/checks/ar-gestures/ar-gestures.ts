/**
 * The page: one button starts AR, three items stand on the floor, and fingers
 * move, turn, size and lift the one that was tapped.
 *
 * Sidecar: `ar-gestures.ts.md`.
 */
import * as THREE from "three";
import {
  createGestureItemsStore,
  type GestureItemId,
  type GestureItemsStore,
} from "./gesture-items";
import {
  createGestureStage,
  type GestureStage,
  type StageLabel,
} from "./gesture-stage";
import { parseVariant } from "./gesture-variant";

export const TEXT = {
  start: "Start AR",
  starting: "Starting AR…",
  floor: "Point the phone at the floor and move it slowly",
  noFloor:
    "No floor yet. Stand up, hold the phone at chest height and point it at the floor",
  tap: "Tap an item",
  noAr: "This device cannot show AR. Open this page in Chrome on an Android phone.",
  arFailed: "AR did not start. Press the button again.",
  deskFailed: "This browser cannot draw the 3D scene.",
} as const;

const ignoredText = (ignored: readonly string[]): string =>
  ignored.length === 0
    ? ""
    : `Not known, so left at the default: ${ignored.join(", ")}.`;

const NAMES: Readonly<Record<GestureItemId, string>> = {
  model: "Model",
  picture: "Picture",
  pin: "Pin",
};

/** A surface is the floor when it faces up and lies this far below the phone:
 *  no wall, and no table under a phone held at chest height. */
const FLOOR_NORMAL_MIN_Y = 0.85;
const FLOOR_BELOW_PHONE_M = 0.9;
/** Without a floor for so long, the person is told how to hold the phone. */
const NO_FLOOR_AFTER_MS = 5000;

const DESK_EYE_M = 1.6;
const DESK_PITCH_RAD = (20 * Math.PI) / 180;

const newRenderer = () =>
  new THREE.WebGLRenderer({ antialias: true, alpha: true });

/** The words over the scene: the hint or the item's name, and the value. */
function createOverlay(doc: Document, store: GestureItemsStore) {
  const byId = (id: string) => doc.getElementById(id)!;
  const hint = byId("hint");
  const bar = byId("selected");
  const label = byId("value");
  let words = "";
  const show = (): void => {
    const { selected } = store.getState();
    hint.textContent = selected === null ? words : "";
    bar.hidden = selected === null;
    if (selected !== null) byId("name").textContent = NAMES[selected];
  };
  store.subscribe(show);
  show();
  return {
    say: (text: string): void => {
      words = text;
      show();
    },
    showLabel: (value: StageLabel | null): void => {
      label.hidden = value === null;
      if (value === null) return;
      label.textContent = value.text;
      label.style.left = `${value.at.x}px`;
      label.style.top = `${value.at.y}px`;
    },
  };
}

/** The camera of an AR frame's view. */
function readXrCamera(camera: THREE.PerspectiveCamera, eye: XRView): void {
  camera.matrix.fromArray(eye.transform.matrix);
  camera.matrixWorld.copy(camera.matrix);
  camera.matrixWorldInverse.copy(camera.matrix).invert();
  camera.projectionMatrix.fromArray(eye.projectionMatrix);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

/** The height of the floor the phone points at, or null. */
export function floorIn(
  poses: readonly (XRPose | undefined)[],
  phoneY: number,
): number | null {
  for (const pose of poses) {
    if (!pose) continue;
    const { position, matrix } = pose.transform;
    // The second column is the surface's normal.
    const up = matrix[5]! >= FLOOR_NORMAL_MIN_Y;
    if (up && phoneY - position.y >= FLOOR_BELOW_PHONE_M) return position.y;
  }
  return null;
}

/**
 * The way the person looks, as a turn about the vertical (radians). A phone
 * pointed at the floor looks ahead with its top edge, so that edge counts the
 * more the further down the phone looks. Alone, the view would point backwards
 * past straight down.
 */
export function yawOf(phone: THREE.Matrix4): number {
  const ahead = new THREE.Vector3(0, 0, -1).transformDirection(phone);
  const top = new THREE.Vector3(0, 1, 0).transformDirection(phone);
  ahead.addScaledVector(top, Math.max(0, -ahead.y));
  return Math.atan2(-ahead.x, -ahead.z);
}

/** Shows the scene in `session` until the person leaves it. */
async function runAr(
  session: XRSession,
  renderer: THREE.WebGLRenderer,
  stage: GestureStage,
  say: (text: string) => void,
): Promise<void> {
  const ended = new Promise<void>((resolve) =>
    session.addEventListener("end", () => resolve()),
  );
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType("local");
  await renderer.xr.setSession(session);
  const space = renderer.xr.getReferenceSpace()!;
  const viewer = await session.requestReferenceSpace("viewer");
  let hits = (await session.requestHitTestSource?.({ space: viewer })) ?? null;
  const camera = new THREE.PerspectiveCamera();
  camera.matrixAutoUpdate = false;
  say(TEXT.floor);
  let hintAt: number | null = null;
  renderer.setAnimationLoop((now, frame?: XRFrame) => {
    hintAt ??= now + NO_FLOOR_AFTER_MS;
    if (hits !== null && now >= hintAt) {
      say(TEXT.noFloor);
      hintAt = Infinity;
    }
    const eye = frame?.getViewerPose(space)?.views[0];
    if (!frame || !eye) return;
    readXrCamera(camera, eye);
    if (hits !== null) {
      const { position } = eye.transform;
      const poses = frame
        .getHitTestResults(hits)
        .map((hit) => hit.getPose(space));
      const y = floorIn(poses, position.y);
      if (y !== null) {
        stage.place(
          new THREE.Vector3(position.x, y, position.z),
          yawOf(camera.matrixWorld),
        );
        // Placed once; from here on the search would only cost frames.
        hits.cancel();
        hits = null;
        say(TEXT.tap);
      }
    }
    stage.frame(camera);
    renderer.render(stage.scene, camera);
  });
  await ended;
}

/** The same scene without AR, seen by someone 1.6 m tall. */
function showDesk(
  root: HTMLElement,
  renderer: THREE.WebGLRenderer,
  stage: GestureStage,
): void {
  const page = root.ownerDocument.defaultView!;
  const { scene } = stage;
  scene.background = new THREE.Color(0xc9d6df);
  scene.fog = new THREE.Fog(0xc9d6df, 18, 60);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x9aa79f }),
  );
  floor.position.y = -0.01;
  const lines = new THREE.GridHelper(200, 200, 0x7d8b83, 0x8a978f);
  lines.position.y = -0.005;
  scene.add(floor, lines);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.05, 200);
  camera.position.y = DESK_EYE_M;
  camera.rotation.x = -DESK_PITCH_RAD;
  root.prepend(renderer.domElement);
  const fit = (): void => {
    renderer.setPixelRatio(page.devicePixelRatio);
    renderer.setSize(root.clientWidth, root.clientHeight);
    camera.aspect = root.clientWidth / Math.max(1, root.clientHeight);
    camera.updateProjectionMatrix();
  };
  fit();
  page.addEventListener("resize", fit);
  camera.updateMatrixWorld();
  stage.place(new THREE.Vector3(), 0);
  renderer.setAnimationLoop(() => {
    stage.frame(camera);
    renderer.render(scene, camera);
  });
}

export function startArGestures(doc: Document, search: string): void {
  const byId = (id: string) => doc.getElementById(id)!;
  const { params, desk, ignored } = parseVariant(search);
  const root = byId("ar-overlay");
  const start = byId("start") as HTMLButtonElement;
  const status = byId("status");
  const note = ignoredText(ignored);
  byId("ignored").textContent = note;

  const fail = (text: string): void => {
    status.textContent = text;
    status.dataset["state"] = text === "" ? "" : "error";
  };

  /** A scene with its items where they began. */
  function newStage() {
    const store = createGestureItemsStore();
    const { say, showLabel } = createOverlay(doc, store);
    const stage = createGestureStage({ store, params, root, showLabel });
    byId("done").onclick = () => stage.letGo();
    return { store, say, stage };
  }

  /** Resolves when AR is over, with what went wrong or "". */
  async function enterAr(): Promise<string> {
    const xr = (navigator as { xr?: XRSystem }).xr;
    const can = await xr?.isSessionSupported("immersive-ar").catch(() => false);
    if (!xr || !can) return TEXT.noAr;
    let session: XRSession | undefined;
    let renderer: THREE.WebGLRenderer | undefined;
    let stage: GestureStage | undefined;
    try {
      root.hidden = false;
      session = await xr.requestSession("immersive-ar", {
        requiredFeatures: ["hit-test", "dom-overlay"],
        domOverlay: { root },
      });
      renderer = newRenderer();
      const made = newStage();
      stage = made.stage;
      await runAr(session, renderer, stage, made.say);
      return "";
    } catch {
      await session?.end().catch(() => undefined);
      return TEXT.arFailed;
    } finally {
      renderer?.setAnimationLoop(null);
      stage?.dispose();
      renderer?.dispose();
      root.hidden = true;
    }
  }

  function enterDesk(): void {
    root.hidden = false;
    byId("intro").hidden = true;
    const renderer = newRenderer();
    const { store, say, stage } = newStage();
    showDesk(root, renderer, stage);
    say([note, TEXT.tap].filter(Boolean).join(" "));
    // For the browser test, which cannot see where the parts are drawn.
    Object.assign(doc.defaultView!, {
      __arGestures: {
        state: () => store.getState(),
        spots: () => stage.spots(),
      },
    });
  }

  if (desk) {
    try {
      enterDesk();
    } catch {
      root.hidden = true;
      byId("intro").hidden = false;
      start.hidden = true;
      fail(TEXT.deskFailed);
    }
    return;
  }

  // A tap on the overlay is a finger's, not an AR "select".
  root.addEventListener("beforexrselect", (e) => e.preventDefault());
  start.addEventListener("click", () => {
    start.disabled = true;
    start.textContent = TEXT.starting;
    fail("");
    void enterAr().then((problem) => {
      start.disabled = false;
      start.textContent = TEXT.start;
      fail(problem);
    });
  });
}
