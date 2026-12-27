// @vitest-environment jsdom
/**
 * Why these tests matter: this page is all a person has while they act, one
 * hand on the phone and no eye on it. A tap that lands on the next question,
 * a hold that does not end the take, a call that ends the page without
 * ending the take, or a failure nobody says is a recording lost.
 */
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { strictSentryOptions } from "gps-plus-slam-app-framework/utils/sentry-options";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { theaterBed } from "../test-support/theater-bed";
import { fingersOn, type Fingers } from "../test-support/theater-fingers";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { readTake } from "./take-files";
import { startTheaterPage } from "./theater-page";

// jsdom has no modal dialogs: open and close as a browser does.
HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
  if (!this.open) return;
  this.open = false;
  this.dispatchEvent(new Event("close"));
};

const HERE = dirname(fileURLToPath(import.meta.url));
const HTML = readFileSync(resolve(HERE, "../../theater.html"), "utf8");
const [, BODY] = /<body>([\s\S]*)<script type="module">/.exec(HTML)!;

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
/** Listeners on what outlives a page of this test. */
let stopped: AbortController;

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T =>
  document.querySelector<T>(selector)!;
const overlay = () => $("#ar-overlay");
const flow = () => overlay().dataset["flow"];
const words = () => $(".dock p").textContent;
const acts = () => [...document.querySelectorAll<HTMLButtonElement>(".acts *")];
/** The button of that name, the one that can be seen before any other. */
const named = (label: string) => {
  const all = [
    ...document.querySelectorAll<HTMLButtonElement>("button"),
  ].filter((b) => (b.getAttribute("aria-label") ?? b.textContent) === label);
  return (all.find((b) => b.closest("[hidden]") === null) ?? all[0])!;
};
const until = (wanted: string) => vi.waitFor(() => expect(flow()).toBe(wanted));

/** Time enough for a finger to leave the last question. */
const settle = () => phone.wait(0.4);
function tap(label: string): void {
  settle();
  named(label).click();
}
const finger = (type: string, clientX = 10, clientY = 10): void => {
  const at = { clientX, clientY, bubbles: true };
  const event = new MouseEvent(type, at);
  $(".zone").dispatchEvent(Object.assign(event, { pointerId: 1 }));
};
const hides = (state: DocumentVisibilityState): void => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
};

async function openPage(search = ""): Promise<void> {
  stopped?.abort();
  stopped = new AbortController();
  document.body.innerHTML = BODY!;
  phone = theaterPhone(bed.page());
  startTheaterPage(document, phone.device, search, stopped.signal);
  await vi.waitFor(() =>
    expect($("#status").textContent).not.toBe("Opening your scene."),
  );
}
async function enter(): Promise<void> {
  $("#start").click();
  await until("placing");
  phone.run(0.1);
}
/** What else can be done with the open scene. */
const dots = () => $("#dots");
const sheet = () => $<HTMLDialogElement>("#from-below");
function openMore(): void {
  settle();
  dots().click();
  expect($("#more").hidden).toBe(false);
}
/** The king is kept, and AR left. */
async function perform(): Promise<void> {
  await reviewing();
  finger("pointerup");
  tap("Keep");
  await until("kept");
  phone.leaveAr();
}
/** Nothing is on its way any more. */
const arrived = () =>
  vi.waitFor(() =>
    expect($<HTMLButtonElement>("#open-file").disabled).toBe(false),
  );
/** A new play begins with who plays in it, and the person goes back: only then
 *  the tiles can be seen. */
async function backFromCast(): Promise<void> {
  await vi.waitFor(() => expect($("#cast-page").hidden).toBe(false));
  expect($("#start-page").hidden).toBe(true);
  tap("Back");
  await vi.waitFor(() => expect($("#start-page").hidden).toBe(false));
  await arrived();
}
const title = () => $("#card-title").textContent;
const tiles = () => [
  ...document.querySelectorAll<HTMLButtonElement>("#tiles .tile"),
];
const isThere = (label: string): boolean => {
  const button = named(label);
  return button !== undefined && button.closest("[hidden]") === null;
};
/** The king is chosen. */
async function ready(): Promise<void> {
  await enter();
  tap("Put the stage here");
  tap("Add the King");
  expect(flow()).toBe("ready");
}
async function recording(): Promise<void> {
  tap("Record the King");
  await until("countdown");
  phone.run(3);
  await until("recording");
}
async function reviewing(seconds = 2): Promise<void> {
  await ready();
  await recording();
  for (let i = 0; i < seconds; i++) {
    phone.run(1);
    phone.speak(i);
  }
  finger("pointerdown");
  phone.run(0.6);
  expect(flow()).toBe("reviewing");
}

