# scene-words.ts

## Purpose

What a scene is called and what is said about it, in the words of the page.

## Public API

- `dayAndTime(atMs, nowMs)` - `Today, 18:10`, `Yesterday, 19:20`, `Tuesday, 19:20` within a week, `12 December, 15:30`, with the year when it is another one. By the clock of this phone, in English.
- `titleOf(scenes, scene, nowMs)` - its name, or day and time, or "New scene" for one in which nothing was ever recorded (`isNew`).
- `copyNumberOf(scenes, scene)` - which copy of the same scene it is, 1 for the one that was here first.
- `originWords(scenes, scene, nowMs, isShort?)` - where it came from; empty for one that was made here.
- `lastCopyWords(copy, isCurrent, nowMs)` - whether there is a copy, when it was saved, and whether something changed since.
- `importedWords({ n, skipped, isAlone })` - said of a scene that was just taken out of a file.
- `refusalWords(refused)` - why a file was not opened, and what helps.
- `count(n, one, many)` - `1 take`, `2 takes`.
- None throws.

## Invariants & assumptions

- **The first of two copies is not marked.** Copies are scenes with the same origin (`importedFrom`, or the scene's own id); which one came first is told by their ids, which begin with the time at which they came to this phone.
- A copy that is still called like one before it gets a number behind the title, so that no two tiles of one scene have the same words.
- `scenes` has to hold all of them, the open one too.
- No word of these is one that only a developer knows.

## Example

```ts
titleOf(all, scene, Date.now()); // "Today, 18:10 (2)"
```

## Tests

- `scene-words.test.ts` - days around midnight and a year's end, copies, every refusal, what was left out.
