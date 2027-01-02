import type { GroundKind } from "../kind.js";
import { EARTH } from "./earth.js";
import { FIELD } from "./field.js";
import { GARDEN } from "./garden.js";
import { LAWN } from "./lawn.js";
import { MEADOW } from "./meadow.js";
import { PAVED } from "./paved.js";
import { ROCK } from "./rock.js";
import { SAND } from "./sand.js";
import { SCRUB } from "./scrub.js";
import { WOOD } from "./wood.js";

/** Every kind; its place is its number in the shader. */
export const GROUND_KINDS: readonly GroundKind[] = [
  MEADOW,
  LAWN,
  FIELD,
  SCRUB,
  WOOD,
  GARDEN,
  SAND,
  ROCK,
  EARTH,
  PAVED,
];
