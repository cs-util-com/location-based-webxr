// The stage of the theater-rig prototypes: one three.js scene that plays a
// head motion into one or more rigs at the same time and shows each from the
// same viewpoint. README.md has the rig contract and how a page mounts one.
import * as THREE from "three";

import { paintKingSheet } from "./king-sheet.js";
import { DEFAULT_PARAMS, deadZoneInEffect } from "./pose-mapper.js";
import { stagePoseAt, startTilt } from "./tracks.js";

const TRACKS = [
  ["walk", "Walk"],
  ["look", "Look around"],
  ["nods", "Fast nods"],
  ["lean", "Lean"],
  ["hop", "Squirrel hop"],
  ["tilt", "Live: tilt the phone"],
];
const SIZES = [["person", "Person"], ["squirrel", "Squirrel"]];
const SIZE_M = { person: 1.7, squirrel: 0.3 };
const VIEWS = [["front", "Front"], ["side", "Side"], ["behind", "Behind"]];
// The camera's way round from the front, towards the figure's right hand.
const VIEW_DEG = { front: 0, side: 90, behind: 180 };
// A person is seen level, a squirrel on a fountain's rim from above. `middle`
// and `half` frame it, in parts of its height: a hop takes a squirrel a third
// of its height up.
const SHOT = {
  person: { eyeDeg: 6, middle: 0.49, half: 0.68 },
  squirrel: { eyeDeg: 22, middle: 0.6, half: 0.92 },
};
/** The zone in effect first: a small figure's is smaller than the one set. */
function zoneLabel(set, size) {
  const real = Math.round(deadZoneInEffect(set, size));
  return real === set ? `${set}°` : `${real}° (person: ${set}°)`;
}
const SLIDERS = [
  ["deadZoneDeg", "Head turns alone up to", 0, 90, 1, zoneLabel],
  ["followRate", "Body turns at most", 0.5, 12, 0.1, (v) => `${v.toFixed(1)} rad/s`],
  ["bodyShare", "Body's part of nod and lean", 0, 1, 0.01, (v) => `${Math.round(v * 100)} %`],
  ["bobHalfLife", "Head lags the step by", 0, 0.4, 0.01, (v) => `${v.toFixed(2)} s`],
];
const FOV = 32;
const TILE_M = 0.5;
const RAD = Math.PI / 180;

const radios = (name, entries, chosen) =>
  entries
    .map(
      ([value, label]) =>
        `<label><input type="radio" name="${name}" value="${value}"${value === chosen ? " checked" : ""}><span>${label}</span></label>`,
    )
    .join("");

function markup({ title, back, rigs, note }, state) {
  return `
    <header><h1>${title}</h1>${note ? `<p class="note">${note}</p>` : ""}${back ? `<a href="${back.href}">${back.label}</a>` : ""}</header>
    <main>
      <canvas aria-label="The figure. Drag to walk around it."></canvas>
      <div class="captions">${rigs.map(() => "<p></p>").join("")}</div>
      <p class="status" role="status"></p>
    </main>
    <section class="drawer" id="drawer" aria-label="Adjust" hidden>
    ${SLIDERS.map(([key, label, min, max, step]) => `<label>${label}<output></output><input type="range" name="${key}" min="${min}" max="${max}" step="${step}"></label>`).join("")}
    <label class="check"><input type="checkbox" name="arrow"> Show on the ground where the head looks</label>
    <button type="button" class="reset">Starting values</button>
    </section>
    <footer>
      ${rigs.length > 1 ? `<fieldset class="seg which"><legend>Variant</legend>${radios("rig", rigs.map((r, i) => [String(i), r.short ?? r.label]), String(state.rig))}</fieldset>` : ""}
      <div class="play">
        <button type="button" class="toggle"></button>
        <select aria-label="Head motion">${TRACKS.map(([v, l]) => `<option value="${v}"${v === state.track ? " selected" : ""}>${l}</option>`).join("")}</select>
        <button type="button" class="adjust" aria-expanded="false" aria-controls="drawer">Adjust</button>
      </div>
      <fieldset class="seg"><legend>Seen from</legend>${radios("view", VIEWS, state.view)}</fieldset>
      <fieldset class="seg"><legend>Size</legend>${radios("size", SIZES, state.size)}</fieldset>
    </footer>`;
}

