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
  describeResult,
  asksForRepeat,
  isComplete,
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
import {
  answered,
  createTheaterCheckStore,
  failureAdded,
  isDone,
  newestRun,
  runAdded,
  statusChanged,
  stepShown,
} from "./theater-check-store";

export interface TheaterCheckDeps {
  readonly hardware?: CheckHardware;
  readonly storage?: PageStorage;
  readonly share?: ShareOrDownloadDeps;
  readonly now?: () => Date;
}

function errorText(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  return error.name === "NotAllowedError"
    ? "The phone or the browser did not allow it."
    : error.message;
}

type PageStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * The browser's storage. A browser that forbids it throws on the look at
 * it; then one that keeps nothing, so the page warns before it is closed.
 */
function browserStorage(doc: Document): PageStorage {
  try {
    return doc.defaultView!.localStorage;
  } catch {
    return {
      getItem: () => null,
      setItem() {
        throw new Error("The browser forbids its storage.");
      },
    };
  }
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
  const store = createTheaterCheckStore(deps.storage ?? browserStorage(doc));
  const shares = prefersFileShare(JSON_FILE_TYPE, deps.share);

  // Ends the AR run that is open; not state, only its handle.
  let abort: AbortController | null = null;

  const current = (): Step =>
    STEPS.find((step) => step.id === store.getState().step)!;
  const isBusy = (): boolean => store.getState().status.state === "busy";
  const newest = (id: StepId) => newestRun(store.getState(), id);

  const el = (tag: string, text: string): HTMLElement => {
    const element = doc.createElement(tag);
    element.textContent = text;
    return element;
  };

  function renderStatus(): void {
    const { text, state } = store.getState().status;
    status.textContent = text;
    status.dataset["state"] = state;
    status.setAttribute("role", state === "error" ? "alert" : "status");
  }

  function renderSteps(): void {
    steps.replaceChildren(
      ...STEPS.map((step, i) => {
        const done = isDone(store.getState().runs, step.id);
        const chip = el(
          "button",
          `${i + 1}${done ? " ✓" : ""}`,
        ) as HTMLButtonElement;
        chip.type = "button";
        chip.disabled = isBusy();
        chip.setAttribute(
          "aria-label",
          `Step ${i + 1}: ${step.title}${done ? " (done)" : ""}`,
        );
        if (step === current()) chip.setAttribute("aria-current", "step");
        chip.addEventListener("click", () =>
          store.dispatch(stepShown(step.id)),
        );
        return chip;
      }),
    );
  }

  function renderQuestion(): void {
    const step = current();
    const run = newest(step.id);
    question.hidden = step.question === undefined || run === undefined;
    if (step.question === undefined || run === undefined) return;
    question.replaceChildren(
      el("p", step.question.text),
      ...step.question.answers.map((answer) => {
        const button = el("button", answer) as HTMLButtonElement;
        button.type = "button";
        button.disabled = isBusy();
        button.setAttribute("aria-pressed", String(run.answer === answer));
        button.addEventListener("click", () => {
          store.dispatch(answered({ step: run.step, answer }));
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
            : !isComplete(run.result)
              ? "not complete, please repeat it"
              : asksForRepeat(run.result)
                ? "done, but please repeat it"
                : step.question !== undefined && run.answer === null
                  ? "done, its question is not answered"
                  : "done";
        return `Step ${STEPS.indexOf(step) + 1}, ${step.title}: ${state}`;
      },
    );
  }

  function renderResult(): void {
    const { id } = current();
    const run = newest(id);
    const lines =
      id === "file"
        ? fileLines()
        : run === undefined
          ? []
          : describeResult(run.result);
    result.replaceChildren(...lines.map((line) => el("li", line)));
  }

  function renderButtons(): void {
    const step = current();
    const busy = isBusy();
    const isFile = step.id === "file";
    const { runs, failures } = store.getState();
    startButton.disabled =
      busy || (isFile && runs.length === 0 && failures.length === 0);
    startButton.textContent = busy
      ? "Please wait ..."
      : isFile
        ? shares
          ? "Share the results file"
          : "Save the results file"
        : newest(step.id) !== undefined
          ? "Do this step again"
          : step.start;
    next.disabled = busy;
    next.hidden = step === STEPS.at(-1);
  }

  function render(): void {
    const step = current();
    const number = STEPS.indexOf(step) + 1;
    progress.textContent = `Step ${number} of ${STEPS.length}, about ${step.time}${step.optional ? ", optional" : ""}`;
    title.textContent = step.title;
    todo.replaceChildren(...step.todo.map((text) => el("li", text)));
    trouble.replaceChildren(...step.trouble.map((text) => el("li", text)));
    renderSteps();
    renderStatus();
    renderButtons();
    renderResult();
    renderQuestion();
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
          store.dispatch(
            statusChanged({
              text: "Working out the numbers ...",
              state: "busy",
            }),
          );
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
    speaker: () =>
      hardware.runLatency(knownInputShiftMs(store.getState().runs)),
    bluetooth: () =>
      hardware.runLatency(knownInputShiftMs(store.getState().runs)),
    wired: () => hardware.runLatency(knownInputShiftMs(store.getState().runs)),
  };

  async function exportFile(): Promise<string> {
    const at = now();
    const text = resultsText(await hardware.device(), store.getState(), at);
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
    store.dispatch(
      runAdded({
        step: id,
        at: now().toISOString(),
        result: await measure[id](),
        answer: null,
      }),
    );
    return store.getState().saved
      ? "Done. The numbers are kept on this phone."
      : "Done. Do not close this page before you have sent the file: the phone could not keep the numbers.";
  }

  startButton.addEventListener("click", () => {
    if (isBusy()) return;
    const { id } = current();
    store.dispatch(
      statusChanged({
        text: id === "file" ? "Writing the file ..." : "Running ...",
        state: "busy",
      }),
    );
    void perform(id).then(
      (text) => store.dispatch(statusChanged({ text, state: "done" })),
      (error: unknown) => {
        const { name, message } =
          error instanceof Error
            ? error
            : { name: "unknown", message: String(error) };
        store.dispatch(
          failureAdded({ step: id, at: now().toISOString(), name, message }),
        );
        store.dispatch(
          statusChanged({
            text: `It did not work: ${errorText(error)} See "If it does not work" below.`,
            state: "error",
          }),
        );
      },
    );
  });
  next.addEventListener("click", () => {
    const following = STEPS[STEPS.indexOf(current()) + 1];
    if (following !== undefined) store.dispatch(stepShown(following.id));
  });
  stop.addEventListener("click", () => {
    stop.disabled = true;
    abort?.abort();
  });

  store.subscribe(render);
  render();
}
