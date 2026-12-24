/**
 * Why these tests matter: a person acts a take once. From the first tap to
 * the zip nothing they recorded may be lost, shown as kept when it is not, or
 * hidden behind something else, and nothing may start without them.
 */
import { BlobReader, ZipReader } from "@zip.js/zip.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { theaterPhone, type TheaterPhone } from "../test-support/theater-phone";
import { openLast, record, theaterBed } from "../test-support/theater-bed";
import { FakeRecorder } from "../test-support/theater-recorder";
import { keptTakes } from "../theater-document";
import { dockView, startView, stripModel } from "./page-view";
import {
  createTheaterDirector,
  type TheaterDirector,
} from "./theater-director";
import type { FlowState } from "./theater-session-slice";

let bed: ReturnType<typeof theaterBed>;
let phone: TheaterPhone;
let director: TheaterDirector;
const overlay = {} as HTMLElement;

const s = () => director.getState();
const state = (): FlowState => s().theater.session.state;
const kept = () => keptTakes(s().theater.document.scene);
const draft = () => s().theater.document.draft;
const until = (wanted: FlowState) =>
  vi.waitFor(() => expect(state()).toBe(wanted));
const dock = () => dockView(s(), director.headS());
const labels = () => dock().acts.map((act) => act.label);
const start = () => startView(s());
/** What the page wrote so far is on the disk. */
const settled = () =>
  vi.waitFor(async () => {
    const before = phone.page.steps.length;
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(phone.page.steps.length).toBe(before);
  });

/** A page on the same phone storage as the last one. */
async function openPage(search = ""): Promise<void> {
  phone = theaterPhone(bed.page());
  director = createTheaterDirector(phone.device, search);
  await director.open();
}
async function enter(): Promise<void> {
  await director.start(overlay);
  expect(state()).toBe("placing");
  phone.run(0.1);
}
/** Into AR, with the king chosen. */
async function ready(): Promise<void> {
  await enter();
  director.act("place");
  director.pick("king");
  expect(state()).toBe("ready");
}
/** Acts a take of `seconds`, up to its end. From its begin on the writes
 *  `failOf` matches fail. */
async function act(
  seconds: number,
  end: "hold" | "open" = "hold",
  failOf: RegExp | null = null,
): Promise<void> {
  director.act("record");
  await until("countdown");
  phone.run(3);
  await until("recording");
  phone.page.failOf = failOf;
  for (let i = 0; i < seconds; i++) {
    phone.run(1);
    phone.speak(i);
  }
  if (end !== "hold") return;
  director.take.press();
  phone.run(0.6);
  expect(state()).toBe("reviewing");
}
async function keep(): Promise<void> {
  director.act("keep");
  await until("kept");
}
/** The page is gone without a word, as after a crash. */
const crash = () => phone.page.die();

/** Takes of these many seconds that a page recorded before it was gone, and
 *  the next page. */
async function leaveBehind(...seconds: number[]): Promise<void> {
  crash();
  const page = bed.page();
  const scene = await openLast(page);
  for (const slices of seconds) await record(scene, slices);
  await scene.flush();
  page.die();
  await openPage();
}

