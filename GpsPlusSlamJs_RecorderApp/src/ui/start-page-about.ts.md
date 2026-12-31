# `start-page-about.ts`

## Purpose

The page "About": what the app is for, what reference points are, a way to the settings, and the link to the legal notice, which also describes the error reports.

## Public API

- `createAboutPage(root)`: a `StartPageView`. Its content never changes.

## Invariants & assumptions

- `root` is `#start-about`. `/legal/` is served by the site, not by this app.

## Example

```ts
const pages = { about: createAboutPage(root) };
```

## Tests

- `start-screen-mount.test.ts`, and `playwright-tests/help-section.spec.js` in a browser.
