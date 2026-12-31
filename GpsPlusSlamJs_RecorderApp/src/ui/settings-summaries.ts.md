# `settings-summaries.ts`

## Purpose

What the settings amount to, in one short line each: under every group of the settings page, and under the settings row of the start screen.

## Public API

- `GROUP_SUMMARIES[key](options)`: the line of a group.
- `photosSummary(options)`: photos and depth, for the start screen's row.
- `SettingsGroupKey`: the nine groups.

## Invariants & assumptions

- Pure. `options` are complete and in range, as `state/recording-options.ts` returns them.

## Example

```ts
photosSummary(options); // "a photo every 1 s, half size, depth on"
```

## Tests

- `settings-summaries.test.ts`.
