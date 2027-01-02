/**
 * Why these tests matter: this page is where a person decides what becomes of
 * the only copy of their recording. It must push Share until the zip is safe,
 * say what a button waits for, and never offer a splat that cannot be made.
 */
import { combineReducers, type UnknownAction } from '@reduxjs/toolkit';
import { describe, expect, it } from 'vitest';
import { CAPTURE_ACTION } from 'gps-plus-slam-app-framework/ar/walk-captures';
import { recordDepthSample } from 'gps-plus-slam-app-framework/state/recording-slice';
import { DEFAULT_ARCHIVE_LIMITS } from 'gps-plus-slam-app-framework/storage/archive-limits';
import {
  endPageReducer,
  replayNotOpened,
  replayOpening,
} from '../state/end-page-slice';
import {
  photoPositionsAwaited,
  photoPositionsEnded,
  photoPositionsReducer,
  photoPositionsSaving,
  photoPositionsStarted,
} from '../state/photo-positions-slice';
import {
  handoverBegun,
  handoverEnded,
  handoverOffered,
  handoverRefused,
  MIN_SPLAT_PHOTOS,
  scanHandoverReducer,
} from '../state/scan-handover-slice';
import {
  packagingFailed,
  packagingProgressed,
  packagingStarted,
  packagingSucceeded,
  sessionExportReducer,
  zipDelivered,
  zipDoubted,
  zipShared,
} from '../state/session-export-slice';
import { describeEndPage } from './end-page-model';

const photo = { type: CAPTURE_ACTION };
const depth = recordDepthSample({
  timestamp: 1,
  cameraPos: [0, 0, 0],
  cameraRot: [0, 0, 0, 1],
  points: [],
});
const photos = Array.from({ length: MIN_SPLAT_PHOTOS }, () => photo);
const WALK = [...photos, depth];
const started = packagingStarted({ sessionName: 'r', zipFilename: 'r.zip' });
const built = (zipSizeBytes = 5) =>
  packagingSucceeded({ zipSizeBytes, zipFileCount: 2, qrAnchors: [] });
const READY = [...WALK, started, built()];
/** Written to the chosen file, as most recordings end. */
const SAVED = [...READY, zipDelivered('r'), handoverOffered('a')];

const reduce = combineReducers({
  sessionExport: sessionExportReducer,
  photoPositions: photoPositionsReducer,
  scanHandover: scanHandoverReducer,
  endPage: endPageReducer,
});
const page = (actions: readonly UnknownAction[], forSplat = false) =>
  describeEndPage(
    actions.reduce(
      (state, action) => reduce(state, action),
      reduce(undefined, { type: '@@init' })
    ),
    forSplat
  );

describe('the main button', () => {
  it('is Share until the zip is shared or known to be in its file', () => {
    expect(page([]).main).toBe('share');
    expect(page([started]).main).toBe('share');
    expect(page(READY).main).toBe('share');
    expect(page([...READY, zipShared('r')]).main).toBe('show3d');
    expect(page(SAVED).main).toBe('show3d');
  });

  it('is Retry after a failure, with its reason above it', () => {
    for (const forSplat of [false, true]) {
      const { main, actions, hint } = page(
        [...WALK, started, packagingFailed({ error: 'disk full' })],
        forSplat
      );
      expect(main).toBe('share');
      expect(actions.share).toMatchObject({
        label: 'Retry packaging',
        disabled: false,
      });
      expect(hint).toContain('disk full');
      expect(hint).toContain('still stored on this device');
    }
  });

  // Why: the exact positions are written into the saved file. When that
  // leaves the file in doubt, "saved" is no longer known.
  it('is Share again when writing the positions left the zip in doubt', () => {
    const doubt = [
      ...READY,
      zipDelivered('r'),
      photoPositionsStarted('r'),
      photoPositionsSaving('r'),
      photoPositionsEnded({ sessionName: 'r', phase: 'failed' }),
    ];
    expect(page(doubt).main).toBe('share');
    expect(page(doubt).hint).not.toContain('file you chose');
    expect(page([...doubt, zipShared('r')]).main).toBe('show3d');
  });

  it('is Create splat after a scan for a splat, from the packing on', () => {
    for (const actions of [
      [...WALK, started],
      [...SAVED, handoverBegun('a')],
      [...SAVED, handoverBegun('a'), handoverEnded('a')],
      // Shared, but nothing proves the file: the splat page asks for it.
      [...READY, zipShared('r')],
    ]) {
      expect(page(actions, true).main).toBe('splat');
    }
  });

  it('is not Create splat where that is no way on', () => {
    // Refused, or without a chosen file: the zip has to be shared first.
    expect(page(READY, true).main).toBe('share');
    const refused = [...SAVED, handoverRefused('a'), zipDoubted('r')];
    for (const forSplat of [false, true]) {
      expect(page(refused, forSplat).main).toBe('share');
      expect(page(refused, forSplat).hint).toContain('Zip ready');
      expect(page(refused, forSplat).actions.splat.disabled).toBe(true);
    }
    // No splat can ever be made of it.
    expect(page([photo, depth, started], true).main).toBe('share');
  });
});

