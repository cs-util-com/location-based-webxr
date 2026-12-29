# figure-place.ts

## Purpose

Where a figure stands and where its head is, from where the phone was. A take holds only poses of the phone; this rule makes a figure of them.

## Public API

- `startPoint(first, sizeM) -> [x, z]` - the point of the ground over which the figure stands when its take begins with the phone at `first`. The caller finds the surface below it (floor, bench, rim).
- `headingOf(pose)` - which way a person who holds the phone like that faces, as a turn to the left of -z, radians; also with the phone held straight down.
- `FigureStand` - `{ surfaceY, startPoint }`, where a figure stands during one take: the height of its surface and the point of the ground below it.
- `placeFigure(first, { sizeM, headM }, stand) -> (phone) -> PlacedFigure` - `feet`, the point it stands on, and `head`, its pose above that point. `size`, where given, makes it larger about its feet; `head` stays that of its own size. `led` is there only for a figure that was led.
- `mixPlaced(a, b, k) -> PlacedFigure` - from `a` (0) to `b` (1): on a straight line, turning the short way, its size in even steps.
- `Led` - `{ groundY, squash, doing }`: the height of the surface below the feet, how far it is ducked, and what it does (`puppet-walk.ts`). `ledOf(figure)` - the same of any figure: one that is not led stands on what is at its feet.
- `isCarried(sizeM)` - whether a figure of this size is held in front of the phone, on whatever surface is there, and not played from inside.
- None throws. All poses are in one frame whose y axis points up, the stage's.

## Invariants & assumptions

- The first pose fixes the height: a phone held at 1.2 m or at 1.6 m gives the same figure. From then on every metre of the phone is a metre of the figure.
- `startPoint` is asked once, before the recording. Its answer is kept with the take as `FigureStand`, and a take is played from that, never from the rule: a rule that is changed later does not move an old take.
- From 1 m on a figure is played from inside: it stands under the phone, and a phone that goes down bends it.
- A figure below 1 m is carried: it stands 0.4 m in front of the phone. The offset is fixed when the take begins. A turn of the phone turns the figure on the spot and does not swing it round, so it can look to the side without sliding.
- A small figure that is lowered goes down whole, for it may come off a bench that is higher than itself. It stops at the floor (height 0), or at its own surface where that is lower. One that is lifted stays over its surface, and `head-body-map.ts` lifts its feet.
- "In front" is where the camera looks, however the phone is turned about that line. From about 73 degrees down on it is where the top of the phone points: what is left of the camera's direction on the ground is then below 0.3 of its length, and near nothing it is noise. The tests hold for any limit from 0.18 to 0.34, that is, from 70 to 79 degrees.
- A phone that is held sideways and looks straight down puts a small figure to the side of the person: nothing in its pose says where they stand.
- The tilt at which the phone is held is not taken off: a phone that looks down makes a figure that looks down.
- How large a figure is made does not change whether it is carried.
- **The feet of a led figure are its real ones, also in the air**, and the surface below them is said beside them. So a jump stays as high as it was when the figure is made larger. Every other figure that rises keeps its feet on its surface, and its head says how high it is.
- Two figures of which one is led are mixed as if both were. What it does cannot be between: that is the one of the second.
- 0.4 m and 1 m are choices, not yet tried on a phone.

## Example

See `head-body-map.ts.md`.

## Tests

- `figure-place.test.ts` - three figures at phone heights of 1.2, 1.4 and 1.6 m, three surfaces, a hop, a bench, a floor that stops a lowered figure, a phone that looks down, is tilted or held sideways, both sides of the 1 m limit, and a take that stands where its `FigureStand` says.
