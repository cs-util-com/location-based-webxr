# `text.ts`

**Purpose:** ties the article from the wiki to the scene: which part of the text
shows which scene, and which parts are folded away.

## Public API

- `prepareText(article): Step[]`: cuts each section at every `h3` but its first,
  folds each `h4` with what follows it into `<details>`, marks a paragraph that
  is one link as a button, and returns the steps in reading order. It never
  throws on text.
- `sceneAt(steps, line): SceneName | undefined`: the scene of the step at the
  reading line.
- `stepStarts(tags)`, `folds(tags)`: where to cut and fold, from tag names.
- `SceneName`, `Step`.

## Invariants & assumptions

- **Every heading in the wiki may be reworded.** A section with an unknown id
  has no scene; the scene above it stays. No paragraph is ever removed.
- A new `h2` heading in the wiki gets a scene when its id is added to
  `SCENES_OF_SECTION`. The ids are made by the blog build from the headings.
- Without the script the same text is one flat article.

## Example

```ts
const steps = prepareText(document.querySelector("article"));
```

## Tests

`text.test.ts`: cutting, folding and choosing the scene, also for unknown
sections. The changes to the document are checked by hand in a browser.
