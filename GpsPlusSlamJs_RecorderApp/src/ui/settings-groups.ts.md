# `settings-groups.ts`

## Purpose

What the settings page shows, as data: nine groups with their controls in order, the names, the help, and the reason why a control is off. `settings-modal.ts` binds the controls by the same ids.

## Public API

- `renderSettingsGroups(body, reports?)`: builds the groups into `body`, all closed. `reports` is the element with the switch for the error reports, made elsewhere; it is moved into the group "Your data and this app".
- `openSettingsGroup(body, key)`: opens one group and closes the others; null closes all.

## Invariants & assumptions

- Every control sits in a `<label>` with its name. A group's head is a button with `aria-expanded` and `aria-controls`.
- Ranges, steps and defaults are not here: `settings-modal.ts` sets them from `state/recording-options.ts`.
- All markup is made from the constants in this file.

## Example

```ts
renderSettingsGroups(body);
openSettingsGroup(body, 'photos');
```

## Tests

- `settings-groups.test.ts`: one group open at a time, every control named, each id once, the error reports' switch.
- `settings-modal.test.ts` and `settings-modal.controls.test.ts` run on this markup.
