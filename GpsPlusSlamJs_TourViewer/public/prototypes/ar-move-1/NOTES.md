# AR gestures: size, height and far items (`ar-move-1`)

A real AR page for the feel questions a desk cannot answer before the tour
creator moves, turns and sizes items with fingers in AR, directly on the item.
It starts an `immersive-ar` session with hit test and the DOM overlay from one
button. The first floor hit sets the floor height; three items then stand on
that floor ahead of where the phone was, along its view, with their distances
counted from the tester:

- a 3D model about 3 m ahead (largest side 1 m),
- a pin about 10 m ahead, a little left (a small red marker, 1 m tall, with a
  "Meet here" flag),
- a picture about 20 m away, about 20 degrees to the right of the model (a
  flat test image, 3 m wide): turn the phone to the right to see it.

One-finger drag across the floor and the HUD fading while an item is held are
studied elsewhere and are left out here.

## Open it

On an Android phone in Chrome (with Google Play Services for AR), over HTTPS.
Stand where about 20 m of open, flat ground lies ahead and to the right. On a
desktop browser the page says that it needs such a phone and shows no button.

## The variants

Two switches, each one exact link. A missing or unknown value takes the
default (`height=handle`, `twofinger=anywhere`) and the start screen names the
value it ignored.

- `/tour/prototypes/ar-move-1/index.html?height=handle&twofinger=anywhere`
  - Answers: does a vertical drag handle beside the model read as "lift it",
    and is a pinch that may start anywhere easy enough for far items?
  - Try: select the model, drag the handle up by a hand's width, let go, drag
    it back down to the floor. Then select the picture at 20 m and pinch with
    your fingers on empty ground below it.
- `/tour/prototypes/ar-move-1/index.html?height=handle&twofinger=item`
  - Answers: is "both fingers must start on the item" learnable, and does it
    still work on the far picture and the pin?
  - Try: pinch the model with both fingers on it. Then start with one finger
    on it and the other well to its side, at least 3 cm on the screen from the
    model's middle and clear of its shape: the card says "Start both fingers
    on the item". Closer than about 2 cm (110 px) still counts as on the item.
    Shrink the pin to 0.3 m and try to pinch it again.
- `/tour/prototypes/ar-move-1/index.html?height=sheet&twofinger=anywhere`
  - Answers: is a "Height" row with a slider in the card at the screen's foot
    clearer or calmer than the handle in the world?
  - Try: select the model, move the slider to about 1.5 m and back, and watch
    the line from the floor ring to the model. Compare it with the handle link.
- `/tour/prototypes/ar-move-1/index.html?height=sheet&twofinger=item`
  - Answers: the sheet together with the strict two-finger start: do the
    two stricter choices together feel slow?
  - Try: select, pinch on the item, set the height in the sheet, tap Done;
    then select again with one tap and let go with a tap on empty floor.

The same on any page of the set:

- **Pinch to size:** two fingers change the picture's width, the model's
  largest side or the pin's height, between 0.2 m and 20 m, with the size in
  metres next to the fingers while they are down ("(limit)" at a bound).
- **Twist:** the same two fingers turn the selected item about the vertical,
  after a dead zone of about 8 degrees so a plain pinch does not turn it. The
  pin's flag turns with it (its back is plain dark red, so its direction is
  plain from any side).
- **The HUD:** nothing but the start button before the session; then one hint
  line until an item is selected; then one card with the item's name, size,
  height (model only) and distance, and one action, "Done", which lets go. A
  tap on empty floor lets go as well. No list of the items anywhere.

## Far and small items

What the page does so the pin at 10 m and the picture at 20 m stay hittable:

- **On the shape, or within a minimum disc:** a tap is on an item when the ray
  through it hits the item's meshes before any other item's, or when it lies
  within a 64 px circle (radius 32 px) around the item's centre on screen. The
  disc is a little above Android's 48 dp minimum, because a phone held up at
  arm's length shakes while the finger aims. A 0.2 m pin at 10 m is about 3 px
  on screen; without the disc it cannot be tapped. The ray keeps the big near
  model from taking taps on the empty air inside its bounding circle.
- **Thin parts within 14 px:** when that ray hits nothing, 16 more rays look
  around the point, on circles of 7 px and 14 px radius. So the pin's post and
  the gaps in the model's knot can be tapped, also far from the item's centre;
  a tap on open floor farther away than that still lets go. The two fingers
  of `twofinger=item` are tested the same way.
- **No tap through an item:** an item whose centre lies behind another one is
  picked only when the ray finds a visible part of it, not by its circle. So a
  tap on the model takes the model even with the picture's middle behind it.
- **The nearest centre wins:** when a tap is on several items, the one whose
  centre on screen is nearest in pixels is picked. A tap a few pixels off the
  pin, where it shows close beside the model, lies far nearer the pin's
  centre than the model's, so it takes the pin; a tap on the model's middle
  takes the model. The distance counts in pixels, not relative to each item's
  size, because the model's large size would then win such a tap. At equal
  distance the item under the ray wins, then a fixed order of the items.
- **A two-finger target for `twofinger=item`:** two fingertips side by side
  need about 90 px, so a finger is "on the item" when its ray hits the item
  or it lies within a circle of 110 px radius around the item's centre.
  Without the circle a far item could never take a pinch in that variant.
- **The handle moves the item with the finger:** each move solves the lift
  that moves the item's centre up or down the screen by as many pixels as the
  finger moved since it went down; the gap between the finger and the centre
  stays as it was. So the model follows the finger at 3 m and at 20 m, with
  the phone level or tilted down at it. A lift that would bring the model's
  centre nearer than 10 cm in front of the camera, or behind it, is ignored.
  Known limit: this measures the centre, not the size, so a large model can
  still reach the camera with its edge. One finger holds the drag; a second
  finger on the handle is ignored.
- **The view at the drag's start, by choice:** the lift is solved from where
  the item and the world's up axis lay in the camera's view when the finger
  went down, not from each frame's view. The phone's tracking jitters a
  little every frame, and a lift solved per frame would jitter with it while
  the finger holds still. If the tester walks or turns the phone during a
  drag, the item no longer moves exactly with the finger; a fresh drag fixes
  that.

The values these rest on, and what would change the verdict:

- The 32 px tap radius: a tester who often picks the wrong item when the pin
  shows close beside the model would argue for a smaller one; one who misses
  the far pin, for a larger one (try 24 and 48 px).
- The 14 px around thin parts: if a tap on the floor beside an item selects it,
  lower it; if the pin's post is still hard to hit, raise it.
- The 110 px two-finger radius: if fingers on empty ground next to a far item
  still count as "on it", the strict variant tests nothing at that distance.
- The 8 degree dead zone: if pinches still turn the pin, raise it; if a slow
  twist feels sticky, lower it.

## Files

- `index.html`: the page, its HUD and styles; three.js 0.185.1 from unpkg by an
  import map, and a message on the start screen when that does not load
  within a few seconds.
- `ar-move.js`: the session, the scene, the touches and the HUD.
- `gesture-math.js`: the pure maths (pinch size, twist angle and its dead
  zone, the turn's direction, projected size, picking, height drag, the URL
  switches), tested by `gesture-math.test.js` and, for the picking order and
  the height lift over many random cases, `gesture-math.property.test.js`.
- `start-button.js`: the start button's busy and failure states, tested there
  too.