function paintedTexture(paint) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  paint(c.getContext("2d"));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Ground, light, contact shadow and the arrow, all for a figure 1 m high;
 *  only the ground's tiles keep their real size. */
function buildScene() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#dfe7e6");
  scene.add(new THREE.HemisphereLight("#ffffff", "#b9ab94", 2.2));
  const sun = new THREE.DirectionalLight("#fff3dc", 1.6);
  sun.position.set(-2, 4, -3);
  scene.add(sun);
  const props = new THREE.Group();
  scene.add(props);
  const flat = (geometry, material, y) => {
    const mesh = new THREE.Mesh(geometry.rotateX(-Math.PI / 2), material);
    mesh.position.y = y;
    props.add(mesh);
    return mesh;
  };
  const tiles = paintedTexture((x) => {
    x.fillStyle = "#d9d2c3";
    x.fillRect(0, 0, 128, 128);
    x.fillStyle = "#cbc3b2";
    x.fillRect(0, 0, 64, 64);
    x.fillRect(64, 64, 64, 64);
  });
  tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
  flat(new THREE.CircleGeometry(0.85, 64), new THREE.MeshLambertMaterial({ map: tiles }), 0);
  const blob = paintedTexture((x) => {
    const g = x.createRadialGradient(64, 64, 4, 64, 64, 64);
    g.addColorStop(0, "rgba(30,24,20,0.5)");
    g.addColorStop(1, "rgba(30,24,20,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 128, 128);
  });
  const shadow = flat(
    new THREE.PlaneGeometry(0.62, 0.4),
    new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false }),
    0.002,
  );
  const shape = new THREE.Shape();
  shape.moveTo(-0.07, 0.42);
  shape.lineTo(0, 0.6);
  shape.lineTo(0.07, 0.42);
  const arrow = flat(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({ color: "#c8374a" }),
    0.004,
  );
  return { scene, props, tiles, shadow, arrow };
}

/**
 * Builds the page's stage and starts it.
 * @param {{ title: string, back?: { href: string, label: string },
 *   note?: string, a line beside the title,
 *   rigs: { label: string, short?: string,
 *     load: () => Promise<{ createRig: Function }> }[] }} options
 * The address may set the start: `?track=nods&view=side&size=squirrel&rig=1`.
 * `window.__theaterRig` drives the page in checks: `seek(seconds)` plays the
 * track from its start and stops there.
 */
