/**
 * Writes the splat trainer's run log: it stands around the recording
 * reader, the window plan and the trainer, passes everything on unchanged,
 * and says what each did and how long it took. A run is judged from this
 * text alone, on devices nobody can look into, so it holds the settings,
 * the times, the speed as it goes and every reason for an ending - and no
 * name of a file, a photo or a place.
 *
 * @see run-recorder.ts.md
 */

import { formatFileSize } from "gps-plus-slam-app-framework/utils/format-file-size";

import type { RunGuardNote } from "gps-plus-slam-app-framework/utils/run-guard";
import type { TrainingEnd } from "./during-training.js";
import { trainedOn } from "./gpu-trainer.js";
import {
  type ReadProgress,
  SEVERAL_RECORDINGS,
  type SplatInputsRead,
} from "./recording-reader.js";
import type { LogLine, RunLog } from "./run-log.js";
import type {
  LinedUpNote,
  RunNote,
  TrainerAdapter,
  TrainOutcome,
  TrainProgress,
  TrainRequest,
  TrainStage,
  WindowTrainResult,
} from "./trainer-adapter.js";
import { runSettings, type VersionSettings } from "./sharper-settings.js";
import { PHONE_VALUES, type TrainerSettings } from "./trainer-defaults.js";
import type { SaveNote } from "./trainer-page-store.js";
import type { WindowPlanner } from "./window-plan.js";

const errorText = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

const seconds = (s: number): string => `${s.toFixed(1)} s`;

/** The values a run trains with, under the names the address gives them. */
export function settingsText(
  profile: "phone" | "computer",
  { first: s, sharper }: VersionSettings,
): string {
  const stepsOf = (v: TrainerSettings): string =>
    v.minIterations === v.maxIterations
      ? String(v.minIterations)
      : `${String(v.itersPerFrame)} a photo, ${String(v.minIterations)} to ${String(v.maxIterations)}`;
  const steps = `${stepsOf(s)}, sharper ${stepsOf(sharper)}`;
  return `settings: ${profile}; steps ${steps}, splats ${s.maxSplats === undefined ? "the library's own limit" : String(s.maxSplats)}, photomb ${String(s.targetMemoryBytes / 1e6)}, metres ${String(s.windowM)}, photos ${String(s.maxFrames)} (more are thinned), time limit ${String(s.deadlineS)} s`;
}

const FILE_LIKE = /\.(?:jpe?g|png|webp|avif|zip|json|txt|bin|ply)\b/i;

const isAddress = (word: string): boolean => /^(?:https?|blob):/.test(word);
const looksLikeName = (word: string): boolean =>
  !isAddress(word) && (word.includes("/") || FILE_LIKE.test(word));

/**
 * `text` without the names in `names` and without anything that looks like
 * a file or a folder path, spaces included where it stands in double
 * quotes; web addresses stay (the library's is one).
 */
export function withoutNames(text: string, names: readonly string[]): string {
  let out = text;
  for (const n of names) if (n !== "") out = out.split(n).join("[file]");
  return out
    .replace(/"([^"\n]*)"/g, (quoted, inside: string) =>
      looksLikeName(inside) ? '"[file]"' : quoted,
    )
    .replace(/[^\s"'()<>,;]+/g, (word) =>
      looksLikeName(word) ? "[file]" : word,
    );
}

/** Only trainer switches belong in the log. Decode before checking names,
 *  and discard the whole value if even part of it names a file. */
function switches(search: string, names: readonly string[]): string {
  const parts: string[] = [];
  for (const [key, value] of new URLSearchParams(search)) {
    if (
      key !== "trainer" &&
      key !== "positions" &&
      !Object.hasOwn(PHONE_VALUES, key)
    )
      continue;
    const safe = withoutNames(value, names);
    const shown =
      safe !== value || looksLikeName(value) || isAddress(value)
        ? "[file]"
        : /^(?:phone|gpu|exact|[0-9]+)$/.test(safe)
          ? safe
          : "[redacted]";
    parts.push(`${key}=${shown}`);
  }
  return parts.length === 0 ? "none" : `?${parts.join("&")}`;
}

/** How long one figure of the speed row covers, at least (ms). */
const RATE_EVERY_MS = 30_000;
/** A shorter rest at the end gives no figure of its own (ms). */
const RATE_REST_MS = 5_000;

/**
 * Steps a second for each half minute of a stretch, from the reports of
 * steps done. A figure ends at the first report past its half minute; one
 * that covers much more (the page was hidden) says how long.
 */
