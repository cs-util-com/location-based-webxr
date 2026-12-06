/**
 * Which Drive CORS proxy a page of this site should call.
 *
 * Keyless Google Drive links refuse a real browser fetch, so every app that
 * opens a Drive-hosted file routes it through the site worker's proxy. One
 * absolute production URL serves exactly two environments: production
 * (same-origin with it) and the dev hosts (on the worker's CORS allowlist).
 * A **branch or commit preview** (`https://<name>-gps-plus-slam.csutil.workers.dev`)
 * is neither, so calling production from there is cross-origin, the proxy's
 * allowlist refuses it as designed, and no Drive-hosted file opens.
 *
 * THE FIX IS TO STOP CALLING PRODUCTION, not to widen the allowlist. Each
 * preview deploys the whole site, the site worker included, so it serves
 * this same proxy at its own `/api/drive-proxy`. A same-origin relative
 * path needs no CORS at all, and it keeps the proxy's allowlist as narrow
 * as it is - adding `*.workers.dev` would admit every Worker anyone
 * deploys on that shared domain.
 *
 * The absolute URL survives for local development only, where the page is
 * served by vite and there is no `/api` route to be relative to. Those
 * hosts are precisely the ones the worker's own `DEV_ORIGIN` allows, and
 * the pattern here mirrors it deliberately: if the two ever disagree, the
 * symptom is this same refusal, so they are kept legible side by side
 * rather than derived from one another across a package boundary.
 */

/** Production, for dev hosts that have no `/api` of their own. */
export const PRODUCTION_DRIVE_PROXY_URL =
  'https://gps.csutil.com/api/drive-proxy';

/** The same-origin route every deployment of the site worker serves. */
export const RELATIVE_DRIVE_PROXY_PATH = '/api/drive-proxy';

/**
 * Mirrors the site worker's `DEV_ORIGIN` (`drive-proxy.ts`): localhost,
 * loopback, the two private LAN ranges vite serves with `host: true`, and
 * ngrok's HTTPS tunnels. Hostname only - the port is irrelevant here, and
 * the scheme is not ours to judge.
 */
function isDevHost(hostname: string): boolean {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    /^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
    /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname) ||
    /^[\w-]+\.ngrok-free\.app$/.test(hostname)
  );
}

/**
 * The proxy base this page should use.
 *
 * @param hostname the page's `location.hostname`.
 * @returns a same-origin path on any deployment (production, and every
 *   branch or commit preview); the absolute production URL on a dev host,
 *   which the worker's CORS allowlist admits.
 */
export function driveProxyBaseUrl(hostname: string): string {
  return isDevHost(hostname)
    ? PRODUCTION_DRIVE_PROXY_URL
    : RELATIVE_DRIVE_PROXY_PATH;
}