beforeEach(async () => {
  // Those of jsdom cannot be read.
  vi.stubGlobal("Blob", NodeBlob);
  vi.stubGlobal("File", NodeFile);
  HTMLElement.prototype.setPointerCapture = vi.fn();
  bed = theaterBed();
  await openPage();
});
afterEach(() => {
  phone.leaveAr();
  stopped.abort();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Whether the browser would ask before the page goes. */
const warns = (): boolean => {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

describe("before AR", () => {
  it("tells where the recordings stay before anyone records", () => {
    expect($("#start-page").textContent).toMatch(/stays in this browser/);
    expect($("#start-page").textContent).toMatch(/copy that travels/);
    expect($("#welcome").hidden).toBe(false);
    expect($("#status").textContent).toBe("Nothing is recorded yet.");
    expect(overlay().hidden).toBe(true);
  });

  it("says that AR starts, and shows only one of the two at a time", async () => {
    let answer = (): void => undefined;
    const { openMic } = phone.device;
    const open = openMic.getMockImplementation()!;
    openMic.mockImplementationOnce(async (processing) => {
      await new Promise<void>((go) => (answer = go));
      return open(processing);
    });
    $("#start").click();
    expect($("#start").textContent).toBe("Starting AR");
    expect($("#start").getAttribute("aria-busy")).toBe("true");
    $("#start").click();
    expect(openMic).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => {
      answer();
      expect(flow()).toBe("placing");
    });
    expect(overlay().hidden).toBe(false);
    expect($("#start-page").hidden).toBe(true);
    phone.leaveAr();
    expect(overlay().hidden).toBe(true);
    expect($("#start-page").hidden).toBe(false);
    expect(named("Start AR")).toBeDefined();
  });

  it("shows why AR did not start, and can be asked again", async () => {
    phone.device.openAr.mockRejectedValueOnce(new Error("no session"));
    $("#start").click();
    await vi.waitFor(() =>
      expect($("#status").textContent).toMatch(/did not start/),
    );
    expect($("#status").className).toBe("bad");
    await enter();
    phone.leaveAr();
    expect($("#status").className).toBe("");
  });

  it("opens the scene again where another tab had it", async () => {
    const other = phone.page;
    await openPage();
    expect($("#status").textContent).toMatch(/another tab/);
    other.die();
    named("Try again").click();
    await vi.waitFor(() =>
      expect($("#status").textContent).toBe("Nothing is recorded yet."),
    );
  });
});

describe("a take", () => {
  it("is acted, looked at and kept, with one hand", async () => {
    await reviewing(3);
    expect(words()).toMatch(/^The King's take, 0:0[23]\. Not kept yet\./);
    tap("Keep");
    expect(acts()[0]).toMatchObject({ disabled: true });
    expect(acts()[0]!.getAttribute("aria-busy")).toBe("true");
    await until("kept");
    expect(words()).toBe("The King's take is saved. Tap a figure to move it.");
    phone.leaveAr();
    expect($("#status").textContent).toBe("The scene has 1 take.");
  });

  it("is counted in, and called off by a tap", async () => {
    await ready();
    tap("Record the King");
    await until("countdown");
    phone.run(0.1);
    expect($(".count").textContent).toMatch(/^3You are the King\./);
    phone.run(1);
    expect($(".count b").textContent).toBe("2");
    expect($(".zone").textContent).toContain("Tap to cancel");
    expect($(".zone").classList.contains("counting")).toBe(true);
    $(".zone").click();
    expect(flow()).toBe("ready");
    expect($(".zone").hidden).toBe(true);
    expect($(".count").hidden).toBe(true);
  });

  it("shows that it runs, and grows on the strip", async () => {
    await ready();
    await recording();
    phone.run(2);
    expect($(".rec").hidden).toBe(false);
    expect($(".rec").textContent).toMatch(/^King 0:0[12]$/);
    expect($(".strip").className).toBe("strip line");
    expect($(".block").style.width).not.toBe("0%");
  });

  it("ends only by a thumb that rests, and says so when it does not", async () => {
    await ready();
    await recording();
    phone.run(1);
    finger("pointerdown");
    phone.run(0.3);
    expect(Number($(".zone").style.getPropertyValue("--held"))).toBeCloseTo(
      0.5,
    );
    finger("pointerup");
    phone.run(1);
    expect(flow()).toBe("recording");
    expect($(".zone").textContent).toContain("Keep holding to end");
    expect($(".zone").style.getPropertyValue("--held")).toBe("0");
    finger("pointerdown");
    phone.run(0.6);
    expect(flow()).toBe("reviewing");
    expect($(".rec").hidden).toBe(true);
    tap("Retake");
    await recording();
    expect($(".zone").textContent).toContain("Hold to end");
  });

  it("moves to its end when a thumb was lifted too early", async () => {
    // Why this test matters: a browser follows a finger's down and up with a
    // click. The one that calls off a count must do nothing to a take: the
    // voice would go on while the figure stands still from the tap on.
    await ready();
    await recording();
    phone.run(1);
    phone.speak();
    finger("pointerdown");
    phone.run(0.2);
    finger("pointerup");
    $(".zone").click();
    phone.run(3);
    phone.speak();
    finger("pointerdown");
    phone.run(0.6);
    expect(flow()).toBe("reviewing");
    tap("Keep");
    await until("kept");
    const [sceneId] = (await bed.disk.list("")).folders;
    const [takeId] = (await bed.disk.list(sceneId!)).folders;
    const stored = await readTake((name) =>
      bed.disk.read(`${sceneId}/${takeId}/${name}`),
    );
    expect(stored!.recordedS).toBeGreaterThan(4);
    expect(stored!.track.times.at(-1)).toBeGreaterThanOrEqual(
      stored!.recordedS,
    );
  });

  it("is not left without a question while it runs or is saved", async () => {
    // Why this test matters: a back gesture ends the page. What was acted up
    // to there is safe, the rest of the play is not.
    await ready();
    expect(warns()).toBe(false);
    await recording();
    expect(warns()).toBe(true);
    phone.run(1);
    phone.speak();
    finger("pointerdown");
    phone.run(0.6);
    expect(flow()).toBe("reviewing");
    await vi.waitFor(() => expect(warns()).toBe(false));
    tap("Keep");
    expect(flow()).toBe("saving");
    expect(warns()).toBe(true);
    await until("kept");
    expect(warns()).toBe(false);
  });

  it.each([
    ["is hidden", () => hides("hidden")],
    ["goes", () => window.dispatchEvent(new Event("pagehide"))],
  ])("is cut off and safe when the page %s", async (_name, happens) => {
    await ready();
    await recording();
    phone.run(1);
    phone.speak();
    happens();
    expect(flow()).toBe("recovering");
    expect(words()).toMatch(/^The page was left\. .* is safe up to there/);
    hides("visible");
    expect(flow()).toBe("recovering");
    tap("Watch it");
    expect(flow()).toBe("reviewing");
  });
});

describe("a second character", () => {
  it("is acted while the first one plays, and both are played", async () => {
    // Why this test matters: this is what the page is for, done with nothing
    // but what is on the screen.
    await reviewing(3);
    finger("pointerup");
    tap("Keep");
    await until("kept");
    tap("Next character");
    expect(flow()).toBe("choosing");
    expect(words()).toBe(
      "Who do you play next? Tap a name, or a figure to move it.",
    );
    expect(named("Play the King")).toBeDefined();
    expect(named("Add the Squirrel")).toBeDefined();
    tap("Add the Jester");
    expect(flow()).toBe("ready");
    expect(words()).toBe(
      "From 0:00, while the King plays. Tap a figure to move it.",
    );

    phone.context.started.length = 0;
    tap("Record the Jester");
    await until("countdown");
    phone.run(0.1);
    expect($(".count").textContent).toMatch(/You are the Jester\./);
    phone.run(3);
    await until("recording");
    expect(phone.context.started).toHaveLength(1);
    phone.run(1);
    phone.speak();
    const king = phone.figureOf("builtin:king");
    const [placed, , mouth] = king.update.mock.lastCall!;
    expect(king.object.visible).toBe(true);
    expect(mouth).not.toBe("idle");
    // He was acted before the jester's take and is a second into his own.
    const start = king.update.mock.calls.at(-15)![0].feet[0];
    expect(placed.feet[0] - start).toBeGreaterThan(0.7);
    expect(phone.x - placed.feet[0]).toBeGreaterThan(3);

    finger("pointerdown");
    phone.run(0.6);
    expect(flow()).toBe("reviewing");
    phone.context.started.length = 0;
    await vi.waitFor(() => expect(phone.context.started).toHaveLength(2));
    tap("Keep");
    await until("kept");
    tap("Open the takes");
    const lanes = document.querySelectorAll(".strip .block");
    expect(lanes).toHaveLength(2);
    expect(acts().map((button) => button.textContent)).toEqual([
      "Export the scene",
      "Move the stage",
      "Undo keep Jester",
    ]);
    phone.leaveAr();
    expect($("#status").textContent).toBe("The scene has 2 takes.");
  });
});

describe("a tap", () => {
  it("that comes with the last one does not answer the next question", async () => {
    // Why this test matters: "Retake" lies where "Keep" was a moment ago.
    await reviewing();
    named("Retake").click();
    expect(flow()).toBe("reviewing");
    tap("Retake");
    named("Record the King").click();
    expect(flow()).toBe("retake");
    tap("Record the King");
    await until("countdown");
  });

  // Why this test matters: "Start AR" lies right under the button that closes
  // the sheet. A finger that taps twice would be in AR, asked for the
  // microphone.
  it.each(["#more-close", "#question-no"])(
    "that comes after %s does not start AR below it",
    async (button) => {
      await perform();
      await arrived();
      phone.device.openMic.mockClear();
      openMore();
      if (button === "#question-no") tap("Delete the scene");
      settle();
      $(button).click();
      expect(sheet().open).toBe(false);
      $("#start").click();
      await arrived();
      expect(phone.device.openMic).not.toHaveBeenCalled();
      // The one beside it may follow a name at once.
      $("#zip").click();
      await vi.waitFor(() => expect(phone.files).toHaveLength(1));
      await arrived();
      settle();
      $("#start").click();
      await until("placing");
    },
  );

  it("is not taken away under the finger while words change", async () => {
    // Why this test matters: a button that is made anew between the finger's
    // down and up gets no click.
    await ready();
    const record = named("Record the King");
    phone.run(1);
    expect(named("Record the King")).toBe(record);
  });

  it("on the strip opens the takes, picks one and lets go", async () => {
    await reviewing();
    tap("Keep");
    await until("kept");
    tap("Open the takes");
    expect(flow()).toBe("takes");
    settle();
    $(".block").click();
    expect(words()).toMatch(/^The King's take, 0:00 to/);
    settle();
    $(".block").click();
    expect(words()).toMatch(/^Tap a figure or its name to move it/);
    // He is at hand first, and played by the next tap on his name.
    tap("Select the King");
    expect(words()).toMatch(/^Drag anywhere to/);
    tap("Play the King");
    expect(flow()).toBe("ready");
    phone.run(0.1);
    expect(words()).toMatch(/^From 0:02/);
  });

  it("on play plays, and says so", async () => {
    await reviewing();
    await vi.waitFor(() => expect(phone.context.started).toHaveLength(1));
    phone.run(0.1);
    named("Pause").click();
    phone.run(0.1);
    expect(named("Play the scene")).toBeDefined();
  });
});

describe("a figure that is put elsewhere", () => {
  // Why these tests matter: what the finger does is tested below the page.
  // Here it has to arrive there, and what comes of it to be seen.
  let fingers: Fingers;
  const chips = () =>
    [...document.querySelectorAll(".bubble button")].map((b) => b.textContent);
  /** The king is kept, and stands where he was after a second. */
  async function open(): Promise<void> {
    await reviewing(3);
    tap("Keep");
    await until("kept");
    tap("Open the takes");
    named("Pause")?.click();
    phone.run(0.1);
    fingers = fingersOn($(".room"), phone);
    fingers.tap(fingers.on(x()));
    phone.run(0.1);
  }
  const x = () => phone.figure.update.mock.lastCall![0].feet[0];

  // Why this test matters: a person who taps a figure and sees nothing
  // happen does not know that it can be moved now.
  it("is seen to be at hand after a tap: its name stands at it", async () => {
    await open();
    expect($(".badge").hidden).toBe(false);
    expect($(".badge").textContent).toBe("King");
    const tagX = parseFloat($(".badge").style.getPropertyValue("--x"));
    expect(Math.abs(tagX - fingers.on(x()).x)).toBeLessThan(60);
    expect(overlay().hasAttribute("data-hand")).toBe(true);
    expect(chips()).toEqual(["Pin here"]);
    tap("Done");
    phone.run(0.1);
    expect($(".badge").hidden).toBe(true);
  });

  // Why this test matters: a WebXR browser may take each touch on the page as
  // one on the room as well, and the gestures of the browser itself must not
  // take the fingers away.
  it("leaves the finger on the room to the page alone", async () => {
    await open();
    for (const type of ["beforexrselect", "contextmenu"]) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      $(".room").dispatchEvent(event);
      expect(event.defaultPrevented, type).toBe(true);
    }
  });

  it("is dragged in the room, and its pin is on the strip", async () => {
    await open();
    const before = x();
    fingers.grab(fingers.on(before));
    fingers.pull(before, before + 40);
    expect($(".deck").classList.contains("away")).toBe(true);
    fingers.up();
    phone.run(0.1);
    expect(x()).toBeCloseTo(before + 40, 6);
    expect($(".deck").classList.contains("away")).toBe(false);
    expect(words()).toMatch(/^Pinned\. The whole path of the King moved/);
    expect(overlay().hasAttribute("data-hand")).toBe(true);
    expect($(".pin").className).toBe("pin picked now");
    expect(chips()).toEqual(["Tilt head", "Remove"]);
    tap("Done");
    expect(overlay().hasAttribute("data-hand")).toBe(false);
    expect($(".bubble").hidden).toBe(true);
    settle();
    $(".pin").click();
    phone.run(0.1);
    expect(chips()).toHaveLength(2);
    tap("Remove");
    expect($(".pin")).toBeNull();
    expect(words()).toMatch(/^Removed the pin at/);
  });

  it("is sized by two fingers, with the size beside it", async () => {
    await open();
    fingers.down({ x: 900, y: 300 });
    fingers.down({ x: 1000, y: 300 }, 2);
    // From where it is clear that they size it, and on.
    fingers.move({ x: 1010, y: 300 }, 2);
    phone.run(0.1);
    fingers.move({ x: 1054, y: 300 }, 2);
    phone.run(0.1);
    expect($(".badge").textContent).toBe("140 %");
    fingers.up(2);
    phone.run(0.1);
    expect($(".badge").textContent).toBe("King");
    expect(words()).toMatch(/^The size is held by the pin at 0:0/);
  });
});

describe("the sheet of a character", () => {
  // Why these tests matter: the sheet is used by ear, with the eyes on the
  // figure. What a finger does has to arrive, and once.
  const sheet = () => $(".sheet");
  const line = (label: string): HTMLInputElement =>
    [...document.querySelectorAll<HTMLElement>(".sheet .row")]
      .find((row) => row.textContent.startsWith(label))!
      .querySelector("input")!;
  const wordsAt = (label: string) =>
    line(label).parentElement!.querySelector(".words")!.textContent;
  const slide = (label: string, to: number, type: "input" | "change") => {
    line(label).value = String(to);
    line(label).dispatchEvent(new Event(type, { bubbles: true }));
  };
  const chosen = () =>
    [...document.querySelectorAll('.chips [aria-pressed="true"]')].map(
      (chip) => chip.textContent,
    );
  async function open(): Promise<void> {
    await reviewing(3);
    tap("Keep");
    await until("kept");
    tap("Open the takes");
    $(".over").getBoundingClientRect = () => new DOMRect(0, 0, 400, 40);
    const plays = () =>
      vi.waitFor(() => {
        phone.run(0.1);
        expect(named("Pause")).toBeDefined();
      });
    named("Pause")?.click();
    phone.run(0.1);
    // Whoever is alone on the stage is at hand once it stands still.
    named("Play the scene").click();
    await plays();
    named("Pause").click();
    expect(overlay().hasAttribute("data-hand")).toBe(true);
    tap("Voice");
    await plays();
  }
  async function made(): Promise<void> {
    await vi.waitFor(() => expect(phone.voices.open).not.toEqual([]));
    phone.voices.answer();
    await vi.waitFor(() => expect($(".making").hidden).toBe(true));
  }

  it("plays his part, and a tap gives him another voice", async () => {
    await open();
    expect(sheet().hidden).toBe(false);
    expect(overlay().hasAttribute("data-sheet")).toBe(true);
    expect(acts()).toEqual([]);
    expect(chosen()).toEqual(["Unchanged"]);
    expect(named("Hold to hear your own voice").disabled).toBe(true);
    named("Small and high").click();
    phone.run(0.1);
    expect(chosen()).toEqual(["Small and high"]);
    expect($(".making").hidden).toBe(false);
    await made();
    expect(wordsAt("Pitch")).toBe("high");
    expect(named("Hold to hear your own voice").disabled).toBe(false);
    tap("Undo");
    expect(chosen()).toEqual(["Unchanged"]);
    tap("Done");
    expect(sheet().hidden).toBe(true);
    expect(named("Play the scene")).toBeDefined();
  });

  it("shows where a slider goes, and changes the voice once it is let go", async () => {
    await open();
    for (const to of [2, 5, 8]) slide("Pitch", to, "input");
    phone.run(0.2);
    // The size goes along, and nothing is made yet.
    expect([wordsAt("Pitch"), wordsAt("Size")]).toEqual(["squeaky", "child"]);
    expect(line("Pitch").valueAsNumber).toBe(8);
    expect(phone.voices.jobs).toEqual([]);
    expect(named("Undo").disabled).toBe(true);
    slide("Pitch", 8, "change");
    phone.run(0.1);
    await made();
    expect(phone.voices.jobs).toHaveLength(1);
    // One step takes all of it back.
    tap("Undo");
    expect(line("Pitch").valueAsNumber).toBe(0);
    expect(named("Undo").disabled).toBe(true);
  });

  it("holds him upright and smooths him, each one step", async () => {
    await open();
    const upright = document.querySelector<HTMLInputElement>(
      '.sheet [role="switch"]',
    )!;
    expect(upright.checked).toBe(true);
    upright.click();
    phone.run(0.1);
    expect(upright.checked).toBe(false);
    for (const to of [0.2, 0.5]) slide("Smoothness", to, "input");
    expect(wordsAt("Smoothness")).toBe("steady");
    slide("Smoothness", 0.5, "change");
    phone.run(0.1);
    tap("Undo");
    expect(wordsAt("Smoothness")).toBe("as you moved");
    expect(upright.checked).toBe(false);
    tap("Undo");
    expect(upright.checked).toBe(true);
    expect(named("Undo").disabled).toBe(true);
    // No voice is made for it.
    expect(phone.voices.jobs).toEqual([]);
  });

  it("makes a bigger body to the right", async () => {
    await open();
    slide("Size", 6, "change");
    phone.run(0.1);
    expect(wordsAt("Size")).toBe("giant");
    expect(phone.voices.jobs[0]!.settings).toMatchObject({ size: -6 });
  });

  it("goes back to where the voice is when the finger is taken away", async () => {
    await open();
    slide("Rough", 0.5, "input");
    expect(wordsAt("Rough")).toBe("rough");
    line("Rough").dispatchEvent(new Event("pointercancel"));
    expect(wordsAt("Rough")).toBe("clear");
    expect(line("Rough").valueAsNumber).toBe(0);
  });

  it("lets the own voice be heard only as long as it is held", async () => {
    await open();
    const { started } = phone.context;
    const buffer = () =>
      started.filter((one) => one.stoppedAt === null).at(-1)!.buffer;
    const spoken = buffer();
    named("Rough").click();
    phone.run(0.1);
    await made();
    phone.run(0.1);
    const rough = buffer();
    expect(rough).not.toBe(spoken);
    const own = named("Hold to hear your own voice");
    const press = (type: string) =>
      own.dispatchEvent(
        Object.assign(new MouseEvent(type), { pointerId: 1, isPrimary: true }),
      );
    press("pointerdown");
    phone.run(0.1);
    expect(buffer()).toBe(spoken);
    press("pointerup");
    phone.run(0.1);
    expect(buffer()).toBe(rough);
  });

  it("lets the person jump on the strip while it is open", async () => {
    // Why this test matters: a voice is tried at one word, again and again.
    // A tap that closes the sheet, or stops the scene, takes the ear away.
    await open();
    $(".over").getBoundingClientRect = () => new DOMRect(0, 0, 400, 40);
    phone.run(0.1);
    const jump = async (clientX: number): Promise<void> => {
      settle();
      const at = { clientX, bubbles: true };
      $(".desk .block").dispatchEvent(new MouseEvent("click", at));
      await vi.waitFor(() => {
        phone.run(0.1);
        expect(named("Pause")).toBeDefined();
      });
    };
    // The strip shows his take, which lasts 3 s, on 376 px.
    for (const [x, second] of [
      [263, "0:02"],
      [138, "0:01"],
      [275, "0:02"],
    ] as const) {
      await jump(x);
      expect($(".head b").textContent).toBe(second);
      expect(named("Pause")).toBeDefined();
      expect(sheet().hidden).toBe(false);
    }
  });

  it("silences its own character, and all is as before once it is closed", async () => {
    await open();
    const pressed = () => named("Mute King").getAttribute("aria-pressed");
    expect(pressed()).toBe("false");
    tap("Mute King");
    phone.run(0.1);
    expect(pressed()).toBe("true");
    const playing = () =>
      phone.context.started.filter((one) => one.stoppedAt === null).at(-1)!;
    expect(playing().level()).toBe(0);
    tap("Done");
    expect(pressed()).toBe("false");
  });

  it("changes the voice in the other way, and says so while it is made", async () => {
    await open();
    named("Small and high").click();
    phone.run(0.1);
    await made();
    named("Way A").click();
    phone.run(0.1);
    expect(named("Way A").getAttribute("aria-pressed")).toBe("true");
    expect($(".making").hidden).toBe(false);
    await made();
    expect(phone.voices.jobs).toHaveLength(2);
    // Going back needs nobody to make it, and it is no step of the scene.
    named("Way B").click();
    phone.run(0.1);
    expect($(".making").hidden).toBe(true);
    expect(phone.voices.jobs).toHaveLength(2);
    tap("Undo");
    expect(chosen()).toEqual(["Unchanged"]);
  });

  it("says in words what went wrong, and shows what is heard", async () => {
    await open();
    named("Old").click();
    phone.run(0.1);
    phone.voices.die();
    phone.voices.die();
    await vi.waitFor(() =>
      expect($(".sheet .bad").textContent).toMatch(/could not be made/),
    );
    expect($(".sheet .bad").hidden).toBe(false);
    expect(chosen()).toEqual(["Unchanged"]);
  });
});

describe("files", () => {
  it("are saved by one tap, with what came of it in words", async () => {
    await reviewing();
    phone.leaveAr();
    expect($("#copy-words").textContent).toBe("No copy saved yet");
    $("#zip").click();
    expect($("#zip")).toMatchObject({
      textContent: "Saving the copy",
      disabled: true,
    });
    await vi.waitFor(() =>
      expect($("#status").textContent).toBe(
        `Saved as ${phone.files[0]!.name}.`,
      ),
    );
    expect($("#status").hasAttribute("data-unseen")).toBe(false);
    expect($("#copy-words").textContent).toMatch(/^Last copy: \D/);
    openMore();
    expect($("#zip-note").textContent).toMatch(/1 take you have not decided/);
    phone.device.handOver.mockResolvedValueOnce(false);
    $("#log").click();
    await vi.waitFor(() => expect($("#answer").className).toBe("bad"));
    expect($<HTMLButtonElement>("#log").disabled).toBe(false);
  });

  it("have the log beside what failed, one tap away", async () => {
    // Why this test matters: it is asked for when something went wrong. A
    // person in trouble does not look for it behind three dots.
    expect($("#log-now").hidden).toBe(true);
    phone.device.openAr.mockRejectedValueOnce(new Error("no session"));
    $("#start").click();
    await vi.waitFor(() => expect($("#log-now").hidden).toBe(false));
    $("#log-now").click();
    await vi.waitFor(() => expect(phone.files).toHaveLength(1));
    await vi.waitFor(() => expect($("#log-now").hidden).toBe(true));
  });

  it("are never out of reach behind a new scene", async () => {
    // Why this test matters: a kept take that no tap leads to is lost.
    await perform();
    const before = title();
    tap("New play");
    // The one that was left stands among the others at once.
    expect(title()).toBe("New play");
    expect(tiles()).toHaveLength(1);
    await backFromCast();
    expect($("#copy").hidden).toBe(true);
    const { folders } = await bed.disk.list("");
    const ofTakes = async () =>
      (await Promise.all(folders.map((id) => bed.disk.list(id)))).flatMap(
        (scene) => scene.folders,
      );
    expect(folders).toHaveLength(2);
    expect(await ofTakes()).toHaveLength(1);
    settle();
    tiles()[0]!.click();
    await arrived();
    expect(title()).toBe(before);
    expect(await ofTakes()).toHaveLength(1);
    openMore();
    expect($("#zip-note").textContent).toMatch(/^It holds 1 take of the scene/);
  });

  it("are deleted only by an answer to a question that names them", async () => {
    // Why this test matters: this takes a voice off the phone for good. A
    // finger that taps twice must not do it.
    const question = $("#question");
    expect(question.hidden).toBe(true);
    await reviewing();
    phone.leaveAr();
    openMore();
    settle();
    named("Delete the scene").click();
    expect(question.hidden).toBe(false);
    expect(question.textContent).toContain(
      "1 take you have not decided about, with voice and movement.",
    );
    expect(document.activeElement).toBe(question);
    expect(isThere("Delete the scene")).toBe(false);
    const visible = [
      ...sheet().querySelectorAll<HTMLButtonElement>("#answers button"),
    ].filter((button) => !button.hidden);
    expect(visible.map((button) => button.textContent)).toEqual([
      "Save a copy first",
      "Delete for good",
      "Keep it",
    ]);
    // The second tap of a finger that taps twice.
    named("Delete for good").click();
    settle();
    named("Keep it").click();
    expect(question.hidden).toBe(true);
    // Back to where it was asked, also after the answer yes.
    expect(sheet().open).toBe(false);
    expect(document.activeElement).toBe(dots());
    expect($("#card-notes").textContent).toMatch(/1 take is not kept yet/);

    openMore();
    settle();
    named("Delete the scene").click();
    settle();
    named("Delete for good").click();
    expect(named("Deleting")).toMatchObject({ disabled: true });
    await vi.waitFor(() =>
      expect($("#status").textContent).toBe("The scene is deleted."),
    );
    expect(question.hidden).toBe(true);
    expect(sheet().open).toBe(false);
    expect(document.activeElement).toBe(dots());
    expect($("#copy").hidden).toBe(true);
    const [sceneId] = (await bed.disk.list("")).folders;
    expect((await bed.disk.list(sceneId!)).folders).toEqual([]);
  });

  it("leave the focus on the next scene when one is deleted", async () => {
    // Why this test matters: the dots are gone while the next one opens. What
    // has the focus then is where a keyboard and a screen reader go on.
    await perform();
    tap("New play");
    await backFromCast();
    await perform();
    await arrived();
    openMore();
    tap("Delete the scene");
    tap("Delete for good");
    await vi.waitFor(() =>
      expect($("#status").textContent).toBe("The scene is deleted."),
    );
    await arrived();
    expect(document.activeElement).toBe($("#card"));
  });
});

describe("a scene of another version in the list", () => {
  // Why this test matters: it cannot be opened, so the button behind the dots
  // is never about it. Its own one must not open it, nor delete at once.
  it("is deleted from there, after one question", async () => {
    phone.page.die();
    const id = "0000000zz-0001";
    await bed.disk.write(`${id}/play.json`, '{"version":99}');
    await openPage();
    await arrived();
    expect(tiles()).toHaveLength(1);
    const remove = [...document.querySelectorAll("#tiles button")].at(-1)!;
    expect(remove.textContent).toBe("Delete");
    expect(remove.getAttribute("aria-label")).toMatch(/^Delete ./);
    settle();
    (remove as HTMLButtonElement).click();
    expect(sheet().open).toBe(true);
    expect($("#question-title").textContent).toMatch(/^Delete ".*"\?$/);
    expect((await bed.disk.list(id)).files).toEqual(["play.json"]);
    tap("Delete for good");
    await arrived();
    await vi.waitFor(() => expect(sheet().open).toBe(false));
    expect(tiles()).toEqual([]);
    expect($("#status").textContent).toBe("The scene is deleted.");
  });

  it("is the only one with such a button", async () => {
    await perform();
    await arrived();
    tap("New play");
    await vi.waitFor(() => expect(tiles()).toHaveLength(1));
    expect(document.querySelectorAll("#tiles button")).toHaveLength(1);
  });
});

describe("the scenes on the page", () => {
  const stages = () => document.querySelectorAll("#card .stage").length;

  it("greet the first visit with who can be played, and no list", async () => {
    expect($("#start-page").dataset["card"]).toBe("welcome");
    expect(stages()).toBe(1);
    await vi.waitFor(() =>
      expect(
        [...document.querySelectorAll<HTMLImageElement>("#card img")].map(
          (image) => image.getAttribute("src"),
        ),
      ).toEqual([
        "picture:builtin:king",
        "picture:builtin:jester",
        "picture:builtin:squirrel",
      ]),
    );
    // One picture for all scenes that show the same character.
    expect(phone.device.pictureOf).toHaveBeenCalledTimes(3);
    expect(tiles()).toEqual([]);
    expect(isThere("New play")).toBe(true);
    expect($("#others h2").hidden).toBe(true);
    expect(isThere("Open a file")).toBe(true);
  });

  it("can be asked for again where they cannot be read", async () => {
    const { files } = phone.page;
    const list = files.list.bind(files);
    const bad = vi
      .spyOn(files, "list")
      .mockImplementation((path) =>
        path === "" ? Promise.reject(new Error("bad sector")) : list(path),
      );
    hides("visible");
    await vi.waitFor(() => expect($("#unlisted").hidden).toBe(false));
    expect($("#unlisted p").textContent).toMatch(/cannot be read/);
    expect($("#start-page").dataset["card"]).toBe("scene");
    bad.mockImplementation(list);
    $("#unlisted button").click();
    expect($("#unlisted button")).toMatchObject({
      textContent: "Trying again",
      disabled: true,
    });
    await vi.waitFor(() => expect($("#unlisted").hidden).toBe(true));
    expect($("#start-page").dataset["card"]).toBe("welcome");
  });

  it("go to the top by a tap, and the focus goes along", async () => {
    // Why this test matters: a tile that is tapped is gone the next moment.
    // Whoever uses a keyboard or a screen reader would be nowhere then.
    await perform();
    tap("New play");
    await backFromCast();
    settle();
    const [tile] = tiles();
    tile!.focus();
    tile!.click();
    expect($("#start-page").dataset["card"]).toBe("opening");
    expect($("#card").getAttribute("aria-busy")).toBe("true");
    expect(tiles()).toEqual([]);
    expect(document.activeElement).toBe($("#card"));
    expect($<HTMLButtonElement>("#start").disabled).toBe(true);
    await vi.waitFor(() =>
      expect($("#start-page").dataset["card"]).toBe("scene"),
    );
    expect($("#card").getAttribute("aria-busy")).toBe("false");
    expect($<HTMLButtonElement>("#start").disabled).toBe(false);
    // The empty one is no scene that anybody would look for.
    expect(tiles()).toEqual([]);
  });

  const choose = (file: Blob): void => {
    const input = $<HTMLInputElement>("#file");
    Object.defineProperty(input, "files", {
      configurable: true,
      value: [file],
    });
    input.dispatchEvent(new Event("change"));
  };

  it("come out of a file by one tap, which can be called off", async () => {
    await perform();
    $("#zip").click();
    await vi.waitFor(() => expect(phone.files).toHaveLength(1));
    await vi.waitFor(() =>
      expect($("#status").textContent).toMatch(/^Saved as/),
    );
    const { blob } = phone.files[0]!;
    const picks = vi.spyOn($<HTMLInputElement>("#file"), "click");
    tap("Open a file");
    expect(picks).toHaveBeenCalledTimes(1);

    choose(blob);
    expect($("#start-page").dataset["card"]).toBe("file");
    expect($("#taking").hidden).toBe(false);
    expect($("#others").inert).toBe(true);
    $("#call-off").click();
    expect($("#call-off")).toMatchObject({
      textContent: "Stopping",
      disabled: true,
    });
    await vi.waitFor(() =>
      expect($("#status").textContent).toBe("The file was not opened."),
    );
    expect(tiles()).toEqual([]);

    choose(blob);
    await vi.waitFor(() => expect(tiles()).toHaveLength(1));
    await vi.waitFor(() =>
      expect($("#status").textContent).toBe(
        "You had this scene already. This is a second copy.",
      ),
    );
    expect(title()).toMatch(/ \(2\)$/);
    expect($("#card-origin").textContent).toMatch(/^Second copy, opened/);
    expect($("#others").inert).toBe(false);

    choose(new Blob(["a letter"]));
    await vi.waitFor(() => expect($("#status").className).toBe("bad"));
    expect($("#status").textContent).toMatch(/^There is no scene in this file/);
    expect($("#log-now").hidden).toBe(false);
    expect(title()).toMatch(/ \(2\)$/);
  });

  it("get their name behind the dots", async () => {
    await perform();
    openMore();
    // No keyboard comes up over what is to be read.
    expect(document.activeElement).toBe($("#more"));
    const name = $<HTMLInputElement>("#name");
    const write = (text: string): void => {
      name.value = text;
      name.dispatchEvent(new Event("input"));
    };
    write("The nut");
    $("#naming").dispatchEvent(new Event("submit", { cancelable: true }));
    expect(sheet().open).toBe(false);
    expect(title()).toBe("The nut");
    openMore();
    write("Another");
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      cancelable: true,
    });
    name.dispatchEvent(escape);
    // The key would put the sheet away as well.
    expect(escape.defaultPrevented).toBe(true);
    expect(name.value).toBe("The nut");
    settle();
    $("#more-close").click();
    expect(title()).toBe("The nut");
  });

  it("keep what is up when a tap misses the buttons in it", async () => {
    // Why this test matters: a finger that slips off a button hits the edge of
    // the sheet, and what was typed or asked would be gone.
    await perform();
    openMore();
    sheet().getBoundingClientRect = () => new DOMRect(0, 300, 400, 200);
    const tapAt = (clientY: number) => {
      settle();
      const at = { clientX: 10, clientY, bubbles: true };
      sheet().dispatchEvent(new MouseEvent("click", at));
    };
    tapAt(310);
    expect(sheet().open).toBe(true);
    tapAt(290);
    expect(sheet().open).toBe(false);
  });

  it("put away what is up for a back gesture and a tap beside it", async () => {
    await perform();
    openMore();
    const cancel = new Event("cancel", { cancelable: true });
    sheet().dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(sheet().open).toBe(false);
    openMore();
    settle();
    sheet().click();
    expect(sheet().open).toBe(false);
    // A browser closes it without asking at a second one.
    openMore();
    sheet().close();
    expect(sheet().open).toBe(false);
    openMore();
    expect(sheet().open).toBe(true);
  });

  it("are told of once when the browser may clear them", async () => {
    stopped.abort();
    phone.page.die();
    bed = theaterBed();
    document.body.innerHTML = BODY!;
    phone = theaterPhone(bed.page());
    phone.device.persist.mockResolvedValue(false);
    phone.page.persist = () => Promise.resolve(false);
    startTheaterPage(document, phone.device, "", new AbortController().signal);
    await vi.waitFor(() =>
      expect($("#status").textContent).toBe("Nothing is recorded yet."),
    );
    await reviewing();
    phone.leaveAr();
    await vi.waitFor(() => expect($("#clearing").hidden).toBe(false));
    $("#clearing button").click();
    expect($("#clearing").hidden).toBe(true);
  });
});

describe("a phone without room", () => {
  it("is told of in AR and outside, and leaving is warned of until all is written", async () => {
    // Why this test matters: until then the take exists only in this page.
    await ready();
    expect(warns()).toBe(false);
    await recording();
    phone.page.failOf = /write/;
    phone.run(1);
    phone.speak();
    await vi.waitFor(() => expect($(".held-back").hidden).toBe(false));
    expect($(".held-back").textContent).toMatch(/no room left/);
    expect(warns()).toBe(true);
    phone.leaveAr();
    expect(warns()).toBe(true);
    expect($("#trouble").hidden).toBe(false);
    const again = $<HTMLButtonElement>("#trouble button");
    again.click();
    expect(again).toMatchObject({ textContent: "Writing", disabled: true });
    await vi.waitFor(() => expect($("#status").className).toBe("bad"));
    expect(warns()).toBe(true);
    phone.page.failOf = null;
    again.click();
    await vi.waitFor(() => expect($("#trouble").hidden).toBe(true));
    expect(warns()).toBe(false);
  });
});

describe("a phone that has room again while AR runs", () => {
  it("writes what it held from where that is told", async () => {
    // Why this test matters: leaving AR to press a button puts the stage away.
    await reviewing();
    finger("pointerup");
    phone.page.failOf = /play\.json/;
    tap("Keep");
    await vi.waitFor(() => expect($(".held-back").hidden).toBe(false));
    await until("reviewing");
    const again = $<HTMLButtonElement>(".held-back button");
    expect(again).toMatchObject({ textContent: "Write it again" });
    again.click();
    expect(again).toMatchObject({ textContent: "Writing", disabled: true });
    await vi.waitFor(() => expect($(".dock p").className).toBe("bad"));
    expect(again.disabled).toBe(false);
    phone.page.failOf = null;
    again.click();
    await vi.waitFor(() => expect($(".held-back").hidden).toBe(true));
    expect(warns()).toBe(false);
  });

  it("offers nothing to tap while somebody acts", async () => {
    await ready();
    await recording();
    phone.page.failOf = /write/;
    phone.run(1);
    phone.speak();
    await vi.waitFor(() => expect($(".held-back").hidden).toBe(false));
    expect($(".held-back button").hidden).toBe(true);
  });
});

it("warns of leaving while a change is on its way to the disk", async () => {
  // Why this test matters: a pin that was just set, or an undo, is seen at
  // once. Whoever leaves then does not know that it is not written yet.
  await reviewing();
  tap("Keep");
  await until("kept");
  tap("Open the takes");
  expect(warns()).toBe(false);
  phone.page.holdOf = /write .*play\.json/;
  tap("Undo keep King");
  expect(warns()).toBe(true);
  phone.page.release();
  await vi.waitFor(() => expect(warns()).toBe(false));
});

it("writes what nobody expected into the log", async () => {
  window.dispatchEvent(
    new ErrorEvent("error", { error: new RangeError("boom") }),
  );
  window.dispatchEvent(
    Object.assign(new Event("unhandledrejection"), {
      reason: new TypeError("late"),
    }),
  );
  openMore();
  named("Save the log").click();
  await vi.waitFor(() => expect(phone.files).toHaveLength(1));
  const log = await phone.files[0]!.blob.text();
  expect(log).toContain("RangeError");
  expect(log).toContain("TypeError");
});

describe("what leaves the phone by itself", () => {
  it("is no recording of the page's use: none is wired in", () => {
    // Why this test matters: the tour maker's troubleshooting recording holds
    // positions and pictures. A voice and a body must not get into one.
    const seen = new Set<string>();
    const IMPORTS = /^(?:import|export) (?!type )(?:[^";]*from )?"(\.[^"]+)"/gm;
    const visit = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const [, path] of readFileSync(file, "utf8").matchAll(IMPORTS)) {
        const at = resolve(dirname(file), path!);
        if (!/\.(css|json)$/.test(at)) visit(at.replace(/(\.[jt]s)?$/, ".ts"));
      }
    };
    visit(resolve(HERE, "theater-page.ts"));
    expect(seen.size).toBeGreaterThan(20);
    expect([...seen].filter((f) => /authoring|housekeeping/.test(f))).toEqual(
      [],
    );
  });

  it("is an error report without anything of a take", async () => {
    // Why this test matters: a report notes what was tapped, by the name a
    // button gives itself, and a block of the strip is named by its take.
    await reviewing();
    tap("Keep");
    await until("kept");
    const { beforeBreadcrumb } = strictSentryOptions("tour-viewer");
    const crumbs = [...document.querySelectorAll("[aria-label]")].map((e) =>
      beforeBreadcrumb!({
        category: "ui.click",
        message: `div.lanes > button.${e.className}[aria-label="${e.getAttribute("aria-label")}"]`,
      }),
    );
    expect(crumbs.length).toBeGreaterThan(4);
    expect(JSON.stringify(crumbs)).not.toMatch(/King|0:0/);
  });
});
