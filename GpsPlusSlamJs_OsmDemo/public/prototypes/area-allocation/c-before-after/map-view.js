/**
 * The map: one canvas. The town itself is drawn once into a bitmap and only
 * copied while a finger moves; places, areas and marks go on top in each
 * frame. Left of the curtain lies the town before, in grey, right of it the
 * town now, in colour.
 */
(function (app) {
  "use strict";

  const { map, state, looks } = app;
  const canvas = document.getElementById("map");
  const ctx = canvas.getContext("2d");
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

  const view = {
    x: 0,
    y: 0,
    k: 0.31,
    width: 0,
    height: 0,
    dpr: 1,
    pad: { top: 0, right: 0, bottom: 0, left: 0 },
    curtain: 0,
  };

  const INK = "#1b1f2c";
  const ACCENT = "#f2971f";
  const GHOST = "#343947";

  // --------------------------------------------------------------- the town

  const GROUND = {
    town: "#ece8e0",
    forest: "#bfd3b2",
    scrub: "#cbdabb",
    park: "#cde0bd",
    garden: "#d6e4c8",
    grass: "#d5e4c6",
    farmland: "#ece6cb",
    cemetery: "#cbd9c3",
    sport: "#c3dccb",
    parking: "#e3e1df",
    square: "#eee5da",
    railway: "#dcd7d5",
  };

  const STREETS = {
    main: { color: "#fffdf6", casing: "#c3b9a6", width: 11 },
    street: { color: "#ffffff", casing: "#d3ccc0", width: 6.5 },
    pedestrian: { color: "#f7efe4", casing: "#d8cfc2", width: 5.5 },
    service: { color: "#fbfaf7", casing: null, width: 3 },
    path: { color: "#b9ab94", casing: null, width: 1.4 },
    steps: { color: "#b9ab94", casing: null, width: 2 },
  };

  function addLine(path, points, close) {
    points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
    if (close) {
      path.closePath();
    }
  }

  function shapeOf(rings) {
    const path = new Path2D();
    for (const ring of rings) {
      addLine(path, ring, true);
    }
    return path;
  }

  const boundsOf = (rings) => {
    const xs = rings.flat().map((point) => point[0]);
    const ys = rings.flat().map((point) => point[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };

  const shapes = (list) =>
    list.map((item) => ({
      kind: item.kind,
      path: shapeOf(item.rings),
      bounds: boundsOf(item.rings),
    }));

  const lines = (list) => {
    const byKind = {};
    for (const item of list) {
      byKind[item.kind] ??= new Path2D();
      addLine(byKind[item.kind], item.points, false);
    }
    return byKind;
  };

  const town = {
    ground: shapes(map.layers.ground),
    water: shapes(map.layers.water),
    buildings: shapes(map.layers.buildings),
    streams: lines(map.layers.streams),
    streets: lines(map.layers.streets),
    rails: lines(map.layers.rails),
  };

  const fields = map.fields.map((field) => shapeOf([field.corners]));
  const allFields = shapeOf(map.fields.map((field) => field.corners));
  const allRegions = shapeOf(map.regions.flatMap((region) => region.outline));

  function drawStreets(g, k) {
    const atLeast = (width, pixels) => Math.max(width, pixels / k);
    g.lineCap = "round";
    g.lineJoin = "round";
    const kinds = Object.entries(STREETS).reverse();
    for (const [kind, { casing, width }] of kinds) {
      if (casing && town.streets[kind]) {
        g.strokeStyle = casing;
        g.lineWidth = atLeast(width, 1.6) + 1.4 / k;
        g.stroke(town.streets[kind]);
      }
    }
    for (const [kind, { color, width }] of kinds) {
      if (town.streets[kind]) {
        g.strokeStyle = color;
        g.lineWidth = atLeast(width, casingFor(kind));
        g.stroke(town.streets[kind]);
      }
    }
  }

  const casingFor = (kind) => (STREETS[kind].casing ? 1.6 : 0.7);

  /** The town into any canvas; `box` is the part of it that can be seen. */
  function drawTown(g, k, box) {
    const seen = ({ bounds: [x0, y0, x1, y1] }) =>
      x1 > box[0] && x0 < box[2] && y1 > box[1] && y0 < box[3];
    const fillAll = (list, colorOf) => {
      for (const shape of list) {
        if (seen(shape)) {
          g.fillStyle = colorOf(shape);
          g.fill(shape.path, "evenodd");
        }
      }
    };
    g.fillStyle = "#f3f0ea";
    g.fillRect(-map.half, -map.half, map.half * 2, map.half * 2);
    g.save();
    g.beginPath();
    g.rect(-map.half, -map.half, map.half * 2, map.half * 2);
    g.clip();
    fillAll(town.ground, (shape) => GROUND[shape.kind] ?? "#f3f0ea");
    fillAll(town.water, () => "#a9cde3");
    g.strokeStyle = "#a9cde3";
    g.lineWidth = Math.max(3, 1 / k);
    Object.values(town.streams).forEach((path) => g.stroke(path));
    drawStreets(g, k);
    g.strokeStyle = "#9a9aa2";
    g.lineWidth = Math.max(1.6, 0.9 / k);
    Object.values(town.rails).forEach((path) => g.stroke(path));
    fillAll(town.buildings, () => "#d2cac0");
    g.restore();
  }

  function newCanvas(width, height) {
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(width));
    c.height = Math.max(1, Math.round(height));
    return c;
  }

  /** The same picture without its colours: how "before" looks. */
  function greyOf(picture) {
    const grey = newCanvas(picture.width, picture.height);
    const g = grey.getContext("2d");
    g.drawImage(picture, 0, 0);
    g.globalCompositeOperation = "saturation";
    g.fillStyle = "#808080";
    g.fillRect(0, 0, grey.width, grey.height);
    g.globalCompositeOperation = "multiply";
    g.fillStyle = "#ccd0da";
    g.fillRect(0, 0, grey.width, grey.height);
    return grey;
  }

  /**
   * A bitmap of the town: its picture, the map corner it starts at (top left)
   * and its pixels per metre. The grey one is made when first needed.
   */
  function bitmap(x, y, width, height, scale, k) {
    const picture = newCanvas(width * scale, height * scale);
    const g = picture.getContext("2d");
    g.setTransform(scale, 0, 0, -scale, -x * scale, y * scale);
    drawTown(g, k, [x, y - height, x + width, y]);
    let grey = null;
    return {
      x,
      y,
      width,
      height,
      scale,
      picture,
      get grey() {
        grey ??= greyOf(picture);
        return grey;
      },
    };
  }

  const overview = bitmap(-1200, 1200, 2400, 2400, 0.8, 0.5);
  let sharp = null;
  let sharpTimer = 0;

  /** Draws the part in view once more in full sharpness, after a pause. */
  function sharpen() {
    const { width, height, k, dpr } = view;
    const margin = 0.15;
    const w = (width / k) * (1 + margin * 2);
    const h = (height / k) * (1 + margin * 2);
    sharp = bitmap(view.x - w / 2, view.y + h / 2, w, h, k * dpr, k);
    invalidate();
  }

  function sharpenSoon() {
    clearTimeout(sharpTimer);
    sharpTimer = setTimeout(sharpen, 160);
  }

  // ------------------------------------------------------------- transforms

  const toScreen = (x, y) => [
    view.width / 2 + (x - view.x) * view.k,
    view.height / 2 - (y - view.y) * view.k,
  ];
  const toMap = (sx, sy) => [
    view.x + (sx - view.width / 2) / view.k,
    view.y - (sy - view.height / 2) / view.k,
  ];

  /** The middle of the part of the map that nothing covers. */
  function freeMiddle() {
    const { pad, width, height } = view;
    return [
      (pad.left + width - pad.right) / 2,
      (pad.top + height - pad.bottom) / 2,
    ];
  }

  const freeSize = () => [
    view.width - view.pad.left - view.pad.right,
    view.height - view.pad.top - view.pad.bottom,
  ];

  const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

  const AT_RIM = 0.5;
  const RIM_INSIDE = 0.3;

  /** `reach` says for x and y how far the rim of the map may come in. */
  function keepInside(reach = [RIM_INSIDE, RIM_INSIDE]) {
    const smallest = Math.min(view.width, view.height) / 2600;
    view.k = clamp(view.k, Math.max(0.12, smallest), 3.5);
    const [mx, my] = toMap(...freeMiddle());
    // The rim of the map comes a little way in, so that it can be tapped.
    const [limitX, limitY] = freeSize().map((size, i) =>
      Math.max(0, map.half - (reach[i] * Math.max(0, size)) / view.k),
    );
    view.x += clamp(mx, -limitX, limitX) - mx;
    view.y += clamp(my, -limitY, limitY) - my;
  }

  /** Brings the map back when a smaller panel leaves an empty strip. */
  function settle() {
    const from = { x: view.x, y: view.y, k: view.k };
    keepInside();
    const to = { x: view.x, y: view.y, k: view.k };
    if (glide || Math.hypot(to.x - from.x, to.y - from.y) * view.k < 1) {
      return;
    }
    glideTo(from, to);
  }

  function glideTo(from, to) {
    glide = calm.matches ? null : { from, to, start: performance.now() };
    if (glide) {
      Object.assign(view, from);
    }
    sharpenSoon();
    invalidate();
  }

  function moveMiddleTo(x, y, reach) {
    const [mx, my] = toMap(...freeMiddle());
    view.x += x - mx;
    view.y += y - my;
    keepInside(reach);
  }

  function zoomAt(sx, sy, factor) {
    const [x, y] = toMap(sx, sy);
    view.k *= factor;
    keepInside();
    const [nx, ny] = toMap(sx, sy);
    view.x += x - nx;
    view.y += y - ny;
    keepInside();
    sharpenSoon();
    invalidate();
  }

  let glide = null;

  /** Moves the map gently, and only when the spot is covered or too near. */
  function reveal(points) {
    const { pad, width, height } = view;
    const box = [pad.left + 36, pad.top + 36];
    const end = [width - pad.right - 36, height - pad.bottom - 76];
    const isSeen = ([sx, sy]) =>
      sx > box[0] && sx < end[0] && sy > box[1] && sy < end[1];
    const allSeen = () => points.every(([x, y]) => isSeen(toScreen(x, y)));
    if (allSeen()) {
      return;
    }
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    const from = { x: view.x, y: view.y, k: view.k };
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    view.k = Math.min(
      view.k,
      (end[0] - box[0]) / Math.max(1, spanX),
      Math.max(60, end[1] - box[1]) / Math.max(1, spanY),
    );
    const middle = [
      (Math.max(...xs) + Math.min(...xs)) / 2,
      (Math.max(...ys) + Math.min(...ys)) / 2 - 18 / view.k,
    ];
    // The rim comes in only as far as it must for the spot to be seen.
    const reaches = [
      [AT_RIM, AT_RIM],
      [AT_RIM, RIM_INSIDE],
      [RIM_INSIDE, AT_RIM],
      [RIM_INSIDE, RIM_INSIDE],
    ];
    reaches.some((reach) => {
      moveMiddleTo(...middle, reach);
      return allSeen();
    });
    const to = { x: view.x, y: view.y, k: view.k };
    glideTo(from, to);
  }

  function stepGlide(time) {
    if (!glide) {
      return;
    }
    const t = clamp((time - glide.start) / 280, 0, 1);
    const eased = 1 - (1 - t) ** 3;
    for (const key of ["x", "y", "k"]) {
      view[key] = glide.from[key] + (glide.to[key] - glide.from[key]) * eased;
    }
    if (t === 1) {
      glide = null;
      sharpenSoon();
    }
    invalidate();
  }

  // --------------------------------------------------------------- symbols

  const sprites = new Map();

  function paintSymbol(g, look, variant) {
    const ghost = variant === "went";
    const outline = new Path2D(look.outline);
    g.lineJoin = "round";
    g.lineCap = "round";
    if (!ghost) {
      g.shadowColor = "rgb(20 24 36 / 0.45)";
      g.shadowBlur = 3 * view.dpr;
      g.shadowOffsetY = 1.2 * view.dpr;
    }
    g.lineWidth = ghost ? 2.4 : 3.6;
    g.strokeStyle = ghost ? GHOST : "#fff";
    if (!ghost) {
      g.stroke(outline);
      g.shadowColor = "transparent";
    }
    g.fillStyle = ghost ? "rgb(255 255 255 / 0.94)" : look.color;
    g.fill(outline);
    if (ghost) {
      g.setLineDash([3.6, 3]);
      g.stroke(outline);
      g.setLineDash([]);
    }
    const ink = ghost ? GHOST : look.ink;
    if (look.symbol.fill) {
      g.fillStyle = ink;
      g.fill(new Path2D(look.symbol.fill));
    }
    if (look.symbol.line) {
      g.strokeStyle = ink;
      g.lineWidth = 2;
      g.stroke(new Path2D(look.symbol.line));
    }
  }

  function sprite(kind, variant, size) {
    const pixels = Math.round(size * view.dpr);
    const key = `${kind}/${variant}/${pixels}`;
    if (!sprites.has(key)) {
      if (sprites.size > 200) {
        sprites.clear();
      }
      const c = newCanvas(pixels * 1.4, pixels * 1.4);
      const g = c.getContext("2d");
      const s = pixels / 24;
      g.setTransform(s, 0, 0, s, pixels * 0.2, pixels * 0.2);
      paintSymbol(g, looks[kind], variant);
      sprites.set(key, c);
    }
    return sprites.get(key);
  }

  const zoomSize = () => clamp(20 * (view.k / 0.31) ** 0.32, 16, 34);
  const sizeOf = (kind) => zoomSize() * looks[kind].size;

  function drawSymbol(place, variant, scale = 1, alpha = 1) {
    const [sx, sy] = toScreen(place.x, place.y);
    if (sx < -40 || sy < -40 || sx > view.width + 40 || sy > view.height + 40) {
      return;
    }
    const size = sizeOf(place.kind);
    const picture = sprite(place.kind, variant, size);
    const drawn = size * 1.4 * scale;
    ctx.globalAlpha = alpha;
    ctx.drawImage(picture, sx - drawn / 2, sy - drawn / 2, drawn, drawn);
    ctx.globalAlpha = 1;
  }

  // ----------------------------------------------------------------- areas

  const areas = new Map();
  let areaQueue = [];
  let areaTimer = 0;

  function areaKey(place, rule) {
    return [
      rule.ratingColumn ?? rule.kind,
      rule.minRating ?? 1,
      rule.maxSlope,
      Math.round(place.x),
      Math.round(place.y),
    ].join("/");
  }

  /** The ground behind a place if it is known; else it is put in a queue. */
  function areaOf(place, rules) {
    const rule = app.ruleOf(rules, place.kind);
    const key = areaKey(place, rule);
    if (!areas.has(key)) {
      areaQueue.push({ key, place, rule });
      return null;
    }
    return areas.get(key);
  }

  /** A few at a time and never while a finger moves something. */
  function findAreas() {
    areaTimer = 0;
    if (app.isBusy()) {
      areaTimer = setTimeout(findAreas, 120);
      return;
    }
    const start = performance.now();
    while (areaQueue.length > 0 && performance.now() - start < 14) {
      const { key, place, rule } = areaQueue.shift();
      if (areas.has(key)) {
        continue;
      }
      if (areas.size > 1500) {
        areas.clear();
      }
      const area = map.areaAt(place.x, place.y, {
        rating: rule.ratingColumn ?? rule.kind,
        minRating: rule.minRating ?? 1,
        maxSlope: rule.maxSlope,
      });
      areas.set(key, area ? { ...area, path: shapeOf(area.rings) } : false);
    }
    if (state.panel?.type === "place") {
      // The answer also says how much ground it is.
      app.render();
    }
    invalidate();
  }

  let areaLayer = null;

  function mapTransform(g, scale = 1) {
    const s = view.k * view.dpr * scale;
    g.setTransform(
      s,
      0,
      0,
      -s,
      (view.width / 2) * view.dpr * scale - view.x * s,
      (view.height / 2) * view.dpr * scale + view.y * s,
    );
  }

  /** All areas as one flat tint, so that overlaps do not get darker. */
  function drawAreas(list, rules, color) {
    const scale = 0.5;
    const width = Math.round(canvas.width * scale);
    const height = Math.round(canvas.height * scale);
    if (areaLayer?.width !== width || areaLayer.height !== height) {
      areaLayer = newCanvas(width, height);
    }
    const g = areaLayer.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, width, height);
    mapTransform(g, scale);
    g.fillStyle = color;
    const known = list.map((place) => areaOf(place, rules)).filter(Boolean);
    known.forEach((area) => g.fill(area.path, "evenodd"));
    ctx.save();
    ctx.globalAlpha = 0.42;
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(areaLayer, 0, 0, view.width, view.height);
    ctx.restore();
  }

  // ----------------------------------------------------------------- marks

  /** Runs a drawing in metres; line widths are then given as pixels / k. */
  function inMetres(draw) {
    ctx.save();
    mapTransform(ctx);
    draw(1 / view.k);
    ctx.restore();
  }

  const isPicked = (kind) => {
    const { pick } = state;
    return (
      pick.type === "all" ||
      pick.kind === kind ||
      Boolean(pick.kinds?.includes(kind))
    );
  };

  const isOne = () => state.pick.type !== "all";

  function drawGrid() {
    const helps = isOne() && ["often", "best"].includes(state.valueId);
    const alpha = helps ? 0.3 : 0.1;
    inMetres((px) => {
      ctx.strokeStyle = `rgb(27 31 44 / ${alpha})`;
      ctx.lineWidth = px;
      ctx.stroke(allFields);
      if (state.pick.type === "kind" && state.valueId === "promise") {
        ctx.strokeStyle = "rgb(27 31 44 / 0.65)";
        ctx.lineWidth = 2 * px;
        ctx.setLineDash([9 * px, 5 * px]);
        ctx.stroke(allRegions);
      }
    });
  }

  function drawGrounds(list) {
    inMetres((px) => {
      for (const place of list) {
        if (place.radius * view.k > sizeOf(place.kind) * 0.55) {
          ctx.beginPath();
          ctx.arc(place.x, place.y, place.radius, 0, 7);
          ctx.fillStyle = `${looks[place.kind].color}66`;
          ctx.strokeStyle = "#fff";
          ctx.lineWidth = 2 * px;
          ctx.fill();
          ctx.stroke();
        }
      }
    });
  }

  /** Two rings that touch are exactly as far apart as the value asks. */
  function drawDistances(list, rules) {
    const open = app.openValue();
    const metres =
      open && ["apart", "pair"].includes(open.value.id) ? open.read(rules) : 0;
    if (!(metres > 0)) {
      return;
    }
    inMetres((px) => {
      ctx.strokeStyle = "rgb(27 31 44 / 0.55)";
      ctx.fillStyle = "rgb(255 255 255 / 0.2)";
      ctx.lineWidth = 1.4 * px;
      ctx.setLineDash([5 * px, 4 * px]);
      for (const place of list) {
        ctx.beginPath();
        ctx.arc(place.x, place.y, place.radius + metres / 2, 0, 7);
        ctx.fill();
        ctx.stroke();
      }
    });
  }

  const newcomers = new Map();

  /** How far a new place has popped up, 0 to 1. */
  function popOf(id, time) {
    if (calm.matches) {
      return 1;
    }
    if (!newcomers.has(id)) {
      newcomers.set(id, time);
    }
    const t = clamp((time - newcomers.get(id)) / 260, 0, 1);
    if (t < 1) {
      invalidate();
    }
    return 1 - (1 - t) ** 3;
  }

  function drawCameRing(place, pop) {
    const [sx, sy] = toScreen(place.x, place.y);
    const r = sizeOf(place.kind) * 0.5 + 6 + (1 - pop) * 14;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, 7);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 5.5;
    ctx.globalAlpha = 0.35 * pop;
    ctx.stroke();
    ctx.globalAlpha = pop;
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /** Kinds that are not picked stay on the map as small quiet dots. */
  function drawQuiet(list) {
    for (const place of list) {
      const [sx, sy] = toScreen(place.x, place.y);
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, 7);
      ctx.fillStyle = looks[place.kind].color;
      ctx.globalAlpha = 0.75;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
  }

  const split = (list) => [
    list.filter((place) => isPicked(place.kind)),
    list.filter((place) => !isPicked(place.kind)),
  ];

  const byHeight = (a, b) => b.y - a.y;

  function drawPickedAreas(list, rules) {
    if (state.pick.type === "kind") {
      drawAreas(list, rules, looks[state.pick.kind].color);
    } else if (state.panel?.type === "place") {
      const place = app.placeById(state.panel.id);
      if (place) {
        drawAreas([place], rules, looks[place.kind].color);
      }
    }
  }

  function drawMoves(moved) {
    inMetres((px) => {
      ctx.strokeStyle = GHOST;
      ctx.lineWidth = 2 * px;
      ctx.setLineDash([3 * px, 3 * px]);
      for (const { from, to } of moved) {
        if (isPicked(to.kind)) {
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.lineTo(to.x, to.y);
          ctx.stroke();
        }
      }
    });
  }

  function drawNow(c, time) {
    const [picked, others] = split(c.nowPlaces);
    drawPickedAreas(picked, state.rules);
    drawDistances(picked, state.rules);
    drawGrounds(picked);
    drawQuiet(others);
    if (view.curtain === 0) {
      drawMoves(c.moved);
      const [gone] = split(c.went);
      gone.forEach((place) => drawSymbol(place, "went", 0.94));
    }
    for (const place of [...picked].sort(byHeight)) {
      if (c.cameIds.has(place.id)) {
        const pop = popOf(place.id, time);
        drawCameRing(place, pop);
        drawSymbol(place, "now", 0.5 + pop * 0.5, pop);
      } else {
        drawSymbol(place, "now");
      }
    }
    for (const id of newcomers.keys()) {
      if (!c.cameIds.has(id)) {
        newcomers.delete(id);
      }
    }
  }

  function drawBefore(c) {
    const rules = app.beforeRules();
    const [picked, others] = split(c.beforePlaces);
    drawPickedAreas(picked, rules);
    drawDistances(picked, rules);
    drawGrounds(picked);
    drawQuiet(others);
    [...picked].sort(byHeight).forEach((place) => {
      if (c.wentIds.has(place.id)) {
        const [sx, sy] = toScreen(place.x, place.y);
        ctx.beginPath();
        ctx.arc(sx, sy, sizeOf(place.kind) * 0.5 + 6, 0, 7);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3.5]);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      drawSymbol(place, "now");
    });
  }

  // ----------------------------------------------------- still loading: mist

  function drawMist(time) {
    if (!state.decided) {
      return;
    }
    inMetres((px) => {
      ctx.fillStyle = "rgb(226 231 241 / 0.86)";
      ctx.strokeStyle = "rgb(255 255 255 / 0.9)";
      ctx.lineWidth = 1.2 * px;
      map.fields.forEach((field) => {
        if (!state.decided.has(field.id)) {
          ctx.fill(fields[field.id]);
          ctx.stroke(fields[field.id]);
        }
      });
    });
    ctx.fillStyle = "#6d7690";
    for (const field of map.fields) {
      if (!state.decided.has(field.id)) {
        drawWaitingDots(field, time);
      }
    }
    ctx.globalAlpha = 1;
    drawYou();
  }

  function drawWaitingDots(field, time) {
    const [sx, sy] = toScreen(field.x, field.y);
    const wave = Math.hypot(field.x, field.y) / 260;
    for (let i = -1; i <= 1; i++) {
      const phase = calm.matches ? 0 : time / 420 - wave - i * 0.6;
      ctx.globalAlpha = 0.35 + 0.3 * (1 + Math.sin(phase));
      ctx.beginPath();
      ctx.arc(sx + i * 6, sy, 1.7, 0, 7);
      ctx.fill();
    }
  }

  function drawYou() {
    const [sx, sy] = toScreen(0, 0);
    ctx.beginPath();
    ctx.arc(sx, sy, 7, 0, 7);
    ctx.fillStyle = "#2b6fe0";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 3;
    ctx.fill();
    ctx.stroke();
    ctx.font = `600 13px ${FONT}`;
    ctx.textAlign = "center";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 4;
    ctx.strokeText("You", sx, sy + 22);
    ctx.fillStyle = INK;
    ctx.fillText("You", sx, sy + 22);
  }

  const FONT = 'Corbel, "Noto Sans", "Segoe UI", Roboto, sans-serif';

  // -------------------------------------------------------------- questions

  function drawField(id) {
    inMetres((px) => {
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 6 * px;
      ctx.stroke(fields[id]);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6 * px;
      ctx.stroke(fields[id]);
    });
  }

  function drawFocusRing(place) {
    const [sx, sy] = toScreen(place.x, place.y);
    ctx.beginPath();
    ctx.arc(sx, sy, sizeOf(place.kind) * 0.5 + 7, 0, 7);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }

  function drawLink(from, to, text) {
    const [ax, ay] = toScreen(from.x, from.y);
    const [bx, by] = toScreen(to.x, to.y);
    ctx.lineCap = "round";
    for (const [color, width] of [
      ["#fff", 6],
      [INK, 2.4],
    ]) {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    drawSymbol(to, "now");
    drawFocusRing(to);
    if (!text) {
      return;
    }
    ctx.font = `600 13px ${FONT}`;
    ctx.textAlign = "center";
    const half = ctx.measureText(text).width / 2 + 9;
    // On a short line the label would hide both ends, so it goes below them.
    const isLong = Math.hypot(ax - bx, ay - by) > half * 2 + 60;
    const mx = (ax + bx) / 2;
    const my = isLong ? (ay + by) / 2 : Math.max(ay, by) + 34;
    ctx.beginPath();
    ctx.roundRect(mx - half, my - 12, half * 2, 24, 12);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText(text, mx, my + 4.5);
  }

  function drawPanelMarks() {
    const { panel, field } = state;
    if (field !== null) {
      drawField(field);
    }
    if (panel?.type === "field") {
      for (const link of panel.links) {
        const place = app.placeById(link.place);
        if (place) {
          drawLink(map.fields[panel.field], place, link.text);
        }
      }
    } else if (panel?.type === "place") {
      const place = app.placeById(panel.id);
      const near = place?.missingTo && app.placeById(place.missingTo);
      if (near) {
        drawLink(place, near, `${place.missing} m missing`);
      }
      if (place) {
        drawSymbol(place, "now");
        drawFocusRing(place);
      }
    }
  }

  // ----------------------------------------------------------------- frames

  function blit(source, isBefore) {
    const [sx, sy] = toScreen(source.x, source.y);
    ctx.drawImage(
      isBefore ? source.grey : source.picture,
      sx,
      sy,
      source.width * view.k,
      source.height * view.k,
    );
  }

  function drawSide(isBefore, from, to, draw) {
    if (to <= from) {
      return;
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(from, 0, to - from, view.height);
    ctx.clip();
    const outside = isBefore ? "#b9bdc7" : "#dcdfe5";
    ctx.fillStyle = outside;
    ctx.fillRect(from, 0, to - from, view.height);
    blit(overview, isBefore);
    if (sharp) {
      blitSharp(isBefore, outside);
    }
    drawGrid();
    draw();
    ctx.restore();
  }

  function blitSharp(isBefore, outside) {
    ctx.fillStyle = outside;
    ctx.fillRect(
      ...toScreen(sharp.x, sharp.y),
      sharp.width * view.k,
      sharp.height * view.k,
    );
    blit(sharp, isBefore);
  }

  function draw(time) {
    const c = app.compare();
    areaQueue = [];
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    ctx.imageSmoothingQuality = "medium";
    drawSide(true, 0, view.curtain, () => drawBefore(c));
    drawSide(false, view.curtain, view.width, () => drawNow(c, time));
    drawMist(time);
    drawPanelMarks();
    if (areaQueue.length > 0 && !areaTimer) {
      areaTimer = setTimeout(findAreas, 30);
    }
  }

  let frame = 0;
  const beforeFrame = [];

  function invalidate() {
    frame ||= requestAnimationFrame((time) => {
      frame = 0;
      stepGlide(time);
      beforeFrame.forEach((run) => run(time));
      draw(time);
      if (state.decided && !calm.matches) {
        invalidate();
      }
    });
  }

  function resize() {
    const box = canvas.getBoundingClientRect();
    view.width = box.width;
    view.height = box.height;
    view.dpr = Math.min(2.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(box.width * view.dpr);
    canvas.height = Math.round(box.height * view.dpr);
    sprites.clear();
    keepInside();
    sharpenSoon();
    invalidate();
  }

  function start() {
    resize();
    const [w, h] = freeSize();
    view.k = (Math.max(w, h) + 24) / (map.half * 2);
    moveMiddleTo(0, 0);
    sharpen();
  }

  // -------------------------------------------------------------- gestures

  const fingers = new Map();
  let gesture = null;
  let isTap = false;
  let onTap = () => {};

  const middleOf = () => {
    const [a, b] = [...fingers.values()];
    return b
      ? {
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
          d: Math.hypot(a.x - b.x, a.y - b.y),
        }
      : { x: a.x, y: a.y, d: 0 };
  };

  canvas.addEventListener("pointerdown", (event) => {
    canvas.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    glide = null;
    gesture = {
      last: middleOf(),
      startX: event.clientX,
      startY: event.clientY,
      moved: fingers.size > 1 || Boolean(gesture?.moved && fingers.size > 1),
    };
  });

  canvas.addEventListener("pointermove", (event) => {
    if (!fingers.has(event.pointerId) || !gesture) {
      return;
    }
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const far = Math.hypot(
      event.clientX - gesture.startX,
      event.clientY - gesture.startY,
    );
    gesture.moved ||= far > 7;
    if (!gesture.moved) {
      return;
    }
    const middle = middleOf();
    view.x -= (middle.x - gesture.last.x) / view.k;
    view.y += (middle.y - gesture.last.y) / view.k;
    if (gesture.last.d > 0 && middle.d > 0) {
      zoomAt(middle.x, middle.y, middle.d / gesture.last.d);
    }
    gesture.last = middle;
    keepInside();
    sharpenSoon();
    invalidate();
  });

  function lift(event) {
    if (!fingers.delete(event.pointerId)) {
      return;
    }
    if (fingers.size > 0) {
      gesture = { ...gesture, last: middleOf(), moved: true };
      return;
    }
    isTap = event.type === "pointerup" && Boolean(gesture) && !gesture.moved;
    gesture = null;
  }
  canvas.addEventListener("pointerup", lift);
  canvas.addEventListener("pointercancel", lift);

  // Not on "pointerup": the click that follows it would land on whatever the
  // answer has put under the finger.
  canvas.addEventListener("click", (event) => {
    if (isTap) {
      isTap = false;
      onTap(event.clientX, event.clientY);
    }
  });

  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      glide = null;
      zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.0015));
    },
    { passive: false },
  );

  canvas.addEventListener("keydown", (event) => {
    const step = 80 / view.k;
    const moves = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    if (moves[event.key]) {
      event.preventDefault();
      view.x += moves[event.key][0];
      view.y += moves[event.key][1];
      keepInside();
      sharpenSoon();
      invalidate();
    } else if (event.key === "+" || event.key === "-") {
      zoomAt(...freeMiddle(), event.key === "+" ? 1.3 : 1 / 1.3);
    } else if (event.key === "Enter") {
      onTap(...freeMiddle());
    }
  });

  /** The place under a finger: picked kinds first, then the quiet dots. */
  function placeAt(sx, sy) {
    const c = app.compare();
    const inBefore = sx < view.curtain;
    const list = inBefore
      ? c.beforePlaces.map((place) => ({ place, before: true }))
      : [
          ...c.nowPlaces.map((place) => ({ place, before: false })),
          ...(view.curtain === 0 ? c.went : [])
            .filter((place) => isPicked(place.kind))
            .map((place) => ({ place, before: true })),
        ];
    const field = map.fieldAt(...toMap(sx, sy))?.id;
    let best = null;
    for (const item of list) {
      const [x, y] = toScreen(item.place.x, item.place.y);
      const close = isPicked(item.place.kind)
        ? sizeOf(item.place.kind) / 2 + 4
        : 8;
      // Beside a symbol, the field decides which of the two was meant.
      const reach = item.place.field === field ? Math.max(close, 22) : close;
      const far = Math.hypot(x - sx, y - sy);
      if (far < reach && (!best || far / reach < best.far)) {
        best = { ...item, far: far / reach };
      }
    }
    return best;
  }

  app.view = {
    raw: view,
    start,
    resize,
    invalidate,
    reveal,
    settle,
    toMap,
    placeAt,
    areaOf,
    beforeFrame: (run) => beforeFrame.push(run),
    isMoving: () => fingers.size > 0 || Boolean(glide),
    onTap: (run) => (onTap = run),
    setCurtain(x) {
      view.curtain = clamp(x, 0, view.width);
      invalidate();
    },
  };
})(globalThis.BeforeAfter);