function speedRow(startMs: number) {
  const figures: string[] = [];
  let mark = { at: startMs, done: 0 };
  let last = mark;
  const close = (): void => {
    const s = (last.at - mark.at) / 1000;
    const rate = ((last.done - mark.done) / s).toFixed(1);
    figures.push(s > 45 ? `${rate} over ${String(Math.round(s))} s` : rate);
    mark = last;
  };
  return {
    add(at: number, done: number): void {
      last = { at, done };
      if (at - mark.at >= RATE_EVERY_MS) close();
    },
    end(): void {
      if (last.at - mark.at >= RATE_REST_MS) close();
    },
    /** Whole seconds from the start to the last report. */
    forS: (): number => Math.round((last.at - startMs) / 1000),
    text: (): string => (figures.length === 0 ? "-" : figures.join(" ")),
  };
}

const STAGE: Readonly<Record<TrainStage, string>> = {
  loading: "loading",
  "lining-up": "lining up the photos",
  preparing: "preparing the graphics card",
  training: "training",
  checking: "checking",
};

const ENDED: Readonly<Record<TrainOutcome, string>> = {
  finished: "finished",
  deadline: "ran out of time",
  "gpu-lost": "lost the graphics card",
  failed: "failed",
  cancelled: "was stopped",
};

/** What became of lining up the photos: used or not and why, WebAssembly, the
 *  seconds of each part, the photos, how far neighbours moved, the lens. */
function linedUpText(n: LinedUpNote, plain: (text: string) => string): string {
  const parts = [
    n.used
      ? `positions corrected in ${seconds(n.seconds)}: ${String(n.photos - n.carried)} of ${String(n.photos)} photos linked, ${String(n.carried)} carried along, ${String(n.heldOutLeft)} of them held out and not checked on`
      : `positions not corrected, trained on the recorded ones, after ${seconds(n.seconds)}: ${plain(n.why ?? "no reason given")}`,
  ];
  const { report, lens } = n;
  if (report !== null) {
    const s = report.seconds;
    parts.push(
      `WebAssembly ${report.webAssembly ? "yes" : "no"}`,
      `reading ${seconds(s.reading)}, points ${seconds(s.points)}, matching ${seconds(s.matching)}, solving ${seconds(s.solving)}, placing ${seconds(s.placing)}`,
    );
    if (report.steps !== null) {
      const { cm, degrees } = report.steps;
      parts.push(
        `neighbours moved by ${cm.median.toFixed(1)} cm and ${degrees.median.toFixed(2)} degrees in the middle, ${cm.p90.toFixed(1)} cm and ${degrees.p90.toFixed(2)} degrees at nine in ten, ${cm.largest.toFixed(1)} cm and ${degrees.largest.toFixed(2)} degrees at most`,
      );
    }
  }
  if (lens !== null) {
    parts.push(
      `lens fx ${lens.fx.toFixed(1)}, fy ${lens.fy.toFixed(1)}, cx ${lens.cx.toFixed(1)}, cy ${lens.cy.toFixed(1)}, k ${lens.k.toFixed(4)}, k2 ${lens.k2.toFixed(4)}`,
    );
  }
  return parts.join("; ");
}

/** One stretch's lines: what it trains on, how it gets there, its speed,
 *  and how it ended. */