export async function mountStage(options) {
  const { rigs } = options;
  const query = new URLSearchParams(location.search);
  const pick = (name, entries, fallback) =>
    entries.some(([v]) => v === query.get(name)) ? query.get(name) : fallback;
  const state = {
    // Live tilt can fail and then needs a motion to go back to, so an
    // address cannot start it.
    track: pick("track", TRACKS.slice(0, -1), "walk"),
    view: pick("view", VIEWS, "front"),
    size: pick("size", SIZES, "person"),
    rig: Math.min(rigs.length - 1, Math.max(0, Number.parseInt(query.get("rig"), 10) || 0)),
    playing: true,
    time: 0,
    azimuth: 0,
    elevation: 0,
  };
  const params = { ...DEFAULT_PARAMS, viewer: new THREE.Vector3() };

  document.body.innerHTML = markup(options, state);
  const $ = (s) => document.querySelector(s);
  const main = $("main");
  const canvas = $("canvas");
  const status = $(".status");
  const toggle = $(".toggle");
  const select = $("select");
  const captions = [...document.querySelectorAll(".captions p")];

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setScissorTest(true);
  const camera = new THREE.PerspectiveCamera(FOV);
  const { scene, props, tiles, shadow, arrow } = buildScene();
  const sheet = paintKingSheet();
  const modules = await Promise.all(
    rigs.map((r) =>
      r.load().catch((error) => {
        console.error(`${r.label}: rig not loaded`, error);
        return null;
      }),
    ),
  );
  let live = [];
  let tilt = null;

  /** Fresh rigs for the current size and track, so no spring carries over. */
  function rebuild() {
    for (const r of live) {
      if (!r) continue;
      scene.remove(r.object3d);
      r.dispose?.();
    }
    const size = SIZE_M[state.size];
    live = modules.map((m) => m?.createRig({ sheet, size }) ?? null);
    for (const r of live) if (r) scene.add(r.object3d);
    captions.forEach((c, i) => {
      // A page with one figure has its name in the title already.
      const name = rigs.length > 1 ? `${rigs[i].label} ` : "";
      c.textContent = name + (live[i] ? "" : "(the figure could not be loaded)");
    });
    props.scale.setScalar(size);
    tiles.repeat.setScalar((1.7 * size) / TILE_M);
    state.time = 0;
  }

  function headPose() {
    const size = SIZE_M[state.size];
    const headY = size * (1 - sheet.layout.headCentre);
    if (tilt) {
      return { position: new THREE.Vector3(0, headY, 0), quaternion: tilt.quaternion(), travel: 0 };
    }
    return stagePoseAt(state.track, state.time, { size, headY });
  }

  function placeCamera(aspect) {
    const size = SIZE_M[state.size];
    const shot = SHOT[state.size];
    const half = Math.tan((FOV / 2) * RAD);
    const distance = Math.max((shot.half * size) / half, (0.45 * size) / (half * aspect));
    const middle = shot.middle * size;
    camera.position.set(
      Math.sin(state.azimuth) * Math.cos(state.elevation) * distance,
      middle + Math.sin(state.elevation) * distance,
      -Math.cos(state.azimuth) * Math.cos(state.elevation) * distance,
    );
    camera.lookAt(0, middle, 0);
    camera.aspect = aspect;
    camera.near = distance / 50;
    camera.far = distance * 5;
    camera.updateProjectionMatrix();
    params.viewer.copy(camera.position);
  }

  function step(dt) {
    state.time += dt;
    const pose = headPose();
    for (const r of live) r?.update(pose, dt, params);
    const rise = pose.position.y / SIZE_M[state.size] - (1 - sheet.layout.headCentre);
    shadow.material.opacity = 1 - 0.6 * Math.min(1, Math.max(0, rise / 0.3));
    arrow.rotation.y = new THREE.Euler().setFromQuaternion(pose.quaternion, "YXZ").y;
    tiles.offset.y = (pose.travel / TILE_M) % 1;
  }

  /** Which rigs are on screen, and the size of each one's part of it. Whether
   *  they stand side by side hangs on the window, not on the stage's height:
   *  the choice hides a row of buttons and so changes that height. */
  function layout() {
    const w = main.clientWidth;
    const h = main.clientHeight;
    const aside = rigs.length > 1 && w >= 360 && innerWidth > innerHeight;
    const shown = aside ? live.map((_, i) => i) : [state.rig];
    return { w, h, aside, shown, each: w / shown.length };
  }

  const drawn = { w: 0, h: 0 };
  function render() {
    const { w, h, aside, shown, each } = layout();
    document.body.classList.toggle("aside", aside);
    if (w !== drawn.w || h !== drawn.h) {
      renderer.setSize(w, h, false);
      Object.assign(drawn, { w, h });
    }
    captions.forEach((c, i) => (c.hidden = !shown.includes(i)));
    shown.forEach((index, column) => {
      live.forEach((r, i) => r && (r.object3d.visible = i === index));
      renderer.setViewport(column * each, 0, each, h);
      renderer.setScissor(column * each, 0, each, h);
      renderer.render(scene, camera);
    });
  }

  /** One frame: the camera first, since a rig reads where the viewer is. */
  function frame(dt) {
    const { h, each } = layout();
    placeCamera(each / Math.max(1, h));
    step(dt);
    render();
  }

  function lookFrom(view) {
    state.view = view;
    state.azimuth = VIEW_DEG[view] * RAD;
    state.elevation = SHOT[state.size].eyeDeg * RAD;
  }

  function setPlaying(playing) {
    state.playing = playing;
    toggle.textContent = tilt ? "Rest here" : playing ? "Pause" : "Play";
  }

  async function chooseTrack(track) {
    status.textContent = "";
    if (track === "tilt") {
      select.disabled = true;
      status.textContent = "Waiting for the phone's tilt...";
      try {
        tilt = await startTilt();
        status.textContent = "Tilt and turn the phone. The way you hold it now is rest.";
      } catch (error) {
        status.textContent = error.message;
        select.value = state.track;
        return;
      } finally {
        select.disabled = false;
      }
    } else {
      tilt?.stop();
      tilt = null;
    }
    state.track = track;
    rebuild();
    setPlaying(true);
  }

  // ---- controls ----
  toggle.addEventListener("click", () => {
    if (tilt) tilt.recentre();
    else setPlaying(!state.playing);
  });
  select.addEventListener("change", () => void chooseTrack(select.value));
  document.body.addEventListener("change", ({ target }) => {
    if (target.name === "rig") state.rig = Number(target.value);
    if (target.name === "view") lookFrom(target.value);
    if (target.name === "arrow") arrow.visible = target.checked;
    if (target.name === "size") {
      state.size = target.value;
      const time = state.time;
      rebuild();
      state.time = time;
      state.elevation = SHOT[state.size].eyeDeg * RAD;
      setParams({});
    }
  });
  const sliders = [...document.querySelectorAll("input[type=range]")];
  const setParams = (values) => {
    Object.assign(params, values);
    for (const input of sliders) {
      const format = SLIDERS.find(([key]) => key === input.name)[5];
      input.value = params[input.name];
      input.parentElement.querySelector("output").textContent = format(params[input.name], SIZE_M[state.size]);
    }
  };
  for (const input of sliders) {
    input.addEventListener("input", () => setParams({ [input.name]: input.valueAsNumber }));
  }
  const adjust = $(".adjust");
  adjust.addEventListener("click", () => {
    const drawer = $(".drawer");
    drawer.hidden = !drawer.hidden;
    adjust.setAttribute("aria-expanded", String(!drawer.hidden));
  });
  $(".reset").addEventListener("click", () => setParams(DEFAULT_PARAMS));

  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    if (drag) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerId !== drag?.id) return;
    state.azimuth += (e.clientX - drag.x) * -0.01;
    state.elevation = Math.min(80 * RAD, Math.max(0, state.elevation + (e.clientY - drag.y) * 0.006));
    drag.x = e.clientX;
    drag.y = e.clientY;
    // Between the presets none of them is true any more.
    for (const r of document.querySelectorAll("input[name=view]")) r.checked = false;
  });
  const endDrag = (e) => {
    if (e.pointerId === drag?.id) drag = null;
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  // ---- start ----
  arrow.visible = false;
  setParams(DEFAULT_PARAMS);
  lookFrom(state.view);
  rebuild();
  setPlaying(true);
  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    // A tab that slept comes back without a jump.
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    frame(state.playing ? dt : 0);
  });
  window.__theaterRig = {
    state,
    params,
    setParams,
    rigs: () => live,
    seek(seconds) {
      setPlaying(false);
      rebuild();
      step(0);
      for (let i = 0; i < Math.round(seconds * 60); i++) step(1 / 60);
      frame(0);
    },
  };
}
