# two-phones-check.html

## Purpose

A check page for two phones: do they connect directly, over the hotspot of one of them, with no internet at all? It is a build entry linked from nothing (served at `/tour/two-phones-check.html` on the site), not product UX.

## What it does

- Six steps, about 15 minutes, one person with two phones:
  1. with internet: allow the camera and keep the page on the phone;
  2. join the phones, and say who shows the first code and whose hotspot it is;
  3. connect: one phone shows a QR code, the other scans it and shows its answer, the first scans that;
  4. count messages over the link for 30 s, 2 or 10 minutes: round trip, losses, longest silence;
  5. lock the screen for 10, 30 or 60 s and see whether the link still works;
  6. the results file.
- The setup offers one change at a time (mobile data on, no camera, and so on), so a failure can be put down to it.
- No server takes part: the codes hold all that one phone has to know about the other. A code can also be handed over as text.

## Behaviour

- Works without internet after the first step (`src/checks/two-phones/offline-copy.ts`).
- Results survive a reload (`localStorage`), because Chrome has to be stopped once in the middle. The link itself does not.
- When the other phone begins to count, this one joins by itself.
- Nothing is uploaded. The file holds the network addresses of both phones, and the page says so.

## Code

- `src/checks/two-phones/two-phones-check.ts` draws the page, `phone-pair.ts` leads through the check, `phone-link.ts` is the link (send, receive, state) and knows nothing of the page.

## Tests

- `src/checks/two-phones/*.test.ts`, and `playwright-tests/two-phones-check.spec.js`: two pages that pair for real, and the page opened offline.
- What only two phones can show (a hotspot, Android's permissions, a locked screen) is what the page itself measures.