function recordStretch(
  log: RunLog,
  now: () => number,
  request: TrainRequest,
  versions: VersionSettings,
) {
  const settings = runSettings(request, versions);
  const w = request.window;
  const could = w.window.train.length + (w.window.leftOut ?? 0);
  const used = trainedOn(w, settings.maxFrames).window;
  const train = used.train.length;
  const name = `stretch ${String(w.index + 1)}${request.version === "sharper" ? " sharper" : ""}`;
  log.line(
    `${name}, try ${String(request.attempt)}${request.lessMemory === true ? " with less memory" : ""}: ${String(Math.round(w.toM - w.fromM))} m, ${String(train)} photos to train on, ${String(used.holdouts.length)} held out, ${String(could - train)} left out; time limit ${String(settings.deadlineS * request.timeScale)} s`,
  );
  const steps: string[] = [];
  let stage: TrainStage | null = "loading";
  const way = log.line(`${name}: loading`);
  const showWay = (): void =>
    way.set(
      `${name}: ${[...steps, ...(stage === null ? [] : [`now ${STAGE[stage]}`])].join(", ")}`,
    );
  let speedLine: LogLine | null = null;
  let speed: ReturnType<typeof speedRow> | null = null;
  let done = 0;
  let planned: number | null = null;
  let splatsAtStart: number | null = null;
  let splats: number | null = null;
  let trainedS: number | null = null;
  let trainedAt: number | null = null;
  let lostWhy: string | null = null;

  const plain = (text: string): string =>
    withoutNames(
      text,
      request.inputs.captures.map((c) => c.entry),
    );
  const orUnknown = (n: number | null): string =>
    n === null ? "?" : String(n);

  const showSpeed = (): void => {
    const text = `${name}: ${String(done)} of ${orUnknown(planned)} steps${speed === null ? "" : ` after ${String(speed.forS())} s`}, ${orUnknown(splats)} splats; steps a second each half minute: ${speed?.text() ?? "-"}`;
    if (speedLine === null) speedLine = log.line(text);
    else speedLine.set(text);
  };
  const count = (n: {
    readonly done: number;
    readonly planned: number;
    readonly splats: number | null;
  }): void => {
    ({ done, planned } = n);
    splats = n.splats ?? splats;
  };

  const note = (n: RunNote): void => {
    switch (n.kind) {
      case "photos-read":
        steps.push(`photos read ${seconds(n.seconds)}`);
        return showWay();
      case "fewer-photos":
        steps.push(
          `the card holds only ${String(n.train)} photos to train on and ${String(n.heldOut)} held out`,
        );
        return showWay();
      case "lined-up":
        log.line(`${name}: ${linedUpText(n, plain)}`);
        return;
      case "positions-dropped":
        log.line(
          `${name}: corrected positions let go of, trained on the recorded ones: ${plain(n.reason)}`,
        );
        return;
      case "library":
        steps.push(`library loaded ${seconds(n.seconds)}`);
        return showWay();
      case "seeds":
        steps.push(`${String(n.count)} seeds ${seconds(n.seconds)}`);
        return showWay();
      case "prepared":
        steps.push(
          `graphics card prepared ${seconds(n.seconds)}`,
          `photos trained at ${n.photo === null ? "an unknown size" : `${String(n.photo.width)} x ${String(n.photo.height)}`}`,
        );
        splatsAtStart = n.splats;
        speed = speedRow(now());
        return showWay();
      case "steps":
        count(n);
        speed?.add(now(), n.done);
        return showSpeed();
      case "trained":
        count(n);
        trainedS = n.seconds;
        trainedAt = now();
        speed?.add(trainedAt, n.done);
        speed?.end();
        return showSpeed();
      case "gpu-error":
        log.line(
          `${name}: the graphics card reported an error: ${plain(n.reason)}`,
        );
        return;
      case "gpu-lost":
        lostWhy = n.reason;
        return;
    }
  };

  return {
    note,
    progress(p: TrainProgress): void {
      if (p.stage === stage) return;
      stage = p.stage;
      showWay();
    },
    end(r: Omit<WindowTrainResult, "ply" | "trainingS">): void {
      stage = null;
      showWay();
      const parts = [
        `${name} ${ENDED[r.outcome]}: ${String(done)} of ${orUnknown(planned)} steps${trainedS === null ? "" : ` in ${seconds(trainedS)}`}`,
        `${orUnknown(splatsAtStart)} splats at the start and ${orUnknown(splats)} at the end`,
      ];
      if (r.metrics !== null) {
        if (trainedAt !== null)
          parts.push(`checked in ${seconds((now() - trainedAt) / 1000)}`);
        parts.push(
          `held out ${r.metrics.heldOutDb === null ? "none" : `${r.metrics.heldOutDb.toFixed(1)} dB`}`,
          `at the camera ${r.metrics.atCameraDb.toFixed(1)} dB`,
        );
      }
      if (r.memoryRanOut === true) parts.push("memory ran out");
      const why = r.detail ?? lostWhy;
      if (why !== null) parts.push(`reason: ${plain(why)}`);
      log.line(parts.join(", "));
    },
  };
}

export interface RunRecorderDeps {
  readonly date: () => Date;
  readonly search: string;
  readonly log: RunLog;
  /** A clock in ms. */
  readonly now: () => number;
  readonly settings: VersionSettings;
  /** The battery in words, or null where the browser does not say. */
  readonly battery: () => Promise<string | null>;
  /** Holds the screen on and watches the page (`guardRun`). */
  readonly guard: (hooks: {
    readonly log: (line: string) => void;
    readonly note: (what: RunGuardNote) => void;
  }) => { readonly wasHidden: () => boolean; readonly end: () => void };
  /** Whether the browser has a screen wake lock at all. */
  readonly hasWakeLock: boolean;
}

const GUARD_WORDS: Readonly<Record<RunGuardNote, string>> = {
  held: "wake lock held",
  released: "wake lock let go by the browser",
  hidden: "page hidden",
  visible: "page visible again",
};

const END_WORDS: Readonly<Record<TrainingEnd, string>> = {
  done: "every stretch is through",
  stopped: "stopped by hand",
  waiting: "the next stretch waits for the stop question",
  left: "the page was left",
};

