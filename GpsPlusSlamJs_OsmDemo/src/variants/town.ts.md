# `town.ts`

**Purpose:** applies `statues=` and `signs=` to the markers of one map cell, in
the worker: collects walls, doors and streets once and hands them on.

**Public API**

- `markersInLooks(markers, choice, city)`: the markers in the same order; the
  same array when neither look is asked for.

A street counts within 30 m; tunnels are no streets.

**Assumptions:** doors are nodes with `entrance` or `door`, except garages,
service doors and emergency exits. Heights that are not finite count as 0.

**Tests:** through `statues.test.ts` and `signs.test.ts`.
