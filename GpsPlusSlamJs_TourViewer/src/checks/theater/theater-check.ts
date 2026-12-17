/**
 * The page `theater-check.html`: one step on screen at a time, each with its
 * button, its result in plain words, and at the end one file with all
 * numbers. What the steps do on the phone is in `check-runs.ts`.
 *
 * Sidecar: `theater-check.ts.md`.
 */

import {
  JSON_FILE_TYPE,
  prefersFileShare,
  shareOrDownloadBlob,
  type ShareOrDownloadDeps,
} from "gps-plus-slam-app-framework/storage";
import type { ScriptPosition } from "./ar-script";
import {
  createRunStore,
  describeResult,
  endedEarly,
  knownInputShiftMs,
  resultsFileName,
  resultsText,
  type MeasuredStep,
  type StepResult,
} from "./check-results";
import {
  createCheckHardware,
  type CheckHardware,
  type RunUi,
} from "./check-runs";
import { STEPS, type Step, type StepId } from "./check-steps";

export interface TheaterCheckDeps {
  readonly hardware?: CheckHardware;
  readonly storage?: Pick<Storage, "getItem" | "setItem">;
  readonly share?: ShareOrDownloadDeps;
  readonly now?: () => Date;
}

function errorText(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.name === "NotAllowedError"
    ? "The phone or the browser did not allow it."
    : error.message;
}

