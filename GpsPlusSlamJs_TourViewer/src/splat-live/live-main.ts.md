# live-main.ts

## Purpose

The page's entry: address, device, store, worker, picture, log, and the screen kept
on while it works.

## Public API

None.

## Invariants & assumptions

- The store holds the page's state and the viewer's (for its hands).
- The settings are the trainer page's first version for this device.
- A phone draws at most 1.25 pixels per CSS pixel: the trainer needs the card too.

## Tests

Browser run.