export function createRunRecorder(deps: RunRecorderDeps) {
  const { log, now, settings } = deps;

  const batteryLine = async (when: string): Promise<void> => {
    const text = await deps.battery();
    log.line(`${text ?? "battery unknown"} at the ${when}`);
  };

  /** The size of the file being saved, once it is made. */
  let saveSize: string | null = null;

  return {
    /** `read`, with its size, time and outcome; a new log for each. */
    reader:
      (
        read: (
          file: Blob,
          onProgress: ReadProgress,
        ) => Promise<SplatInputsRead>,
      ) =>
      async (
        file: Blob,
        onProgress: ReadProgress,
      ): Promise<SplatInputsRead> => {
        const t0 = now();
        const names = file instanceof File ? [file.name] : [];
        log.begin([
          `started: ${deps.date().toString().split(" (")[0]}`,
          `switches: ${switches(deps.search, names)}`,
        ]);
        log.line(`reading a zip of ${formatFileSize(file.size)}`);
        const refused = (reason: string): void => {
          // This one lists the zip's folders, which can name places.
          const said = reason.startsWith(SEVERAL_RECORDINGS)
            ? SEVERAL_RECORDINGS
            : withoutNames(reason, names);
          log.line(
            `recording refused after ${seconds((now() - t0) / 1000)}: ${said}`,
          );
        };
        try {
          const r = await read(file, onProgress);
          if (r.kind === "refused") refused(r.reason);
          else {
            const c = r.inputs.census;
            log.line(
              `zip read in ${seconds((now() - t0) / 1000)}: ${String(c.frames)} photos of ${String(c.frameWidth)} x ${String(c.frameHeight)} over ${String(Math.round(c.pathM))} m (${String(c.skippedFrames)} missing, ${String(c.otherSizeFrames)} of another size), ${String(c.depthSamples)} depth readings`,
            );
          }
          return r;
        } catch (err) {
          refused(errorText(err));
          throw err;
        }
      },

    /** `plan`, with what it made of the walk or why it could not. */
    planner:
      (plan: WindowPlanner): WindowPlanner =>
      (input) => {
        let planned: ReturnType<WindowPlanner>;
        try {
          planned = plan(input);
        } catch (err) {
          log.line(
            `planning the stretches failed: ${withoutNames(errorText(err), [])}`,
          );
          throw err;
        }
        const left = planned.reduce((n, p) => n + (p.window.leftOut ?? 0), 0);
        log.line(
          `stretches planned: ${String(planned.length)}, photos left out of training: ${String(left)}`,
        );
        return planned;
      },

    trainer: (adapter: TrainerAdapter): TrainerAdapter => ({
      ...adapter,
      async trainWindow(request, events, signal) {
        const stretch = recordStretch(log, now, request, settings);
        try {
          const r = await adapter.trainWindow(
            request,
            {
              onProgress(p) {
                stretch.progress(p);
                events.onProgress(p);
              },
              onPreview: (picture) => events.onPreview(picture),
              onNote(n) {
                stretch.note(n);
                events.onNote?.(n);
              },
            },
            signal,
          );
          stretch.end(r);
          return r;
        } catch (err) {
          stretch.end({
            outcome: "failed",
            metrics: null,
            detail: errorText(err),
          });
          throw err;
        }
      },
    }),

    /** The store's `onSave`: that a save begins, its size, how it ended. */
    saving(note: SaveNote): void {
      switch (note.kind) {
        case "started":
          saveSize = null;
          log.line("saving begins");
          return;
        case "packed":
          saveSize = formatFileSize(note.bytes);
          log.line(`the file to save is ${saveSize}`);
          return;
        case "saved":
          log.line(
            `${note.download === true ? "download started" : "saved"}, ${saveSize ?? "size unknown"}`,
          );
          return;
        case "cancelled":
          log.line("saving cancelled");
          return;
        case "failed":
          log.line(
            `saving failed${saveSize === null ? " before the file was made" : `, ${saveSize}`}: ${withoutNames(note.message, note.names)}`,
          );
      }
    },

    /** The start of `duringTraining`: the guard and the battery. */
    training(): (why: TrainingEnd) => void {
      log.line("training starts");
      void batteryLine("start");
      let held = false;
      if (!deps.hasWakeLock)
        log.line("this browser has no wake lock: keep the screen on by hand");
      const guard = deps.guard({
        log: (line) => log.line(line),
        note: (what) => {
          if (what === "held" || what === "released") held = what === "held";
          log.line(GUARD_WORDS[what]);
        },
      });
      return (why) => {
        log.line(
          `training ended: ${END_WORDS[why]}; page hidden while training: ${guard.wasHidden() ? "yes" : "no"}; wake lock held at the end: ${held ? "yes" : "no"}`,
        );
        guard.end();
        void batteryLine("end");
      };
    },
  };
}
