#!/usr/bin/env node
/**
 * Takes pictures of the 3D map demo, one per address, without a window.
 * See map-picture.mjs.md.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const USAGE =
  'usage: map-picture.mjs <out folder> "<name>|?<query>" ... [--base=<url>] [--gpu=software|card] [--size=1100x760] [--map-file=<json>] [--timeout=<seconds>]';

/** Chromium's switches per renderer. */
const GPU_ARGS = {
  software: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  card: ['--enable-gpu', '--ignore-gpu-blocklist'],
};

/** Pictures compared before a scene that never rests is taken as it is. */
const MAX_COMPARISONS = 20;

/**
 * Reads the command line; throws an Error that says what is wrong with it.
 *
 * @param {string[]} argv the arguments after the script's name
 */
export function parseMapPictureArgs(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      base: { type: 'string', default: 'http://127.0.0.1:5186/' },
      gpu: { type: 'string', default: 'software' },
      size: { type: 'string', default: '1100x760' },
      'map-file': { type: 'string' },
      timeout: { type: 'string', default: '300' },
    },
  });
  const [outDir, ...specs] = positionals;
  if (outDir === undefined || specs.length === 0) throw new Error(USAGE);

  const entries = specs.map((spec) => {
    const [, name, query] = /^([\w-][\w.-]*)\|(\?.*)$/.exec(spec) ?? [];
    if (name === undefined) {
      throw new Error(`"${spec}" is not name|?query (name: letters, digits, "_", "-", ".")`);
    }
    return { name, query };
  });
  const names = entries.map((entry) => entry.name);
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice !== undefined) throw new Error(`the name "${twice}" is used twice`);

  if (!/^https?:\/\//.test(values.base) || !URL.canParse(values.base)) {
    throw new Error(`--base must be a web address, got ${values.base}`);
  }
  if (!Object.hasOwn(GPU_ARGS, values.gpu)) {
    throw new Error(`--gpu must be software or card, got ${values.gpu}`);
  }
  const size = /^([1-9]\d*)x([1-9]\d*)$/.exec(values.size);
  if (size === null) throw new Error(`--size must be <width>x<height>, got ${values.size}`);
  const timeoutS = Number(values.timeout);
  if (!(timeoutS > 0 && Number.isFinite(timeoutS))) {
    throw new Error(`--timeout must be seconds above 0, got ${values.timeout}`);
  }
  return {
    outDir,
    entries,
    base: values.base,
    gpu: values.gpu,
    size: { width: Number(size[1]), height: Number(size[2]) },
    mapFile: values['map-file'],
    timeoutS,
  };
}

/**
 * Answers the page's map requests from a saved Overpass reply, and its height
 * requests from the open AWS tiles, for a machine whose network refuses the
 * map hosts. Matched by path, so no list of hosts is copied here.
 */