describe('the line above the main button', () => {
  it('asks to keep the page open while the zip is packed', () => {
    for (const forSplat of [false, true]) {
      expect(page([...WALK, started], forSplat).hint).toContain(
        'Keep this page open'
      );
    }
  });

  it('says how safe the recording is', () => {
    expect(page(READY).hint).toBe(
      'Zip ready. The recording is also stored on this device.'
    );
    expect(page(SAVED).hint).toBe('The zip is saved in the file you chose.');
    // The browser's copy may be gone by then, so it is not promised.
    expect(page([...SAVED, zipShared('r')]).hint).toBe('The zip was shared.');
  });

  it('says what the main button does or waits for when it has to', () => {
    const copying = page([...SAVED, handoverBegun('a')], true);
    expect(copying.actions.splat).toMatchObject({ disabled: true, busy: true });
    expect(copying.hint).toBe('Saving your scan...');
    expect(page([...SAVED, replayOpening()]).hint).toBe('Opening...');
    expect(page([...SAVED, replayOpening(), replayNotOpened()]).hint).toContain(
      'could not be opened'
    );
  });
});

describe('Share and New recording', () => {
  it('count the files while packing, and do not let the page go', () => {
    const at = (filesDone: number) =>
      page([started, packagingProgressed({ filesDone, filesTotal: 340 })])
        .actions;
    expect(at(12).share).toMatchObject({
      label: 'Packaging 12 / 340 files…',
      disabled: true,
      busy: true,
    });
    expect(at(12).again).toMatchObject({
      disabled: true,
      text: 'Ready once the zip is packed',
    });
    // The contributors still run then; it must not look stuck at 340 / 340.
    expect(at(340).share.label).toBe('Finishing zip…');
  });

  // Why: the line under the title may be out of view, so each button that
  // waits says why.
  it('say that the zip is being written, like the two ways on', () => {
    const { actions } = page([
      ...SAVED,
      photoPositionsStarted('r'),
      photoPositionsSaving('r'),
    ]);
    for (const key of ['share', 'again', 'show3d'] as const) {
      expect(actions[key]).toMatchObject({
        disabled: true,
        text: 'Saving, a moment',
      });
    }
    expect(actions.splat).toMatchObject({
      disabled: true,
      text: 'Ready once the photo positions are done',
    });
  });

  // Why: after the tap the page waits up to 3 s for a calculation to end. A
  // button that looks as before is tapped again, and Share would share a zip
  // that is about to go.
  it('say that the page is being left, and come back when it is not', () => {
    const before = [...SAVED, photoPositionsStarted('r')];
    const leaving = page([...before, photoPositionsAwaited(true)]).actions;
    expect(leaving.again).toMatchObject({ busy: true, text: 'One moment' });
    expect(Object.values(leaving).every((a) => a.disabled)).toBe(true);
    expect(
      page([
        ...before,
        photoPositionsAwaited(true),
        photoPositionsAwaited(false),
      ])
    ).toEqual(page(before));
  });
});

describe('Show recording in 3D', () => {
  it('opens once the zip is there, saved or not, and while positions are calculated', () => {
    for (const actions of [
      READY,
      SAVED,
      [started, built()],
      [...SAVED, photoPositionsStarted('r')],
    ]) {
      expect(page(actions).actions.show3d.disabled).toBe(false);
    }
  });

  it('says what it waits for, that it works, and how it ended', () => {
    const show = (...more: UnknownAction[]) => page(more).actions.show3d;
    expect(show(started)).toMatchObject({
      disabled: true,
      text: 'Ready once the zip is packed',
    });
    expect(show(started, packagingFailed({ error: 'x' }))).toMatchObject({
      disabled: true,
    });
    expect(show(...SAVED, replayOpening())).toMatchObject({
      disabled: true,
      busy: true,
    });
    expect(show(...SAVED, replayOpening(), replayNotOpened())).toMatchObject({
      disabled: false,
      text: 'It could not be opened. Tap to try again.',
    });
  });
});

describe('Create splat', () => {
  const splat = (...actions: UnknownAction[]) => page(actions).actions.splat;

  it('is offered for every recording that lies in its file', () => {
    expect(splat(...SAVED)).toMatchObject({
      label: 'Create splat',
      disabled: false,
    });
  });

  it.each([
    ['no photos', [depth], 'It has no photos, so no splat can be made of it.'],
    [
      'one photo',
      [photo, depth],
      `It has only 1 photo: a splat needs at least ${MIN_SPLAT_PHOTOS}.`,
    ],
    ['no depth', photos, 'It has no 3D data, so no splat can be made of it.'],
  ])('keeps the button for %s and says why', (_what, recorded, why) => {
    // Already while packing: waiting would not help.
    expect(splat(...recorded, started)).toMatchObject({
      disabled: true,
      text: why,
    });
    expect(splat(...recorded, started, built(), zipShared('r'))).toMatchObject({
      disabled: true,
      text: why,
    });
  });

  // Why: the splat page refuses a zip above the limit, but not one of it.
  it('says so for a zip the splat page cannot open', () => {
    const limit = DEFAULT_ARCHIVE_LIMITS.maxArchiveBytes;
    const of = (bytes: number) =>
      splat(...WALK, started, built(bytes), handoverOffered('a'));
    expect(of(limit).disabled).toBe(false);
    expect(of(limit + 1)).toMatchObject({
      disabled: true,
      text: 'The zip is larger than the 1.0 GB the splat page can open.',
    });
  });

  it('asks for the share where no file is proven, then for that file', () => {
    expect(splat(...READY)).toMatchObject({
      disabled: true,
      text: 'Share the zip first, the splat is made from it',
    });
    expect(splat(...READY, zipShared('r'))).toMatchObject({
      disabled: false,
      text: 'Choose the file you shared on the next page',
    });
  });

  it('waits for the exact positions, so that the splat gets them', () => {
    expect(
      splat(...READY, zipDelivered('r'), photoPositionsStarted('r'))
    ).toMatchObject({ disabled: true });
  });
});
