/**
 * Which Drive proxy the recorder's QR level source calls, per page host.
 *
 * Why these tests matter: a level hosted on Google Drive is fetched through
 * the site worker's CORS proxy, and that proxy admits a cross-origin page
 * only from production itself and the dev hosts. A branch or commit preview
 * is neither, so a recorder that always calls production's absolute proxy
 * URL is refused by the browser on every preview, and a Drive-hosted level
 * never loads there, while production and local dev keep working. Each
 * preview deploys the whole site, worker included, so the page's own
 * `/api/drive-proxy` is the right route on every deployment. The page's
 * location is injected, so no DOM is needed to pin this.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createQrLevelSource } = vi.hoisted(() => ({
  createQrLevelSource: vi.fn((_deps: Record<string, unknown>) => ({
    fetchLevel: vi.fn(),
    shouldCacheLevel: vi.fn(() => true),
    dispose: vi.fn(),
  })),
}));

vi.mock('gps-plus-slam-app-framework/ar/qr/qr-tracking-controller', () => ({
  createQrTrackingController: vi.fn(() => ({
    offerFrame: vi.fn(),
    reset: vi.fn(),
    dispose: vi.fn(),
    isBusy: vi.fn(() => false),
    status: 'idle',
  })),
}));
vi.mock('gps-plus-slam-app-framework/ar/qr/qr-frontend', () => ({
  createBarcodeDetectorFrontEnd: vi.fn(() => ({ detect: vi.fn() })),
}));
vi.mock('gps-plus-slam-app-framework/ar/webxr-session', () => ({
  startCameraFrameCapture: vi.fn(),
  stopCameraFrameCapture: vi.fn(),
}));
vi.mock('./qr-debug-controller', () => ({
  createQrDebugController: vi.fn(() => ({ update: vi.fn(), dispose: vi.fn() })),
}));
vi.mock('./qr-level-source', () => ({ createQrLevelSource }));

import { wireQrRecording } from './wire-qr-recording';

const PRODUCTION_PROXY = 'https://gps.csutil.com/api/drive-proxy';
const OWN_PROXY = '/api/drive-proxy';

/**
 * The proxy base the level source is built with on a page at `hostname`.
 * The location also carries `host`, with a dev server's port, as the real
 * one does: reading it instead of `hostname` makes a dev host look unknown.
 */
function proxyBaseOn(hostname: string): unknown {
  createQrLevelSource.mockClear();
  const pageLocation = { hostname, host: `${hostname}:5173` };
  const store = {
    getState: () => ({
      recording: { latestDepthSample: null },
      qrDetected: { maxHistory: 100, markers: {} },
      gpsData: null,
      recordingCounter: { value: 0 },
    }),
    dispatch: vi.fn(),
    subscribe: () => () => undefined,
  };
  const dispose = wireQrRecording({
    store: store as never,
    getArWorldGroup: () => null,
    pageLocation,
    qr: { enabled: true, intervalMs: 125, captureSize: 1024, useLevels: true },
    setProducer: vi.fn(),
    readAlignment: () => ({
      alignmentMatrix: null,
      zero: null,
      alignmentSampleCount: 0,
    }),
  });
  dispose();
  expect(createQrLevelSource).toHaveBeenCalledTimes(1);
  return createQrLevelSource.mock.calls[0]?.[0]?.corsProxyBaseUrl;
}

describe('wireQrRecording Drive proxy per page host', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
  });

  it('calls the preview its own proxy on a branch and a commit preview', () => {
    // Why: the case that was broken. Production's proxy refuses these
    // origins by design, so the page must stay same-origin.
    expect(proxyBaseOn('my-branch-gps-plus-slam.csutil.workers.dev')).toBe(
      OWN_PROXY
    );
    expect(proxyBaseOn('a1b2c3d4-gps-plus-slam.csutil.workers.dev')).toBe(
      OWN_PROXY
    );
  });

  it('calls its own proxy in production', () => {
    // Why: same-origin there, so the relative path is what production
    // already did, spelled without the host.
    expect(proxyBaseOn('gps.csutil.com')).toBe(OWN_PROXY);
  });

  it('calls production on a dev host, which serves no /api of its own', () => {
    // Why: vite serves the recorder alone in development, so a relative
    // path would 404; these hosts are on the worker's CORS allowlist.
    for (const host of ['localhost', '192.168.1.42', 'abc-1.ngrok-free.app']) {
      expect(proxyBaseOn(host), host).toBe(PRODUCTION_PROXY);
    }
  });

  it('calls its own proxy on a host it does not know', () => {
    // Why: an unknown host is treated as a deployment. Calling production
    // from it would be refused by the CORS rule, whereas a dev host wrongly
    // treated as a deployment fails loudly and locally.
    expect(proxyBaseOn('example.com')).toBe(OWN_PROXY);
  });
});
