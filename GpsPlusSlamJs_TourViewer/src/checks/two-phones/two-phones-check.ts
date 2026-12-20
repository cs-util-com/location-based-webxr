/**
 * The page `two-phones-check.html`: one step on screen at a time, drawn
 * from the store. What happens on the phone is in `phone-pair.ts`.
 *
 * Sidecar: `two-phones-check.ts.md`.
 */

import {
  JSON_FILE_TYPE,
  prefersFileShare,
  type ShareOrDownloadDeps,
} from "gps-plus-slam-app-framework/storage";

import { deviceFacts, type DeviceFacts } from "../device-facts";
import { linkQrSvg } from "../../link-qr";
import { createCameraControl } from "../feature-match/camera-control";
import {
  browserStorage,
  drawKeepingFocus,
  errorText,
  failureOf,
  shareResults,
  type PageStorage,
} from "../step-page";
import {
  describeCount,
  describeFile,
  describeLock,
  describeRound,
  hasOpened,
  isCounted,
  isLongEnough,
  resultsFileName,
  resultsText,
  type Round,
} from "./check-results";
import {
  CHANGES,
  CONNECT_QUESTION,
  COUNT_TIMES,
  LOCK_TIMES,
  NETWORKS,
  PROBE_QUESTION,
  ROLES,
  STEPS,
  type Choice,
  type Step,
} from "./check-steps";
import { createCodeReader, loadScriptDecoder, scanCodes } from "./code-scanner";
import { keepOffline } from "./offline-copy";
import type { PairingRole } from "./pairing-code";
import {
  createPhonePair,
  isLinked,
  probeAddress,
  type PhonePairDeps,
} from "./phone-pair";
import {
  createTwoPhonesStore,
  failureAdded,
  liveRound,
  roundReplaced,
  setupChanged,
  statusChanged,
  stepShown,
  type Pairing,
} from "./two-phones-store";

export interface TwoPhonesCheckDeps {
  /** Replaces the camera, the link and the worker in a test. */
  readonly phone?: Partial<Omit<PhonePairDeps, "store">>;
  readonly device?: () => Promise<DeviceFacts>;
  readonly storage?: PageStorage;
  readonly share?: ShareOrDownloadDeps;
  readonly now?: () => Date;
}

/** What to do in the connect step, by who shows first and how far it is. */
const CONNECT_TODO: Readonly<
  Record<PairingRole, Partial<Record<Pairing["phase"], readonly string[]>>>
> = {
  offer: {
    idle: [
      "Have the other phone ready in step 3 too, with I scan first chosen.",
      "Press the button. This phone then shows a code.",
    ],
    making: ["One moment, the code is being made."],
    show: [
      "Scan this code with the other phone.",
      "The other phone then shows a code of its own. Press the button here and scan it.",
    ],
    scan: ["Point this phone at the code on the other phone."],
    waiting: ["Wait up to 30 seconds."],
  },
  answer: {
    idle: [
      "The other phone shows its code first.",
      "Press the button, then point this phone at that code.",
    ],
    making: ["One moment."],
    scan: ["Point this phone at the code on the other phone."],
    show: [
      "On the other phone, press Scan the other phone's code, and point it at this code.",
      "The link then opens by itself.",
    ],
  },
};

function cameraOf(video: HTMLVideoElement): PhonePairDeps["camera"] {
  const control = createCameraControl(video, {
    getUserMedia: (constraints) =>
      navigator.mediaDevices.getUserMedia(constraints),
    log: () => undefined,
    fail: () => undefined,
    changed: () => undefined,
  });
  return {
    start: async () => (await control.start()) === "on",
    stop: control.stop,
  };
}

