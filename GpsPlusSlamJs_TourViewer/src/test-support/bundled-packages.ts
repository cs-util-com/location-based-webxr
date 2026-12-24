/**
 * Test-only: what a production Vite build of this app holds, read from the
 * build's own output (never from `package.json`: a dependency's dependency
 * may be bundled, and a dependency may bring code no page imports).
 *
 * Two builds count: the app's own (`vite.config.ts`, every page it
 * builds), and an entry that imports the globe's editor blocks, which the
 * 3D editor will import (`app-bundle.test.ts`). Each runs once per test
 * file: a Vite build is the most CPU-heavy thing in the unit stage, so the
 * file that reads them all asks for each build once.
 */
import { fileURLToPath } from "node:url";

import { build, type Plugin } from "vite";

/** This app's root (the package folder). */
const APP_ROOT = fileURLToPath(new URL("../..", import.meta.url));

const GLOBE_ENTRY = "globe-consumer-entry";

/** A plugin that serves the globe consumer's entry: the editor blocks,
 *  re-exported. */
const globeConsumerEntry: Plugin = {
  name: GLOBE_ENTRY,
  resolveId: (id) => (id === GLOBE_ENTRY ? `\0${GLOBE_ENTRY}` : null),
  load: (id) =>
    id === `\0${GLOBE_ENTRY}`
      ? [
          "export {",
          "  createGlobeTerrain,",
          "  createGlobeOsmOverlay,",
          "  groundHit,",
          "  groundReachM,",
          "  GLOBE_EYE,",
          "  reliefTerrainOptions,",
          '} from "gps-plus-slam-globe/editor";',
        ].join("\n")
      : null,
};

/** The module ids of every chunk of a build's result, with `/`. */
function moduleIdsOf(result: Awaited<ReturnType<typeof build>>): string[] {
  const outputs = Array.isArray(result) ? result : [result];
  const ids: string[] = [];
  for (const out of outputs) {
    if (!("output" in out)) throw new Error("expected a build, not a watcher");
    for (const item of out.output) {
      if (item.type === "chunk") ids.push(...item.moduleIds);
    }
  }
  return ids.map((id) => id.replaceAll("\\", "/"));
}

let globeBuild: Promise<string[]> | null = null;

/** The module ids of a production build of the globe consumer's entry,
 *  from this app's root. */
export async function globeEntryModuleIds(): Promise<string[]> {
  globeBuild ??= buildGlobeEntry();
  return [...(await globeBuild)];
}

async function buildGlobeEntry(): Promise<string[]> {
  return moduleIdsOf(
    await build({
      configFile: false,
      root: APP_ROOT,
      logLevel: "silent",
      plugins: [globeConsumerEntry],
      build: {
        write: false,
        minify: false,
        modulePreload: false,
        rollupOptions: { input: GLOBE_ENTRY },
      },
    }),
  );
}

/** A chunk of a build, as the closure reads it (paths with `/`). */
export interface BuiltChunk {
  readonly fileName: string;
  /** The entry's input name (`main`, `edit`, ...) for an entry chunk. */
  readonly entry: string | null;
  /** The chunks it imports statically, and by `import()`. */
  readonly imports: readonly string[];
  readonly dynamicImports: readonly string[];
  readonly moduleIds: readonly string[];
  /** The chunk's code, unminified. */
  readonly code: string;
}

/** What the tests read of the app's production build. */
interface AppBuild {
  readonly chunks: readonly BuiltChunk[];
  /** The text files under `third-party-licenses/`, name to text. */
  readonly licences: ReadonlyMap<string, string>;
}

let appBuild: Promise<AppBuild> | null = null;

/** The chunks of this app's own production build, written nowhere. */
export async function appChunks(): Promise<BuiltChunk[]> {
  appBuild ??= buildApp();
  return [...(await appBuild).chunks];
}

/** The licence files the same build serves, name to text. */
export async function appLicences(): Promise<ReadonlyMap<string, string>> {
  appBuild ??= buildApp();
  return (await appBuild).licences;
}

const LICENCE_FOLDER = "third-party-licenses/";

async function buildApp(): Promise<AppBuild> {
  const result = await build({
    configFile: `${APP_ROOT}vite.config.ts`,
    root: APP_ROOT,
    logLevel: "silent",
    build: { write: false, minify: false },
  });
  const chunks: BuiltChunk[] = [];
  const licences = new Map<string, string>();
  for (const out of Array.isArray(result) ? result : [result]) {
    if (!("output" in out)) throw new Error("expected a build, not a watcher");
    for (const item of out.output) {
      if (item.type !== "chunk") {
        if (item.fileName.startsWith(LICENCE_FOLDER)) {
          licences.set(
            item.fileName.slice(LICENCE_FOLDER.length),
            String(item.source),
          );
        }
        continue;
      }
      chunks.push({
        fileName: item.fileName,
        entry: item.isEntry ? item.name : null,
        imports: item.imports,
        dynamicImports: item.dynamicImports,
        moduleIds: item.moduleIds.map((id) => id.replaceAll("\\", "/")),
        code: item.code,
      });
    }
  }
  return { chunks, licences };
}

/**
 * The module ids a page loads before any `import()` runs: its entry
 * chunk's and every chunk it imports statically, transitively. A chunk
 * reached only by `import()` is not in it. Error for an entry the build
 * does not have.
 */
export function staticClosure(
  chunks: readonly BuiltChunk[],
  entry: string,
): Set<string> {
  const byName = new Map(chunks.map((c) => [c.fileName, c]));
  const start = chunks.find((c) => c.entry === entry);
  if (start === undefined) throw new Error(`the build has no entry ${entry}`);
  const ids = new Set<string>();
  const seen = new Set<string>();
  const queue = [start];
  for (let chunk = queue.pop(); chunk !== undefined; chunk = queue.pop()) {
    if (seen.has(chunk.fileName)) continue;
    seen.add(chunk.fileName);
    for (const id of chunk.moduleIds) ids.add(id);
    for (const next of chunk.imports) {
      const found = byName.get(next);
      if (found !== undefined) queue.push(found);
    }
  }
  return ids;
}

/** The npm package under `node_modules` a module id belongs to, or null. */
export function packageOf(id: string): string | null {
  const match = /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id);
  return match?.[1] ?? null;
}
