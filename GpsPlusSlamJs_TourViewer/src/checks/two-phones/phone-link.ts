/**
 * One direct link between two phones, with no server: each side makes a
 * code, the person carries the codes across. Sends and receives text and
 * says what state the link is in.
 *
 * Sidecar: `phone-link.ts.md`.
 */

import {
  decodePairing,
  encodePairing,
  ownCandidates,
  payloadFromSdp,
  sdpFromPayload,
  type OwnCandidate,
  type PairingPayload,
  type PairingRole,
} from "./pairing-code";

/** `broken` may become `open` again; `failed` and `closed` are the end. */
export type LinkState =
  "new" | "connecting" | "open" | "broken" | "failed" | "closed";

/** The two addresses that the messages really go between. */
interface LinkRoute {
  readonly local: string;
  readonly remote: string;
  readonly network: string;
}

/** All that is worth writing down about a link; plain data. */
export interface LinkRecord {
  readonly state: LinkState;
  readonly role: PairingRole | null;
  /** Every address this phone found. */
  readonly own: readonly OwnCandidate[];
  /** The addresses in the other phone's code. */
  readonly theirs: readonly string[];
  readonly codeLetters: number | null;
  readonly route: LinkRoute | null;
  readonly events: readonly { readonly atMs: number; readonly what: string }[];
}

export interface PhoneLink {
  /** Begins a link and gives the code for the other phone. */
  invite(): Promise<string>;
  /** Takes the other phone's first code and gives the code to bring back. */
  answer(code: string): Promise<string>;
  /** Takes the code that was brought back; the link opens from here. */
  accept(code: string): Promise<void>;
  /** `false` when the link is not open. */
  send(text: string): boolean;
  record(): LinkRecord;
  close(): void;
}

export interface PhoneLinkDeps {
  readonly onChange: (record: LinkRecord) => void;
  readonly onMessage: (text: string) => void;
  readonly createConnection?: () => RTCPeerConnection;
  readonly now?: () => number;
}

/** A phone that still searches for addresses then makes do with these. */
const GATHER_MS = 8000;
/** A link that can open does so within a few seconds. */
const OPEN_MS = 30_000;
/** The person first has to bring the second code back. */
const CARRY_MS = 180_000;

/** What the browser's word means for a link that was open before. */
const AFTER_OPEN: Readonly<Record<string, LinkState>> = {
  connected: "open",
  completed: "open",
  disconnected: "broken",
  failed: "failed",
};

/** Waits for every address, or until the time or the link is over. */
function gathered(
  connection: RTCPeerConnection,
  over: AbortSignal,
): Promise<void> {
  return new Promise((resolve) => {
    const look = (): void => {
      if (over.aborted || connection.iceGatheringState === "complete") done();
    };
    const timer = setTimeout(() => done(), GATHER_MS);
    const done = (): void => {
      clearTimeout(timer);
      connection.removeEventListener("icegatheringstatechange", look);
      over.removeEventListener("abort", done);
      resolve();
    };
    connection.addEventListener("icegatheringstatechange", look);
    over.addEventListener("abort", done);
    look();
  });
}

async function routeOf(
  connection: RTCPeerConnection,
): Promise<LinkRoute | null> {
  const stats = new Map<string, Record<string, unknown>>();
  (await connection.getStats()).forEach((value, key) =>
    stats.set(key, value as Record<string, unknown>),
  );
  const transport = [...stats.values()].find((s) => s["type"] === "transport");
  const pair = stats.get(String(transport?.["selectedCandidatePairId"]));
  if (pair === undefined) return null;
  const of = (side: string, what: string): string => {
    const value = stats.get(String(pair[side]))?.[what];
    return typeof value === "string" ? value : "unknown";
  };
  return {
    local: of("localCandidateId", "address"),
    remote: of("remoteCandidateId", "address"),
    network: of("localCandidateId", "networkType"),
  };
}

/** Reads the other phone's code, or says why it is not the one needed. */
function read(code: string, role: PairingRole): PairingPayload {
  const payload = decodePairing(code);
  if (payload.role !== role) {
    throw new Error(
      role === "offer"
        ? "This is a second code. Scan the code of the phone that shows first."
        : "This is a first code. Let the other phone scan your code, then scan the code it shows.",
    );
  }
  return payload;
}

