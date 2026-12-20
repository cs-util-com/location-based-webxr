/**
 * Rounds of the two phones check and a storage for its tests.
 *
 * Sidecar: `two-phones-results.ts.md`.
 */

import type { PageStorage } from "../checks/step-page";
import type { Round } from "../checks/two-phones/check-results";
import type { LinkState } from "../checks/two-phones/phone-link";

export function pageMemory(): PageStorage {
  const kept = new Map<string, string>();
  return {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
  };
}

/** One try to connect; open unless the state says otherwise. */
export function roundOf({
  state = "open",
  opened = false,
  own = ["192.168.43.1"],
  theirs = ["192.168.43.7"],
}: {
  readonly state?: LinkState;
  readonly opened?: boolean;
  readonly own?: readonly string[];
  readonly theirs?: readonly string[];
}): Round {
  return {
    id: "r1",
    at: "2026-12-19T12:00:00.000Z",
    setup: { role: "offer", network: "hotspot-here", change: "none" },
    camera: "allowed",
    link: {
      state,
      role: "offer",
      own: own.map((address) => ({
        address,
        port: 40_000,
        protocol: "udp",
        type: "host",
        networkId: 1,
        networkCost: 10,
      })),
      theirs,
      codeLetters: 115,
      route: null,
      events: opened ? [{ atMs: 900, what: "channel open" }] : [],
    },
    firstBackMs: null,
    counts: [],
    locks: [],
    probe: null,
    connectAnswer: null,
    probeAnswer: null,
  };
}
