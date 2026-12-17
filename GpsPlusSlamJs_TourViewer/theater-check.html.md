# theater-check.html

## Purpose

A check page for one phone: can it record a voice and the phone's motion in AR at the same time, well enough to act out a character with it? It is a build entry linked from nothing (served at `/tour/theater-check.html` on the site), not product UX.

## What it does

- Eight steps, about 8 minutes, one person:
  1. allow the microphone and hear the tones once;
  2. voice and moves in AR, 79 seconds, beside 0, 2 and 5 placeholder characters;
  3. the same with the browser's voice processing off;
  4. six swings, each stopped hard in the palm: how far sound and motion are apart;
  5. clicks from the phone: the delay of its speaker;
  6. clicks in Bluetooth earphones (optional);
  7. clicks in wired earphones (optional);
  8. the results file.
- Each step shows what to do, its result in plain words, and what to do when it does not work.
- The file holds numbers only, with the phone's model and versions. Sound, poses and the camera picture never leave the phone, and nothing is sent by the page itself.

## Behaviour

- One action at a time; each step can be repeated alone, and every attempt is kept in the file, failed ones with their error.
- A run that was interrupted, lost tracking, or was too gentle or too uneven to judge says so and asks for a repeat.
- Results survive a reload (`localStorage`).
- Inside AR the overlay shows one instruction with a countdown, and Stop.
- Needs Chrome on an Android phone with Google Play Services for AR; without AR the first step says so.

## Code

- `src/checks/theater/theater-check.ts` wires the page, `check-steps.ts` holds its words, `check-runs.ts` drives the phone; the measures are in the modules next to them, each with its own sidecar.

## Tests

- `src/checks/theater/theater-check.test.ts`: the page's paths in jsdom, with the phone replaced. The measures have their own tests on synthetic sound and motion.
- What only a phone can show (real AR, microphone and earphones) is what the page itself measures.
