# device-facts.ts

## Purpose

The phone's model, system and browser versions and the page's own build, for the file of a check page.

## Public API

- `deviceFacts() -> Promise<DeviceFacts>` - plain text values.

## Invariants & assumptions

- A browser that refuses the phone's model does not stop the file: the user agent and the build are always in it.

## Tests

- `theater/check-runs.test.ts`: a refused model.
