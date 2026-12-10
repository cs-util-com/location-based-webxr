# Follow-up: the forests in the ambient occlusion

## Context

The ambient occlusion (`gps-plus-slam-app-framework/visualization/ambient-occlusion`) draws the scene once with a normal material put in place of every material (`scene.overrideMaterial`), and computes the occlusion from that pass's normals and depth.

The forest renderer (`osm-h3/three` `createForestRenderer`) places its trees in the vertex shader: each tree is a packed instance attribute that its own material decodes (position, size, yaw, ground height). The normal material put in its place decodes none of that, so in the normal pass a forest mesh would draw its base crown once per instance, all at the mesh's own origin.

## What is done

Every forest object carries `userData.aoNormals = false`, and `hiddenFromAoNormals` leaves such an object (and a flagged group's children) out of the normal pass. Nothing is drawn at a wrong place any more. Both rules are pinned by unit tests (`forest-renderer.test.ts`, `ambient-occlusion.test.ts`).

## What remains

The forest trees contribute no ambient occlusion at all: no contact darkening at the trunk feet, none between crowns, and none on the ground under a wood. The old invented woods had it, as they were ordinary meshes.

## Proposed change

Decide whether the forests should have it. If so, give the forest meshes a normal material that decodes the same instance words (the forest material's vertex chunk with a normal output), drop their opt-out, and add a test that the normal pass draws each tree where the colour pass does.
