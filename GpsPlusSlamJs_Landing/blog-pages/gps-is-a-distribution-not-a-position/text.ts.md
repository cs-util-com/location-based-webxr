# `text.ts`

**Purpose:** ties the article from the wiki to the scenes.

## Public API

- `prepareText(article): Step[]`: cuts each section after its markers and
  returns the steps in reading order.
- `partsOf(scenes)`: where to cut. `sceneAt(steps, line)`: the scene of the step
  at the reading line.

## Invariants & assumptions

- **The figures are the markers:** each file in `figures/` carries the name of
  its scene and stands at the end of its step in the wiki text.
- Headings can be reworded freely. A lost marker joins its paragraphs to the
  next step; a section without markers keeps the scene above it. No paragraph is
  ever removed.
- Without the script the same text is one flat article.

## Example

```ts
const steps = prepareText(find("text"));
```

## Tests

`text.test.ts`: cutting, choosing the scene, a figure for every scene.
`text.property.test.ts`: no text lost or doubled for any markers, never without
a scene.
