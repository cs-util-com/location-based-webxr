// The recording screen of the theater with a play loaded, for any page that
// brings the play and the place where its text stands. The rules
// are in turns.js, voice-span.js and scene.js, which are pure; here they meet
// the microphone, the speaker, the stage and the thumb.
import { createBackGuard } from "../theater-flow-shared/back-guard.js";
import { createAwake } from "../theater-prompter/awake.js";
import { createEar } from "../theater-prompter/ear.js";
import { audio, createSpeaker, loadVoices, now, openMicrophone, playPlan } from "../theater-prompter/sound.js";
import { $, make, nameOf } from "../theater-prompter/words.js";
import { createCropView } from "./crop-view.js";
import { mouthAt } from "./levels.js";
import { ACTED, FIGURES, LATER, RECORDED } from "./play.js";
import { crop, planOf, sceneOf } from "./scene.js";
import { clock, createStrip } from "./strip.js";
import { canCut, createRun, ownKept, reduce, roleOf, soundingAt, untilOwn } from "./turns.js";
import { voiceSpan } from "./voice-span.js";

/** So long before the own turn it is announced. */
export const SOON_S = 2;
const TICK_MS = 40;
const LANES = Object.keys(FIGURES);
/** As loud as the recorded voice may arrive before anything was measured, dB. */
const ECHO_DB = -35;
const TAP_BUZZ_MS = 25;
const ACTED_NAME = nameOf(ACTED);
const RECORDED_NAME = nameOf(RECORDED);

/**
 * @param {{ lines: object[], createTextView(on: { onBack(index: number): void }): object,
 *   pitches?: { a: number, b: number }, canCutIn?: boolean }} o
 *   `createTextView`: draws the text of a take; `onBack`: an own line that was
 *   said is to be said again, with all behind it. `pitches`: how far the drawn
 *   stage looks down in each variant. `canCutIn`: whether the person may begin
 *   while a recorded voice speaks
 */
