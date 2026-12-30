# Leading a figure like a puppet: what was decided and measured

Made-up hands in the made room. Whether it feels right only a phone can say.

## Standing below the hand, or hanging free

- **Default: it stands on the ground below, as far as its strings reach** (half of `ahead`). Hanging free needs the hand within 5 cm above the floor to run on it: above that it floats, and 5 cm below it ducks. A walking hand moves more than that.
- **Not further down than the strings:** a phone held level would no longer see it.
- `free=1` is the other one.

## The sweep

12 tries each. A hand presses, then swings from the floor to 0.6 to 0.8 m over the chair, or only lifts as far. A careful hand presses 9 cm, swings in 0.8 s and lifts in 2.4 s; a normal one 14 cm, 0.5 s, 1.6 s; a hasty one 20 cm, 0.3 s, 1 s. Each shakes by arm and wrist. `PUPPET_SWEEP=1` with `puppet-walk.sweep.test.ts` prints all of it.

- **jump:** 0.6 lets 11 of 12 normal lifts jump; 0.8 lets 4, 1.0 lets 2, 1.2 none. From 1.2 on a careful swing misses: 1 of 12, 4 at 1.4, all at 1.8. A hasty lift is as fast as a careful swing: 11 of 12 jump at 1.0, 2 at 1.8. No one value suits all three.
- **duck:** at 0.10 a careful hand misses 7 ducks and 10 jumps. At 0.03 a normal hand led right at the floor ducks unasked in all 12; at 0.05 only a hasty one does. Led 5 cm or more above the floor nobody ducks unasked.
- **ahead:** at 0.4 a careful swing misses 1. From 0.8 on a hasty one misses 3, at 1.0 it misses 4: the wrist's part of the swing grows with it.
- **full** (0.12 to 0.25) changes only the look. **soft** (0 to 0.15) changes no jump.

## Found on the way

- The framework's mesh of a floor is a skin with two sides at one height. The made room has none, and a figure that walked well there stuck in a mesh made of depth.
- A hand that swings up over the table from beside it may lead the figure under the table: it stays there until the hand leads it out, and the page says so.

## Not tried

- A phone: the feel, the mesh of a real room and how late it comes, frames a second, warmth.
- Another figure than the squirrel.

## To be looked for on a phone, in the theater

- **Warmth and frames** with depth, mesh, microphone and the others at once: the log of a take has `framesPerS` (`take led`). With `?lead=0` nothing of this runs: whether it feels cooler and smoother there is for the person to say.
- **Whether the chair is known by the time of the jump:** `surfaceS` and the age of the mesh, in the same entry.
- **Whether the figure stays in sight in a duck.** In a browser, with a phone tilted by 35 degrees that is pressed down without tilting it further, its head leaves the picture at the top.
- **Whether the number and the words of the count hide it:** they lie in the middle of the screen, where it is led.
- Without a mesh it falls off a table later than the hand leaves it: 2 to 14 cm at 1 m a second, by how late the hit test answers (3 to 10 frames, made up).

## For the theater

- **The theater stores the way of the figure, not of the phone** (`src/theater/led-track.ts`). Played again it does not depend on the mesh of that day. It cannot be led anew with other values then; the head is level, and only a duck lowers its look.
- Beside feet and turn it keeps the squash, the height of the ground for the shadow, and what the figure does.
- Cuts, joints and longer rests know a jump: what ends within one comes down.
- The theater leads a small figure while its take is recorded (`src/theater/figure-lead.ts`), with the start values of this page.