export function startTheaterCheck(
  doc: Document,
  deps: TheaterCheckDeps = {},
): void {
  const byId = <T extends HTMLElement>(id: string): T => {
    const element = doc.getElementById(id);
    if (element === null) throw new Error(`theater-check: no #${id}`);
    return element as T;
  };
  const steps = byId("steps");
  const progress = byId("progress");
  const title = byId("title");
  const todo = byId("todo");
  const startButton = byId<HTMLButtonElement>("start");
  const status = byId("status");
  const result = byId("result");
  const question = byId("question");
  const trouble = byId("trouble-list");
  const next = byId<HTMLButtonElement>("next");
  const overlay = byId("ar-overlay");
  const prompt = byId("ar-prompt");
  const countdown = byId("ar-countdown");
  const stop = byId<HTMLButtonElement>("ar-stop");

  const hardware = deps.hardware ?? createCheckHardware(overlay);
  const now = deps.now ?? (() => new Date());
  const store = createRunStore(deps.storage ?? doc.defaultView!.localStorage);
  const shares = prefersFileShare(JSON_FILE_TYPE, deps.share);

  let current: Step = STEPS[0]!;
  let busy = false;
  let abort: AbortController | null = null;

  const newest = (id: StepId) =>
    store.runs.filter((run) => run.step === id).at(-1);

  const el = (tag: string, text: string): HTMLElement => {
    const element = doc.createElement(tag);
    element.textContent = text;
    return element;
  };

  const say = (text: string, state: "idle" | "busy" | "done" | "error") => {
    status.textContent = text;
    status.dataset["state"] = state;
    status.setAttribute("role", state === "error" ? "alert" : "status");
  };

  function renderSteps(): void {
    steps.replaceChildren(
      ...STEPS.map((step, i) => {
        const done = newest(step.id) !== undefined;
        const chip = el(
          "button",
          `${i + 1}${done ? " ✓" : ""}`,
        ) as HTMLButtonElement;
        chip.type = "button";
        chip.disabled = busy;
        chip.setAttribute(
          "aria-label",
          `Step ${i + 1}: ${step.title}${done ? " (done)" : ""}`,
        );
        if (step === current) chip.setAttribute("aria-current", "step");
        chip.addEventListener("click", () => show(step));
        return chip;
      }),
    );
  }

  function renderQuestion(): void {
    const run = newest(current.id);
    question.hidden = current.question === undefined || run === undefined;
    if (current.question === undefined || run === undefined) return;
    question.replaceChildren(
      el("p", current.question.text),
      ...current.question.answers.map((answer) => {
        const button = el("button", answer) as HTMLButtonElement;
        button.type = "button";
        button.disabled = busy;
        button.setAttribute("aria-pressed", String(run.answer === answer));
        button.addEventListener("click", () => {
          store.answer(run.step, answer);
          renderQuestion();
        });
        return button;
      }),
    );
  }

  /** What the file will hold, one line per measured step. */
  function fileLines(): string[] {
    return STEPS.filter((s) => s.id !== "prepare" && s.id !== "file").map(
      (step) => {
        const run = newest(step.id);
        const state =
          run === undefined
            ? step.optional
              ? "not done (optional)"
              : "not done"
            : endedEarly(run.result)
              ? "ended early, please repeat it"
              : step.question !== undefined && run.answer === null
                ? "done, its question is not answered"
                : "done";
        return `Step ${STEPS.indexOf(step) + 1}, ${step.title}: ${state}`;
      },
    );
  }

  function renderResult(): void {
    const run = newest(current.id);
    const lines =
      current.id === "file"
        ? fileLines()
        : run === undefined
          ? []
          : describeResult(run.result);
    result.replaceChildren(...lines.map((line) => el("li", line)));
  }

  function renderButtons(): void {
    const again = current.id !== "file" && newest(current.id) !== undefined;
    startButton.disabled =
      busy || (current.id === "file" && store.runs.length === 0);
    startButton.textContent = busy
      ? "Please wait ..."
      : current.id === "file"
        ? shares
          ? "Share the results file"
          : "Save the results file"
        : again
          ? "Do this step again"
          : current.start;
    next.disabled = busy;
    next.hidden = current === STEPS.at(-1);
  }

  function render(): void {
    const number = STEPS.indexOf(current) + 1;
    progress.textContent = `Step ${number} of ${STEPS.length}, about ${current.time}${current.optional ? ", optional" : ""}`;
    title.textContent = current.title;
    todo.replaceChildren(...current.todo.map((text) => el("li", text)));
    trouble.replaceChildren(...current.trouble.map((text) => el("li", text)));
    renderSteps();
    renderButtons();
    renderResult();
    renderQuestion();
  }

  function show(step: Step): void {
    current = step;
    say("", "idle");
    render();
  }

  function tick(position: ScriptPosition | null): void {
    const text =
      position?.segment.title ??
      "Point the phone at the floor and move it slowly.";
    const left =
      position === null ? "" : String(Math.ceil(position.leftMs / 1000));
    // Once a second at most: this runs on every frame being measured.
    if (prompt.textContent !== text) prompt.textContent = text;
    if (countdown.textContent !== left) countdown.textContent = left;
  }

  async function inAr(
    run: (ui: RunUi) => Promise<StepResult>,
  ): Promise<StepResult> {
    abort = new AbortController();
    prompt.textContent = "Starting AR ...";
    countdown.textContent = "";
    stop.disabled = false;
    overlay.hidden = false;
    try {
      return await run({
        signal: abort.signal,
        onTick: tick,
        onAnalysing() {
          overlay.hidden = true;
          say("Working out the numbers ...", "busy");
        },
      });
    } finally {
      overlay.hidden = true;
      abort = null;
    }
  }

  const measure: Readonly<Record<MeasuredStep, () => Promise<StepResult>>> = {
    "mic-on": () => inAr((ui) => hardware.runMic(true, ui)),
    "mic-off": () => inAr((ui) => hardware.runMic(false, ui)),
    swings: () => inAr((ui) => hardware.runSwings(ui)),
    speaker: () => hardware.runLatency(knownInputShiftMs(store.runs)),
    bluetooth: () => hardware.runLatency(knownInputShiftMs(store.runs)),
    wired: () => hardware.runLatency(knownInputShiftMs(store.runs)),
  };

  async function exportFile(): Promise<string> {
    const at = now();
    const text = resultsText(await hardware.device(), store.runs, at);
    const { delivered, route } = await shareOrDownloadBlob(
      new Blob([text], { type: JSON_FILE_TYPE.mimeType }),
      resultsFileName(at),
      JSON_FILE_TYPE,
      deps.share,
    );
    if (!delivered) throw new Error("No file left the page.");
    return route === "share"
      ? "The file was shared."
      : "The file is in your downloads.";
  }

  /** Does the current step and returns what to say when it worked. */
  async function perform(id: StepId): Promise<string> {
    if (id === "file") return exportFile();
    if (id === "prepare") {
      const { arSupported } = await hardware.prepare();
      if (!arSupported) throw new Error("This browser cannot start AR.");
      return "Ready. Remember how loud the tones were, then press Next step.";
    }
    const kept = store.add({
      step: id,
      at: now().toISOString(),
      result: await measure[id](),
      answer: null,
    });
    return kept
      ? "Done. The numbers are kept on this phone."
      : "Done. Do not close this page before you have sent the file: the phone could not keep the numbers.";
  }

  startButton.addEventListener("click", () => {
    const step = current;
    if (busy) return;
    busy = true;
    say(step.id === "file" ? "Writing the file ..." : "Running ...", "busy");
    render();
    void perform(step.id)
      .then(
        (text) => say(text, "done"),
        (error: unknown) =>
          say(
            `It did not work: ${errorText(error)} See "If it does not work" below.`,
            "error",
          ),
      )
      .finally(() => {
        busy = false;
        render();
      });
  });
  next.addEventListener("click", () => {
    const following = STEPS[STEPS.indexOf(current) + 1];
    if (following !== undefined) show(following);
  });
  stop.addEventListener("click", () => {
    stop.disabled = true;
    abort?.abort();
  });

  // After a reload: on with the first step that has no result.
  const unfinished = STEPS.find(
    (s) => s.id !== "prepare" && !s.optional && newest(s.id) === undefined,
  );
  show(store.runs.length === 0 ? STEPS[0]! : (unfinished ?? STEPS[0]!));
}
