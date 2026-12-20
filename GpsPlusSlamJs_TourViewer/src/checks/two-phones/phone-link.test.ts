/**
 * Why these tests matter: whether the link opened is the answer the page
 * exists for. It may not say "open" or "failed" too early, and an answer
 * to an older code must be told apart from a network that does not work.
 * A real link between two pages is in `two-phones-check.spec.js`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { decodePairing, encodePairing } from "./pairing-code";
import { createPhoneLink, type LinkState } from "./phone-link";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const SDP = [
  "a=candidate:1 1 udp 2122260223 192.168.43.1 40001 typ host network-id 1",
  "a=ice-ufrag:mI/o",
  "a=ice-pwd:Z1kRqi2G2LEhQJ31ocm3q9D+",
  `a=fingerprint:sha-256 ${Array(32).fill("AB").join(":")}`,
].join("\r\n");

class FakeChannel extends EventTarget {
  readyState = "connecting";
  send = vi.fn();
  open(): void {
    this.readyState = "open";
    this.dispatchEvent(new Event("open"));
  }
}

class FakeConnection extends EventTarget {
  iceGatheringState = "new";
  iceConnectionState = "new";
  localDescription: { sdp: string } | null = null;
  readonly channel = new FakeChannel();
  readonly createDataChannel = vi.fn(() => this.channel);
  readonly setRemoteDescription = vi.fn(() => Promise.resolve());
  readonly close = vi.fn();
  createOffer = () => Promise.resolve({ type: "offer", sdp: SDP });
  createAnswer = () => Promise.resolve({ type: "answer", sdp: SDP });
  getStats = () => Promise.resolve(new Map());
  setLocalDescription = (d: { sdp: string }): Promise<void> => {
    this.localDescription = d;
    return Promise.resolve();
  };
  gathered(): void {
    this.iceGatheringState = "complete";
    this.dispatchEvent(new Event("icegatheringstatechange"));
  }
  become(state: string): void {
    this.iceConnectionState = state;
    this.dispatchEvent(new Event("iceconnectionstatechange"));
  }
}

function setUp() {
  const connection = new FakeConnection();
  const states: LinkState[] = [];
  const onMessage = vi.fn();
  const link = createPhoneLink({
    onChange: (record) => states.push(record.state),
    onMessage,
    createConnection: () => connection as unknown as RTCPeerConnection,
    now: () => Date.now(),
  });
  return { connection, link, states, onMessage };
}

/** A phone that shows its first code, and the answer that fits it. */
async function invited() {
  const all = setUp();
  const making = all.link.invite();
  await vi.advanceTimersByTimeAsync(100);
  all.connection.gathered();
  const code = await making;
  const offer = decodePairing(code);
  const answer = encodePairing({ ...offer, role: "answer" });
  return { ...all, code, offer, answer };
}

