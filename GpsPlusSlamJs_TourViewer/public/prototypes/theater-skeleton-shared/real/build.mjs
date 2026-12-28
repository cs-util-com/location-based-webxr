// Writes `theater.js` anew from `entry.js`, with the esbuild of the workspace:
// `node <this folder>/build.mjs <path of esbuild's lib/main.js>`.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const { default: esbuild } = await import(pathToFileURL(resolve(process.argv[2])).href);
const { metafile } = await esbuild.build({
  entryPoints: [join(here, "entry.js")],
  outfile: join(here, "theater.js"),
  bundle: true,
  format: "esm",
  target: "es2022",
  charset: "utf8",
  external: ["three"],
  minify: true,
  metafile: true,
  // Only what is used: the packages behind the theater do nothing on import.
  plugins: [
    {
      name: "used-only",
      setup(build) {
        build.onResolve({ filter: /^[^.]/ }, async ({ path, pluginData, ...from }) => {
          if (pluginData === "seen" || path === "three" || from.kind === "entry-point") return undefined;
          return { ...(await build.resolve(path, { ...from, pluginData: "seen" })), sideEffects: false };
        });
      },
    },
  ],
  banner: { js: "/* eslint-disable */\n/* A generated copy of the theater modules (see ../README.md). Do not edit. */" },
});
const [{ bytes, inputs }] = Object.values(metafile.outputs);
const largest = Object.entries(inputs).sort((a, b) => b[1].bytesInOutput - a[1].bytesInOutput);
console.log(bytes, largest.slice(0, 12).map(([name, { bytesInOutput }]) => `${bytesInOutput} ${name}`));
