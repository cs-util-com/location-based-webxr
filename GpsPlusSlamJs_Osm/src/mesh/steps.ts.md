# `mesh/steps.ts`

**Purpose.** Lets a long build rest between two parts of its work. A city cell
takes seconds, and a worker that runs it in one piece answers nothing meanwhile.

## Public API

- `Steps<T>`: a generator that yields where the work may rest and returns `T`.
- `runSteps(steps): T`: runs them to the end. An error thrown inside comes out.

`buildCitySteps` (and inside it `buildBuildingsSteps`, `planInventedRoofsSteps`)
are the builds in steps; `buildCity`, `buildBuildings` and `planInventedRoofs`
run the same steps at once, so there is one implementation of each.

## Invariants & assumptions

- A step says nothing about its length. A caller that wants to rest every so
  often looks at its clock at each one.
- The inputs must not change between the first step and the last.

## Example

```ts
const steps = buildCitySteps(features, ground, options);
for (let s = steps.next(); ; s = steps.next()) {
  if (s.done) return s.value;
  if (isTimeToRest()) await rest();
}
```

## Tests

`steps.test.ts`: the result and an error of the steps, and that a city built in
steps is the city built at once, with rests inside the houses, their invented
roofs and the roads. The buildings are handed over at a rest, before the roads,
and are those of the finished city.
