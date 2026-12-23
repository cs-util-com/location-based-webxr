/**
 * The town on a canvas. The map itself is drawn once into a bitmap and again,
 * sharp, when a zoom has come to rest, so that a drag only has to lay pictures
 * and symbols on top of each other.
 *
 * The one idea of the picture: ground that counts stays in daylight, the rest
 * of the town goes to dusk. No colour ramp, the map stays a place.
 */
(() => {
  const { INK, looks } = globalThis.OneKind;
  const map = globalThis.AreaMap;
  const { half, layers, fields } = map;

  const GROUND = {
    town: "#e6e0d6",
    forest: "#a4c398",
    scrub: "#c3cfa4",
    park: "#b9d6a2",
    garden: "#c8dcb2",
    grass: "#cbdfb0",
    farmland: "#e8dfb6",
    cemetery: "#b7cdac",
    sport: "#a5d1bd",
    parking: "#dbd7d0",
    square: "#f1e8d8",
    railway: "#d5cfca",
  };
  const PLAIN = "#ece7de";
  const WATER = "#9ac4e0";
  const STREETS = {
    main: "#f6d79c",
    street: "#ffffff",
    service: "#fbf9f5",
    pedestrian: "#f8efe0",
    path: "#b99f80",
    steps: "#b99f80",
  };
  const DUSK = "rgb(27 32 49 / 70%)";
  const FONT = '600 12px Corbel, "Noto Sans", "Segoe UI", Roboto, sans-serif';

  // ------------------------------------------------------- the map picture

  function trace(path, points) {
    points.forEach(([x, y], i) =>
      i === 0 ? path.moveTo(x, y) : path.lineTo(x, y),
    );
  }

  function shapeOf(rings) {
    const path = new Path2D();
    for (const ring of rings) {
      trace(path, ring);
      path.closePath();
    }
    return path;
  }

  function boxOf(points) {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, y] of points) {
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], y);
    }
    return box;
  }

  const meets = (a, b) =>
    a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

  /** Everything to paint, bottom first, each with its box. */
  function prepareMap() {
    const list = [];
    const area = (feature, fill, line) =>
      list.push({
        fill,
        line,
        path: shapeOf(feature.rings),
        box: boxOf(feature.rings.flat()),
      });
    const way = (feature, color, width, dash = null) => {
      const path = new Path2D();
      trace(path, feature.points);
      const box = boxOf(feature.points);
      list.push({ color, width, dash, path, box });
    };
    layers.ground.forEach((g) => area(g, GROUND[g.kind] ?? PLAIN));
    layers.water.forEach((w) => area(w, WATER));
    layers.streams.forEach((s) => way(s, WATER, Math.max(2, s.width)));
    const isPath = (s) => s.kind === "path" || s.kind === "steps";
    layers.streets
      .filter(isPath)
      .forEach((s) => way(s, STREETS.path, 1.5, [5, 4]));
    const roads = layers.streets.filter((s) => !isPath(s));
    const sides = (list_) => {
      list_.forEach((s) =>
        way(s, "rgb(120 105 85 / 35%)", Math.max(4, s.width) + 2.5),
      );
      list_.forEach((s) => way(s, STREETS[s.kind], Math.max(4, s.width)));
    };
    sides(roads.filter((s) => !s.bridge));
    layers.rails.forEach((r) => way(r, "#8d8894", 2));
    layers.buildings.forEach((b) => area(b, "#cdc1b0", "#b5a793"));
    sides(roads.filter((s) => s.bridge));
    return list;
  }

  function paintMap(ctx, items, box) {
    ctx.fillStyle = PLAIN;
    ctx.fillRect(-half, -half, half * 2, half * 2);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const item of items) {
      if (!meets(item.box, box)) {
        continue;
      }
      if (item.fill) {
        ctx.fillStyle = item.fill;
        ctx.fill(item.path, "evenodd");
      }
      if (item.line) {
        ctx.strokeStyle = item.line;
        ctx.lineWidth = 0.8;
        ctx.stroke(item.path);
      }
      if (item.color) {
        ctx.strokeStyle = item.color;
        ctx.lineWidth = item.width;
        ctx.setLineDash(item.dash ?? []);
        ctx.stroke(item.path);
        ctx.setLineDash([]);
      }
    }
  }

  // --------------------------------------------- daylight on good ground

  const CELLS = 200;
  const CELL = (half * 2) / CELLS;
  const goodness = new Map();
  let slopes = null;

  /**
   * The rating of every square of 12 m. A square counts as open when any part
   * of it is, so that a single house does not punch a hole into good ground.
   */
  function ratingsOf(rating) {
    if (!goodness.has(rating)) {
      const values = new Float32Array(CELLS * CELLS);
      const tries = [
        [0, 0],
        [-4.5, -4.5],
        [4.5, 4.5],
        [-4.5, 4.5],
        [4.5, -4.5],
      ];
      for (let k = 0; k < values.length; k++) {
        const x = ((k % CELLS) + 0.5) * CELL - half;
        const y = (Math.floor(k / CELLS) + 0.5) * CELL - half;
        for (const [dx, dy] of tries) {
          values[k] = map.ratingAt(rating, x + dx, y + dy);
          if (values[k] > 0) {
            break;
          }
        }
      }
      goodness.set(rating, values);
    }
    return goodness.get(rating);
  }

  function slopeCells() {
    slopes ??= Uint8Array.from({ length: CELLS * CELLS }, (_, k) =>
      map.slopeAt(
        ((k % CELLS) + 0.5) * CELL - half,
        (Math.floor(k / CELLS) + 0.5) * CELL - half,
      ),
    );
    return slopes;
  }

  const newCanvas = (width, height) =>
    Object.assign(document.createElement("canvas"), { width, height });

  const AROUND = [
    [-1, 2],
    [1, 2],
    [-CELLS, 2],
    [CELLS, 2],
    [-CELLS - 1, 1],
    [-CELLS + 1, 1],
    [CELLS - 1, 1],
    [CELLS + 1, 1],
  ];

  /** A small picture that is dusk where the ground is not good enough. */
  function makeDusk() {
    const canvas = newCanvas(CELLS, CELLS);
    const ctx = canvas.getContext("2d");
    const image = ctx.createImageData(CELLS, CELLS);
    const isDim = new Uint8Array(CELLS * CELLS);
    let key = "";
    // A soft edge: each square is mixed with the ones around it.
    const softly = (k) => {
      let sum = isDim[k] * 4;
      let of = 4;
      for (const [step, weight] of AROUND) {
        const other = isDim[k + step];
        if (other !== undefined) {
          sum += other * weight;
          of += weight;
        }
      }
      return sum / of;
    };
    return ({ rating, minRating, maxSlope }) => {
      const wanted = `${rating}/${minRating}/${maxSlope}`;
      if (wanted === key) {
        return canvas;
      }
      key = wanted;
      const values = ratingsOf(rating);
      const steep = slopeCells();
      const allowed = maxSlope ?? Infinity;
      for (let k = 0; k < values.length; k++) {
        isDim[k] =
          values[k] >= minRating - 1e-6 && values[k] > 0 && steep[k] <= allowed
            ? 0
            : 1;
      }
      for (let k = 0; k < values.length; k++) {
        // North is up, so the last row of squares is the first of the picture.
        const at =
          ((CELLS - 1 - Math.floor(k / CELLS)) * CELLS + (k % CELLS)) * 4;
        image.data[at] = 27;
        image.data[at + 1] = 32;
        image.data[at + 2] = 49;
        image.data[at + 3] = softly(k) * 184;
      }
      ctx.putImageData(image, 0, 0);
      return canvas;
    };
  }

  // -------------------------------------------------------------- symbols

  const shapes = {};
  for (const [kind, look] of Object.entries(looks)) {
    shapes[kind] = {
      shape: new Path2D(look.shape),
      sign: new Path2D(look.sign),
    };
  }

  const PAINT_SYMBOL = {
    plain(ctx, kind) {
      ctx.lineWidth = 3;
      ctx.strokeStyle = INK;
      ctx.stroke(shapes[kind].shape);
      ctx.fillStyle = looks[kind].color;
      ctx.fill(shapes[kind].shape);
      ctx.fillStyle = INK;
      ctx.fill(shapes[kind].sign);
    },
    came(ctx, kind) {
      ctx.lineWidth = 9;
      ctx.strokeStyle = INK;
      ctx.stroke(shapes[kind].shape);
      ctx.lineWidth = 6.5;
      ctx.strokeStyle = "#fff";
      ctx.stroke(shapes[kind].shape);
      PAINT_SYMBOL.plain(ctx, kind);
    },
    went(ctx, kind) {
      ctx.fillStyle = "rgb(26 31 46 / 55%)";
      ctx.fill(shapes[kind].shape);
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = INK;
      ctx.stroke(shapes[kind].shape);
      ctx.lineWidth = 2.4;
      ctx.setLineDash([4.4, 2.6]);
      ctx.strokeStyle = looks[kind].color;
      ctx.stroke(shapes[kind].shape);
      ctx.setLineDash([]);
    },
    quiet(ctx, kind) {
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = INK;
      ctx.stroke(shapes[kind].shape);
      ctx.fillStyle = "#aab0c2";
      ctx.fill(shapes[kind].shape);
    },
  };

  /** Ready-made pictures of the symbols, one per kind, manner and size. */
  function makeStamps() {
    const stamps = new Map();
    return (kind, manner, pixels) => {
      const key = `${kind}/${manner}/${pixels}`;
      if (!stamps.has(key)) {
        if (stamps.size > 200) {
          stamps.clear();
        }
        const side = Math.ceil(pixels * 1.5);
        const canvas = newCanvas(side, side);
        const ctx = canvas.getContext("2d");
        ctx.setTransform(pixels / 24, 0, 0, pixels / 24, side / 2, side / 2);
        ctx.translate(-12, -12);
        ctx.lineJoin = "round";
        PAINT_SYMBOL[manner](ctx, kind);
        stamps.set(key, canvas);
      }
      return stamps.get(key);
    };
  }

  // ---------------------------------------------------- fingers and wheel

  /** Turns pointers into pan, zoom and tap. */
  function listen(canvas, hands) {
    const down = new Map();
    let start = null;
    let last = null;
    const middle = () => {
      const [a, b] = [...down.values()];
      return b
        ? {
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2,
            apart: Math.hypot(a.x - b.x, a.y - b.y),
          }
        : { x: a.x, y: a.y, apart: 0 };
    };
    canvas.addEventListener("pointerdown", (event) => {
      canvas.setPointerCapture(event.pointerId);
      down.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
      start =
        down.size === 1
          ? { x: event.offsetX, y: event.offsetY, at: event.timeStamp }
          : null;
      last = middle();
      hands.hold();
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!down.has(event.pointerId)) {
        return;
      }
      down.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
      if (
        start &&
        Math.hypot(event.offsetX - start.x, event.offsetY - start.y) < 8
      ) {
        return;
      }
      start = null;
      const now = middle();
      const factor = last.apart && now.apart ? now.apart / last.apart : 1;
      hands.move(now.x - last.x, now.y - last.y, factor, now);
      last = now;
    });
    const up = (event) => {
      if (!down.delete(event.pointerId)) {
        return;
      }
      if (start && event.type === "pointerup") {
        hands.tap(start.x, start.y);
      }
      start = null;
      if (down.size > 0) {
        last = middle();
      }
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const factor = Math.exp(-event.deltaY * 0.0015);
        hands.move(0, 0, factor, { x: event.offsetX, y: event.offsetY });
      },
      { passive: false },
    );
  }

  // ------------------------------------------------------------- the town

  const EMPTY = {
    places: [],
    manners: new Map(),
    ghosts: [],
    focus: null,
    suits: null,
    light: null,
    field: null,
    lines: [],
    named: [],
    waiting: null,
    you: false,
  };

  /**
   * `freeRoom()` gives the part of the canvas no panel covers, as
   * `{ left, top, right, bottom }` in pixels.
   */
  function createTown(canvas, { freeRoom, onTap }) {
    const ctx = canvas.getContext("2d");
    const items = prepareMap();
    const duskFor = makeDusk();
    const stampFor = makeStamps();
    const view = { x: 0, y: 0, scale: 0.25 };
    let scene = EMPTY;
    let width = 1;
    let height = 1;
    let ratio = 1;
    let frame = 0;
    let flight = null;
    let restTimer = 0;
    let sharp = null;

    const base = newCanvas(half * 2, half * 2);
    {
      const pen = base.getContext("2d");
      pen.setTransform(1, 0, 0, -1, half, half);
      paintMap(pen, items, [-half, -half, half, half]);
    }

    const toScreen = (x, y) => [
      (x - view.x) * view.scale + width / 2,
      (view.y - y) * view.scale + height / 2,
    ];
    const toWorld = (sx, sy) => [
      (sx - width / 2) / view.scale + view.x,
      view.y - (sy - height / 2) / view.scale,
    ];
    const useWorld = (pen, v = view) =>
      pen.setTransform(
        v.scale * ratio,
        0,
        0,
        -v.scale * ratio,
        (width / 2 - v.x * v.scale) * ratio,
        (height / 2 + v.y * v.scale) * ratio,
      );
    const useScreen = () => ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    function redraw() {
      frame ||= requestAnimationFrame(draw);
    }

    // ---- the sharp picture of what is on the screen

    function sharpen() {
      if (view.scale * ratio < 1.1) {
        sharp = null;
        return;
      }
      const picture =
        sharp?.picture.width === canvas.width &&
        sharp.picture.height === canvas.height
          ? sharp.picture
          : newCanvas(canvas.width, canvas.height);
      const pen = picture.getContext("2d");
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, picture.width, picture.height);
      useWorld(pen);
      const [x0, y1] = toWorld(0, 0);
      const [x1, y0] = toWorld(width, height);
      paintMap(pen, items, [x0, y0, x1, y1]);
      sharp = { picture, ...view };
      redraw();
    }

    function settle() {
      clearTimeout(restTimer);
      restTimer = setTimeout(sharpen, 160);
    }

    // ---- moving about

    function keepInside() {
      const room = freeRoom();
      const smallest =
        Math.min(room.right - room.left, room.bottom - room.top) / (half * 2.1);
      view.scale = Math.min(4, Math.max(smallest, view.scale));
      // The town never leaves the free part; one that is smaller sits in it.
      const hold = (low, high, from, to) => {
        const slack = 20;
        if (high - low <= to - from) {
          return (from + to - low - high) / 2;
        }
        const tooFar = Math.min(0, from + slack - low);
        return tooFar || Math.max(0, to - slack - high);
      };
      const [left, above] = toScreen(-half, half);
      const [right, below] = toScreen(half, -half);
      view.x -= hold(left, right, room.left, room.right) / view.scale;
      view.y += hold(above, below, room.top, room.bottom) / view.scale;
    }

    function flyTo(target) {
      const from = { ...view };
      Object.assign(view, target);
      keepInside();
      const to = { ...view };
      Object.assign(view, from);
      const isSame =
        Math.hypot(from.x - to.x, from.y - to.y) * view.scale < 2 &&
        from.scale === to.scale;
      flight = isSame ? null : { from, to, start: performance.now() };
      redraw();
    }

    /** After the panel has changed its size. */
    const nudge = () => flyTo(view);

    function moveBy(dx, dy, factor, at) {
      flight = null;
      view.x -= dx / view.scale;
      view.y += dy / view.scale;
      const [wx, wy] = toWorld(at.x, at.y);
      const before = view.scale;
      view.scale *= factor;
      keepInside();
      const real = view.scale / before;
      view.x = wx - (wx - view.x) / real;
      view.y = wy - (wy - view.y) / real;
      keepInside();
      settle();
      redraw();
    }

    /** Fills the free part with the town. */
    function fit() {
      const room = freeRoom(true);
      const w = room.right - room.left;
      const h = room.bottom - room.top;
      view.scale = Math.max(w, h) / (half * 1.97);
      view.x = -((room.left + room.right) / 2 - width / 2) / view.scale;
      view.y = ((room.top + room.bottom) / 2 - height / 2) / view.scale;
      settle();
      redraw();
    }

    /** Moves gently until all given spots are in the free part. */
    function show(points) {
      const room = freeRoom();
      const pad = 44;
      const box = boxOf(points);
      const [left, bottom] = toScreen(box[0], box[1]);
      const [right, top] = toScreen(box[2], box[3]);
      const isSeen =
        left > room.left + pad &&
        right < room.right - pad &&
        top > room.top + pad &&
        bottom < room.bottom - pad;
      if (isSeen) {
        return;
      }
      const w = room.right - room.left - pad * 2;
      const h = room.bottom - room.top - pad * 2;
      const scale = Math.min(
        view.scale,
        w / Math.max(1, box[2] - box[0]),
        h / Math.max(1, box[3] - box[1]),
      );
      const mx = (room.left + room.right) / 2 - width / 2;
      const my = (room.top + room.bottom) / 2 - height / 2;
      flyTo({
        x: (box[0] + box[2]) / 2 - mx / scale,
        y: (box[1] + box[3]) / 2 + my / scale,
        scale,
      });
    }

    function fly(now) {
      if (!flight) {
        return;
      }
      const t = Math.min(1, (now - flight.start) / 380);
      const e = 1 - (1 - t) ** 3;
      for (const key of ["x", "y", "scale"]) {
        view[key] = flight.from[key] + (flight.to[key] - flight.from[key]) * e;
      }
      if (t === 1) {
        flight = null;
        settle();
      }
      redraw();
    }

    // ---- painting

    function drawGround() {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#1d2233";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingQuality = "medium";
      useScreen();
      const [x, y] = toScreen(-half, half);
      const side = half * 2 * view.scale;
      ctx.drawImage(base, x, y, side, side);
      if (sharp) {
        const k = view.scale / sharp.scale;
        const sx = (sharp.x - view.x) * view.scale + width / 2;
        const sy = (view.y - sharp.y) * view.scale + height / 2;
        const w = width * k;
        const h = height * k;
        ctx.drawImage(sharp.picture, sx - w / 2, sy - h / 2, w, h);
      }
    }

    function drawDusk() {
      const { light } = scene;
      if (!light) {
        return;
      }
      if (light.rating) {
        const [x, y] = toScreen(-half, half);
        const side = half * 2 * view.scale;
        ctx.drawImage(duskFor(light), x, y, side, side);
        return;
      }
      useWorld(ctx);
      const path = new Path2D();
      path.rect(-half, -half, half * 2, half * 2);
      path.addPath(shapeOf(light.rings));
      ctx.fillStyle = light.soft ? "rgb(27 32 49 / 45%)" : DUSK;
      ctx.fill(path, "evenodd");
      if (light.color) {
        ctx.strokeStyle = light.color;
        ctx.lineWidth = 2.5 / view.scale;
        ctx.stroke(shapeOf(light.rings));
      }
      useScreen();
    }

    function drawFields() {
      useWorld(ctx);
      const path = new Path2D();
      const list = scene.suits ?? fields;
      for (const field of list) {
        trace(path, field.corners);
        path.closePath();
      }
      ctx.lineWidth = 1 / view.scale;
      ctx.strokeStyle = scene.suits
        ? "rgb(255 255 255 / 50%)"
        : "rgb(60 66 90 / 22%)";
      ctx.stroke(path);
      if (scene.waiting) {
        drawWaiting();
      }
      if (scene.field !== null) {
        const own = shapeOf([fields[scene.field].corners]);
        ctx.lineWidth = 6 / view.scale;
        ctx.strokeStyle = INK;
        ctx.stroke(own);
        ctx.lineWidth = 3 / view.scale;
        ctx.strokeStyle = "#fff";
        ctx.stroke(own);
      }
      useScreen();
    }

    // Nine dots per field that go on evenly from field to field.
    const third = map.fieldWidth / 3;
    const GRAIN = [-1, 0, 1].flatMap((row) =>
      [-1, 0, 1].map((column) => [
        (column + (row === 0 ? 0 : 0.5)) * third,
        row * third * Math.sqrt(0.75),
      ]),
    );

    /** Morning mist with a fine grain: not empty, not wrong, just not yet. */
    function drawWaiting() {
      const path = new Path2D();
      const grain = new Path2D();
      for (const id of scene.waiting) {
        const { x, y, corners } = fields[id];
        trace(path, corners);
        path.closePath();
        for (const [dx, dy] of GRAIN) {
          grain.moveTo(x + dx + 6, y + dy);
          grain.arc(x + dx, y + dy, 6, 0, 7);
        }
      }
      ctx.fillStyle = "rgb(222 228 242 / 62%)";
      ctx.fill(path);
      ctx.fillStyle = "rgb(82 92 122 / 50%)";
      ctx.fill(grain);
    }

    function drawLines() {
      for (const { from, to } of scene.lines) {
        const a = toScreen(...from);
        const b = toScreen(...to);
        for (const [color, size] of [
          [INK, 6],
          ["#fff", 2.5],
        ]) {
          ctx.strokeStyle = color;
          ctx.lineWidth = size;
          ctx.setLineDash(size < 5 ? [7, 5] : []);
          ctx.beginPath();
          ctx.moveTo(...a);
          ctx.lineTo(...b);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
    }

    const symbolSize = () =>
      Math.max(13, Math.min(32, map.fieldWidth * view.scale * 0.58));

    function drawOne(place, manner) {
      const [x, y] = toScreen(place.x, place.y);
      if (x < -40 || y < -40 || x > width + 40 || y > height + 40) {
        return;
      }
      let size = symbolSize();
      if (manner === "quiet") {
        size *= 0.6;
      }
      const stamp = stampFor(place.kind, manner, Math.round(size * ratio));
      const side = stamp.width / ratio;
      ctx.drawImage(stamp, x - side / 2, y - side / 2, side, side);
    }

    /** The true ground of a place, once it is larger than its symbol. */
    function drawGrounds() {
      const smallest = symbolSize() * 0.55;
      for (const place of scene.places) {
        const reach = place.radius * view.scale;
        const isQuiet = scene.focus && !scene.focus.has(place.kind);
        if (reach < smallest || isQuiet) {
          continue;
        }
        const [x, y] = toScreen(place.x, place.y);
        ctx.beginPath();
        ctx.arc(x, y, reach, 0, 7);
        ctx.fillStyle = `${looks[place.kind].color}55`;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK;
        ctx.stroke();
      }
    }

    const ORDER = { quiet: 0, went: 1, plain: 2, came: 3 };

    function drawPlaces() {
      const list = scene.places.map((place) => {
        const isQuiet = scene.focus && !scene.focus.has(place.kind);
        const manner =
          scene.manners.get(place.id) ?? (isQuiet ? "quiet" : "plain");
        return [place, manner];
      });
      for (const place of scene.ghosts) {
        list.push([place, "went"]);
      }
      list.sort((a, b) => ORDER[a[1]] - ORDER[b[1]] || b[0].y - a[0].y);
      for (const [place, manner] of list) {
        drawOne(place, manner);
      }
    }

    function pill(x, y, text) {
      ctx.font = FONT;
      const w = ctx.measureText(text).width + 16;
      const room = freeRoom();
      const left = Math.max(room.left + 4, Math.min(width - w - 4, x - w / 2));
      ctx.beginPath();
      ctx.roundRect(left, y - 11, w, 22, 11);
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.textBaseline = "middle";
      ctx.textAlign = "left";
      ctx.fillText(text, left + 8, y + 1);
    }

    function drawNamed() {
      const reach = symbolSize() * 0.95;
      for (const { place, text } of scene.named) {
        const [x, y] = toScreen(place.x, place.y);
        ctx.beginPath();
        ctx.arc(x, y, reach, 0, 7);
        ctx.lineWidth = 5.5;
        ctx.strokeStyle = INK;
        ctx.stroke();
        ctx.lineWidth = 3;
        ctx.strokeStyle = "#fff";
        ctx.stroke();
        drawOne(place, "plain");
        if (text) {
          pill(x, y - reach - 16, text);
        }
      }
    }

    function drawYou() {
      const [x, y] = toScreen(0, 0);
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, 7);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, 7);
      ctx.fillStyle = "#f2971f";
      ctx.fill();
      pill(x, y + 22, "You");
    }

    function draw(now) {
      frame = 0;
      fly(now);
      drawGround();
      drawDusk();
      drawFields();
      drawGrounds();
      drawLines();
      drawPlaces();
      drawNamed();
      if (scene.you) {
        drawYou();
      }
    }

    // ---- touching

    function nearestPlace(x, y) {
      let best = null;
      let near = Math.max(20, symbolSize() * 0.8);
      for (const place of scene.places) {
        const [px, py] = toScreen(place.x, place.y);
        const away = Math.hypot(px - x, py - y);
        if (away < near) {
          near = away;
          best = place;
        }
      }
      return best;
    }

    listen(canvas, {
      hold: () => {
        flight = null;
      },
      move: moveBy,
      tap: (x, y) =>
        onTap(nearestPlace(x, y), map.fieldAt(...toWorld(x, y))?.id ?? null),
    });

    function resize() {
      const box = canvas.getBoundingClientRect();
      if (!box.width || !box.height) {
        return;
      }
      width = box.width;
      height = box.height;
      ratio = Math.min(2.5, globalThis.devicePixelRatio || 1);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      sharp = null;
      settle();
      redraw();
    }
    resize();

    return {
      fit,
      show,
      nudge,
      resize,
      toScreen,
      setScene(next) {
        scene = { ...EMPTY, ...next };
        redraw();
      },
    };
  }

  globalThis.OneKind.createTown = createTown;
})();
