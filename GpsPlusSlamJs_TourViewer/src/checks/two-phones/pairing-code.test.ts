/**
 * Why these tests matter: the code is the only thing that passes between
 * two phones without internet. A byte lost in it gives a link that never
 * opens and says nothing about why, and a code that is too long cannot be
 * scanned from a phone's screen.
 */
import fc from "fast-check";
import QRCode from "qrcode";
import { describe, expect, it } from "vitest";

import {
  decodePairing,
  encodePairing,
  isPairingCode,
  ownCandidates,
  payloadFromSdp,
  sdpFromPayload,
  type PairingPayload,
} from "./pairing-code";

/** An offer as Chrome writes it, with the camera allowed. */
const offer = (...candidates: string[]): string =>
  [
    "v=0",
    "o=- 716430750923542528 2 IN IP4 127.0.0.1",
    "s=-",
    "t=0 0",
    "a=group:BUNDLE 0",
    "a=extmap-allow-mixed",
    "a=msid-semantic: WMS",
    "m=application 59559 UDP/DTLS/SCTP webrtc-datachannel",
    "c=IN IP4 192.168.43.1",
    ...candidates.map((c) => `a=candidate:${c}`),
    "a=ice-ufrag:mI/o",
    "a=ice-pwd:Z1kRqi2G2LEhQJ31ocm3q9D+",
    "a=ice-options:trickle",
    "a=fingerprint:sha-256 29:E1:D2:F6:6D:70:5D:AB:43:85:34:84:FF:16:10:36:0A:26:0C:48:08:A2:B6:20:DF:C5:E5:DA:75:B3:8E:0E",
    "a=setup:actpass",
    "a=mid:0",
    "a=sctp-port:5000",
    "a=max-message-size:262144",
    "",
  ].join("\r\n");

const MOBILE =
  "1 1 udp 2122260223 100.72.3.4 40001 typ host generation 0 network-id 1 network-cost 900";
const HOTSPOT =
  "2 1 udp 2122194687 192.168.43.1 40002 typ host generation 0 network-id 2 network-cost 10";
const IPV6 =
  "3 1 udp 2122194000 2a01:598::3caf:0:c36c 40003 typ host generation 0 network-id 1 network-cost 900";
const TCP =
  "4 1 tcp 1518280447 192.168.43.1 9 typ host tcptype active generation 0 network-id 2";
const HIDDEN_NAME =
  "5 1 udp 2113937151 0b5ab1f2-7c0e-4e39-9d1f-3f2f1c1a7e55.local 40005 typ host generation 0 network-cost 999";

