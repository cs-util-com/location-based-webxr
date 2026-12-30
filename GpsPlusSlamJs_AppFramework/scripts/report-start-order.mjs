/**
 * Test-only: what a built page runs before its error reports have started.
 *
 * @see report-start-order.mjs.md
 */

/** What the start itself is made of, besides the page's `monitor-start`. */
const REPORTS_OWN =
  /AppFramework\/dist\/(?:utils\/(?:app-monitor|report-switch|report-setting)|(?:.*\/)?(?:logger|sentry-options)(?:-[\w-]+)?)\.js$|\/@sentry\/|^\0/;
const START = /\/monitor-start\.ts$/;

/**
 * @typedef {{
 *   fileName: string,
 *   entry: string | null,
 *   imports: readonly string[],
 *   moduleIds: readonly string[],
 *   code: string,
 * }} Chunk `entry`: the page's name, null for any other chunk
 */

/**
 * The chunks of a build's result, as `reportStartOf` reads them.
 *
 * @param {any} result what Vite's `build` resolves with
 * @returns {Chunk[]}
 */
export function builtChunks(result) {
  return [result]
    .flat()
    .flatMap(({ output }) => output)
    .filter((/** @type {any} */ item) => item.type === 'chunk')
    .map((/** @type {any} */ item) => ({
      fileName: item.fileName,
      entry: item.isEntry ? item.name : null,
      imports: item.imports,
      moduleIds: item.moduleIds.map((/** @type {string} */ id) =>
        id.replaceAll('\\', '/')
      ),
      code: item.code,
    }));
}

/**
 * Reads the chunk a page's entry imports first, and all that chunk loads.
 *
 * @param {readonly Chunk[]} chunks
 * @param {string} page the entry's name
 * @returns {{ starts: string[], foreign: string[] }} the `monitor-start`
 *   modules in it, and every other module that is not the reports' own: a page
 *   is right with one start and nothing foreign
 */
export function reportStartOf(chunks, page) {
  const entry = chunks.find((chunk) => chunk.entry === page);
  const first = /^\s*import\s*(?:[^"';]*from\s*)?["']\.\/([^"']+)["']/m.exec(
    entry?.code ?? ''
  )?.[1];
  const queue = chunks.filter((chunk) => chunk.fileName.endsWith(`/${first}`));
  /** @type {Set<Chunk>} */
  const loaded = new Set();
  for (let chunk = queue.pop(); chunk; chunk = queue.pop()) {
    if (loaded.has(chunk)) continue;
    loaded.add(chunk);
    const { imports } = chunk;
    queue.push(...chunks.filter(({ fileName }) => imports.includes(fileName)));
  }
  const ids = [...loaded].flatMap(({ moduleIds }) => moduleIds);
  return {
    starts: ids.filter((id) => START.test(id)),
    foreign: ids.filter((id) => !START.test(id) && !REPORTS_OWN.test(id)),
  };
}
