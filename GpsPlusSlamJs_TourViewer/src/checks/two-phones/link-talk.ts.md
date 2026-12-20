# link-talk.ts

## Purpose

What the two phones say over an open link: numbered messages that the other side sends back. It takes any text channel and knows nothing about how the link was made.

## Public API

- `createLinkTalk({ send, onAsked, now }) -> LinkTalk`
  - `hear(text)` - give it every message that arrives.
  - `count({ ms, run?, onProgress?, signal? })` - five messages of 200 bytes a second for `ms`, then 3 s for late echoes, which count as no silence; gives the numbers of `message-count.ts`. `signal` ends it early.
  - `signOfLife(withinMs, signal?)` - time until an echo came back, or `null`.

## Invariants & assumptions

- Every message is answered with its echo, also while this side counts nothing.
- The first message of a run that is new here calls `onAsked(run, ms)`. A person with two phones so starts one, and the other joins. While it answers `false` (busy) every further message asks again, with the time that is left; messages from before it joined are not missed ones.
- A sign of life is only the echo of its own question, and only within the time.
- Both sides of a run use the same name; each counts its own messages and the other's.
- Text that is not one of its messages is ignored.
- A hidden page sends more slowly (the browser's timers); the page records that it was hidden.

## Tests

- `link-talk.test.ts`: two ends in fake time: rate and size, joining once, joining late, losses, progress, a link that comes back, foreign text.
