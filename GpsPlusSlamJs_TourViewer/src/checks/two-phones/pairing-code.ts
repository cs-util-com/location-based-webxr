/**
 * What two phones hand each other to open a link: the few parts of a
 * WebRTC offer or answer that differ from one to the next, as capital
 * letters and digits short enough for a QR code on a phone's screen. All
 * the rest of an offer is the same every time and is written again on the
 * other side.
 *
 * Sidecar: `pairing-code.ts.md`.
 */
import { crc32 } from "gps-plus-slam-app-framework/utils/crc32";
import {
  decodeBase32Up,
  encodeBase32Up,
} from "gps-plus-slam-app-framework/utils/qr-payload/base32up";

export type PairingRole = "offer" | "answer";

interface PairingAddress {
  /** `mdns`: the name Chrome gives instead of an address it keeps secret. */
  readonly kind: "ipv4" | "ipv6" | "mdns";
  readonly address: string;
  readonly port: number;
}

export interface PairingPayload {
  readonly role: PairingRole;
  /** The same in an offer and its answer, so an older answer is found out. */
  readonly pairId: number;
  readonly ufrag: string;
  readonly password: string;
  /** The SHA-256 of the sender's certificate. */
  readonly fingerprint: readonly number[];
  readonly addresses: readonly PairingAddress[];
}

/** One address the browser found on its own phone. */
export interface OwnCandidate {
  readonly address: string;
  readonly port: number;
  readonly protocol: string;
  readonly type: string;
  readonly networkId: number | null;
  /** What the browser thinks the network costs: about 10 Wi-Fi, 900 mobile. */
  readonly networkCost: number | null;
}

/** The text every code starts with: which page and which way of packing. */
const PREFIX = "TPC1";
const FINGERPRINT_BYTES = 32;
const MAX_ADDRESSES = 5;
/** They take 19 bytes each, an IPv4 address 7. */
const MAX_LONG_ADDRESSES = 2;
const ROLES: readonly PairingRole[] = ["offer", "answer"];
const KINDS = ["ipv4", "ipv6", "mdns"] as const;
const ADDRESS_BYTES = { ipv4: 4, ipv6: 16, mdns: 16 } as const;

const CHECK_BYTES = 4;
/** The letters an ICE name and password may have, six bits each. */
const ICE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The same bits in groups of another size; the last group is filled up. */
function regroup(
  values: readonly number[],
  from: number,
  to: number,
): number[] {
  const out: number[] = [];
  let held = 0;
  let bits = 0;
  for (const value of values) {
    held = (held << from) | value;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((held >> bits) & ((1 << to) - 1));
    }
    held &= (1 << bits) - 1;
  }
  if (bits > 0) out.push((held << (to - bits)) & ((1 << to) - 1));
  return out;
}

function indexesIn(alphabet: string, text: string): number[] {
  return [...text].map((letter) => {
    const index = alphabet.indexOf(letter);
    if (index < 0) throw new Error(`"${letter}" cannot be packed.`);
    return index;
  });
}

const iceBytes = (text: string): number[] => [
  text.length,
  ...regroup(indexesIn(ICE, text), 6, 8),
];

/** The sixteen-bit groups of an IPv6 address, `::` filled in. */
function ipv6Groups(address: string): number[] {
  const [head = "", tail] = address.split("::");
  const groups = (part: string): number[] =>
    part === "" ? [] : part.split(":").map((g) => parseInt(g, 16));
  const start = groups(head);
  if (tail === undefined) return start;
  const end = groups(tail);
  return [
    ...start,
    ...Array<number>(8 - start.length - end.length).fill(0),
    ...end,
  ];
}

const hexBytes = (hex: string): number[] =>
  (hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16));
const hexOf = (bytes: readonly number[]): string =>
  bytes.map((b) => b.toString(16).padStart(2, "0")).join("");

function addressBytes({ kind, address }: PairingAddress): number[] {
  if (kind === "ipv4") return address.split(".").map(Number);
  return kind === "ipv6"
    ? ipv6Groups(address).flatMap((g) => [g >> 8, g & 255])
    : hexBytes(address.replace(".local", "").replaceAll("-", ""));
}

function addressText(
  kind: PairingAddress["kind"],
  bytes: readonly number[],
): string {
  if (kind === "ipv4") return bytes.join(".");
  const hex = hexOf(bytes);
  return kind === "ipv6"
    ? (hex.match(/.{4}/g) ?? [])
        .map((g) => parseInt(g, 16).toString(16))
        .join(":")
    : `${hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5")}.local`;
}

/** Every address in an offer or answer, also those no code carries. */
export function ownCandidates(sdp: string): OwnCandidate[] {
  const optional = (line: string, name: string): number | null => {
    const value = new RegExp(`${name} (\\d+)`).exec(line)?.[1];
    return value === undefined ? null : Number(value);
  };
  return [
    ...sdp.matchAll(
      /^a=candidate:\S+ \d+ (\S+) \d+ (\S+) (\d+) typ (\S+).*$/gm,
    ),
  ].map(([line, protocol, address, port, type]) => ({
    address: address!,
    port: Number(port),
    protocol: protocol!.toLowerCase(),
    type: type!,
    networkId: optional(line, "network-id"),
    networkCost: optional(line, "network-cost"),
  }));
}

const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
export const isPrivateIpv4 = (address: string): boolean =>
  PRIVATE_IPV4.test(address);

const kindOf = (address: string): PairingAddress["kind"] =>
  address.endsWith(".local") ? "mdns" : address.includes(":") ? "ipv6" : "ipv4";

/** Smaller is tried earlier: the local network, then names, then mobile. */
function rank({ address, networkCost }: OwnCandidate): number {
  if (isPrivateIpv4(address)) return (networkCost ?? 0) >= 900 ? 2 : 0;
  return { mdns: 1, ipv4: 3, ipv6: 4 }[kindOf(address)];
}

