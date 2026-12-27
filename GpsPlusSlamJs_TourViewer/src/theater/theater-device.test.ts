/**
 * Why these tests matter: this seam is all that stands between the page and
 * the phone. A page that anybody could hand another device would record into
 * something else, and a device's own names tell more of a person than the log
 * may hold.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { outputKinds, storageFacts, theaterDevice } from "./theater-device";

afterEach(() => vi.unstubAllGlobals());

const output = (label: string) => ({ kind: "audiooutput", label });
const devicesOf = (...devices: object[]) => ({
  enumerateDevices: () => Promise.resolve(devices as MediaDeviceInfo[]),
});

describe("the sound's way out", () => {
  it("is told by its kind and never by its name", async () => {
    const kinds = await outputKinds(
      devicesOf(
        output("Speakerphone"),
        output("Headset earpiece"),
        output("Bluetooth headset Mia's buds"),
        { kind: "audioinput", label: "USB microphone" },
      ),
    );
    expect(kinds).toBe("bluetooth, phone");
  });

  it("is unknown where the browser names none", async () => {
    expect(await outputKinds(devicesOf())).toBe("unknown");
  });
});

describe("the room on the phone", () => {
  it("is told in numbers", async () => {
    const facts = await storageFacts({
      estimate: () => Promise.resolve({ usage: 5, quota: 50 }),
      persisted: () => Promise.resolve(true),
    });
    expect(facts).toEqual({ usedBytes: 5, quotaBytes: 50, persisted: true });
  });

  it("is unknown to a browser that does not say", async () => {
    const unknown = { usedBytes: null, quotaBytes: null, persisted: null };
    expect(await storageFacts({})).toEqual(unknown);
    const refuses = { estimate: () => Promise.reject(new Error("no")) };
    expect(await storageFacts(refuses)).toEqual(unknown);
  });
});

// Why this test matters: a figure with spread arms is broader than a card is
// wide. Pressed into the shape of the others it is another figure, and a
// picture of twelve megabytes would be held for a stamp.
it.each([
  [512, 1024, 256, 512],
  [1024, 1024, 512, 512],
  [1000, 100, 512, 51],
  [3000, 1, 512, 1],
])("makes a card's picture of %d x %d no other shape", async (...sizes) => {
  const [width, height, w, h] = sizes;
  const idle = { width, height } as HTMLCanvasElement;
  const drawImage = vi.fn();
  const toDataURL = () => "data:picture";
  const canvas = { getContext: () => ({ drawImage }), toDataURL };
  vi.stubGlobal("document", { createElement: () => canvas });
  const own = {
    size: { sizeM: 1, headM: 0.8 },
    paint: () => ({
      pictures: { idle },
      layout: { crownTop: 0, neck: 0.3 },
    }),
  };
  expect(await theaterDevice().pictureOf("own:a", own)).toBe("data:picture");
  expect(canvas).toMatchObject({ width: w, height: h });
  expect(drawImage).toHaveBeenCalledWith(idle, 0, 0, w, h);
});

it("takes no other device from a page outside of development", () => {
  // Why this test matters: a unit test stands for every build that is not the
  // development server's.
  vi.stubGlobal("window", { __theaterDevice: { openAr: "another" } });
  expect(theaterDevice().openAr).not.toBe("another");
});
