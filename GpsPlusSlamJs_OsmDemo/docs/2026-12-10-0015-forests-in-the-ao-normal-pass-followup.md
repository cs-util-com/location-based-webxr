# Follow-up: the forests in the ambient occlusion's normal pass

## Context

The ambient occlusion (`gps-plus-slam-app-framework/visualization/ambient-occlusion`) draws the scene once with a normal material put in place of every material (`scene.overrideMaterial`), and computes the occlusion from that pass's normals and depth. It leaves out only sprites, lines, points and meshes with no opaque, depth-writing material (`hiddenFromAoNormals`).

The forest renderer (`osm-h3/three` `createForestRenderer`) places its trees in the vertex shader: each tree is a packed instance attribute that its own material decodes (position, size, yaw, ground height). The normal material put in its place decodes none of that.

So in the normal pass a forest mesh draws its base crown once per instance, all at the mesh's own origin, instead of one crown per tree.

## What was measured

At the June-noon e2e view (`playwright-tests/scene-3d.spec.js`, "the ambient occlusion"; SwiftShader, 639 x 720), the AO darkened 1.16 % of the pixels with the forests off and 1.13 % with them on. The forest trees get no contact darkening of their own, and the stacked crowns did not show as a visible artefact at that view.

## Proposed change

Decide which of these the forests should have, and add a test that pins it:

- leave the forests out of the normal pass (a tag that `hiddenFromAoNormals` honours, or a selector the app passes in), so nothing is drawn at a wrong place; or
- give the forest meshes a normal material that decodes the same instance words, so the trees get the AO that the old invented woods had.
