/**
 * Everything slow happens here: reading the file, finding the line, drawing
 * the stills. The page keeps no stretch in memory but the one it shows.
 *
 * In:  { op: "open", job, file } | { op: "open", job, demo: { density, missing, path } }
 *      { op: "ply" | "still" | "pick", ask, ... }
 * Out: { job, type: "progress" | "opened" | "print" | "walk" | "refused", ... }
 *      { ask, value }
 */
import { PackageError, buildDemoPackage, readPackage } from "../splat-viewer-shared/splat-demo-package.mjs";
import { STILL_FOV, estimateLine, firstView, makeLine, overviewPose, poseOf, stretchLimits } from "./hold.js";
import { paintStill, pickSpot } from "./paint.js";
import { parsePly, writePly } from "./ply.js";

const STILL = { w: 720, h: 540 };
/** The whole walk is drawn from at most this many splats. */
const WALK_SPLATS = 160_000;

let open = null;

/** The file as `readPackage` reads it, counting what has been read. */
function counted(blob, onRead) {
  const count = () =>
    new TransformStream({
      transform(chunk, out) {
        onRead(chunk.byteLength);
        out.enqueue(chunk);
      },
    });
  return {
    size: blob.size,
    slice: (from, to) => counted(blob.slice(from, to), onRead),
    stream: () => blob.stream().pipeThrough(count()),
    arrayBuffer: () => new Response(blob.stream().pipeThrough(count())).arrayBuffer(),
  };
}

/** Rows of the whole walk: each stretch between its own metres, near the
 *  line, thinned to a number a phone can draw. */
function walkSources(prints, line) {
  const kept = prints
    .filter((p) => p.ply !== null)
    .map((p) => {
      const rows = [];
      for (let i = 0; i < p.ply.count; i++) {
        const [x, y, z] = p.ply.points.subarray(i * 3, i * 3 + 3);
        const near = line.nearest(x, z, p.info.fromM, p.info.toM);
        if (near.d < 9.5 && y < line.at(near.s).p[1] + 3.5) rows.push(i);
      }
      return { ply: p.ply, rows };
    });
  const total = kept.reduce((n, k) => n + k.rows.length, 0);
  const step = Math.max(1, total / WALK_SPLATS);
  const sources = kept.map(({ ply, rows }) => ({
    ply,
    rows: Uint32Array.from({ length: Math.floor(rows.length / step) }, (_, i) => rows[Math.floor(i * step)]),
  }));
  return { sources, grow: Math.sqrt(step) };
}

async function openPackage({ job, file, demo }) {
  let pkg;
  if (file === undefined) {
    pkg = buildDemoPackage({ density: demo.density });
    if (!demo.path) pkg.path = null;
    for (const i of demo.missing) {
      Object.assign(pkg.stretches[i].info, { splat: null, verdict: "poor", reasons: ["the trainer stopped"] });
      pkg.stretches[i].ply = null;
    }
  } else {
    let read = 0;
    let told = 0;
    pkg = await readPackage(
      counted(file, (n) => {
        read += n;
        if (read - told < file.size / 100) return;
        told = read;
        postMessage({ job, type: "progress", part: Math.min(1, read / file.size) });
      }),
    );
  }
  const prints = pkg.stretches.map(({ info, ply }) => {
    if (ply === null) return { info, bytes: null, ply: null, damaged: false };
    try {
      return { info, bytes: ply, ply: parsePly(ply), damaged: false };
    } catch {
      return { info, bytes: null, ply: null, damaged: true };
    }
  });
  if (prints.every((p) => p.ply === null)) {
    throw new PackageError(prints.some((p) => p.damaged) ? "damaged" : "empty", "");
  }
  const line =
    pkg.path === null
      ? estimateLine(prints.map((p) => ({ ...p.info, points: p.ply?.points ?? null })))
      : makeLine(pkg.path);
  const limits = prints.map((p) =>
    p.ply === null ? null : stretchLimits(line, { ...p.info, points: p.ply.points }),
  );
  open = { job, prints, line, limits, sources: null };
  postMessage({
    job,
    type: "opened",
    walk: pkg.manifest.walk ?? null,
    points: line.points,
    guessed: pkg.path === null,
    stretches: prints.map((p, i) => ({ info: p.info, limits: limits[i], damaged: p.damaged })),
  });
  for (const [i, p] of prints.entries()) {
    if (open?.job !== job) return;
    if (p.ply !== null) {
      const pose = poseOf(line, firstView(limits[i]));
      const pixels = paintStill([{ ply: p.ply, rows: null }], pose, STILL_FOV, STILL.w, STILL.h);
      postMessage({ job, type: "print", index: i, still: { ...STILL, pixels } }, [pixels.buffer]);
    }
    await new Promise((go) => setTimeout(go));
  }
  if (open?.job !== job) return;
  const { sources, grow } = walkSources(prints, line);
  open.sources = sources;
  open.walkBytes = writePly(
    sources.flatMap(({ ply, rows }) => Array.from(rows, (i) => [ply, i])),
    grow,
  );
  // A small print is easier to read from a corner than from the side.
  const pose = overviewPose(line, 4 / 3, { yaw: -48, pitch: 6, zoom: 0.72, s: null });
  const pixels = paintStill(sources, pose, pose.fov, 480, 360);
  postMessage({ job, type: "walk", still: { w: 480, h: 360, pixels } }, [pixels.buffer]);
}

const answers = {
  ply({ at }) {
    const bytes = at === "walk" ? open.walkBytes : open.prints[at].bytes;
    return bytes.slice(0);
  },
  still({ at, pose, fov, w, h }) {
    const sources = at === "walk" ? open.sources : [{ ply: open.prints[at].ply, rows: null }];
    return { w, h, pixels: paintStill(sources, pose, fov, w, h) };
  },
  pick({ at, pose, fov, aspect, spot }) {
    return pickSpot(open.prints[at].ply.points, pose, fov, aspect, spot);
  },
};

onmessage = async ({ data }) => {
  if (data.op === "open") {
    try {
      await openPackage(data);
    } catch (error) {
      const kind = error instanceof PackageError ? error.kind : "damaged";
      postMessage({ job: data.job, type: "refused", kind });
    }
    return;
  }
  const value = answers[data.op](data);
  const move = value instanceof ArrayBuffer ? [value] : value?.pixels ? [value.pixels.buffer] : [];
  postMessage({ ask: data.ask, value }, move);
};
