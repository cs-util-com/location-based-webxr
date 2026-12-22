# Variant A: separate head, drawn views

A rigid head on a rigid body. Each is a set of flat cut-outs standing around one upright axis, one every 45 degrees, and only the one that faces the viewer shows. `rig.js` moves them, `king-views.js` paints the views the sheet does not have.

## The answer to the flat-card problem

- A cut-out is never seen turned away: at 26.5 degrees off (half a step plus a 4 degree hold against flicker) the next drawing takes its place, so a picture loses at most about a tenth of its width.
- Between two swaps the cut-outs stay fixed in the figure and do not swivel after the viewer. A small head turn is a real turn, and walking around the figure shows it from the other side.
- Facing is drawn, not bent: the nose breaks the outline in profile, the ear and the beard's tip show from behind at an angle, and the plain back has neither.
- The body needs the same views as the head. A front body under a head seen from behind would contradict it.

## What it does well

- From the side a nod is a plain turn of the profile about the neck, the clearest of all the views.
- Head and body can face different ways, so a look over the shoulder reads from every side.
- Nothing is stretched except the small bob of the body.

## Where it breaks

- **It needs drawings.** Five views of the body and nine of the head (front and quarter also look up and down). A character from today's four-pose sheet has only the front. The other side is mirrored, so a scar or a sword would change hands.
- **The swap is a jump**, like stop motion. One look around (60 degrees each way, 4 s) swaps the head four times.
- **A nod from the front does not show by rotation**, because the head tilts towards the viewer. Three pictures (up, level, down) and a slide of the head stand in for it; at 2 to 4 nods a second they flick.
- **A nod from behind** shows only as more or less neck, and a lean seen from the side hardly shows at all.
- From high above (a drag upwards), the cut-outs do foreshorten: there are no views from the top.
- The figure keeps the idle pose. The rig is told no voice, so the mouth never moves; every talking pose would need its own head views.

## Slider values

- **Best:** head turns alone up to 40 degrees, body turns at most 3 rad/s, body's part 33 %, head lag 0.10 s.
- **Where the verdict flips:**
  - Head turns alone, swept at 0, 20, 40, 60 and 90: at 0 body and head swap in the same instant, the whole figure jumps, and the separate head earns nothing on a look around. From about 34 degrees the body keeps its picture through the 60 degree look and only the head swaps. At 90 the body never answers. The dead zone shrinks with size, so 40 is 7 degrees for the squirrel: there body and head swap almost together at any setting, and the gain over one piece is small.
  - Body turns at most, swept at 1, 3, 6 and 12: 3 and above look the same, since the look around never turns faster than 1.7 rad/s. At 1 the body trails. A faster head turn could change this.
  - Body's part, swept at 0, 33, 60 and 100 %: at 0 the head nods on a post; at 100 % the figure tips over like a board and the neck does nothing, which is no better than one card.
  - Head lag, swept at 0, 0.1, 0.2 and 0.4 s: the difference is a few pixels in a still. It has to be judged in motion.

## What the screenshots showed

Checked as stills, not as a played motion and not on a phone: 412x915, 915x412 and 1440x900, each from the front, side and behind, both sizes, on nods, walk and look; lean and hop at a phone's width only.

- The way he looks can be told in every still. At squirrel size on a phone held sideways the head is about 45 px high; the nose still shows in profile, the ear from behind only just.
- Fixed on the way: a white cut edge ran across the neck (the neck now belongs to the body and reaches up behind the head); a nod from the front read as a neck growing longer (the slide is smaller and the face has its own up and down pictures); from behind, the head rose when he looked up (it now sinks, and a bow shows the nape).
- Walking is the weakest motion: a bob and a slight sway, with feet that do not step.
