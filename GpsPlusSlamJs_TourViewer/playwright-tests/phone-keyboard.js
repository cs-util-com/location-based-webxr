// @ts-check
/**
 * A phone's on-screen keyboard for the specs, which a browser on a desk has
 * not: the visual viewport shrinks and the page answers.
 *
 * @see phone-keyboard.js.md
 */

/**
 * Focuses each of `fields` over each of `keyboards` (heights in px) and
 * tells which could not be seen whole.
 *
 * @param {import("@playwright/test").Page} page
 * @param {object} options
 * @param {string[]} options.fields - selectors, one element each
 * @param {number[]} options.keyboards
 * @param {number} options.topPx - what stands above the panels
 * @param {number[]} [options.at] - where down the field (0 to 1) nothing
 *   may cover it
 * @returns {Promise<string[]>} what is out of sight
 */
export function fieldsOutOfSight(
  page,
  { fields, keyboards, topPx, at = [0.5] },
) {
  return page.evaluate(
    async ({ fields, keyboards, topPx, at }) => {
      const viewport = /** @type {VisualViewport} */ (window.visualViewport);
      const lost = [];
      for (const px of keyboards) {
        Object.defineProperty(viewport, "height", {
          value: innerHeight - px,
          configurable: true,
        });
        viewport.dispatchEvent(new Event("resize"));
        for (const selector of fields) {
          const where = `${String(innerWidth)}x${String(innerHeight)} keyboard ${String(px)} ${selector}`;
          const field = /** @type {HTMLElement | null} */ (
            document.querySelector(selector)
          );
          if (field === null) {
            lost.push(`${where} not in the page`);
            continue;
          }
          // As a finger does it: the field before is left first, which may
          // bring back what was folded for it.
          if (document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
          }
          field.focus();
          // Docked, the panels' contents are placed a frame after their
          // groups are laid out, and the field is brought into sight again
          // two frames later.
          for (let i = 0; i < 3; i += 1) {
            await new Promise((done) => requestAnimationFrame(done));
          }
          const box = field.getBoundingClientRect();
          const covers = at
            .map((share) =>
              document.elementFromPoint(
                box.x + box.width / 2,
                box.y + box.height * share,
              ),
            )
            .filter((hit) => hit === null || !field.contains(hit));
          if (
            box.top < topPx ||
            box.bottom > innerHeight - px ||
            covers.length > 0
          ) {
            const under = covers.map((hit) =>
              hit === null
                ? "nothing"
                : `${hit.tagName.toLowerCase()}.${String(hit.className)}${hit.id === "" ? "" : `#${hit.id}`}`,
            );
            lost.push(
              `${where} at ${String(Math.round(box.top))}-${String(Math.round(box.bottom))}${under.length === 0 ? "" : ` under ${under.join(", ")}`}`,
            );
          }
        }
      }
      // @ts-expect-error - the stub, back to the browser's own.
      delete viewport.height;
      viewport.dispatchEvent(new Event("resize"));
      return lost;
    },
    { fields, keyboards, topPx, at },
  );
}
