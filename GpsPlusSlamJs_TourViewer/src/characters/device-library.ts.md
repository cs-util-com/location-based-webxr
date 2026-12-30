# device-library.ts

**Purpose:** the character library of this device, opened when it is first needed.

## Public API

- `createDeviceLibrary(open?) -> () => Promise<CharacterLibrary>`: opened once. Rejects, with words to show, when the browser keeps no files for the page; the next call tries again.

## Tests

`device-library.test.ts`.
