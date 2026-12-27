// Ties the article to the map. The text comes from the wiki as sections with
// headings and paragraphs; the figures of this page stand in it as markers,
// each with the name of the scene that belongs to the paragraphs above it.

import { SCENE_NAMES, type SceneName } from "./scenes";

export interface Step {
  element: Element;
  /** Missing for a section without a marker, such as one the wiki has new. */
  scene: SceneName | undefined;
}

interface Part {
  from: number;
  to: number;
  scene: SceneName | undefined;
}

/**
 * @param scenes the scene of each child of a section, if it is a marker
 * @returns the parts of the section. Each ends after its marker, the last one
 *   at the end of the section.
 */
export function partsOf(scenes: readonly (SceneName | undefined)[]): Part[] {
  const parts: Part[] = [];
  let from = 0;
  scenes.forEach((scene, i) => {
    if (scene) {
      parts.push({ from, to: i + 1, scene });
      from = i + 1;
    }
  });
  const last = parts.at(-1);
  if (!last) {
    return [{ from: 0, to: scenes.length, scene: undefined }];
  }
  last.to = scenes.length;
  return parts;
}

/**
 * @param steps in reading order, with their upper edges on the screen
 * @param line the height at which the reader reads
 * @returns the scene of the step being read. A step without a scene keeps the
 *   one of the step above it.
 */
export function sceneAt(
  steps: readonly { top: number; scene: SceneName | undefined }[],
  line: number,
): SceneName | undefined {
  const known = steps.filter((step) => step.scene !== undefined);
  const read = known.filter((step) => step.top <= line).at(-1) ?? known[0];
  return read?.scene;
}

function sceneOfMarker(child: Element): SceneName | undefined {
  const name = child.getAttribute("data-scene");
  return SCENE_NAMES.find((known) => known === name);
}

/** Cuts the rendered text into its steps, the first screen first. */
export function prepareText(article: Element): Step[] {
  const steps: Step[] = [];
  for (const section of article.querySelectorAll(":scope > section")) {
    const children = [...section.children];
    let element = section;
    for (const { from, to, scene } of partsOf(children.map(sceneOfMarker))) {
      if (from > 0) {
        const next = document.createElement("section");
        next.append(...children.slice(from, to));
        element.after(next);
        element = next;
      }
      steps.push({ element, scene });
    }
  }
  return steps;
}
