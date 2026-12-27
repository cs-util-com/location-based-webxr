# City builds

A reply with zero cells owed says the build order is complete. A cell can
be missing from that order because its build failed or because it left the
view. Test both cases with a part already drawn and with the failure reply
dropped. Only the worker knows which cells are still in view.

# A material disposed too early costs a shader link

three.js deletes a shader program when its last material is disposed. Code
that replaces an object disposes the old material before the next frame
compiles the new one, so a program that nothing else uses is linked again at
every redraw. The picture stays right and software rendering hides the time;
only counting `linkProgram` calls per source text shows it
(`recordProgramLinks` in `playwright-tests/fixtures.js`). Hold a material that
is redrawn, or keep the retired one until the next is compiled.

# One air for everything in a frame

Two scenes drawn into one frame need one source for the whole air, not only
for its look. The city took the globe's sky, sun and density but kept its own
visibility; with fair weather both had nearly the same, so every check
passed, and in 9 km of live visibility the ground nearby stood in thick haze
with clear land right behind it. Test such a border in thick air too, and
hand over the source, not a list of its values.
