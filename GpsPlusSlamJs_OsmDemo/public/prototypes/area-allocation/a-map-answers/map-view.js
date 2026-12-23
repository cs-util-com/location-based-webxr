/**
 * The map on the screen: camera, touch and mouse, the town as cached pictures,
 * and everything that is drawn on top of it. It knows no rules: the page hands
 * it a scene (a plain list of what to draw) and hears about taps.
 * One global, `AreaView`.
 */
globalThis.AreaView = (function () {
  const map = globalThis.AreaMap;
  const { LOOKS } = globalThis.AreaKinds;

  const TOWN = {
    beyond: "#dcd9d1",
    land: "#efece4",
    ground: {
      town: "#e9e5dc",
      forest: "#a9cb9b",
      scrub: "#c3d8a6",
      park: "#bcdca6",
      garden: "#cfe2ba",
      grass: "#cbe2b0",
      farmland: "#ebe5c2",
      cemetery: "#b9d2ab",
      sport: "#aedabd",
      parking: "#dfdcd6",
      square: "#f3e3cc",
      railway: "#d8d4ce",
    },
    water: "#9ac8e4",
    building: "#d3cabd",
    buildingEdge: "#b5aa9b",
    casing: "#cfc8bc",
    street: "#ffffff",
    path: "#b9a68c",
    rail: "#8f8b88",
  };
  const INK = "#1c2130";
  const ACCENT = "#f2971f";
  const DANGER = "#d92f2f";

  // ------------------------------------------------------- the town picture

  function boxOf(points) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of points) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    return [x0, y0, x1, y1];
  }

  const shaped = (list) =>
    list.map((one) => ({ ...one, box: boxOf(one.rings.flat()) }));
  const lined = (list) =>
    list.map((one) => ({ ...one, box: boxOf(one.points) }));

  const town = {
    ground: shaped(map.layers.ground),
    water: shaped(map.layers.water),
    buildings: shaped(map.layers.buildings),
    streams: lined(map.layers.streams),
    streets: lined(map.layers.streets),
    rails: lined(map.layers.rails),
  };

  /** A soft shade where the ground climbs, so that hills look like hills. */
  const relief = (() => {
    const size = 100;
    const picture = document.createElement("canvas");
    picture.width = size;
    picture.height = size;
    const ctx = picture.getContext("2d");
    const pixels = ctx.createImageData(size, size);
    for (let i = 0; i < size * size; i++) {
      const x = (((i % size) + 0.5) / size) * 2400 - 1200;
      const y = 1200 - ((Math.floor(i / size) + 0.5) / size) * 2400;
      const steep = Math.min(1, Math.max(0, (map.slopeAt(x, y) - 6) / 50));
      pixels.data.set([52, 78, 66, Math.round(72 * steep)], i * 4);
    }
    ctx.putImageData(pixels, 0, 0);
    return picture;
  })();

  function trace(ctx, points) {
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i][0], points[i][1]);
    }
  }

  const touches = (box, view) =>
    box[2] > view[0] &&
    box[0] < view[2] &&
    box[3] > view[1] &&
    box[1] < view[3];

  function* fillShapes(ctx, list, view, colorOf) {
    let count = 0;
    for (const one of list) {
      if (!touches(one.box, view)) {
        continue;
      }
      ctx.beginPath();
      for (const ring of one.rings) {
        trace(ctx, ring);
        ctx.closePath();
      }
      ctx.fillStyle = colorOf(one);
      ctx.fill("evenodd");
      if (++count % 60 === 0) {
        yield;
      }
    }
  }

  function strokeLines(ctx, list, view, { color, widthOf, dash = [] }) {
    const byWidth = new Map();
    for (const one of list) {
      if (touches(one.box, view)) {
        const width = widthOf(one);
        byWidth.set(width, [...(byWidth.get(width) ?? []), one]);
      }
    }
    ctx.strokeStyle = color;
    ctx.setLineDash(dash);
    for (const [width, lines] of byWidth) {
      ctx.lineWidth = width;
      ctx.beginPath();
      lines.forEach((one) => trace(ctx, one.points));
      ctx.stroke();
    }
    ctx.setLineDash([]);
  }

  const isWay = (one) => one.kind === "path" || one.kind === "steps";
  const roads = town.streets.filter((one) => !isWay(one));
  const ways = town.streets.filter(isWay);
  const WIDTH = { main: 10, street: 7.5, pedestrian: 6, service: 4 };

  /** Ground and water: what lies under the shaded ground of a place. */
  function* drawGround(ctx, view, pxPerMetre) {
    ctx.fillStyle = TOWN.land;
    ctx.fillRect(view[0], view[1], view[2] - view[0], view[3] - view[1]);
    yield* fillShapes(
      ctx,
      town.ground,
      view,
      (one) => TOWN.ground[one.kind] ?? TOWN.land,
    );
    ctx.save();
    ctx.scale(1, -1);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(relief, -1200, -1200, 2400, 2400);
    ctx.restore();
    yield* fillShapes(ctx, town.water, view, () => TOWN.water);
    strokeLines(ctx, town.streams, view, {
      color: TOWN.water,
      widthOf: (one) => Math.max(one.width || 2, 1.2 / pxPerMetre),
    });
  }

  /** Streets, rails and buildings: they stay on top of the shaded ground. */
  function* drawBuilt(ctx, view, pxPerMetre) {
    const px = 1 / pxPerMetre;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    strokeLines(ctx, ways, view, {
      color: TOWN.path,
      widthOf: () => Math.max(0.9 * px, 1.1),
      dash: [4, 3.2],
    });
    yield;
    const widthOf = (one) => Math.max(WIDTH[one.kind] ?? 5, 1.6 * px);
    strokeLines(ctx, roads, view, {
      color: TOWN.casing,
      widthOf: (one) => widthOf(one) + 1.6 * px,
    });
    yield;
    strokeLines(ctx, roads, view, { color: TOWN.street, widthOf });
    yield;
    strokeLines(ctx, town.rails, view, {
      color: TOWN.rail,
      widthOf: () => Math.max(1.2, 0.8 * px),
    });
    yield* fillShapes(ctx, town.buildings, view, () => TOWN.building);
    if (pxPerMetre > 1.6) {
      ctx.strokeStyle = TOWN.buildingEdge;
      ctx.lineWidth = px;
      ctx.beginPath();
      for (const one of town.buildings) {
        if (touches(one.box, view)) {
          one.rings.forEach((ring) => {
            trace(ctx, ring);
            ctx.closePath();
          });
        }
      }
      ctx.stroke();
    }
  }

  const twoPictures = () => [
    document.createElement("canvas"),
    document.createElement("canvas"),
  ];

  /** Two pictures of one part of town, painted a little at a time. */
  function* paintTown(view, pxPerMetre, pictures = twoPictures()) {
    for (const [i, draw] of [drawGround, drawBuilt].entries()) {
      const picture = pictures[i];
      picture.width = Math.ceil((view[2] - view[0]) * pxPerMetre);
      picture.height = Math.ceil((view[3] - view[1]) * pxPerMetre);
      const ctx = picture.getContext("2d");
      ctx.setTransform(
        pxPerMetre,
        0,
        0,
        -pxPerMetre,
        -view[0] * pxPerMetre,
        view[3] * pxPerMetre,
      );
      yield* draw(ctx, view, pxPerMetre);
    }
    return { view, pictures, pxPerMetre };
  }

  function runToEnd(work) {
    let step = work.next();
    while (!step.done) {
      step = work.next();
    }
    return step.value;
  }

  // ------------------------------------------------------------- the marks

  const paths = Object.fromEntries(
    Object.entries(LOOKS).map(([kind, look]) => [
      kind,
      {
        shape: new Path2D(look.shape),
        fill: look.fill ? new Path2D(look.fill) : null,
        line: look.line ? new Path2D(look.line) : null,
      },
    ]),
  );
  const marks = new Map();

  /** One symbol as a small picture; `ghost` is the hollow, dashed one. */
  function markFor(kind, half, ghost, ratio) {
    const key = `${kind}/${half}/${ghost}/${ratio}`;
    if (marks.has(key)) {
      return marks.get(key);
    }
    const scale = (half / 13) * ratio;
    const side = Math.ceil(half * 2.6 * ratio);
    const picture = document.createElement("canvas");
    picture.width = side;
    picture.height = side;
    const ctx = picture.getContext("2d");
    ctx.translate(side / 2, side / 2);
    ctx.scale(scale, scale);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    const { shape, fill, line } = paths[kind];
    if (ghost) {
      ctx.fillStyle = "rgb(255 255 255 / 62%)";
      ctx.fill(shape);
      ctx.strokeStyle = LOOKS[kind].color;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([4.2, 3.6]);
      ctx.stroke(shape);
    } else {
      ctx.shadowColor = "rgb(0 0 0 / 45%)";
      ctx.shadowBlur = 3 * ratio;
      ctx.shadowOffsetY = ratio;
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 4;
      ctx.stroke(shape);
      ctx.shadowColor = "transparent";
      ctx.fillStyle = LOOKS[kind].color;
      ctx.fill(shape);
      ctx.fillStyle = "#fff";
      ctx.lineWidth = 2;
      if (fill) {
        ctx.fill(fill);
      }
      if (line) {
        ctx.stroke(line);
      }
    }
    marks.set(key, picture);
    return picture;
  }

  // -------------------------------------------------------------- the view

  function create(canvas, { onTap, onStretch, onCamera, getSafe }) {
    const ctx = canvas.getContext("2d");
    const camera = { x: 60, y: -40, s: 0.5 };
    let [width, height, ratio] = [1, 1, 1];
    let scene = { places: [] };
    let whole = null;
    let sharp = null;
    let sharpWork = null;
    // The large pictures are used again and again: a phone gives back the
    // memory of dropped ones too late.
    let spare = twoPictures();
    let sharpTimer = 0;
    let hits = [];
    let pills = [];
    let stretch = null;
    let glide = null;

    const toScreen = (x, y) => [
      width / 2 + (x - camera.x) * camera.s,
      height / 2 - (y - camera.y) * camera.s,
    ];
    const toMap = (sx, sy) => [
      camera.x + (sx - width / 2) / camera.s,
      camera.y - (sy - height / 2) / camera.s,
    ];

    // ---------------------------------------------------------- the camera

    const LARGEST = 4;
    // Whether a hand has moved the map since somebody last asked.
    let isTouched = false;

    /** So small that the town still fills the part that is free. */
    function smallest() {
      const { left, top, right, bottom } = getSafe();
      return Math.max(0.25, (right - left) / 2400, (bottom - top) / 2400);
    }

    function clampCamera(one = camera) {
      one.s = Math.min(LARGEST, Math.max(smallest(), one.s));
      const safe = getSafe();
      // The map may be pushed past the edge of the screen by as much as the
      // card covers, so that no place is stuck under it.
      const left = -1200 + (width / 2 - safe.left) / one.s;
      const right = 1200 - (safe.right - width / 2) / one.s;
      const low = -1200 + (safe.bottom - height / 2) / one.s;
      const high = 1200 - (height / 2 - safe.top) / one.s;
      one.x = Math.min(right, Math.max(left, one.x));
      one.y = Math.min(high, Math.max(low, one.y));
      return one;
    }

    function moved() {
      clampCamera();
      sharpWork = null;
      clearTimeout(sharpTimer);
      sharpTimer = setTimeout(startSharp, 140);
      onCamera();
    }

    function glideTo(target) {
      const from = { ...camera };
      const to = clampCamera({ ...camera, ...target });
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const time = calm ? 1 : 320;
      const start = performance.now();
      glide = (now) => {
        const t = Math.min(1, Math.max(0, (now - start) / time));
        const k = 1 - (1 - t) ** 3;
        camera.s = from.s * (to.s / from.s) ** k;
        camera.x = from.x + (to.x - from.x) * k;
        camera.y = from.y + (to.y - from.y) * k;
        moved();
        if (t === 1) {
          glide = null;
        }
      };
      onCamera();
    }

    /** Brings spots out from under the card, with the smallest move. */
    function show(points, margin = 46) {
      const safe = getSafe();
      const room = [
        safe.right - safe.left - 2 * margin,
        safe.bottom - safe.top - 2 * margin,
      ];
      const [x0, y0, x1, y1] = boxOf(points);
      const s = Math.min(
        camera.s,
        room[0] / Math.max(1, x1 - x0),
        room[1] / Math.max(1, y1 - y0),
      );
      const offX = (safe.left + safe.right) / 2 - width / 2;
      const offY = (safe.top + safe.bottom) / 2 - height / 2;
      const push = (low, high, now, half) =>
        Math.min(low + half, Math.max(high - half, now));
      // The middle of the free part of the screen, in metres.
      const seenX = push(x0, x1, camera.x + offX / camera.s, room[0] / 2 / s);
      const seenY = push(y0, y1, camera.y - offY / camera.s, room[1] / 2 / s);
      const target = { s, x: seenX - offX / s, y: seenY + offY / s };
      const shift =
        Math.hypot(target.x - camera.x, target.y - camera.y) * camera.s;
      if (shift > 2 || s < camera.s) {
        glideTo(target);
      }
    }

    /** As much of the town as fits, with one spot surely in view. */
    function overview(spot = [0, 0]) {
      const safe = getSafe();
      // Above a card that floats the town must fill the screen, too.
      const edge = safe.isFloating ? 0 : safe.left;
      const fills = Math.max(smallest(), (width - edge) / 2400);
      const s = Math.min(camera.s, fills);
      const [w, h] = [safe.right - safe.left, safe.bottom - safe.top];
      const near = (at, room) => {
        const half = Math.max(0, room / 2 - 40) / s;
        return Math.min(at + half, Math.max(at - half, 0));
      };
      const x =
        near(spot[0], w) - ((safe.left + safe.right) / 2 - width / 2) / s;
      const filled = -1200 + (width / 2 - edge) / s;
      const seen = spot[0] + (width / 2 - safe.left - 40) / s;
      glideTo({
        s,
        x: Math.max(x, Math.min(filled, seen)),
        y: near(spot[1], h) + ((safe.top + safe.bottom) / 2 - height / 2) / s,
      });
      isTouched = false;
    }

    function resize() {
      const box = canvas.getBoundingClientRect();
      width = Math.max(1, box.width);
      height = Math.max(1, box.height);
      // More than two pixels per point costs time and shows no more.
      ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      sharp = null;
      spare = twoPictures();
      moved();
    }

    // ----------------------------------------------------- the sharp picture

    function startSharp() {
      const pxPerMetre = camera.s * ratio;
      const [x0, y1] = toMap(-width * 0.12, -height * 0.12);
      const [x1, y0] = toMap(width * 1.12, height * 1.12);
      const isDone =
        sharp &&
        Math.abs(sharp.pxPerMetre / pxPerMetre - 1) < 0.02 &&
        touchesAll(sharp.view, [...toMap(0, height), ...toMap(width, 0)]);
      if (isDone) {
        return;
      }
      sharpWork = paintTown(
        [
          Math.max(-1200, x0),
          Math.max(-1200, y0),
          Math.min(1200, x1),
          Math.min(1200, y1),
        ],
        pxPerMetre,
        spare,
      );
      onCamera();
    }

    const touchesAll = (outer, inner) =>
      outer[0] <= Math.max(-1200, inner[0]) &&
      outer[1] <= Math.max(-1200, inner[1]) &&
      outer[2] >= Math.min(1200, inner[2]) &&
      outer[3] >= Math.min(1200, inner[3]);

    /** A few milliseconds of painting per frame; true while there is more. */
    function paintSome() {
      if (!sharpWork || pointers.size > 0 || scene.isBusy) {
        return false;
      }
      const until = performance.now() + 7;
      while (performance.now() < until) {
        const step = sharpWork.next();
        if (step.done) {
          spare = sharp?.pictures ?? twoPictures();
          sharp = step.value;
          sharpWork = null;
          return false;
        }
      }
      return true;
    }

    function drawPicture(picture, index) {
      const { view, pictures } = picture;
      const [sx, sy] = toScreen(view[0], view[3]);
      ctx.drawImage(
        pictures[index],
        sx,
        sy,
        (view[2] - view[0]) * camera.s,
        (view[3] - view[1]) * camera.s,
      );
    }

    // ------------------------------------------------------------- drawing

    /** The town fades out where the data ends, instead of being cut off. */
    function drawRim() {
      const [left, top] = toScreen(-1200, 1200);
      const [right, bottom] = toScreen(1200, -1200);
      const soft = 44;
      const strips = [
        [left, 0, 1, 0],
        [right, 0, -1, 0],
        [0, top, 0, 1],
        [0, bottom, 0, -1],
      ];
      for (const [x, y, dx, dy] of strips) {
        const fade = ctx.createLinearGradient(
          x,
          y,
          x + dx * soft,
          y + dy * soft,
        );
        fade.addColorStop(0, TOWN.beyond);
        fade.addColorStop(1, `${TOWN.beyond}00`);
        ctx.fillStyle = fade;
        if (dx) {
          ctx.fillRect(dx > 0 ? x - 1 : x - soft, 0, soft + 1, height);
        } else {
          ctx.fillRect(0, dy > 0 ? y - 1 : y - soft, width, soft + 1);
        }
      }
    }

    const onMap = (draw) => {
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(camera.s, -camera.s);
      ctx.translate(-camera.x, -camera.y);
      draw();
      ctx.restore();
    };

    function pathOf(rings) {
      ctx.beginPath();
      for (const ring of rings) {
        trace(ctx, ring);
        ctx.closePath();
      }
    }

    const areaPaths = new WeakMap();

    /** The rim of a ground has many corners, so its path is kept. */
    function areaPath(rings) {
      if (!areaPaths.has(rings)) {
        const path = new Path2D();
        for (const ring of rings) {
          trace(path, ring);
          path.closePath();
        }
        areaPaths.set(rings, path);
      }
      return areaPaths.get(rings);
    }

    function drawAreas() {
      onMap(() => {
        for (const { rings, color, strong } of scene.areas ?? []) {
          const path = areaPath(rings);
          ctx.globalAlpha = strong ? 0.46 : 0.2;
          ctx.fillStyle = color;
          ctx.fill(path, "evenodd");
          ctx.globalAlpha = strong ? 0.95 : 0.5;
          ctx.strokeStyle = color;
          ctx.lineWidth = (strong ? 2.6 : 1.4) / camera.s;
          ctx.stroke(path);
        }
      });
      ctx.globalAlpha = 1;
    }

    function drawFields(now) {
      onMap(() => {
        ctx.lineJoin = "round";
        if (scene.grid) {
          pathOf(map.fields.map((field) => field.corners));
          ctx.strokeStyle = "rgb(28 33 48 / 20%)";
          ctx.lineWidth = 1 / camera.s;
          ctx.stroke();
        }
        for (const { rings, color, dash } of scene.outlines ?? []) {
          pathOf(rings);
          ctx.strokeStyle = "rgb(255 255 255 / 75%)";
          ctx.lineWidth = 5 / camera.s;
          ctx.stroke();
          ctx.setLineDash(dash ? [8 / camera.s, 5 / camera.s] : []);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.2 / camera.s;
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (scene.waiting?.length) {
          drawWaiting(now);
        }
        if (scene.field) {
          pathOf([scene.field.corners]);
          ctx.fillStyle = "rgb(255 255 255 / 35%)";
          ctx.fill();
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 6 / camera.s;
          ctx.stroke();
          ctx.strokeStyle = INK;
          ctx.lineWidth = 2.6 / camera.s;
          ctx.stroke();
        }
      });
    }

    /** Fields still to come: a light mist with three dots that breathe. */
    function drawWaiting(now) {
      pathOf(scene.waiting.map((field) => field.corners));
      ctx.fillStyle = "rgb(240 243 250 / 74%)";
      ctx.fill();
      ctx.strokeStyle = "rgb(110 122 150 / 35%)";
      ctx.lineWidth = 1 / camera.s;
      ctx.stroke();
      const size = Math.min(7, 2.6 / camera.s);
      ctx.fillStyle = "#59658a";
      for (const field of scene.waiting) {
        for (let i = -1; i <= 1; i++) {
          const wave = Math.sin(now / 420 - i * 0.9 - field.x / 260);
          ctx.globalAlpha = scene.calm ? 0.6 : 0.42 + 0.36 * wave;
          ctx.beginPath();
          ctx.arc(field.x + i * size * 3.4, field.y, size, 0, 7);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    /** Circles that may touch but not overlap: a distance one can see. */
    function drawReach() {
      onMap(() => {
        for (const { x, y, r, color } of scene.reach ?? []) {
          ctx.beginPath();
          ctx.arc(x, y, r, 0, 7);
          ctx.globalAlpha = 0.12;
          ctx.fillStyle = color;
          ctx.fill();
          ctx.globalAlpha = 0.7;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.4 / camera.s;
          ctx.stroke();
        }
      });
      ctx.globalAlpha = 1;
    }

    const halfOf = (kind) =>
      Math.round(
        Math.min(17, Math.max(8.5, 10.5 * Math.sqrt(camera.s / 0.5))) *
          LOOKS[kind].size *
          2,
      ) / 2;

    function drawGroundSize(place, alpha) {
      const r = place.radius * camera.s;
      if (r < 4) {
        return;
      }
      const [sx, sy] = toScreen(place.x, place.y);
      ctx.globalAlpha = 0.3 * alpha;
      ctx.fillStyle = LOOKS[place.kind].color;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, 7);
      ctx.fill();
      ctx.globalAlpha = 0.9 * alpha;
      ctx.strokeStyle = LOOKS[place.kind].color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    /** A guest next to its host is moved aside until both can be seen. */
    function spotOf(place, byId) {
      const [sx, sy] = toScreen(place.x, place.y);
      const host = place.guestOf && byId.get(place.guestOf);
      if (!host) {
        return [sx, sy];
      }
      const [hx, hy] = toScreen(host.x, host.y);
      const apart = Math.hypot(sx - hx, sy - hy);
      const wanted = (halfOf(place.kind) + halfOf(host.kind)) * 0.86;
      if (apart >= wanted) {
        return [sx, sy];
      }
      const [ux, uy] =
        apart > 1 ? [(sx - hx) / apart, (sy - hy) / apart] : [0.7, -0.7];
      return [hx + ux * wanted, hy + uy * wanted];
    }

    function drawOneMark(item, sx, sy, now) {
      const { place, look, alpha = 1 } = item;
      const half = halfOf(place.kind);
      if (look === "dot") {
        ctx.beginPath();
        ctx.arc(sx, sy, 3.2, 0, 7);
        ctx.fillStyle = LOOKS[place.kind].color;
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.6;
        ctx.globalAlpha = 0.6;
        ctx.stroke();
        ctx.fill();
        ctx.globalAlpha = 1;
        return;
      }
      const grown = item.since
        ? Math.min(1, Math.max(0, (now - item.since) / 260))
        : 1;
      if (grown === 0) {
        return;
      }
      const pop = 0.35 + 0.65 * (1 - (1 - grown) ** 3);
      ctx.globalAlpha = alpha;
      if (look === "fresh") {
        ctx.beginPath();
        ctx.arc(sx, sy, (half + 5.5) * pop, 0, 7);
        ctx.fillStyle = "rgb(255 255 255 / 80%)";
        ctx.fill();
        ctx.strokeStyle = ACCENT;
        ctx.lineWidth = 3.2;
        ctx.stroke();
      }
      const picture = markFor(place.kind, half, look === "ghost", ratio);
      const side = (picture.width / ratio) * pop;
      ctx.drawImage(picture, sx - side / 2, sy - side / 2, side, side);
      ctx.globalAlpha = 1;
      if (item.selected) {
        ctx.beginPath();
        ctx.arc(sx, sy, half + 7, 0, 7);
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.strokeStyle = INK;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }

    const RANK = { dot: 0, ghost: 1, plain: 2, fresh: 3 };

    function drawMarks(now) {
      hits = [];
      const byId = new Map(scene.places.map(({ place }) => [place.id, place]));
      const inOrder = [...scene.places].sort(
        (a, b) =>
          Number(a.selected ?? 0) - Number(b.selected ?? 0) ||
          RANK[a.look] - RANK[b.look] ||
          b.place.y - a.place.y,
      );
      for (const item of inOrder) {
        if (item.look !== "dot") {
          drawGroundSize(item.place, item.look === "ghost" ? 0.4 : 1);
        }
      }
      for (const { from, to } of scene.shifts ?? []) {
        drawLine(toScreen(from.x, from.y), toScreen(to.x, to.y), {
          color: ACCENT,
          dash: [2, 5],
        });
      }
      for (const item of inOrder) {
        const [sx, sy] = spotOf(item.place, byId);
        if (sx < -60 || sy < -60 || sx > width + 60 || sy > height + 60) {
          continue;
        }
        drawOneMark(item, sx, sy, now);
        hits.push({ item, sx, sy, half: halfOf(item.place.kind) });
      }
    }

    function drawLine(a, b, { color, dash = [], thick = 2.4 }) {
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(...a);
      ctx.lineTo(...b);
      ctx.strokeStyle = "rgb(255 255 255 / 85%)";
      ctx.lineWidth = thick + 3;
      ctx.stroke();
      ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = thick;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    function drawPill(text, sx, sy, { color, big = false }) {
      ctx.font = `600 ${big ? 15 : 13}px "Segoe UI", "Noto Sans", Roboto, system-ui, sans-serif`;
      const w = ctx.measureText(text).width + 18;
      const h = big ? 30 : 25;
      ctx.beginPath();
      ctx.roundRect(sx - w / 2, sy - h / 2, w, h, h / 2);
      ctx.fillStyle = color;
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, sx, sy + 0.5);
      return [w, h];
    }

    /** Where the label of a stretch goes, or null when there is no room. */
    function pillSpot(a, b, taken) {
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (long < 58) {
        return null;
      }
      const safe = getSafe();
      return (
        [0.5, 0.62, 0.38]
          .map((t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
          .find(
            ([x, y]) =>
              x > safe.left + 26 &&
              x < safe.right - 26 &&
              y > safe.top + 8 &&
              y < safe.bottom - 14 &&
              taken.every(
                ([tx, ty]) => Math.abs(tx - x) > 58 || Math.abs(ty - y) > 34,
              ),
          ) ?? null
      );
    }

    /** The line starts outside the ring around the touched place. */
    function outsideRing(place, other) {
      const a = toScreen(place.x, place.y);
      const b = toScreen(other.x, other.y);
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const cut = place.kind ? halfOf(place.kind) + 9 : 0;
      const k = Math.min(1, cut / Math.max(1, long));
      return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    }

    function drawLinks() {
      // A line under the finger stands alone.
      const list = (stretch ? [] : (scene.links ?? [])).map((link) => ({
        link,
        a: outsideRing(link.a, link.b),
        b: toScreen(link.b.x, link.b.y),
      }));
      for (const { link, a, b } of list) {
        drawLine(a, b, {
          color: link.warn ? DANGER : INK,
          dash: link.warn ? [7, 6] : [],
          thick: link.warn ? 2.6 : 1.8,
        });
      }
      return list;
    }

    function drawPills(list) {
      pills = [];
      const taken = [];
      for (const { link, a, b } of list) {
        const spot = link.label && pillSpot(a, b, taken);
        if (spot) {
          const [w, h] = drawPill(link.label, spot[0], spot[1], {
            color: link.warn ? DANGER : INK,
          });
          taken.push(spot);
          pills.push({ link, x: spot[0], y: spot[1], w, h });
        }
      }
    }

    function drawStretch() {
      if (!stretch) {
        return;
      }
      const a = toScreen(stretch.from.x, stretch.from.y);
      const b = stretch.to
        ? toScreen(stretch.to.x, stretch.to.y)
        : [stretch.sx, stretch.sy];
      drawLine(a, b, { color: ACCENT, thick: 4 });
      const end = stretch.to ?? {
        ...pointAt(stretch.sx, stretch.sy),
        radius: 0,
      };
      const metres = gap(stretch.from, end);
      drawPill(`${metres} m`, b[0], Math.max(30, b[1] - 52), {
        color: INK,
        big: true,
      });
    }

    const pointAt = (sx, sy) => {
      const [x, y] = toMap(sx, sy);
      return { x, y };
    };
    const gap = (a, b) =>
      Math.max(
        0,
        Math.round(Math.hypot(a.x - b.x, a.y - b.y) - a.radius - b.radius),
      );

    function drawYou() {
      const [sx, sy] = toScreen(0, 0);
      ctx.beginPath();
      ctx.arc(sx, sy, 8.5, 0, 7);
      ctx.fillStyle = "#fff";
      ctx.shadowColor = "rgb(0 0 0 / 50%)";
      ctx.shadowBlur = 5;
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.beginPath();
      ctx.arc(sx, sy, 5.5, 0, 7);
      ctx.fillStyle = "#2f6bff";
      ctx.fill();
    }

    /** Everything below the marks, in one go. */
    function paintGround() {
      ctx.fillStyle = TOWN.beyond;
      ctx.fillRect(0, 0, width, height);
      whole ??= runToEnd(paintTown([-1200, -1200, 1200, 1200], 1));
      const isCovered =
        sharp &&
        touchesAll(sharp.view, [...toMap(0, height), ...toMap(width, 0)]);
      for (const index of [0, 1]) {
        if (!isCovered) {
          drawPicture(whole, index);
        }
        if (sharp) {
          drawPicture(sharp, index);
        }
        if (index === 0) {
          drawAreas();
        }
      }
      drawRim();
      if (scene.quiet) {
        ctx.fillStyle = "rgb(236 236 234 / 34%)";
        ctx.fillRect(0, 0, width, height);
      }
    }

    const backdrop = document.createElement("canvas");
    let backdropOf = [];
    let lastGround = [];

    /**
     * The ground as one picture. While the map stands still and only the
     * places change, a frame costs one copy; a moving map is painted directly.
     */
    function drawGroundPicture() {
      const now = [camera.x, camera.y, camera.s, width, height, ratio, sharp];
      now.push(Boolean(scene.quiet));
      now.push(
        ...(scene.areas ?? []).flatMap((one) => [one.rings, one.strong]),
      );
      const isSame = (list) =>
        list.length === now.length && list.every((one, i) => one === now[i]);
      if (isSame(backdropOf)) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(backdrop, 0, 0);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
        return;
      }
      paintGround();
      if (isSame(lastGround)) {
        backdrop.width = canvas.width;
        backdrop.height = canvas.height;
        backdrop.getContext("2d").drawImage(canvas, 0, 0);
        backdropOf = now;
      }
      lastGround = now;
    }

    /** Draws one frame; true while something on it still moves. */
    function draw(now) {
      glide?.(now);
      const isPainting = paintSome();
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawGroundPicture();
      drawFields(now);
      drawReach();
      const links = drawLinks();
      drawYou();
      drawMarks(now);
      drawPills(links);
      drawStretch();
      const isMoving =
        Boolean(glide) ||
        (scene.waiting?.length > 0 && !scene.calm) ||
        scene.places.some((item) => item.since && now - item.since < 260);
      return isMoving || isPainting;
    }

    // ------------------------------------------------------ touch and mouse

    const pointers = new Map();
    let gesture = null;

    const local = (event) => {
      const box = canvas.getBoundingClientRect();
      return [event.clientX - box.left, event.clientY - box.top];
    };

    function nearestHit(sx, sy, reach) {
      let best = null;
      for (const hit of hits) {
        const isSmall = hit.item.look === "dot" || hit.item.look === "ghost";
        const away = Math.hypot(hit.sx - sx, hit.sy - sy) - hit.half;
        const limit = isSmall ? Math.min(reach, 5) : reach;
        const cost = away + (isSmall ? 8 : 0);
        if (away <= limit && (!best || cost < best.cost)) {
          best = { ...hit, cost };
        }
      }
      return best;
    }

    function startGesture(event) {
      const [sx, sy] = local(event);
      const held = hits.find((hit) => hit.item.selected);
      const reach = event.pointerType === "mouse" ? 4 : 12;
      const onHeld =
        held &&
        scene.canStretch &&
        Math.hypot(held.sx - sx, held.sy - sy) < held.half + reach;
      gesture = {
        startX: sx,
        startY: sy,
        moved: false,
        from: onHeld ? held.item.place : null,
        vx: 0,
        vy: 0,
        at: event.timeStamp,
      };
    }

    canvas.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, local(event));
      glide = null;
      if (pointers.size === 1) {
        startGesture(event);
      } else {
        stretch = null;
        gesture = { pinch: true, moved: true, vx: 0, vy: 0, at: 0 };
      }
    });

    function pan(event, sx, sy, px, py) {
      isTouched = true;
      const passed = Math.max(1, event.timeStamp - gesture.at);
      gesture.vx = 0.6 * gesture.vx + (0.4 * (sx - px)) / passed;
      gesture.vy = 0.6 * gesture.vy + (0.4 * (sy - py)) / passed;
      gesture.at = event.timeStamp;
      camera.x -= (sx - px) / camera.s;
      camera.y += (sy - py) / camera.s;
      moved();
    }

    function pull(sx, sy) {
      const near = nearestHit(sx, sy, 16)?.item.place;
      stretch = {
        from: gesture.from,
        to: near && near.id !== gesture.from.id ? near : null,
        sx,
        sy,
      };
      onCamera();
    }

    function pinch(event, sx, sy, px, py) {
      const other = [...pointers].find(([id]) => id !== event.pointerId)[1];
      const before = Math.hypot(px - other[0], py - other[1]);
      const after = Math.hypot(sx - other[0], sy - other[1]);
      camera.x -= (sx - px) / 2 / camera.s;
      camera.y += (sy - py) / 2 / camera.s;
      zoomAt((sx + other[0]) / 2, (sy + other[1]) / 2, after / before);
    }

    canvas.addEventListener("pointermove", (event) => {
      const last = pointers.get(event.pointerId);
      if (!last || !gesture) {
        return;
      }
      const [sx, sy] = local(event);
      if (pointers.size === 2) {
        pinch(event, sx, sy, ...last);
      } else if (!gesture.pinch) {
        const far = Math.hypot(sx - gesture.startX, sy - gesture.startY);
        if (!gesture.moved && far < (event.pointerType === "mouse" ? 4 : 9)) {
          return;
        }
        gesture.moved = true;
        if (gesture.from) {
          pull(sx, sy);
        } else {
          pan(event, sx, sy, ...last);
        }
      }
      pointers.set(event.pointerId, [sx, sy]);
    });

    function endGesture(event) {
      const [sx, sy] = local(event);
      if (!gesture.moved) {
        tap(sx, sy, event.pointerType === "mouse" ? 3 : 9);
      } else if (stretch) {
        const { from, to } = stretch;
        stretch = null;
        if (to) {
          onStretch(from, to);
        }
        onCamera();
      } else if (event.timeStamp - gesture.at < 60) {
        const speed = Math.hypot(gesture.vx, gesture.vy);
        if (speed > 0.25) {
          glideTo({
            x: camera.x - (gesture.vx * 190) / camera.s,
            y: camera.y + (gesture.vy * 190) / camera.s,
          });
        }
      }
    }

    function release(event) {
      if (!pointers.delete(event.pointerId) || pointers.size > 0) {
        return;
      }
      if (event.type === "pointerup" && gesture && !gesture.pinch) {
        endGesture(event);
      }
      stretch = null;
      gesture = null;
      onCamera();
    }
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    // Without this the browser sends a click after the tap, and that click
    // lands on the card that has just opened under the finger.
    canvas.addEventListener(
      "touchend",
      (event) => event.cancelable && event.preventDefault(),
      { passive: false },
    );

    function tap(sx, sy, reach) {
      const pill = pills.find(
        (one) =>
          Math.abs(one.x - sx) < Math.max(22, one.w / 2) &&
          Math.abs(one.y - sy) < Math.max(20, one.h / 2),
      );
      const hit = nearestHit(sx, sy, reach);
      // A mark right under the finger wins over the label beside it.
      if (pill?.link.tap && !(hit && hit.cost < -3)) {
        onTap({ link: pill.link });
        return;
      }
      const [x, y] = toMap(sx, sy);
      const item = hit?.item;
      onTap({
        place: item && item.look !== "ghost" ? item.place : null,
        field: item?.look === "ghost" ? item.place.field : fieldAt(x, y),
      });
    }

    const fieldAt = (x, y) => map.fieldAt(x, y)?.id ?? null;

    function zoomAt(sx, sy, factor) {
      isTouched = true;
      const [x, y] = toMap(sx, sy);
      camera.s = Math.min(LARGEST, Math.max(smallest(), camera.s * factor));
      camera.x = x - (sx - width / 2) / camera.s;
      camera.y = y + (sy - height / 2) / camera.s;
      moved();
    }

    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        glide = null;
        const step = event.deltaMode === 1 ? event.deltaY * 30 : event.deltaY;
        zoomAt(...local(event), Math.exp(-step / 520));
      },
      { passive: false },
    );

    canvas.addEventListener("keydown", (event) => {
      const step = 80 / camera.s;
      const move = {
        ArrowLeft: () => glideTo({ x: camera.x - step }),
        ArrowRight: () => glideTo({ x: camera.x + step }),
        ArrowUp: () => glideTo({ y: camera.y + step }),
        ArrowDown: () => glideTo({ y: camera.y - step }),
        "+": () => zoomAt(width / 2, height / 2, 1.25),
        "-": () => zoomAt(width / 2, height / 2, 0.8),
      }[event.key];
      if (move) {
        event.preventDefault();
        move();
      }
    });

    new ResizeObserver(resize).observe(canvas);
    resize();

    return {
      camera,
      draw,
      show,
      gap,
      toScreen,
      overview,
      glideTo,
      isTouched: () => isTouched,
      lookAt: (target) => {
        Object.assign(camera, target);
        moved();
      },
      setScene: (next) => {
        scene = next;
      },
    };
  }

  return { create };
})();