/** The addresses worth sending, the likeliest first. */
function addressesToSend(sdp: string): PairingAddress[] {
  const seen = new Set<string>();
  let long = 0;
  return ownCandidates(sdp)
    .filter((c) => c.protocol === "udp")
    .sort((a, b) => rank(a) - rank(b))
    .filter(({ address }) => {
      if (seen.has(address)) return false;
      seen.add(address);
      if (kindOf(address) !== "ipv4") long += 1;
      return kindOf(address) === "ipv4" || long <= MAX_LONG_ADDRESSES;
    })
    .slice(0, MAX_ADDRESSES)
    .map(({ address, port }) => {
      const kind = kindOf(address);
      return {
        kind,
        address:
          kind === "ipv6"
            ? ipv6Groups(address)
                .map((g) => g.toString(16))
                .join(":")
            : address,
        port,
      };
    });
}

/** Takes the parts that differ out of what the browser wrote. */
export function payloadFromSdp(
  sdp: string,
  role: PairingRole,
  pairId: number,
): PairingPayload {
  const value = (name: string): string => {
    const found = new RegExp(`^a=${name}[: ](\\S+)`, "m").exec(sdp)?.[1];
    if (found === undefined) throw new Error(`The offer has no ${name}.`);
    return found;
  };
  return {
    role,
    pairId,
    ufrag: value("ice-ufrag"),
    password: value("ice-pwd"),
    fingerprint: hexBytes(
      value("fingerprint:sha-256").replaceAll(":", "").toLowerCase(),
    ),
    addresses: addressesToSend(sdp),
  };
}

/** Writes the offer or answer again that the other phone's browser needs. */
export function sdpFromPayload(payload: PairingPayload): string {
  const { role, pairId, ufrag, password, fingerprint, addresses } = payload;
  return [
    "v=0",
    `o=- ${pairId + 1} 2 IN IP4 127.0.0.1`,
    "s=-",
    "t=0 0",
    "a=group:BUNDLE 0",
    "a=msid-semantic: WMS",
    "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
    "c=IN IP4 0.0.0.0",
    ...addresses.map(
      ({ address, port }, i) =>
        // Host address, the earlier the better (RFC 8445, 5.1.2.1).
        `a=candidate:${i + 1} 1 udp ${126 * 2 ** 24 + (65535 - i) * 256 + 255} ${address} ${port} typ host`,
    ),
    "a=end-of-candidates",
    `a=ice-ufrag:${ufrag}`,
    `a=ice-pwd:${password}`,
    `a=fingerprint:sha-256 ${fingerprint
      .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
      .join(":")}`,
    `a=setup:${role === "offer" ? "actpass" : "active"}`,
    "a=mid:0",
    "a=sctp-port:5000",
    "a=max-message-size:262144",
    "",
  ].join("\r\n");
}

/** The check value at the end of a code. */
function checkOf(bytes: readonly number[]): number[] {
  const sum = crc32(Uint8Array.from(bytes));
  return [24, 16, 8, 0].map((shift) => (sum >>> shift) & 255);
}

export function encodePairing(payload: PairingPayload): string {
  const bytes = [
    ROLES.indexOf(payload.role),
    payload.pairId >> 8,
    payload.pairId & 255,
    ...iceBytes(payload.ufrag),
    ...iceBytes(payload.password),
    ...payload.fingerprint,
    payload.addresses.length,
    ...payload.addresses.flatMap((a) => [
      KINDS.indexOf(a.kind),
      a.port >> 8,
      a.port & 255,
      ...addressBytes(a),
    ]),
  ];
  return (
    PREFIX + encodeBase32Up(Uint8Array.from([...bytes, ...checkOf(bytes)]))
  );
}

/** Reads a code, also one pasted with breaks; throws words to show. */
export function decodePairing(text: string): PairingPayload {
  const code = text.replace(/\s/g, "").toUpperCase();
  if (!code.startsWith(PREFIX)) {
    throw new Error("This is not a code of this page.");
  }
  const all = [...(decodeBase32Up(code.slice(PREFIX.length)) ?? [])];
  const bytes = all.slice(0, -CHECK_BYTES);
  if (
    bytes.length === 0 ||
    checkOf(bytes).join() !== all.slice(-CHECK_BYTES).join()
  ) {
    throw new Error("The code is not complete or has a typing mistake.");
  }
  let at = 0;
  const take = (count: number): number[] => {
    if (at + count > bytes.length) {
      throw new Error("The code is damaged.");
    }
    at += count;
    return bytes.slice(at - count, at);
  };
  const one = (): number => take(1)[0]!;
  const two = (): number => one() * 256 + one();
  const ice = (): string => {
    const length = one();
    return regroup(take(Math.ceil((length * 6) / 8)), 8, 6)
      .slice(0, length)
      .map((v) => ICE[v])
      .join("");
  };
  const role = ROLES[one()];
  if (role === undefined) throw new Error("The code is damaged.");
  const pairId = two();
  const ufrag = ice();
  const password = ice();
  const fingerprint = take(FINGERPRINT_BYTES);
  const addresses = Array.from({ length: one() }, () => {
    const kind = KINDS[one()];
    if (kind === undefined) throw new Error("The code is damaged.");
    const port = two();
    return {
      kind,
      port,
      address: addressText(kind, take(ADDRESS_BYTES[kind])),
    };
  });
  if (at !== bytes.length) throw new Error("The code is damaged.");
  return { role, pairId, ufrag, password, fingerprint, addresses };
}

export function isPairingCode(text: string): boolean {
  try {
    decodePairing(text);
    return true;
  } catch {
    return false;
  }
}