describe("the pairing code", () => {
  it("gives the other phone everything that differs between two offers", () => {
    const sdp = offer(MOBILE, HOTSPOT, IPV6, TCP, HIDDEN_NAME);
    const payload = payloadFromSdp(sdp, "offer", 4711);
    const read = decodePairing(encodePairing(payload));
    expect(read).toEqual(payload);
    expect(read).toMatchObject({ role: "offer", pairId: 4711 });
    const rebuilt = sdpFromPayload(read);
    for (const line of [
      "a=ice-ufrag:mI/o",
      "a=ice-pwd:Z1kRqi2G2LEhQJ31ocm3q9D+",
      /a=fingerprint:sha-256 29:E1:.*:8E:0E/.exec(sdp)![0],
      "a=setup:actpass",
    ]) {
      expect(rebuilt).toContain(`${line}\r\n`);
    }
    expect(sdpFromPayload(payloadFromSdp(sdp, "answer", 4711))).toContain(
      "a=setup:active\r\n",
    );
  });

  // Why this test matters: the address in the hotspot's network is the one
  // that can work; it must be in the code and be tried first, and the
  // mobile network's addresses may be cut when there are too many.
  it("puts the local network first and the mobile network last", () => {
    const of = (...candidates: string[]) =>
      payloadFromSdp(offer(...candidates), "offer", 1).addresses.map(
        (a) => a.address,
      );
    expect(of(MOBILE, IPV6, HIDDEN_NAME, HOTSPOT, TCP)).toEqual([
      "192.168.43.1",
      "0b5ab1f2-7c0e-4e39-9d1f-3f2f1c1a7e55.local",
      "100.72.3.4",
      "2a01:598:0:0:0:3caf:0:c36c",
    ]);
    const many = Array.from({ length: 9 }, (_, i) =>
      MOBILE.replace("100.72.3.4", `100.72.3.${i}`),
    );
    const kept = of(...many, HOTSPOT);
    expect(kept).toHaveLength(5);
    expect(kept[0]).toBe("192.168.43.1");
  });

  it("lists every address the phone found, for the file", () => {
    expect(ownCandidates(offer(MOBILE, TCP))).toEqual([
      {
        address: "100.72.3.4",
        port: 40001,
        protocol: "udp",
        type: "host",
        networkId: 1,
        networkCost: 900,
      },
      {
        address: "192.168.43.1",
        port: 9,
        protocol: "tcp",
        type: "host",
        networkId: 2,
        networkCost: null,
      },
    ]);
  });

  // Why this test matters: past about 53 modules a side the squares on a
  // phone's screen get too small for the other phone's camera. Only
  // capital letters and digits keep the code in the denser of the two ways
  // a QR code can hold text.
  it("stays small enough to scan, also with the most addresses", () => {
    const code = (...candidates: string[]) =>
      encodePairing(payloadFromSdp(offer(...candidates), "offer", 65535));
    const modules = (text: string) =>
      QRCode.create(text, { errorCorrectionLevel: "M" }).modules.size;
    const usual = code(HOTSPOT);
    expect(usual).toMatch(/^[A-Z0-9]+$/);
    expect(usual.length).toBeLessThanOrEqual(122);
    expect(modules(usual)).toBeLessThanOrEqual(37);
    const most = code(
      HOTSPOT,
      HOTSPOT.replace("43.1", "44.1"),
      HOTSPOT.replace("43.1", "45.1"),
      IPV6,
      IPV6.replace("c36c", "c36d"),
      IPV6.replace("c36c", "c36e"),
    );
    expect(most.length).toBeLessThanOrEqual(221);
    expect(modules(most)).toBeLessThanOrEqual(49);
  });

  it("reads back whatever it wrote", () => {
    const ice = (minLength: number) =>
      fc.string({
        unit: fc.constantFrom(..."abzABZ0189+/"),
        minLength,
        maxLength: 40,
      });
    const port = fc.integer({ min: 1, max: 65535 });
    const payload: fc.Arbitrary<PairingPayload> = fc.record({
      role: fc.constantFrom("offer", "answer"),
      pairId: fc.integer({ min: 0, max: 65535 }),
      ufrag: ice(4),
      password: ice(22),
      fingerprint: fc
        .uint8Array({ minLength: 32, maxLength: 32 })
        .map((b) => [...b]),
      addresses: fc.array(
        fc.oneof(
          fc.record({
            kind: fc.constant("ipv4" as const),
            address: fc.ipV4(),
            port,
          }),
          fc.record({
            kind: fc.constant("ipv6" as const),
            address: fc
              .array(fc.integer({ min: 0, max: 65535 }), {
                minLength: 8,
                maxLength: 8,
              })
              .map((g) => g.map((n) => n.toString(16)).join(":")),
            port,
          }),
        ),
        { maxLength: 5 },
      ),
    });
    fc.assert(
      fc.property(payload, (p) => {
        expect(decodePairing(encodePairing(p))).toEqual(p);
      }),
    );
  });

  // Why this test matters: a message app may break the line or a person may
  // miss the end when the code is handed over as text. A code that is not
  // whole has to say so instead of giving a link that never opens.
  it("takes a pasted code with breaks, and refuses one that is not whole", () => {
    const code = encodePairing(payloadFromSdp(offer(HOTSPOT), "offer", 7));
    const pasted = ` ${code.slice(0, 30).toLowerCase()}\n${code.slice(30)} `;
    expect(decodePairing(pasted)).toEqual(decodePairing(code));
    expect(isPairingCode(pasted)).toBe(true);
    for (let end = 4; end < code.length; end += 1) {
      expect(isPairingCode(code.slice(0, end)), String(end)).toBe(false);
    }
    expect(isPairingCode("https://example.com/")).toBe(false);
    expect(isPairingCode(`${code}AAAA`)).toBe(false);
    expect(() => decodePairing("https://example.com/")).toThrow(
      "not a code of this page",
    );
  });

  // Why this test matters: without a camera a person types the code. A wrong
  // letter that still reads as a code gives a link that never opens, and the
  // file would then blame the hotspot for a typing mistake.
  it("finds every wrong letter and every swapped pair of letters", () => {
    const code = encodePairing(payloadFromSdp(offer(HOTSPOT), "offer", 7));
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    const missed: string[] = [];
    for (let at = 4; at < code.length; at += 1) {
      const typed = [...letters].map(
        (letter) => code.slice(0, at) + letter + code.slice(at + 1),
      );
      typed.push(
        code.slice(0, at) +
          code
            .slice(at, at + 2)
            .split("")
            .reverse()
            .join("") +
          code.slice(at + 2),
      );
      missed.push(...typed.filter((t) => t !== code && isPairingCode(t)));
    }
    expect(missed).toEqual([]);
    const wrong = `${code.slice(0, 40)}${code[40] === "A" ? "B" : "A"}${code.slice(41)}`;
    expect(() => decodePairing(wrong)).toThrow("has a typing mistake");
  });

  it("refuses an offer it cannot pack", () => {
    expect(() => payloadFromSdp("v=0", "offer", 1)).toThrow("ice-ufrag");
  });
});
