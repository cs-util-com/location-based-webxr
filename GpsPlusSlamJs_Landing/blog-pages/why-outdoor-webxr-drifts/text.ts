// Ties the article to the scene. The text comes from the wiki as plain
// headings and paragraphs; here it gets the steps the scene follows, and the
// parts that only some readers want are folded away.

export type SceneName =
  "start" | "slip" | "fit" | "walk" | "away" | "code" | "end";

/** The scenes of a section, one for each `###` heading in it. */
const SCENES_OF_SECTION: Readonly<Record<string, readonly SceneName[]>> = {
  "section-layer-one-the-phone-tracks-itself": ["slip"],
  "section-layer-two-fitting-the-local-frame-to-the-planet": ["fit", "walk"],
  "section-how-a-correction-reaches-the-screen": ["away"],
  "section-what-a-printed-code-adds": ["code"],
  "section-what-this-means-for-a-design": ["end"],
  "section-try-it": ["end"],
};

export interface Step {
  element: HTMLElement;
  /** Missing for a section this page does not know, such as a renamed one. */
  scene: SceneName | undefined;
}

/**
 * @param tags the tag names of a section's children
 * @returns where the section is cut: at every `h3` but the first
 */
export function stepStarts(tags: readonly string[]): number[] {
  return tags.flatMap((tag, i) => (tag === "H3" ? [i] : [])).slice(1);
}

/**
 * @param tags the tag names of a step's children
 * @returns each `h4` with the end (exclusive) of what belongs to it
 */
export function folds(tags: readonly string[]): [from: number, to: number][] {
  return tags.flatMap((tag, from): [number, number][] => {
    if (tag !== "H4") {
      return [];
    }
    const next = tags.findIndex((t, i) => i > from && /^H[1-4]$/.test(t));
    return [[from, next < 0 ? tags.length : next]];
  });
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
  const read = known.filter((step) => step.top < line).at(-1) ?? known[0];
  return read?.scene;
}

const tagsOf = (elements: readonly Element[]) =>
  elements.map((element) => element.tagName);

function cut(section: HTMLElement): HTMLElement[] {
  const children = [...section.children];
  const starts = stepStarts(tagsOf(children));
  const parts = [section];
  starts.forEach((start, i) => {
    const part = document.createElement("section");
    part.append(...children.slice(start, starts[i + 1]));
    parts.at(-1)?.after(part);
    parts.push(part);
  });
  return parts;
}

function fold(part: HTMLElement): void {
  const children = [...part.children];
  for (const [from, to] of folds(tagsOf(children))) {
    const [heading, ...rest] = children.slice(from, to);
    if (heading === undefined || rest.length === 0) {
      continue;
    }
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    heading.before(details);
    summary.append(heading);
    details.append(summary, ...rest);
  }
}

/** Prepares the rendered text and returns its steps, the first screen first. */
export function prepareText(article: HTMLElement): Step[] {
  const steps: Step[] = [];
  const sections = article.querySelectorAll<HTMLElement>(":scope > section");
  for (const section of sections) {
    const scenes: readonly SceneName[] = section.classList.contains("hero")
      ? ["start"]
      : (SCENES_OF_SECTION[section.id] ?? []);
    cut(section).forEach((element, i) => {
      const scene = scenes[i];
      if (scene !== undefined) {
        element.dataset["scene"] = scene;
      }
      fold(element);
      steps.push({ element, scene });
    });
  }
  // A paragraph that is one link and nothing else is a call to act.
  for (const link of article.querySelectorAll("p > a:only-child")) {
    if (link.parentNode?.childNodes.length === 1) {
      link.classList.add("go");
    }
  }
  return steps;
}