export function openRecorder({ lines: LINES, createTextView, pitches, canCutIn = false }) {
  /** The one state of the page. `run` is the way through the lines that is under
   *  way, `take` the one that is over: `{ run, recording }`. */
  const page = {
    flow: "loading",
    run: null,
    take: null,
    picked: null,
    isOpen: false,
    headS: 0,
    trouble: null,
    /** The microphone of this take is gone: nothing more can be said in it. */
    isMicLost: false,
    busy: null,
  };
  /** Devices, and what is open of them. */
  let voices = {};
  let voiceS = {};
  let speaker = null;
  let mic = null;
  let ear = createEar();
  /** Loudness of the microphone in the turn at hand. */
  let frames = [];
  let ar = null;
  let arCamera = null;
  let stage = null;
  let stageModule = null;
  let playing = null;
  const awake = createAwake();
  const text = createTextView({ onBack: back });

  const isMine = () => page.run?.phase === "line" && roleOf(page.run, LINES[page.run.at]) === "own";
  const emptyRun = () => createRun({ lines: LINES, who: ACTED, voiceS });
  const shownRun = () => page.run ?? page.take?.run ?? null;

  // ---- which variant ----

  function chooseVariant(v) {
    document.body.dataset.v = v;
    stage?.aim(pitches?.[v] ?? v);
    for (const button of document.querySelectorAll(".places button"))
      button.setAttribute("aria-pressed", String(button.dataset.v === v));
  }
  for (const button of document.querySelectorAll(".places button")) {
    button.addEventListener("click", () => {
      chooseVariant(button.dataset.v);
      const url = new URL(location.href);
      url.searchParams.set("v", button.dataset.v);
      history.replaceState(history.state, "", url);
    });
  }
  chooseVariant(new URLSearchParams(location.search).get("v") === "b" ? "b" : "a");

  // ---- the scene, as strip and as sound ----

  $(".rec b").textContent = ACTED_NAME;

  const strip = createStrip($(".strip"), {
    onSeek(s) {
      const wasPlaying = playing !== null;
      stopScene();
      page.headS = Math.min(s, scene().lengthS);
      if (wasPlaying) playScene(page.headS);
    },
    onPick: pick,
    onPlay: () => (playing ? stopScene() : playScene(page.headS)),
    onToggle() {
      page.isOpen = !page.isOpen;
      draw();
    },
  });

  const scene = () => (shownRun() ? sceneOf(shownRun()) : planOf(emptyRun()));

  function drawStrip() {
    const isLine = page.flow === "recording";
    const { blocks, waits, lengthS, turnsS } = scene();
    const { run, take } = page;
    // While a take is made only what was is drawn: nothing runs ahead of it.
    const shown = isLine
      ? blocks.filter((b) => b.index <= run.at)
      : blocks.filter((b) => b.role !== "silent" || shownRun());
    strip.render({
      look: isLine ? "line" : page.isOpen ? "open" : "thin",
      lanes: LANES,
      now: ACTED,
      recorded: RECORDED,
      blocks: shown.map((b) => {
        const own = take && !run ? { buffer: take.recording.buffer, fromS: b.fromS - take.recording.startS } : null;
        return {
          ...b,
          sound: b.role === "own" ? own : b.role === "voiced" ? { buffer: voices[b.index], fromS: 0 } : null,
        };
      }),
      waits: isLine ? waits.filter((w) => w.index <= run.at) : shownRun() ? waits : [],
      lengthS: isLine ? Math.max(planOf(emptyRun()).lengthS, turnsS[run.at] ?? lengthS) : lengthS,
      picked: page.picked,
      // A stopped take has no sound to give before it is over.
      canPlay: ["ready", "review", "kept"].includes(page.flow),
      canToggle: ["ready", "review", "kept"].includes(page.flow),
    });
  }

  /** The scene's second now. It stands still while it is the own turn. */
  function headNow() {
    if (playing) return Math.max(0, now() - playing.startS);
    const { run, flow } = page;
    if (flow !== "recording" || !run) return page.headS;
    const { turnsS, lengthS } = sceneOf(run);
    return (turnsS[run.at] ?? lengthS) + (isMine() ? 0 : Math.max(0, now() - run.beganS));
  }

  function stopScene() {
    if (!playing) return;
    page.headS = Math.min(headNow(), playing.untilS);
    playing.stop();
    playing = null;
  }

  /** Plays from `fromS` to `untilS`; behind the end it begins anew. */
  function playScene(fromS, untilS = scene().lengthS) {
    stopScene();
    audio();
    const from = fromS >= untilS - 0.1 ? 0 : fromS;
    const recording = page.take?.recording ?? null;
    const blocks = scene()
      .blocks.filter((b) => b.role !== "silent" && b.atS < untilS)
      .map((b) => (b.role === "own" ? { ...b, fromS: b.fromS - recording.startS } : b));
    playing = { ...playPlan({ blocks, recording, voices, fromS: from }), untilS, blocks };
  }

  /** One line alone, as after a crop. */
  function playLine(index) {
    const b = scene().blocks.find((one) => one.index === index);
    playScene(b.atS, b.atS + b.lengthS);
  }

  function pick(index) {
    stopScene();
    page.picked = index;
    page.headS = scene().blocks.find((b) => b.index === index).atS;
    draw();
  }

  const cropView = createCropView({
    onCrop(index, edge, atS) {
      stopScene();
      page.take = { ...page.take, run: crop(page.take.run, index, edge, atS) };
      draw();
    },
    onPlay: playLine,
    onPick: pick,
    onDone() {
      stopScene();
      page.picked = null;
      draw();
    },
  });

  // ---- the words and buttons above the strip ----

  const count = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;
  const linesOf = (run) => ownKept(run).length;
  const MINE = LINES.filter((l) => l.who === ACTED).length;

  function waitWords() {
    const longerS = scene().waits.reduce((sum, w) => sum + w.lengthS, 0);
    return longerS < 0.5
      ? ""
      : ` The ${RECORDED_NAME} waits ${longerS.toFixed(0)} s longer than before (striped), because you took your time.`;
  }

  const VIEWS = {
    loading: () => ({ text: "The play is being loaded.", acts: [] }),
    ready: () => ({
      text: `From 0:00, while the ${RECORDED_NAME} plays. You begin: your line will be there, and everybody waits until you have said it.`,
      acts: [
        { label: `Record the ${ACTED_NAME}`, look: "main record", busy: "Opening the microphone", run: record },
        ...(page.hasAr && !ar ? [{ label: "In AR", busy: "Starting AR", run: enterAr }] : []),
        ...(ar ? [{ label: "Leave AR", run: () => ar.close() }] : []),
      ],
    }),
    placing: () => ({
      text: page.hasFloor
        ? `Tap the floor where the ${RECORDED_NAME} should stand.`
        : "Move the phone slowly and look at the floor.",
      acts: [{ label: "Leave AR", run: () => ar?.close() }],
    }),
    recording: () => ({ text: "", acts: [] }),
    paused() {
      const n = linesOf(page.run);
      const isOwn = roleOf(page.run, LINES[page.run.at]) === "own";
      return {
        text: `Stopped. ${n} of ${count(MINE, "line")} ${n === 1 ? "is" : "are"} recorded.`,
        acts: [
          ...(page.isMicLost
            ? []
            : [
                {
                  label: isOwn ? "Go on with your line" : `Go on with the ${nameOf(LINES[page.run.at].who)}`,
                  look: "main",
                  run: goOn,
                },
              ]),
          ...(n > 0 ? [{ label: "End here", run: end }] : []),
          { label: "Throw away", run: throwAway },
        ],
      };
    },
    review: () => ({
      text: `The ${ACTED_NAME}'s take, ${count(linesOf(page.take.run), "line")}, ${clock(scene().lengthS)}. Not kept yet. Tap one of your blocks to crop it.${waitWords()}`,
      acts: [
        { label: "Keep", look: "main", run: () => go("kept") },
        { label: "Retake", run: retake },
        ...(ar ? [{ label: "Leave AR", run: () => ar.close() }] : []),
      ],
    }),
    kept: () => ({
      text: `The ${ACTED_NAME}'s take is kept, in this page only. The ${nameOf(LATER)} would be next: the ${RECORDED_NAME} and the ${ACTED_NAME} would then play by themselves.`,
      acts: [
        { label: "Play the scene", look: "main", run: () => playScene(0) },
        { label: "Retake", run: retake },
      ],
    }),
  };

  function buttonOf({ label, look = "", busy, run }) {
    const button = make("button", { type: "button", className: `btn ${look}`.trimEnd(), textContent: label });
    button.addEventListener("click", async () => {
      if (page.busy) return;
      if (!busy) return void run();
      page.busy = label;
      button.disabled = true;
      button.textContent = busy;
      await run();
      page.busy = null;
      drawn = "";
      draw();
    });
    return button;
  }

  let drawn = "";
  function drawDock() {
    const { text: words, acts } = VIEWS[page.flow]();
    const p = $(".dock p");
    p.classList.toggle("bad", page.trouble !== null);
    if (p.textContent !== (page.trouble ?? words)) p.textContent = page.trouble ?? words;
    // Not made anew under a finger.
    const key = page.flow + acts.map((a) => a.label).join();
    if (key === drawn) return;
    drawn = key;
    $(".acts").replaceChildren(...acts.map(buttonOf));
  }

  function go(flow) {
    if (flow !== "kept") stopScene();
    Object.assign(page, { flow, trouble: null });
    if (flow !== "review") page.picked = null;
    draw();
  }

  /** All that changes with a step. What runs is in `drawMoving`. */
  function draw() {
    $("#ar-overlay").dataset.flow = page.flow;
    document.body.classList.toggle("in-ar", ar !== null);
    const isOn = page.flow === "recording";
    $(".rec").hidden = $(".zone").hidden = $(".aside").hidden = !isOn;
    $(".dock").hidden = isOn || page.picked !== null;
    drawDock();
    drawStrip();
    if (page.take && !page.run) {
      const { run, recording } = page.take;
      cropView.render({
        said: run.said,
        picked: page.picked,
        text: LINES[page.picked]?.text,
        recording,
        colour: FIGURES[ACTED].colour,
      });
    } else $(".crop").hidden = true;
    if (isOn) drawTurn();
    drawMoving();
  }

  /** Whose turn it is, for the thumb. */
  function drawTurn() {
    const { run } = page;
    const line = LINES[run.at];
    if (!line) return;
    const zone = $(".zone");
    const role = roleOf(run, line);
    const untilS = untilOwn(run, now());
    const isSoon = untilS !== null && untilS <= SOON_S;
    const isCut = canCutIn && canCut(run);
    zone.classList.toggle("mine", role === "own");
    zone.classList.toggle("cuts", isCut);
    zone.setAttribute("aria-disabled", String(role !== "own" && !isCut));
    const [big, small] =
      role === "own"
        ? ["Done", "Tap here when you have said it"]
        : isCut
          ? ["Cut in", isSoon ? "Or wait: you are next" : `The ${nameOf(line.who)} speaks on`]
          : isSoon
            ? ["You are next", ""]
            : [
                `The ${nameOf(line.who)} ${role === "voiced" ? "speaks" : "is silent"}`,
                role === "voiced" ? "Listen" : "Read along",
              ];
    const [b, span] = [zone.querySelector("b"), zone.querySelector("span")];
    if (b.textContent !== big) b.textContent = big;
    if (span.textContent !== small) span.textContent = small;
    const nth = LINES.filter((l) => l.who === ACTED && l.index <= run.at).length;
    const part = `line ${Math.max(1, nth)} of ${MINE}`;
    if ($(".rec span").textContent !== part) $(".rec span").textContent = part;
    // Only what was said already can be said again.
    $("#again").style.visibility = role === "own" || run.said.some((e) => e.role === "own") ? "" : "hidden";
  }

  function headOf(who) {
    if (!ar) return stage?.headOf(who) ?? null;
    return who === RECORDED && arCamera ? stageModule.headOnScreen(arCamera.camera, arCamera.place, who) : null;
  }

  function drawMoving() {
    strip.frame(headNow(), playing !== null);
    text.draw({ run: page.flow === "recording" ? page.run : null, now: now(), isHeard: ear.isSpeaking, headOf });
  }

  setInterval(() => {
    if (playing && headNow() >= playing.untilS) {
      stopScene();
      if (page.headS >= scene().lengthS - 0.1) page.headS = 0;
    }
    if (page.flow === "recording") {
      act({ type: "tick" });
      if (page.flow === "recording") drawTurn();
    }
    drawMoving();
  }, TICK_MS);

  // ---- a take ----

  function hearFrame(t, db) {
    const isEcho = speaker.isOnAt(t);
    ear.hear(t, db, isEcho ? ECHO_DB : null);
    if (!isMine()) return;
    // Below an own line that cut in the other voice sounds on: what may be its
    // echo is not taken for the beginning of the own one.
    const isBelow = isEcho && page.run.over !== null && db <= ECHO_DB;
    frames.push({ t, db: isBelow ? -Infinity : db });
  }

  /** Where the voice lies in the turn at hand, up to now. */
  function voiceNow(tapS) {
    const { beganS, at } = page.run;
    const isAfterVoice = at > 0 && roleOf(page.run, LINES[at - 1]) === "voiced";
    return voiceSpan(frames, { beganS, tapS, roomDb: ear.roomDb, isAfterVoice });
  }

  function act(action) {
    const before = page.run;
    const atS = now();
    page.run = reduce(before, { now: atS, ...action });
    if (page.run === before) return;
    const { run } = page;
    if (run.phase === "done") return end();
    if (run.phase === "line" && (run.at !== before.at || run.beganS !== before.beganS)) enterLine();
    draw();
  }

  /** What a new line begins with: the voice from the speaker, or the ear. */
  function enterLine() {
    const { run } = page;
    const line = LINES[run.at];
    if (roleOf(run, line) === "voiced") return speaker.say(voices[line.index], run.beganS);
    if (roleOf(run, line) !== "own") return;
    frames = [];
    ear.listen({ needS: 1 });
  }

  /** One tap: the microphone, and at once the first line. */
  async function record() {
    page.trouble = null;
    stopScene();
    audio();
    speaker ??= createSpeaker();
    ear = createEar();
    frames = [];
    try {
      mic = await openMicrophone({ echoCancellation: true, onFrame: hearFrame, onLost: loseMic });
    } catch (error) {
      page.trouble = `${error.message} Without it nothing can be recorded.`;
      return;
    }
    mic.record();
    page.isMicLost = false;
    page.take = null;
    awake.hold();
    page.run = emptyRun();
    page.flow = "recording";
    act({ type: "start" });
  }

  function loseMic() {
    if (page.flow === "recording") pause();
    page.isMicLost = true;
    page.trouble = "The microphone was taken away. What you said until then is there: end here to keep it.";
    draw();
  }

  /** The tap on the large place: the own line was said, or it begins now. */
  function tapZone() {
    if (isMine()) return done();
    if (!canCutIn) return;
    act({ type: "cut" });
    if (isMine()) navigator.vibrate?.(TAP_BUZZ_MS);
  }

  function done() {
    const tapS = now();
    const before = page.run;
    act({ type: "said", now: tapS, voice: voiceNow(tapS) });
    if (page.run !== before) navigator.vibrate?.(TAP_BUZZ_MS);
  }

  function again() {
    const hasSpoken = isMine() && voiceNow(now()) !== null;
    speaker.hush();
    act({ type: "again", hasSpoken });
  }

  /** From an own line that was said: it, and all behind it, once more. */
  function back(index) {
    if (page.flow !== "recording") return;
    const voice = isMine() ? voiceNow(now()) : null;
    speaker.hush();
    act({ type: "back", index, voice });
    navigator.vibrate?.(TAP_BUZZ_MS);
  }

  function pause() {
    if (page.flow !== "recording") return;
    const voice = isMine() ? voiceNow(now()) : null;
    page.flow = "paused";
    speaker.hush();
    act({ type: "pause", voice });
  }

  function goOn() {
    if (!mic || page.isMicLost) return;
    // A call may have stopped the sound.
    audio();
    awake.hold();
    page.trouble = null;
    page.flow = "recording";
    act({ type: "resume" });
  }

  function end() {
    const run = reduce(page.run, { type: "end" });
    speaker.hush();
    awake.release();
    const recording = mic?.close() ?? null;
    mic = null;
    page.run = null;
    page.take = recording && { run, recording };
    Object.assign(page, { headS: 0, isOpen: recording !== null });
    go(recording ? "review" : "ready");
  }

  /** Back to the first screen. */
  function drop() {
    mic?.close();
    mic = null;
    speaker?.hush();
    awake.release();
    Object.assign(page, { run: null, take: null, headS: 0, isOpen: false });
    go("ready");
  }

  const lossWords = (run) => `${count(linesOf(run), "line")} of yours will be gone.`;

  function throwAway() {
    if (linesOf(page.run) === 0) return drop();
    ask({ title: "Throw this take away?", text: lossWords(page.run), no: "Keep it", yes: "Throw away", then: drop });
  }

  function retake() {
    ask({
      title: `Record the ${ACTED_NAME} again?`,
      text: lossWords(page.take.run),
      no: "Keep this take",
      yes: "Record again",
      then: drop,
    });
  }

  // The finger's first touch counts, so that the turn ends when it is felt. A
  // click without one comes from a keyboard or a screen reader.
  let touchedAt = -Infinity;
  $(".zone").addEventListener("pointerdown", (e) => {
    touchedAt = e.timeStamp;
    tapZone();
  });
  $(".zone").addEventListener("click", (e) => e.timeStamp - touchedAt > 1000 && tapZone());
  $(".zone").addEventListener("contextmenu", (e) => e.preventDefault());
  $("#again").addEventListener("click", again);
  $("#stop").addEventListener("click", pause);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return;
    pause();
    stopScene();
  });

  // ---- a question ----

  let answered = null;
  let opener = null;
  function ask({ title, text: words, no, yes, then }) {
    stopScene();
    opener = document.activeElement;
    answered = then;
    $("#question-title").textContent = title;
    $("#question-text").textContent = words;
    $("#question-no").textContent = no;
    $("#question-yes").textContent = yes;
    $("#question").hidden = false;
    $("#question-no").focus();
  }
  function closeQuestion() {
    $("#question").hidden = true;
    opener?.focus?.();
  }
  $("#question-no").addEventListener("click", closeQuestion);
  $("#question-yes").addEventListener("click", () => {
    closeQuestion();
    answered();
  });
  $("#question").addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeQuestion();
    if (e.key !== "Tab") return;
    e.preventDefault();
    (document.activeElement.id === "question-no" ? $("#question-yes") : $("#question-no")).focus();
  });

  // ---- leaving ----

  const guardBack = createBackGuard(() => {
    if (!$("#question").hidden) closeQuestion();
    else if (page.flow === "recording") pause();
    else if (page.picked !== null) {
      page.picked = null;
      draw();
    } else if (page.run || page.take) {
      const run = page.run ?? page.take.run;
      // The guard is armed again: two steps back lead out.
      ask({
        title: "Leave this page?",
        text: `The recording is only in this page. ${lossWords(run)}`,
        no: "Stay",
        yes: "Leave",
        then: leave,
      });
    } else {
      history.back();
      return false;
    }
    return true;
  });
  let isLeaving = false;
  function leave() {
    isLeaving = true;
    drop();
    history.go(-2);
  }
  // A browser passes over a guard that was set without a tap.
  document.addEventListener("click", () => !isLeaving && guardBack());
  addEventListener("beforeunload", (e) => {
    if (!isLeaving && (page.run || page.take)) e.preventDefault();
  });

  // ---- the figures ----

  /** How far the mouth of `who` is open now. */
  function mouthOf(who) {
    if (playing) {
      const s = headNow();
      const b = playing.blocks.find((one) => one.who === who && s >= one.atS && s < one.atS + one.lengthS);
      if (!b) return 0;
      return b.role === "own"
        ? mouthAt(page.take.recording.buffer, b.fromS + s - b.atS)
        : mouthAt(voices[b.index], s - b.atS);
    }
    const { run } = page;
    const sounding = run && soundingAt(run, now());
    return sounding && LINES[sounding.index].who === who ? mouthAt(voices[sounding.index], now() - sounding.beganS) : 0;
  }

  // ---- AR ----

  async function enterAr() {
    page.trouble = null;
    try {
      const { openAr } = await import("../theater-prompter/stage.js");
      ar = await openAr({
        root: $("#ar-overlay"),
        character: RECORDED,
        levelNow: () => mouthOf(RECORDED),
        onFloor(isThere) {
          if (page.flow !== "placing" || page.hasFloor === isThere) return;
          page.hasFloor = isThere;
          drawDock();
        },
        onPlaced: () => go("ready"),
        onEnd() {
          ar = arCamera = null;
          // The phone's back gesture leaves AR as well, in the middle of a take.
          if (page.flow === "recording") pause();
          else if (page.flow === "placing") go("ready");
          else draw();
        },
        onDrawn: (camera, place) => (arCamera = place && { camera, place }),
      });
      page.hasFloor = false;
      go("placing");
    } catch {
      ar = null;
      page.trouble = "AR did not start. The stage of this page works without it.";
    }
  }

  // ---- the start ----

  async function open() {
    draw();
    const recorded = LINES.filter((l) => l.voice !== undefined);
    const load = loadVoices(recorded.map((l) => ({ index: l.voice })));
    try {
      const byFile = await load;
      voices = Object.fromEntries(recorded.map((l) => [l.index, byFile[l.voice]]));
      voiceS = Object.fromEntries(recorded.map((l) => [l.index, voices[l.index].duration]));
      go("ready");
    } catch {
      page.trouble = `The ${RECORDED_NAME}'s voice could not be loaded. Load the page again.`;
      draw();
      return;
    }
    try {
      stageModule = await import("./stage.js");
      stage = stageModule.openStage({
        mouthOf,
        isThere: (who) => who !== ACTED || (page.take !== null && page.run === null),
        isPale: (who) => who === LATER,
      });
      stage.aim(pitches?.[document.body.dataset.v] ?? document.body.dataset.v);
      const { isArHere } = await import("../theater-prompter/stage.js");
      page.hasAr = await isArHere();
      draw();
    } catch {
      // Without the network there is no figure; the text and the strip do not
      // need one.
    }
  }
  void open();
}