export function startTwoPhonesCheck(
  doc: Document,
  deps: TwoPhonesCheckDeps = {},
): void {
  const byId = <T extends HTMLElement>(id: string): T => {
    const element = doc.getElementById(id);
    if (element === null) throw new Error(`two-phones-check: no #${id}`);
    return element as T;
  };
  const start = byId<HTMLButtonElement>("start");
  const next = byId<HTMLButtonElement>("next");
  const over = byId<HTMLButtonElement>("over");
  const stop = byId<HTMLButtonElement>("stop");
  const probe = byId<HTMLButtonElement>("probe");
  const video = byId<HTMLVideoElement>("camera");
  const codeImage = byId<HTMLImageElement>("code");
  const codeText = byId<HTMLTextAreaElement>("code-text");
  const paste = byId<HTMLTextAreaElement>("paste");

  const now = deps.now ?? (() => new Date());
  const store = createTwoPhonesStore(deps.storage ?? browserStorage(doc));
  const shares = prefersFileShare(JSON_FILE_TYPE, deps.share);
  const read = createCodeReader();
  const phone = createPhonePair({
    camera: cameraOf(video),
    scan: (onText, signal) => scanCodes(video, read, onText, signal),
    async keepOffline() {
      // First loaded, then kept: outdoors it may be the only decoder.
      await loadScriptDecoder();
      await keepOffline();
    },
    guard: { doc, wakeLock: doc.defaultView?.navigator.wakeLock },
    now,
    ...deps.phone,
    store,
  });

  const current = (): Step =>
    STEPS.find((step) => step.id === store.getState().step)!;
  const isBusy = (): boolean => store.getState().status.state === "busy";
  const say = (text: string, state: "busy" | "done" | "error"): void =>
    void store.dispatch(statusChanged({ text, state }));

  const el = (tag: string, text: string): HTMLElement => {
    const element = doc.createElement(tag);
    element.textContent = text;
    return element;
  };
  const buttonOf = (text: string, onClick: () => void): HTMLButtonElement => {
    const button = el("button", text) as HTMLButtonElement;
    button.type = "button";
    button.disabled = isBusy();
    button.addEventListener("click", onClick);
    return button;
  };
  const listOf = (id: string, lines: readonly string[]): void =>
    byId(id).replaceChildren(...lines.map((line) => el("li", line)));

  function renderSteps(): void {
    const { preparations, rounds, setup } = store.getState();
    const done: Partial<Record<Step["id"], boolean>> = {
      ready: preparations.at(-1)?.notKept === null,
      setup: setup.role !== null && setup.network !== null,
      connect: rounds.some(hasOpened),
      count: rounds.some((r) => r.counts.some(isCounted)),
      lock: rounds.some((r) => r.locks.some(isLongEnough)),
    };
    byId("steps").replaceChildren(
      ...STEPS.map((step, i) => {
        const isDone = done[step.id] === true;
        const chip = buttonOf(`${i + 1}${isDone ? " ✓" : ""}`, () =>
          store.dispatch(stepShown(step.id)),
        );
        chip.setAttribute(
          "aria-label",
          `Step ${i + 1}: ${step.title}${isDone ? " (done)" : ""}`,
        );
        if (step === current()) chip.setAttribute("aria-current", "step");
        return chip;
      }),
    );
  }

  function choiceOf(
    question: string,
    choices: readonly Choice[],
    chosen: string | null,
    onChoice: (value: string) => void,
  ): HTMLElement {
    const group = doc.createElement("div");
    group.className = "choice";
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", question);
    group.append(
      el("p", question),
      ...choices.map(({ value, label }) => {
        const button = buttonOf(label, () => onChoice(value));
        button.setAttribute("aria-pressed", String(value === chosen));
        return button;
      }),
    );
    return group;
  }

  function renderSetup(): void {
    const { setup, step } = store.getState();
    byId("setup").replaceChildren(
      ...(step !== "setup"
        ? []
        : [
            choiceOf(
              "Who shows the first code? Choose the other one on the other phone.",
              ROLES,
              setup.role,
              (role) =>
                store.dispatch(setupChanged({ role: role as PairingRole })),
            ),
            choiceOf(
              "Which network joins the phones?",
              NETWORKS,
              setup.network,
              (network) => store.dispatch(setupChanged({ network })),
            ),
            choiceOf(
              "What is different this time? Begin with Nothing.",
              CHANGES,
              setup.change,
              (change) => store.dispatch(setupChanged({ change })),
            ),
          ]),
    );
  }

  let drawn: string | null = null;
  function renderPairing(): void {
    const { step, pairing } = store.getState();
    const { phase, code } = pairing;
    const here = step === "connect";
    const shown = here && phase === "show" ? code : null;
    const scans = here && phase === "scan";
    const camera = liveRound(store.getState())?.camera;
    codeImage.hidden = shown === null;
    if (shown !== null && shown !== drawn) {
      drawn = shown;
      codeText.value = shown;
      codeImage.src = `data:image/svg+xml,${encodeURIComponent(linkQrSvg(shown))}`;
    }
    video.hidden = !scans || camera !== "allowed";
    byId("as-text").hidden = shown === null && !scans;
    byId("own-text").hidden = shown === null;
    byId("other-text").hidden = !scans;
    over.hidden = !here || phase === "idle";
    over.disabled = isBusy();
  }

  /** The round the connect step talks about: this visit's, else the last. */
  const roundShown = (): Round | undefined =>
    liveRound(store.getState()) ?? store.getState().rounds.at(-1);

  function todoOf(step: Step): readonly string[] {
    const { setup, pairing } = store.getState();
    if (step.id !== "connect") return step.todo;
    if (setup.role === null || setup.network === null) {
      return ["First choose in step 2 what is true for this phone."];
    }
    return CONNECT_TODO[setup.role][pairing.phase] ?? [];
  }

  function resultLines(id: Step["id"]): readonly string[] {
    const state = store.getState();
    const live = liveRound(state);
    if (id === "ready") {
      return state.preparations.at(-1)?.camera === "refused"
        ? ["The camera is not allowed."]
        : [];
    }
    if (id === "file") return describeFile(state);
    if (id === "connect") {
      const round = roundShown();
      // While a code is on screen there is nothing to tell yet.
      const quiet = !["idle", "over"].includes(state.pairing.phase);
      if (round === undefined || quiet) return [];
      return live === undefined
        ? [
            "This page was closed since the last try. Start over on both phones.",
          ]
        : describeRound(round);
    }
    if (id === "setup") return [];
    if (live === undefined || !hasOpened(live)) {
      return ["The phones are not connected. Do step 3 first."];
    }
    const lost = isLinked(live) ? [] : [describeRound(live)[0]!];
    return [
      ...lost,
      ...(id === "count"
        ? live.counts.map((c) => describeCount(c.numbers))
        : live.locks.map(describeLock)),
    ];
  }

  function renderTimes(): void {
    const { step } = store.getState();
    const live = liveRound(store.getState());
    const times =
      step === "count" ? COUNT_TIMES : step === "lock" ? LOCK_TIMES : [];
    byId("times").replaceChildren(
      ...times.map(({ ms, label }) => {
        const words = step === "count" ? "Count for" : "Lock for";
        const button = buttonOf(
          `${words} ${label}`,
          () => void (step === "count" ? phone.count(ms) : phone.lock(ms)),
        );
        button.disabled ||= !isLinked(live);
        return button;
      }),
    );
    stop.hidden = !isBusy() || times.length === 0;
  }

  function renderQuestion(): void {
    const { step, pairing } = store.getState();
    const round = liveRound(store.getState());
    const box = byId("question");
    const ask =
      step !== "connect" || pairing.phase !== "over" || round === undefined
        ? null
        : round.probe !== null
          ? ({ ...PROBE_QUESTION, key: "probeAnswer" } as const)
          : ({ ...CONNECT_QUESTION, key: "connectAnswer" } as const);
    box.hidden = ask === null;
    const canProbe =
      step === "connect" &&
      round?.link.state === "failed" &&
      probeAddress(round) !== null;
    probe.hidden = !canProbe;
    probe.disabled = isBusy();
    if (ask === null || round === undefined) return;
    box.replaceChildren(
      el("p", ask.text),
      ...ask.answers.map((answer) => {
        const button = buttonOf(answer, () =>
          store.dispatch(roundReplaced({ ...round, [ask.key]: answer })),
        );
        button.setAttribute("aria-pressed", String(round[ask.key] === answer));
        return button;
      }),
    );
  }

  /** The step's one main button: its words, or none. */
  function startText(): string | null {
    const { step, setup, pairing, preparations } = store.getState();
    if (step === "file") {
      return shares ? "Share the results file" : "Save the results file";
    }
    if (step === "ready") {
      return preparations.length === 0 ? "Get ready" : "Do this step again";
    }
    if (step !== "connect") return null;
    if (pairing.phase === "idle") {
      return setup.role === "answer" ? "Scan the first code" : "Show my code";
    }
    return pairing.phase === "show" && setup.role === "offer"
      ? "Scan the other phone's code"
      : null;
  }

  function renderButtons(): void {
    const { step, setup, rounds, failures, preparations } = store.getState();
    const text = startText();
    start.hidden = text === null;
    start.textContent = isBusy() ? "Please wait ..." : text;
    start.disabled =
      isBusy() ||
      (step === "connect" && (setup.role === null || setup.network === null)) ||
      (step === "file" &&
        rounds.length + failures.length + preparations.length === 0);
    next.hidden = current() === STEPS.at(-1);
    next.disabled = isBusy();
  }

  function render(): void {
    const step = current();
    const { status, saved } = store.getState();
    // In between, the code and the camera need the room on the screen.
    byId("about").hidden = step.id !== "ready" && step.id !== "file";
    byId("progress").textContent =
      `Step ${STEPS.indexOf(step) + 1} of ${STEPS.length}, about ${step.time}`;
    byId("title").textContent = step.title;
    listOf("todo", todoOf(step));
    listOf("trouble-list", step.trouble);
    const line = byId("status");
    line.textContent = status.text;
    line.dataset["state"] = status.state;
    line.setAttribute("role", status.state === "error" ? "alert" : "status");
    listOf("result", [
      ...resultLines(step.id),
      ...(saved
        ? []
        : [
            "The phone could not keep the results. Send the file before you close this page.",
          ]),
    ]);
    renderSteps();
    renderSetup();
    renderPairing();
    renderTimes();
    renderQuestion();
    renderButtons();
  }

  async function exportFile(): Promise<void> {
    if (isBusy()) return;
    say("Writing the file ...", "busy");
    try {
      const at = now();
      const device = await (deps.device ?? deviceFacts)();
      const text = resultsText(device, store.getState(), at);
      say(await shareResults(text, resultsFileName(at), deps.share), "done");
    } catch (error) {
      store.dispatch(failureAdded(failureOf("file", now(), error)));
      say(`It did not work: ${errorText(error)}`, "error");
    }
  }

  start.addEventListener("click", () => {
    const { step, pairing } = store.getState();
    if (step === "ready") void phone.prepare();
    else if (step === "file") void exportFile();
    else if (pairing.phase === "show") phone.scanAnswer();
    else void phone.begin();
  });
  over.addEventListener("click", () => void phone.begin());
  stop.addEventListener("click", () => phone.stop());
  probe.addEventListener("click", () => void phone.probe());
  byId("use").addEventListener("click", () => {
    void phone.use(paste.value).then((taken) => {
      if (taken) paste.value = "";
    });
  });
  byId("copy").addEventListener("click", () => {
    codeText.select();
    // The browser may ask first: a late answer must not hide a running count.
    const tell: typeof say = (text, tone) => {
      if (!isBusy()) say(text, tone);
    };
    doc.defaultView?.navigator.clipboard.writeText(codeText.value).then(
      () => tell("The code is copied.", "done"),
      () => tell("It is not copied. Hold the text and choose Copy.", "error"),
    );
  });
  next.addEventListener("click", () => {
    const following = STEPS[STEPS.indexOf(current()) + 1];
    if (following !== undefined) store.dispatch(stepShown(following.id));
  });

  store.subscribe(() => drawKeepingFocus(doc, render));
  render();
}