export function createPhoneLink({
  onChange,
  onMessage,
  createConnection = () => new RTCPeerConnection({ iceServers: [] }),
  now = () => performance.now(),
}: PhoneLinkDeps): PhoneLink {
  const connection = createConnection();
  const startedAt = now();
  let channel: RTCDataChannel | null = null;
  let giveUp: ReturnType<typeof setTimeout> | undefined;
  let pairId = 0;
  let record: LinkRecord = {
    state: "new",
    role: null,
    own: [],
    theirs: [],
    codeLetters: null,
    route: null,
    events: [],
  };
  const over = new AbortController();
  const isOver = (): boolean =>
    record.state === "failed" || record.state === "closed";
  const assertNotOver = (): void => {
    if (isOver()) throw new Error("This link is over.");
  };

  const change = (part: Partial<LinkRecord>): void => {
    record = { ...record, ...part };
    onChange(record);
  };
  const log = (what: string, part: Partial<LinkRecord> = {}): void => {
    const atMs = Math.round(now() - startedAt);
    change({ ...part, events: [...record.events, { atMs, what }] });
  };
  /** Also the browser's link ends: it may not open behind a "failed". */
  const finish = (what: string, state: "failed" | "closed"): void => {
    clearTimeout(giveUp);
    if (!isOver()) log(what, { state });
    over.abort();
    connection.close();
  };
  const openWithin = (ms: number): void => {
    clearTimeout(giveUp);
    if (record.state !== "connecting") return;
    giveUp = setTimeout(() => finish("gave up", "failed"), ms);
  };

  const use = (opened: RTCDataChannel): void => {
    channel = opened;
    const onOpen = (): void => {
      if (isOver()) return;
      clearTimeout(giveUp);
      log("channel open", { state: "open" });
      void routeOf(connection).then(
        (route) => {
          if (!isOver()) change({ route });
        },
        () => undefined,
      );
    };
    opened.addEventListener("open", onOpen);
    if (opened.readyState === "open") onOpen();
    opened.addEventListener("message", (event: MessageEvent) => {
      if (isOver()) return;
      if (typeof event.data === "string") onMessage(event.data);
    });
    opened.addEventListener("close", () => {
      if (!isOver()) finish("channel closed", "failed");
    });
  };

  connection.addEventListener("datachannel", (event) => use(event.channel));
  connection.addEventListener("iceconnectionstatechange", () => {
    if (isOver()) return;
    const ice = connection.iceConnectionState;
    const wasOpen = record.state === "open" || record.state === "broken";
    const next = AFTER_OPEN[ice];
    // Before it was open only the clock decides: a late answer can still
    // open a link the browser had given up.
    if (wasOpen && next === "failed") finish(`ice ${ice}`, "failed");
    else
      log(`ice ${ice}`, wasOpen && next !== undefined ? { state: next } : {});
  });

  /** Writes this side's half and waits for its addresses. */
  async function makeCode(
    description: RTCSessionDescriptionInit,
    role: PairingRole,
  ): Promise<string> {
    await connection.setLocalDescription(description);
    await gathered(connection, over.signal);
    assertNotOver();
    const sdp = connection.localDescription?.sdp ?? "";
    const own = ownCandidates(sdp);
    change({ own });
    const code = encodePairing(payloadFromSdp(sdp, role, pairId));
    log("code made", { codeLetters: code.length, state: "connecting" });
    return code;
  }
  async function hearFrom(payload: PairingPayload): Promise<void> {
    await connection.setRemoteDescription({
      type: payload.role,
      sdp: sdpFromPayload(payload),
    });
    assertNotOver();
    log("other code read", { theirs: payload.addresses.map((a) => a.address) });
  }

  return {
    async invite() {
      change({ role: "offer" });
      pairId = crypto.getRandomValues(new Uint16Array(1))[0] ?? 0;
      // As a game would: a late position is worth nothing, so a lost one
      // is not sent again. This also makes losses visible.
      use(
        connection.createDataChannel("talk", {
          ordered: false,
          maxRetransmits: 0,
        }),
      );
      return makeCode(await connection.createOffer(), "offer");
    },
    async answer(code) {
      const payload = read(code, "offer");
      change({ role: "answer" });
      pairId = payload.pairId;
      await hearFrom(payload);
      const own = await makeCode(await connection.createAnswer(), "answer");
      openWithin(CARRY_MS);
      return own;
    },
    async accept(code) {
      const payload = read(code, "answer");
      if (payload.pairId !== pairId) {
        throw new Error(
          "This code answers an older code. Let the other phone scan the code this phone shows now.",
        );
      }
      await hearFrom(payload);
      openWithin(OPEN_MS);
    },
    send(text) {
      if (isOver() || channel?.readyState !== "open") return false;
      channel.send(text);
      return true;
    },
    record: () => record,
    close: () => finish("closed here", "closed"),
  };
}