async function serveMapFile(context, file) {
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  const body = JSON.stringify(saved.payload ?? saved);
  await context.route(/^https:\/\/[^/]+\/(.*\/)?api\/interpreter/, (route) =>
    route.fulfill({ contentType: 'application/json', body }),
  );
  // The project's own tile store would win over the file.
  await context.route(/^https:\/\/[^/]+\/osm\/v\d+\//, (route) => route.abort());
  await context.route(/^https:\/\/tiles\.mapterhorn\.com\//, async (route) => {
    const tile = new URL(route.request().url()).pathname.replace(/\.webp$/, '.png');
    const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium${tile}`;
    try {
      await route.fulfill({ response: await route.fetch({ url }) });
    } catch {
      // The tile failed, or the page is gone: either way it has no answer.
      await route.abort().catch(() => undefined);
    }
  });
}

/**
 * In the page: true once it says that all it loads is drawn. An attribute that
 * is missing belongs to a part the address switched off.
 */
function pageIsReady() {
  const scene = document.querySelector('#scene');
  const status = document.querySelector('#status')?.textContent ?? '';
  if (scene === null) return false;
  const { world, ring, forests } = scene.dataset;
  return (
    world !== 'loading' &&
    ring !== 'loading' &&
    (forests === 'ready' || forests === 'off') &&
    /\d+ cells|Failed|unavailable/.test(status) &&
    !status.includes('widening')
  );
}

/**
 * In the page: lets it draw at least two more frames, then tells whether the
 * 3D picture is the one of the call before. Counted in frames, because one
 * takes milliseconds on a card and seconds in software, and over at least
 * 300 ms, because the page fades a new picture in over a quarter second.
 *
 * Up to 0.1 % of the pixels may differ by more than 8 of 255: the clouds'
 * grain is new in every frame (0.01 % measured) and never stands still.
 */
async function sameAsBefore() {
  const from = performance.now();
  for (let frames = 0; frames < 2 || performance.now() - from < 300; frames++) {
    await new Promise(requestAnimationFrame);
  }
  const canvas = document.querySelector('#scene canvas');
  const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d');
  copy.drawImage(canvas, 0, 0);
  const now = copy.getImageData(0, 0, canvas.width, canvas.height).data;
  const before = globalThis.__mapPicture;
  globalThis.__mapPicture = now;
  if (before?.length !== now.length) return false;
  let changed = 0;
  for (let i = 0; i < now.length; i += 4) {
    if ([0, 1, 2].some((c) => Math.abs(now[i + c] - before[i + c]) > 8)) changed++;
  }
  return changed <= (now.length / 4) * 0.001;
}

/** Opens one address, waits for its picture and saves it. */
async function takePicture(context, { name, query }, { base, outDir, timeoutS }) {
  const started = performance.now();
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutS * 1000);
  // A picture that stands still while a tile is on its way is not complete.
  const underWay = new Set();
  page.on('request', (request) => {
    if (request.url().startsWith('http')) underWay.add(request);
  });
  page.on('requestfinished', (request) => underWay.delete(request));
  page.on('requestfailed', (request) => underWay.delete(request));
  try {
    await page.goto(new URL(query, base).href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(pageIsReady, null, { polling: 250 });
    let comparisons = 0;
    let still = false;
    while (!still && comparisons < MAX_COMPARISONS) {
      const quiet = underWay.size === 0;
      still = (await page.evaluate(sameAsBefore)) && quiet && underWay.size === 0;
      comparisons += 1;
    }
    // With the globe the page draws without end, and in software each frame
    // would hold the screenshot up for seconds.
    await page.evaluate(() => {
      globalThis.requestAnimationFrame = () => 0;
    });
    const file = join(outDir, `${name}.png`);
    await page.screenshot({ path: file });
    const seconds = (performance.now() - started) / 1000;
    const { world, status } = await page.evaluate(() => ({
      world: document.querySelector('#scene').dataset.world,
      status: document.querySelector('#status').textContent,
    }));
    const problems = [
      world === 'failed' && 'the globe did not load',
      /\b0 cells|Failed|unavailable/.test(status) && 'no map data for this place',
      !still && 'the picture never came to rest',
    ].filter(Boolean);
    console.log(`${file} ${seconds.toFixed(1)} s${problems.map((p) => `; ${p}`).join('')}`);
    return problems.length === 0;
  } finally {
    await page.close();
  }
}

async function main() {
  const options = parseMapPictureArgs(process.argv.slice(2));
  mkdirSync(options.outDir, { recursive: true });
  // The browser driver is the demo's own dependency, not one of the root's.
  const demo = resolve(import.meta.dirname, '../../GpsPlusSlamJs_OsmDemo/package.json');
  const { chromium } = createRequire(demo)('@playwright/test');
  const browser = await chromium.launch({
    headless: true,
    // The full browser: the small headless one draws in software only.
    channel: 'chromium',
    args: GPU_ARGS[options.gpu],
  });
  let allGood = true;
  try {
    // One context for all entries: the page keeps the map cells it fetched,
    // so a second view of a place asks the volunteer-run map servers nothing.
    const context = await browser.newContext({ viewport: options.size });
    if (options.mapFile !== undefined) await serveMapFile(context, options.mapFile);
    const page = await context.newPage();
    const renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'no WebGL 2';
    });
    await page.close();
    console.log(`renderer: ${renderer}`);
    for (const entry of options.entries) {
      try {
        allGood = (await takePicture(context, entry, options)) && allGood;
      } catch (error) {
        allGood = false;
        console.error(`${entry.name}: ${error instanceof Error ? error.message : error}`);
      }
    }
  } finally {
    await browser.close();
  }
  if (!allGood) process.exitCode = 1;
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
