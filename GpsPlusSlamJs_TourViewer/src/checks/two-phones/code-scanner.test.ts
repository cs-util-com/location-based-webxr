/**
 * Why these tests matter: a phone whose own detector is missing, broken or
 * blind must still read the code, or the check ends before it began. The
 * real decoder reads a real code here; the camera is in
 * `two-phones-check.spec.js`.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import QRCode from "qrcode";
import { describe, expect, it, vi } from "vitest";
import { prepareZXingModule, readBarcodes } from "zxing-wasm/reader";

import { createCodeReader } from "./code-scanner";
import { encodePairing } from "./pairing-code";

const IMAGE = { width: 1, height: 1 } as ImageData;
const says = (text: string | null) => vi.fn(() => Promise.resolve(text));

describe("createCodeReader", () => {
  it("uses the browser's detector alone while it finds codes", async () => {
    const load = vi.fn();
    expect(await createCodeReader(says("A"), load)(IMAGE)).toBe("A");
    expect(load).not.toHaveBeenCalled();
  });

  it("uses the script at once where the detector is missing or throws", async () => {
    const load = vi.fn(() => Promise.resolve(says("B")));
    expect(await createCodeReader(null, load)(IMAGE)).toBe("B");
    const broken = vi.fn(() => Promise.reject(new Error("no service")));
    expect(await createCodeReader(broken, load)(IMAGE)).toBe("B");
  });

  it("adds the script after a while when the detector stays blind", async () => {
    const load = vi.fn(() => Promise.resolve(says("B")));
    const read = createCodeReader(says(null), load);
    const texts: (string | null)[] = [];
    for (let i = 0; i < 20; i += 1) texts.push(await read(IMAGE));
    expect(texts.slice(0, 14)).toEqual(Array(14).fill(null));
    expect(texts.at(-1)).toBe("B");
    expect(load).toHaveBeenCalledOnce();
  });
});

describe("the script decoder", () => {
  // Why this test matters: the code must be readable from a phone held at
  // arm's length. Here the longest code fills only about a third of the
  // picture's width, at 3 picture points per square and low contrast.
  it("reads the longest code of this page when it is small and pale", async () => {
    const wasm = createRequire(import.meta.url).resolve(
      "zxing-wasm/reader/zxing_reader.wasm",
    );
    await prepareZXingModule({
      overrides: { wasmBinary: new Uint8Array(readFileSync(wasm)).buffer },
      fireImmediately: true,
    });
    const code = encodePairing({
      role: "offer",
      pairId: 65_535,
      ufrag: "mI/o",
      password: "Z1kRqi2G2LEhQJ31ocm3q9D+",
      fingerprint: Array.from({ length: 32 }, (_, i) => (i * 37) % 256),
      addresses: [
        { kind: "ipv4", address: "192.168.43.1", port: 40_001 },
        { kind: "ipv4", address: "10.11.12.13", port: 40_002 },
        { kind: "ipv4", address: "100.64.3.4", port: 40_003 },
        {
          kind: "mdns",
          address: "0f1e2d3c-4b5a-4968-8776-655443322110.local",
          port: 40_004,
        },
        {
          kind: "ipv6",
          address: "fd00:1:2:3:4:5:6:7",
          port: 40_005,
        },
      ],
    });
    const { size, data } = QRCode.create(code, {
      errorCorrectionLevel: "M",
    }).modules;
    const [width, height, at, px] = [480, 640, 120, 3];
    const picture = new Uint8ClampedArray(width * height * 4).fill(170);
    for (let y = 0; y < size * px; y += 1) {
      for (let x = 0; x < size * px; x += 1) {
        const dark = data[Math.floor(y / px) * size + Math.floor(x / px)] === 1;
        picture.fill(
          dark ? 70 : 170,
          ((y + at) * width + x + at) * 4,
          ((y + at) * width + x + at) * 4 + 3,
        );
      }
    }
    const [found] = await readBarcodes(
      { data: picture, width, height, colorSpace: "srgb" },
      { formats: ["QRCode"], maxNumberOfSymbols: 1 },
    );
    expect(found?.text).toBe(code);
  });
});