describe("createPhoneLink", () => {
  it("makes a code once every address is known", async () => {
    const { connection, link, offer } = await invited();
    expect(offer).toMatchObject({
      role: "offer",
      addresses: [{ address: "192.168.43.1" }],
    });
    expect(connection.createDataChannel).toHaveBeenCalledWith("talk", {
      ordered: false,
      maxRetransmits: 0,
    });
    expect(link.record().own).toMatchObject([{ address: "192.168.43.1" }]);
  });

  it("makes the code with what it has when the phone keeps searching", async () => {
    const { link } = setUp();
    const making = link.invite();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(decodePairing(await making).role).toBe("offer");
  });

  it("opens with the answer to its code, and sends", async () => {
    const { connection, link, answer } = await invited();
    expect(link.send("x")).toBe(false);
    await link.accept(answer);
    connection.channel.open();
    expect(link.record().state).toBe("open");
    expect(link.send("x")).toBe(true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(link.record().state).toBe("open");
  });

  // Why this test matters: with a new code shown, the person easily scans
  // the answer of the try before; that link would never open and the
  // network would be blamed.
  it("refuses the answer to another code, and a code of the wrong kind", async () => {
    const { link, code, offer, answer } = await invited();
    const old = encodePairing({
      ...offer,
      role: "answer",
      pairId: (offer.pairId + 1) % 65_536,
    });
    await expect(link.accept(old)).rejects.toThrow("older code");
    await expect(link.accept(code)).rejects.toThrow("first code");
    await expect(setUp().link.answer(answer)).rejects.toThrow("second code");
    await link.accept(answer);
    expect(link.record().theirs).toEqual(["192.168.43.1"]);
  });

  it("says it failed when nothing opens in time, whatever the browser says before", async () => {
    const { connection, link, answer } = await invited();
    await link.accept(answer);
    connection.become("failed");
    expect(link.record().state).toBe("connecting");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(link.record().state).toBe("failed");
    expect(link.record().events.map((e) => e.what)).toContain("ice failed");
    // A link told as failed may not open behind the person's back.
    expect(connection.close).toHaveBeenCalled();
  });

  // Why this test matters: the person still has to carry the answer back,
  // so the scanning phone waits much longer.
  it("gives the person time to bring the answer back", async () => {
    const { code, offer } = await invited();
    const { connection, link } = setUp();
    const making = link.answer(code);
    await vi.advanceTimersByTimeAsync(0);
    connection.gathered();
    expect(decodePairing(await making)).toMatchObject({
      role: "answer",
      pairId: offer.pairId,
    });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(link.record().state).toBe("connecting");
    await vi.advanceTimersByTimeAsync(120_000);
    expect(link.record().state).toBe("failed");
  });

  it("tells a break that heals from one that does not", async () => {
    const { connection, link, answer, states } = await invited();
    await link.accept(answer);
    connection.channel.open();
    connection.become("disconnected");
    expect(link.record().state).toBe("broken");
    connection.become("connected");
    expect(states.at(-1)).toBe("open");
    connection.become("failed");
    expect(link.record().state).toBe("failed");
  });

  // Why this test matters: "Start over" may be pressed while the code is
  // being made. The file would then hold a try that connects for ever.
  it("stays closed when it was closed while its code was made", async () => {
    const { connection, link } = setUp();
    const making = link.invite().catch((error: unknown) => String(error));
    await vi.advanceTimersByTimeAsync(100);
    link.close();
    connection.gathered();
    expect(await making).toContain("is over");
    expect(link.record().state).toBe("closed");
  });

  // Why this test matters: the next try should not wait behind one that
  // is over, up to 8 s while the phone still searches for addresses.
  it.each([
    ["while it runs", 100],
    ["before it begins", 0],
  ])("ends the search for addresses when closed %s", async (_name, ms) => {
    const { link } = setUp();
    const ended = vi.fn();
    void link.invite().catch(ended);
    if (ms > 0) await vi.advanceTimersByTimeAsync(ms);
    link.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalledOnce();
  });

  // Why this test matters: one try has one end in the file. A second
  // "gave up" half a minute later would read as another cause.
  it("is over once, and says and hears nothing after it", async () => {
    const { connection, link, answer, onMessage } = await invited();
    await link.accept(answer);
    connection.channel.dispatchEvent(new Event("close"));
    const told = link.record();
    expect(told.events.at(-1)?.what).toBe("channel closed");
    connection.channel.readyState = "open";
    expect(link.send("x")).toBe(false);
    connection.channel.dispatchEvent(
      new MessageEvent("message", { data: "x" }),
    );
    expect(onMessage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(link.record()).toBe(told);
  });

  // Why this test matters: the browser may answer after "Start over". What
  // it says then belongs to no try any more.
  it("takes no late news of the browser once it is closed", async () => {
    const { connection, link, answer } = await invited();
    await link.accept(answer);
    let tell = (_stats: Map<string, unknown>): void => undefined;
    connection.getStats = () => new Promise((resolve) => (tell = resolve));
    connection.channel.open();
    link.close();
    const told = link.record();
    tell(
      new Map<string, unknown>([
        ["t", { type: "transport", selectedCandidatePairId: "p" }],
        ["p", {}],
      ]),
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(link.record()).toBe(told);

    const other = await invited();
    const taking = other.link.accept(other.answer);
    other.link.close();
    await expect(taking).rejects.toThrow("is over");
    expect(other.link.record().theirs).toEqual([]);
  });

  it("changes no more once it is closed", async () => {
    const { connection, link, answer } = await invited();
    await link.accept(answer);
    connection.channel.open();
    link.close();
    connection.become("failed");
    connection.channel.dispatchEvent(new Event("close"));
    expect(link.record().state).toBe("closed");
    expect(connection.close).toHaveBeenCalled();
  });
});
