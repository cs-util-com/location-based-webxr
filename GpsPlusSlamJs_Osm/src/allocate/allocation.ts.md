# `allocate/allocation.ts`

## Purpose

Decides who stands where. Every region first gets the places it was promised;
then chance fills what is left. A field is decided from the fields around it
only, so a phone that knows a few streets says the same about them as one that
knows the town.

It never looks at the ground. It works on the spots that `findSpots`
(`wishes.ts`) found, a few hundred bytes per field, so the ratings can be dropped
field by field.

## Public API

- `createAllocation(setup)`: an empty allocation. Throws `RangeError` for a seed
  that is no finite number.
- `learn(spots)`: takes a copy of the spots of a field. Kinds it already holds
  for that field stay as they are. Throws `RangeError` for a value that is no
  field with spots, and for a spot that is neither whole nor `null`, and takes
  nothing of that field: it would be held for ever and keep the field undecided.
  Of a spot only its own four parts are kept, whatever else it carries.
- `decide(field)`: one of
  - `placed`: the kind, the spot, whether it was `promised`, and `missingM`, the
    metres it stands too near to another promise (or to the border, see below);
  - `empty`: final, nothing stands here;
  - `undecided`: the `fields` to learn first, and the `regions` that are open
    because of them.
- `promiseAround(field, kind)`: what became of a promise in the region around a
  field. Fewer `places` than `asked` means that the region has no room for more.
  `undefined` when the rules promise none of that kind.
- `decide` and `promiseAround` throw `RangeError` for a number of the app's own
  `rowFor` outside of 0 to below 1. They draw a number only once they need it, so
  the error can come after an earlier answer was `undecided`.

## How it decides

- **Promises**, by priority, each region for itself:
  - The field that misses the fewest metres wins, of equal ones the one with the
    lowest draw, then the lower id. For more than one place this is repeated.
  - It looks at the promises of stronger kinds in the region, in the regions
    inside it, and in the larger region around it.
  - Two regions of the same size never ask each other, or the answer would hang
    on the next region, and that one on the next. Instead each keeps half of the
    largest distance to the fields of the other regions.
- **Chances**, by priority: a kind is a candidate for a field when its draw is
  below its share, it has a spot there, the field is free, and it keeps its
  distances to all promises and to the chances of stronger kinds. A candidate
  stands when no candidate of the same kind that is too near has a lower draw.
  Only candidates block: a field that loses its own place keeps no other empty.

## Invariants & assumptions

- **The order does not matter.** An answer that is not `undecided` never changes,
  whatever is learned later. Every value in here is true, false or not known yet,
  and only the first two are held.
- **One round is enough.** `undecided` names everything that is still needed. It
  may name a few fields too many, because what is known by then could settle the
  question earlier.
- **The same places need the same input:** the same version of this package, the
  same rules, seed, rating table and map data. An app whose users have to see
  equal places pins one version of the package and of the table.
- **Changed map data or rules need a new allocation.** Spots can be handed to it
  again when they were found with `everyKind` and only shares, distances,
  priorities or promises changed. What else a spot follows from is listed in
  `wishes.ts.md`.
- **Browsers may round the last bit of a sine or a root differently.** Ratings,
  slopes and missing metres are rounded, which leaves values that lie within
  about a millionth of a millimetre of a limit. There two devices could differ.
  Rounding positions as well would only move that limit. Not measured.
- **An answer cannot be changed from outside.** The position and the ground in it
  are frozen, because the allocation goes on working with them.
- `missingM` is counted in whole centimetres, upwards, so 0 means that nothing is
  missing. Less than a hundredth of a millimetre counts as nothing (`UNSEEN_CM`):
  the way through latitude and longitude moves a distance by less, and one that
  is kept exactly would otherwise miss a centimetre. Both places of a pair are
  measured in the flat plane of the lower field, so that both get the same number.
- Between two regions the halves are each measured in a plane of their own, and
  two planes disagree (`flat-frame.ts.md`). That much can be missing without
  being said: some centimetres over a few hundred metres, and up to 0.4 m
  between two promises that keep 3,000 m at 50 degrees.
- **The safe upper limit for a pair is the sum of both `missingM`.** Each place
  measures only to the border of its own region, so two that each miss 60 m can
  together miss up to 120 m.
- `missingM` of a promise covers half the distance to the border as well. It can
  say that metres are missing although the neighbour region has nothing near.
- More often never removes: a higher share only adds candidates of that kind with
  higher draws, and those block nobody with a lower one. Places of weaker kinds
  can go.

## Examples

```ts
const allocation = createAllocation(setup);
let answer = allocation.decide(field);
if (answer.state === "undecided") {
  for (const near of answer.fields) {
    const spots = findSpots(setup, near, ground);
    if (spots.known) allocation.learn(spots.found);
  }
  answer = allocation.decide(field);
}
```

## Tests

- `allocation.test.ts`: pinned places, what is asked for, no room, distances that
  cannot be kept, equal draws, who blocks whom, borders read once, broken
  spots, spots that carry more or are changed later, how little counts as
  missing, a wrong number of the app's own row.
- `allocation.property.test.ts`: any order, all distances, all promises, a higher
  share, other names, and a comparison with the whole map solved at once,
  missing metres included.
- `split.test.ts`: this folder imports no package and names no kind of an app.
