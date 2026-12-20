# message-count.ts

## Purpose

The counting behind one measurement of the link: which messages came back and how fast, and how many of the other phone's own messages never arrived.

## Public API

- `createMessageCount(intervalMs, startMs) -> MessageCount` - `sending`, `echoed`, `received` while it runs, `result(atMs) -> CountNumbers` at any time. All times come from the caller.

## Invariants & assumptions

- `answered + lost = sent`. An echo counts once; one of an unknown message counts for nothing.
- `lost` covers both ways (the message or its echo). `missed` covers one way: the other phone says how many it plans to send, so those after a break are missed too. Those it cannot have sent yet, or sent in the last second, are not.
- A link with no echo at all has no round trip (`null`), never 0 ms.

## Tests

- `message-count.test.ts`: losses, no answer, doubles, a break in the middle, silences, and that the numbers add up for random echoes.
