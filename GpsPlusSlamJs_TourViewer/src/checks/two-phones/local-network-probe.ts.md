# local-network-probe.ts

## Purpose

Asks for an address of the local network once, the way a page may. A phone that guards its local network then shows its question, or the browser's answer tells that the way is blocked.

## Public API

- `probeLocalNetwork(address) -> Promise<ProbeResult>` - the outcome in the browser's words, the time it took, and the state of the permission. Never throws.

## Invariants & assumptions

- The other phone runs no web server, so "answered" is not expected. What counts is whether a question appeared, which only the person sees, and how fast the refusal came.
- It gives up after 20 s.

## Tests

- `playwright-tests/two-phones-check.spec.js` is not enough to show the phone's question; only a real phone does. The page's use of it is in `two-phones-check.test.ts`.
