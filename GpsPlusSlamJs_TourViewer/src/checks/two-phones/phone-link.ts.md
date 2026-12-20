# phone-link.ts

## Purpose

One direct WebRTC link between two phones without any server. Each side makes a code (`pairing-code.ts`), the person carries the codes across, and text goes both ways. It knows nothing about the page or about counting, so anything that needs two phones to talk can use the same interface.

## Public API

- `createPhoneLink({ onChange, onMessage, createConnection?, now? }) -> PhoneLink`
  - `invite() -> code` on the phone that shows first, then `accept(code)` with the code brought back.
  - `answer(code) -> code` on the phone that scans first.
  - `send(text) -> boolean`, `record() -> LinkRecord`, `close()`.
- `LinkRecord` - plain data: state, role, own addresses, the other's addresses, the route in use, and what happened when.

## Invariants & assumptions

- No server list: the link only opens when one phone reaches the other's address directly.
- A code is made after the browser has found all addresses, or after 8 s with what it has.
- Before the link is open only the clock ends it: 30 s after `accept`, 180 s after `answer` (the person has to bring the code back). The browser's own states are only written down.
- A link that has failed is closed in the browser too, so it cannot open later behind the person's back.
- Once failed or closed it is over: the search for addresses ends, a call that still runs throws, nothing is sent or heard, and the record no longer changes.
- Once open: `broken` may heal, `failed` does not; a new link with new codes is needed then.
- Messages are unordered and never sent again, so a lost one stays lost and can be counted.
- `accept` refuses the answer to another code; both sides refuse a code of the wrong kind with words to show.
- One `PhoneLink` is for one try.

## Tests

- `phone-link.test.ts`: a replaced connection: codes, refusals, both time limits, breaks, closing.
- `playwright-tests/two-phones-check.spec.js`: two real pages.