beforeEach(async () => {
  bed = theaterBed();
  await openPage();
});
afterEach(() => {
  phone.leaveAr();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("starting AR", () => {
  it("asks for the microphone first, so that no question appears in AR", async () => {
    await enter();
    const { openMic, openAr } = phone.device;
    expect(openMic.mock.invocationCallOrder[0]).toBeLessThan(
      openAr.mock.invocationCallOrder[0]!,
    );
    expect(phone.closeMic).toHaveBeenCalledTimes(1);
    expect(openMic).toHaveBeenCalledWith(true);
    expect(director.logText()).toContain('"answer":"granted"');
    expect(director.logText()).toContain("hit-test");
  });

  it("leaves the voice as it is where the address asks for that", async () => {
    crash();
    await openPage("?voice=raw");
    await enter();
    expect(phone.device.openMic).toHaveBeenCalledWith(false);
  });

  it("does not start without a microphone, and says why", async () => {
    phone.device.openMic.mockRejectedValueOnce(
      new DOMException("no", "NotAllowedError"),
    );
    await director.start(overlay);
    expect(phone.device.openAr).not.toHaveBeenCalled();
    expect(start()).toMatchObject({ isBad: true });
    expect(start().text).toMatch(/not allowed/);
    await enter();
  });

  it("asks for another tap when the question took too long", async () => {
    // Why this test matters: the browser starts AR only shortly after a tap.
    // Asked too late it refuses, which reads as a broken phone.
    phone.device.isTapFresh.mockReturnValueOnce(false);
    await director.start(overlay);
    expect(phone.device.openAr).not.toHaveBeenCalled();
    expect(start()).toMatchObject({ isBad: false });
    expect(start().text).toMatch(/once more/);
  });

  it("says that AR did not start, and can be asked again", async () => {
    phone.device.openAr.mockRejectedValueOnce(new Error("no session"));
    await director.start(overlay);
    expect(start().text).toMatch(/AR did not start/);
    expect(state()).toBe("not-in-ar");
    await enter();
  });
});

describe("one character", () => {
  it("is recorded, looked at, kept, and there again on the next day", async () => {
    await ready();
    await act(3);
    expect(draft()!.lengthS).toBeCloseTo(3);
    await keep();
    expect(kept()).toHaveLength(1);
    crash();
    await openPage();
    expect(kept()).toHaveLength(1);
    expect(draft()).toBe(null);
    await enter();
    director.act("place");
    expect(state()).toBe("takes");
  });

  it("shows during the count where the figure will stand", async () => {
    await ready();
    phone.run(0.1);
    expect(phone.figure.update).not.toHaveBeenCalled();
    director.act("record");
    await until("countdown");
    phone.run(1);
    const [placed] = phone.figure.update.mock.lastCall!;
    expect(placed.feet[0]).toBeCloseTo(phone.x);
    phone.run(2);
    await until("recording");
    phone.figure.update.mockClear();
    phone.run(1);
    // The person is the figure: it would stand in the camera.
    expect(phone.figure.update).not.toHaveBeenCalled();
  });

  it("speaks and moves as soon as the take can be played", async () => {
    await ready();
    const from = phone.x + 3;
    await act(3);
    await vi.waitFor(() => expect(phone.context.started).toHaveLength(1));
    expect(phone.context.started[0]).toMatchObject({ offset: 0 });
    expect(director.isPlaying()).toBe(true);
    phone.run(2);
    expect(director.headS()).toBeCloseTo(1.9, 0);
    const [placed, , mouth] = phone.figure.update.mock.lastCall!;
    expect(placed.feet[0]).toBeCloseTo(from + director.headS(), 0);
    expect(mouth).not.toBe("idle");
    phone.run(3);
    expect(director.isPlaying()).toBe(false);
  });

  it("does not begin to speak after the person went on", async () => {
    await ready();
    await act(2);
    director.act("retake");
    await settled();
    expect(phone.context.started).toHaveLength(0);
    expect(state()).toBe("retake");
  });

  it("does not begin to speak late, after the play head was moved", async () => {
    await ready();
    await act(2);
    await keep();
    crash();
    await openPage();
    await enter();
    director.act("place");
    // The take is still being read.
    director.playPause();
    director.seek(1);
    await vi.waitFor(() =>
      expect(Object.values(s().page.takes)).toEqual(["ready"]),
    );
    await settled();
    expect(director.isPlaying()).toBe(false);
    expect(phone.context.started).toHaveLength(0);
  });

  it("comes back after a retake, and replaces only what is kept", async () => {
    await ready();
    await act(2);
    const first = draft()!.takeId;
    director.act("retake");
    await act(3);
    const second = draft()!.takeId;
    director.act("bring back");
    expect(draft()!.takeId).toBe(first);
    director.act("bring back");
    expect(draft()!.takeId).toBe(second);
    await keep();
    expect(kept().map((take) => take.takeId)).toEqual([second]);
  });

  it("is played again from its start by the button of the strip", async () => {
    await ready();
    await act(2);
    await keep();
    phone.context.started.length = 0;
    director.playPause();
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
    expect(phone.context.started).toHaveLength(1);
    director.playPause();
    expect(director.isPlaying()).toBe(false);
    director.seek(1);
    expect(director.headS()).toBe(1);
  });

  it("is made again in its place", async () => {
    await ready();
    await act(2);
    await keep();
    const [old] = kept();
    director.act("next");
    director.select(old!.takeId);
    expect(labels()).toEqual(["Retake"]);
    director.act("retake picked");
    expect(director.headS()).toBe(old!.startS);
    await act(1);
    await keep();
    expect(kept()).toHaveLength(1);
    expect(kept()[0]!.takeId).not.toBe(old!.takeId);
  });

  it("begins the next take where the last one of the character ends", async () => {
    await ready();
    await act(2);
    await keep();
    director.act("next");
    director.pick("king");
    expect(director.headS()).toBeCloseTo(kept()[0]!.lengthS);
    // The figure of the last take would stand in the way, on the very spot.
    director.act("record");
    await until("countdown");
    phone.run(3);
    await until("recording");
    phone.figure.update.mockClear();
    phone.run(1);
    expect(phone.figure.update).not.toHaveBeenCalled();
  });
});

describe("a take that was cut off", () => {
  it.each([
    ["the page is left", () => director.left()],
    ["the phone loses its place for good", () => phone.loseSpace(false)],
    [
      "the microphone ends",
      () => phone.mic.track.dispatchEvent(new Event("ended")),
    ],
    [
      "the recorder fails",
      () =>
        FakeRecorder.last.dispatchEvent(
          Object.assign(new Event("error"), { error: new Error("x") }),
        ),
    ],
  ])("waits for its decision when %s", async (_name, happens) => {
    await ready();
    await act(2, "open");
    happens();
    expect(state()).toBe("recovering");
    expect(dock().text).toMatch(
      /^The .*\. The King's take is safe up to there: 0:02\.$/,
    );
    director.act("watch");
    await keep();
    expect(kept()).toHaveLength(1);
  });

  it("goes on when the phone finds its place by a known step", async () => {
    await ready();
    await act(1, "open");
    phone.loseSpace(true);
    expect(state()).toBe("recording");
    expect(director.logText()).toContain("space reset");
  });

  it("waits outside of AR when AR ends, and is asked about in the next one", async () => {
    await ready();
    await act(2, "open");
    phone.leaveAr();
    expect(state()).toBe("not-in-ar");
    expect(start().text).toContain("1 take waits for your decision");
    await enter();
    director.act("place");
    expect(state()).toBe("recovering");
    expect(dock().text).toContain("was never decided");
  });

  it("is offered by the next page after a crash", async () => {
    await ready();
    await act(2, "open");
    await settled();
    crash();
    await openPage();
    expect(start().text).toContain("1 take waits for your decision");
    await enter();
    director.act("place");
    expect(state()).toBe("recovering");
    director.act("watch");
    await vi.waitFor(() => expect(director.isPlaying()).toBe(true));
    await keep();
    expect(kept()).toHaveLength(1);
  });

  it("offers the next one in the same moment in which one is discarded", async () => {
    // Why this test matters: with a moment in between, a tap meant for the
    // first answers the question about the second.
    await leaveBehind(1, 2, 3);
    expect(start().text).toContain("3 takes wait");
    await enter();
    director.act("place");
    const seen: string[] = [];
    for (const _ of [1, 2, 3]) {
      expect(state()).toBe("recovering");
      seen.push(draft()!.takeId);
      director.act("discard");
    }
    expect(new Set(seen).size).toBe(3);
    expect(state()).toBe("retake");
    expect(draft()).toBe(null);
  });

  it("does not put another one before a person who makes one again", async () => {
    await leaveBehind(1, 2);
    await enter();
    director.act("place");
    director.act("watch");
    director.act("retake");
    expect(state()).toBe("retake");
    await act(1);
    await keep();
    director.act("next");
    expect(state()).toBe("recovering");
  });

  it("without a voice is never offered, and its folder is cleared away", async () => {
    await ready();
    await act(0, "open");
    await settled();
    crash();
    await openPage();
    expect(start().text).toBe("Nothing is recorded yet.");
    const [sceneId] = (await bed.disk.list("")).folders;
    await vi.waitFor(async () =>
      expect((await bed.disk.list(sceneId!)).folders).toEqual([]),
    );
  });
});

describe("keeping a take", () => {
  it("is refused for one without a voice, whatever the page knows", async () => {
    await ready();
    await act(0, "open");
    director.take.press();
    phone.run(0.6);
    director.act("keep");
    await until("reviewing");
    expect(kept()).toHaveLength(0);
    expect(dock().text).toMatch(/gave no sound/);
    await vi.waitFor(() => expect(labels()).toEqual(["Retake"]));
  });

  it("says when there is no room, keeps nothing half, and works when there is", async () => {
    await ready();
    await act(2, "open", /write/);
    director.take.press();
    phone.run(0.6);
    await settled();
    expect(s().page.trouble).toMatch(/room/);
    director.act("keep");
    await vi.waitFor(() => expect(dock()).toMatchObject({ isBad: true }));
    expect(state()).toBe("reviewing");
    expect(dock().text).toMatch(/room/);
    phone.page.failOf = null;
    await keep();
    expect(s().page.trouble).toBe(null);
    crash();
    await openPage();
    expect(kept()).toHaveLength(1);
  });

  it("is not done when only its voice cannot be written", async () => {
    // Why this test matters: the scene file is small and may still find room.
    // It must not name a take that is not whole on the disk.
    await ready();
    await act(2, "open", /write [^/]+\/[^/]+\//);
    director.take.press();
    phone.run(0.6);
    director.act("keep");
    await vi.waitFor(() => expect(dock()).toMatchObject({ isBad: true }));
    expect(state()).toBe("reviewing");
    expect(kept()).toHaveLength(0);
    await settled();
    crash();
    await openPage();
    expect(kept()).toHaveLength(0);
  });

  it("tells once that the browser may clear the recordings", async () => {
    phone.device.persist.mockResolvedValue(false);
    await ready();
    await act(1);
    await keep();
    expect(dock().text).toMatch(/may clear/);
    expect(labels()).toEqual(["Another take", "Export the scene"]);
    director.act("next");
    director.pick("king");
    await act(1);
    await keep();
    expect(dock().text).not.toMatch(/may clear/);
  });

  it("shows a kept take whose files are gone, and plays the others", async () => {
    // Why this test matters: a crash in the middle of a deletion or a full
    // disk leaves a scene that names what is not there.
    await ready();
    await act(2);
    await keep();
    director.act("next");
    director.pick("king");
    await act(2);
    await keep();
    const [gone] = kept();
    crash();
    const [sceneId] = (await bed.disk.list("")).folders;
    await bed.disk.remove(`${sceneId}/${gone!.takeId}`);
    await openPage();
    await enter();
    director.act("place");
    await vi.waitFor(() =>
      expect(stripModel(s()).blocks.map((b) => b.isMissing)).toEqual([
        true,
        false,
      ]),
    );
    director.playPause();
    await vi.waitFor(() => expect(phone.context.started).toHaveLength(1));
    phone.run(1);
    director.select(gone!.takeId);
    expect(dock().text).toMatch(/cannot be read/);
  });
});

describe("what is handed over", () => {
  const entries = async (n: number): Promise<string[]> => {
    const reader = new ZipReader(new BlobReader(phone.files[n]!.blob));
    return (await reader.getEntries()).map((entry) => entry.filename);
  };

  it("is the scene with every take and the log", async () => {
    await ready();
    await act(1);
    await keep();
    director.act("open and export");
    await until("exported");
    const [file] = phone.files;
    expect(file!.name).toMatch(/^\d{4}-\d\d-\d\d-\d{4}-theater-/);
    expect(dock().text).toContain(file!.name);
    const names = await entries(0);
    expect(names).toEqual(expect.arrayContaining(["scene.json", "log.json"]));
    expect(names.some((n) => n.startsWith(kept()[0]!.takeId))).toBe(true);
    director.act("done");
    expect(state()).toBe("takes");
  });

  it("says so when the file did not leave the page", async () => {
    await ready();
    await act(1);
    await keep();
    phone.device.handOver.mockResolvedValueOnce(false);
    director.act("open and export");
    await vi.waitFor(() => expect(dock().isBad).toBe(true));
    expect(state()).toBe("takes");
    expect(dock().text).toMatch(/not saved/);
  });

  it("can be saved without AR, with the takes that nobody decided about", async () => {
    await ready();
    await act(1, "open");
    phone.leaveAr();
    expect(start().zipNote).toContain("1 take you have not decided about");
    await director.saveZip();
    expect(start().text).toContain(phone.files[0]!.name);
    expect((await entries(0)).some((n) => n.includes("/"))).toBe(true);
  });

  it("is the log alone, by one tap, also when no scene opens", async () => {
    crash();
    phone = theaterPhone(bed.page());
    phone.device.files.mockRejectedValue(new Error("no files here"));
    director = createTheaterDirector(phone.device, "");
    await director.open();
    expect(start().text).toBe("no files here");
    expect(start().log.isDisabled).toBe(false);
    await director.saveLog();
    const [file] = phone.files;
    expect(file!.name).toMatch(/^\d{4}-.*\.json$/);
    expect(await file!.blob.text()).toContain("no files here");
  });
});

describe("another scene", () => {
  it("is refused while a take waits for its decision", async () => {
    // Why this test matters: the page opens the last scene. Behind an empty
    // new one nobody would ever be asked about this take again.
    await ready();
    await act(1, "open");
    phone.leaveAr();
    await director.newScene();
    expect(start()).toMatchObject({ isBad: true });
    expect(start().text).toMatch(/waits/);
    expect(draft()).not.toBe(null);
    expect((await bed.disk.list("")).folders).toHaveLength(1);
  });

  it("begins empty, with the old one and its log on the disk", async () => {
    await ready();
    await act(1);
    await keep();
    phone.leaveAr();
    const [old] = (await bed.disk.list("")).folders;
    await director.newScene();
    expect(kept()).toHaveLength(0);
    expect(director.headS()).toBe(0);
    expect((await bed.disk.list("")).folders).toHaveLength(2);
    const log = await (await bed.disk.read(`${old}/log.json`))!.text();
    expect(log).toContain('"event":"done"');
    await ready();
    await act(1);
    await keep();
    expect(kept()).toHaveLength(1);
  });

  it("is not made while something of the old one is not written", async () => {
    await ready();
    await act(1);
    await keep();
    phone.leaveAr();
    await settled();
    // There is room for a new scene, and none for what is left of the old.
    const [old] = (await bed.disk.list("")).folders;
    phone.page.failOf = new RegExp(`write ${old}/`);
    await director.newScene();
    expect(start().isBad).toBe(true);
    expect(kept()).toHaveLength(1);
  });

  it("in another tab is not opened twice", async () => {
    const mine = director;
    phone = theaterPhone(bed.page());
    director = createTheaterDirector(phone.device, "");
    await director.open();
    expect(start()).toMatchObject({ does: "retry" });
    expect(start().text).toMatch(/another tab/);
    expect(mine.getState().page.scene.is).toBe("open");
  });
});

it("warns without ending anything when the stage may have moved", async () => {
  await ready();
  await act(1);
  await keep();
  phone.loseSpace(false);
  expect(state()).toBe("kept");
  expect(dock().text).toMatch(/lost its place/);
  director.act("next");
  expect(dock().isBad).toBe(false);
});

it("moves the stage while nobody has acted on it", async () => {
  await enter();
  director.act("place");
  expect(labels()).toEqual(["Move the stage"]);
  director.act("move stage");
  expect(state()).toBe("placing");
  expect(phone.stage.unplace).toHaveBeenCalled();
});

it("waits for a floor", async () => {
  phone.stage.hasSurface.mockReturnValue(false);
  await enter();
  expect(dock().acts[0]).toMatchObject({ isDisabled: true });
  phone.stage.hasSurface.mockReturnValue(true);
  phone.run(0.1);
  expect(dock().acts[0]).toMatchObject({ isDisabled: false });
});

it("keeps a log without a place, a turn or a sound", async () => {
  await ready();
  await act(2);
  await keep();
  const pages = (JSON.parse(director.logText()) as { pages: unknown[] }).pages;
  const text = JSON.stringify(pages);
  expect(text).toContain('"take stopped"');
  expect(text).toContain('"to":"kept"');
  expect(text).not.toMatch(/position|rotation|startPoint|"feet"/);
});

it("saves what is missing at a tap", async () => {
  await ready();
  await act(1, "open", /write/);
  phone.leaveAr();
  await vi.waitFor(() => expect(s().page.trouble).not.toBe(null));
  await director.writeAgain();
  expect(start().isBad).toBe(true);
  phone.page.failOf = null;
  await director.writeAgain();
  expect(s().page.trouble).toBe(null);
  expect(start().isBad).toBe(false);
});
