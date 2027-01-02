# `measuring/point-end.ts`

## Purpose

Decides when a measured point is done. The app sets it by itself and asks for the next one.

## Public API

- `doesPointEnd(quality, rayCount): boolean`: `quality` is `measurePoint(rays)`. Never throws.

## The rule

- **Two rays** never set a point. Even when they pass within 0.3 degrees, a ray aimed at a wrong spot went unnoticed in 18 to 23 % of simulated tries: a miss to the side only moves the meeting point nearer or farther.
- **A good point** sets itself with three rays when none misses it by more than 0.5 degrees, otherwise with four. A ray that is left out does not count.
- **Every ray counts, from any place.** How little a repeated place adds is in the expected error already, so there is no rule about angles beside it. Below 10 degrees in total there is no point at all (`measurePoint`).
- **A weak point** sets itself on the 5th ray and stays marked weak.
- **Rays that disagree or do not meet** never set a point. After the 6th (`MAX_RAYS` of the framework's `state/measurements-slice`) only taking one back helps.

## Invariants and assumptions

- **How exact the points are,** in simulated tries with a hand of 0.3 degrees and 1 cm of position error, 95 % within, at 1 / 2 / 5 m:
  - Small steps (5 to 10 degrees), five shots, mostly marked weak: 5.7 / 6.9 / 15 cm.
  - Middle steps (10 to 20 degrees), four to five shots: 4.0 / 4.2 / 9.0 cm.
  - One big step, then the same place again, three to four shots: 2.9 / 3.9 / 7.6 cm.
  - At 5 m a hand of 0.15 or 0.6 degrees makes that about half or twice as much; at 1 m the position error counts more than the hand.
- **What the rule still misses:** a first ray aimed 2 degrees off. In the same tries, of the points that claim to be good, 15 / 45 / 39 % were then worse than their limit in middle steps, and 12 / 75 / 95 % after one big step when every other shot came from the second place: two views cannot show that one of them is wrong. That is why the guidance invites to a third place. Only a miss of clearly more than the 1 degree at which rays disagree is found reliably.
- 0.5 degrees rests on made-up rays with 0.15 to 0.6 degrees of aiming error; no hand has been measured. A hand of 0.6 degrees or worse would rarely pass with three rays, but would not be less safe.
- The decision is recorded with the ray that ended the point, so a changed rule never changes which rays belong to which point of an old recording.

## Example

```ts
const isEnd = doesPointEnd(measurePoint(rays), rays.length);
```

## Tests

- `point-end.test.ts`: both sides of 0.5 degrees, a ray that is left out, a repeated place, weak points, and rays that never make a point.
- `point-end.simulation.test.ts`: how far the points of three walks are really off.
- `measurements-replay.test.ts`: a recording made under another rule keeps its points.
