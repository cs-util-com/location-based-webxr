# Try out your character: three variants

A prototype to choose from. `character-try-out.html?v=a|b|c`; the figure is the theater's own code, not a copy.

## What each one does

- **a, Finger.** The figure is large. A drag on the head turns and nods it, a drag on the body turns all of it up to its back, two fingers tilt the head and the body leans along. Let go, it stands quietly again. The hint goes with the first drag.
- **b, Phone.** One large place to hold. While it is held the figure does what the phone does. Without a sensor one sentence says so, and the finger works as in a.
- **c, Scene.** 27 seconds beside the King (beside the Jester when the King is chosen): quiet, looks at him, speaks, nods, tilts its head, walks to the back, turns round, comes back, and walks across there and back. A finger walks round the stage.
- **In all:** "Talk" moves the mouth until it is tapped again. The faces at the bottom choose who is on the stage.

## Recommendation

**Open with c and let a finger take over: c and a in one page.** The scene answers "how will it look in a play" in ten seconds without anything to learn, and shows the back, which few people would look for. A drag on the figure should then pause the play and do what a does. b would stay a second step, as a rehearsal for recording.

- **Strongest case against it:** in c the figure is about four fifths as tall as in a, and smaller at the back of the stage, because two people and a way to walk have to fit on a narrow screen. A fault at the neck or in a face is easy to miss there. And one drag cannot both turn the figure and walk round the stage, so walking round would have to go or move to two fingers.
- **How sure:** a judgement from screenshots. Nobody who made a character has tried it.

## Decided here

- **The phone does not mirror.** Turn left, and the figure turns to its own left, which is the right of the picture. A recording does exactly this. A mirror would show a movement that the play then turns round.
- **The body follows the head** within about a second, as in a play. A drag on the head therefore turns the body too; it differs from a drag on the body in that it nods and ends at 75 degrees.
- **A saved character is as tall as the King,** since its record holds no height.
- **Its neck is found in the outline** (`src/theater/head-finder.ts`). Where none is seen the page says that the head may bend in an odd place.

## What was looked at

In Chromium at 360x740 and 390x844, the King, the Squirrel and characters of plain shapes saved through the library. Seven shapes at the limits of the movement (yaw 75, pitch 35, roll 30 degrees, and all at once), at 360x740: heads of 14, 25, 40 and 45 % of the figure's height, heads from 0.9 to 2.2 times as wide as high, a raised arm, a tail.

- **No tear and no fold** was seen in any of them, and every figure stayed inside the picture. Tests found folds that are hard to see: the chin over the neck when looking down by more than 30 degrees.
- **Looking up** reads well to 35 degrees since the head gets shorter instead of longer. This changes recorded plays: at 10 degrees up the King's crown is about 5 cm lower than before, at 20 about 11 cm, of his 1.7 m. Looking down is as it was.
- **Looking down** is good to 25 degrees. At 35 the mouth lies on the edge of the chin and nearly goes.
- **A raised arm** stays with the body, straight, while the head turns, nods and tilts beside it. A head that tilts to it lies over it.
- **A hat that touches the arm** is cut from it at the edge of the arm. When the head turns away a gap opens there, and a small piece of the brim can stay on the arm. A smear or a bent torch looked worse.
- **Broad shoulders without a raised arm** still bend with the head at their full width when it tilts by 30 degrees. With one they do not.
- **A head much wider than high** (2.2 times) looks like a plate when it tilts. Up to 1.3 it is fine.
- **A small head** (14 %) bends well but is hard to hit with a finger in a: about 40 px at 360x740. It was turned round and tilted, but not nodded.
- **A tail** beside the body only gets narrower. It is on the other side from behind, as it should be.
- **From behind** the colour at the edge of the outline is carried across. A face without hair at its sides gives a head of skin.

These are plain shapes with thick outlines. Pictures of an image AI have soft edges and more detail.

## Not tried

- A real phone: how b feels, whether 0.03 s hides the trembling of a hand, the browser's question for the sensor, the screen turned on its side.
- Pictures of a real image AI, and more than a few saved characters. Each one's face is read from its full picture, one after the other.
- The frame rate on a phone.

## Open questions

- Should broad shoulders without a raised arm be held still as well? It would change how the King's collar moves in every recorded play.
- Should a person be able to move the neck line when it was not found?
- Should the maker ask how tall a character is?
- Is b wanted here at all, or is it the first step of recording?
