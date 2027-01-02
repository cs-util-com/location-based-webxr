/**
 * The contact shade a link asks for: on unless `without=` names `contact`.
 *
 * @see contact-shade-at-boot.ts.md
 */
import { chainShaderPatch } from "gps-plus-slam-app-framework/utils/chain-shader-patch";
import { createContactShade, type ContactShade } from "osm-h3/three";

/** Undefined for a link with `without=contact` (a list, by commas). */
export function contactShadeAtBoot(search: string): ContactShade | undefined {
  const without = new URLSearchParams(search).getAll("without").join();
  return without.split(",").includes("contact")
    ? undefined
    : createContactShade({ chain: chainShaderPatch });
}
