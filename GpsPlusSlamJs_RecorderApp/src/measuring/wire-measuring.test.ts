// @vitest-environment jsdom
/**
 * Why these tests matter: this is the measuring mode as a person uses it,
 * with real controls, a real store and exact poses. It runs inside a
 * recording that must survive whatever happens here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Vector3 } from 'gps-plus-slam-app-framework/core';
import {
  originReset,
  poseLost,
  poseReceived,
} from 'gps-plus-slam-app-framework/state/tracking-slice';
import { stopReset, stopStepReached } from '../state/session-export-slice';
import { selectMeasurementsView } from 'gps-plus-slam-app-framework/state/measurements-view';
import { selectMeasuringMode } from '../state/measuring-mode-slice';
import type { RecorderStore } from '../state/recorder-store';
import { createMeasuringPhone } from '../test-utils/measuring-phone';
import {
  createSurveyPointTestStore,
  startTestRecording,
} from '../test-utils/survey-point-store';
import { wireMeasuring, type Measuring } from './wire-measuring';

const A: Vector3 = [0, 1, -2];
const B: Vector3 = [2, 1, -2];
const C: Vector3 = [2, 1, -3];
const POSE = poseReceived({
  pose: {
    position: { x: 0, y: 0, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
  },
  sensorOrientation: null,
});

let store: RecorderStore;
let measuring: Measuring;
let phone: ReturnType<typeof createMeasuringPhone>;
const vibrate = vi.fn();

const app = () => document.getElementById('app')!;
const button = () => document.getElementById('btn-measure')!;
const view = () => selectMeasurementsView(store.getState());
const isOpen = () => selectMeasuringMode(store.getState()).isOpen;
const shutter = () =>
  document.querySelector<HTMLElement>('.ms-shutter')!.dataset.kind;
const isHidden = (id: string) => document.getElementById(id)!.hidden;

beforeEach(() => {
  document.body.innerHTML =
    '<div id="app"><button id="btn-measure" class="hidden"></button></div>';
  store = createSurveyPointTestStore();
  phone = createMeasuringPhone((context) => measuring.onXrFrame(context));
  measuring = wireMeasuring({
    store,
    app: app(),
    button: button(),
    now: phone.now,
    timeOriginMs: 0,
    vibrate,
  });
  startTestRecording(store);
  button().click();
});
afterEach(() => {
  measuring.dispose();
  vi.clearAllMocks();
});

describe('opening and leaving', () => {
  // Why: measuring only works while recording, or nothing would be saved.
  it('shows its button only while a recording runs', () => {
    expect(button().classList.contains('hidden')).toBe(false);
    store.dispatch(stopStepReached('stopping'));
    expect(button().classList.contains('hidden')).toBe(true);
    button().click();
    expect(isOpen()).toBe(false);
    // A Stop that failed gives the recording back, and the button with it.
    store.dispatch(stopReset());
    expect(button().classList.contains('hidden')).toBe(false);
  });

  it('gives the recording controls back on Exit, without the open point', () => {
    expect(app().hasAttribute('data-measuring')).toBe(true);
    phone.measure(A);
    phone.shoot(B);
    phone.press('.ms-exit');
    expect(app().hasAttribute('data-measuring')).toBe(false);
    expect([isHidden('measuring'), isHidden('measuring-picture')]).toEqual([
      true,
      true,
    ]);
    expect(view().open).toBeNull();
    button().click();
    phone.measure(B);
    expect(view().active!.points).toHaveLength(2);
  });

  it('goes without a trace on dispose', () => {
    measuring.dispose();
    expect(app().children).toHaveLength(1);
    expect(app().hasAttribute('data-measuring')).toBe(false);
  });
});

describe('a point', () => {
  // Why: the person does not decide when a point is done; the app says so.
  it('sets itself after three shots and asks for the next one', () => {
    phone.aim(A);
    expect(phone.text('text')).toBe('Aim at a corner or an edge');
    phone.shoot(A, -30);
    phone.shoot(A, 0);
    expect(view().open!.rays).toHaveLength(2);
    phone.shoot(A, 30);
    expect(view().open).toBeNull();
    expect(view().active!.points[0]!.position[2]).toBeCloseTo(0, 6);
    expect([phone.text('text'), phone.text('shutter-label')]).toEqual([
      'Point set',
      'Next point',
    ]);
    expect(phone.text('detail')).toMatch(/^About ± \d+ cm\.$/);
    expect(shutter()).toBe('done');
    phone.wait(3000);
    phone.aim(B);
    expect(phone.text('text')).toBe('Aim at the next point');
  });

  // Why: a press that does nothing but warn holds the person up, and the
  // calculated error already says what a shot was worth.
  it('shoots at the first press, also from the same place', () => {
    for (let count = 1; count <= 4; count++) {
      phone.shoot(A);
      expect(view().open!.rays).toHaveLength(count);
      expect(shutter()).toBe('ready');
    }
    expect(phone.text('detail')).toBe('All shots come from one place so far.');
  });

  // Why: with little room this is the usual way, and it has to end.
  it('sets a weak point with the 5th shot of small steps', () => {
    [0, 5, 10, 15].forEach((turn) => phone.shoot(A, turn));
    expect(phone.text('detail')).toMatch(/^About ± \d+ cm so far\.$/);
    phone.shoot(A, 20);
    expect(phone.text('text')).toBe('Point set');
    expect(phone.text('detail')).toMatch(/^About ± \d+ cm, a weak point\.$/);
    expect(view().active!.points[0]!.isWeak).toBe(true);
  });

  // Why: the second half of the tap would fire the shot again, and Undo
  // would seem to do nothing.
  it('takes a double tap on "Undo shot" as one', () => {
    const at = (up: number): [number, number, number] => [
      A[0],
      A[1] + up,
      A[2],
    ];
    [0, 1, 0, 1, 0, 1].forEach((up, i) => {
      const [mark, turn] = [at(up), -60 + 24 * i];
      phone.shoot(mark, turn);
    });
    phone.aim(at(1), 60);
    expect(phone.text('shutter-label')).toBe('Undo shot');
    phone.press('.ms-shutter');
    phone.press('.ms-shutter');
    phone.aim(at(1), 60);
    expect(view().open!.rays).toHaveLength(5);
  });

  // Why: without its error the person cannot judge whether a shot helped.
  it('names a shot that is left out, with the error so far', () => {
    phone.shoot(A, 0);
    phone.shoot(A, 9);
    phone.shoot(A, 18);
    phone.shoot([A[0], A[1] + 0.6, A[2]], 9);
    expect(phone.text('text')).toBe('One shot missed the spot');
    expect(phone.text('detail')).toMatch(
      /^It does not count\. About ± \d+ cm so far\.$/
    );
  });

  // Why: a double tap must neither confirm a shot with itself nor begin the
  // next point at the spot that was just measured.
  it('takes a double tap as one shot', () => {
    phone.shoot(A, -30);
    phone.press('.ms-shutter');
    phone.press('.ms-shutter');
    phone.aim(A, -30, 1);
    expect(view().open!.rays).toHaveLength(1);
    phone.shoot(A, 0);
    phone.shoot(A, 30);
    phone.press('.ms-shutter');
    phone.aim(A, 30, 4);
    expect(view().open).toBeNull();
  });

  // Why: without a position of its own the phone only turns; a shot would
  // start from where the phone no longer is.
  it('shoots nothing from a guessed position', () => {
    const pose = phone.aim(A);
    phone.press('.ms-shutter');
    phone.frame({ ...pose, emulatedPosition: true });
    expect(phone.text('text')).toBe('View lost');
    phone.frame(pose);
    expect(view().open).toBeNull();
    phone.frame(pose);
    expect(phone.text('text')).toBe('Aim at a corner or an edge');
  });

  // Why: a shaking hand must not block the shutter for ever.
  it('waits for a still hand, but not for long', () => {
    phone.aim(A, 0, 1);
    phone.press('.ms-shutter');
    for (const turn of [1, 2, 3]) phone.aim(A, turn, 1);
    expect(view().open).toBeNull();
    expect(
      document.querySelector('.ms-shutter')!.getAttribute('aria-busy')
    ).toBe('true');
    for (const turn of [4, 5, 6, 7]) phone.aim(A, turn, 1);
    expect(view().open!.rays).toHaveLength(1);
  });

  // Why: one bad shot must neither spoil the point nor go unmentioned.
  it('leaves one missed shot out and names it', () => {
    phone.shoot(A, -30);
    phone.shoot(A, -4);
    phone.aim([A[0], A[1] + 0.6, A[2]], 25);
    phone.press('.ms-shutter');
    phone.aim([A[0], A[1] + 0.6, A[2]], 25, 1);
    expect(phone.text('text')).toBe('The shots do not match');
    phone.shoot(A, 40);
    expect(phone.text('text')).toBe('Point set');
    expect(phone.text('detail')).toMatch(/One shot missed/);
  });
});

describe('lines and areas', () => {
  it('ends a line and shows its length', () => {
    phone.measure(A);
    phone.measure(B);
    phone.press('.ms-extra');
    expect(phone.text('value')).toBe('2.00 m');
    phone.pressCard('Next measurement');
    phone.wait(3000);
    phone.aim(C);
    expect(phone.text('text')).toBe('Aim at the start of a new line');
  });

  // Why: a shot that still waits for a still hand would begin a new line
  // behind the card.
  it('gives up a waiting shot when another button is pressed', () => {
    phone.measure(A);
    phone.measure(B);
    phone.wait(3000);
    for (const turn of [0, 3]) phone.aim(B, turn, 1);
    phone.press('.ms-shutter');
    expect(view().open).toBeNull();
    phone.press('.ms-extra');
    phone.aim(B, 0, 8);
    expect(view().open).toBeNull();
  });

  // Why: this is the one place where the shutter does something else.
  it('closes an area when the crosshair is back at the first point', () => {
    [A, B, C].forEach(phone.measure);
    phone.wait(3000);
    phone.aim(A);
    expect(phone.text('shutter-label')).toBe('Close area');
    phone.press('.ms-shutter');
    expect(view().measurements[0]!.isClosed).toBe(false);
    phone.pressCard('Close area');
    expect(view().measurements[0]!.isClosed).toBe(true);
    expect(phone.text('value')).toBe('1.00 m²');
  });

  it('measures a point again and deletes one', () => {
    [A, B, C].forEach(phone.measure);
    // From the side: straight on, the third point is right behind it.
    phone.aim(B, 45);
    phone.press('.ms-extra');
    phone.pressCard('Measure again');
    phone.measure([2, 2, -2]);
    expect(phone.text('text')).toBe('New position set');
    expect(view().active!.points.map((p) => p.id)).toEqual(['p2', 'p3', 'p4']);
    phone.aim([2, 2, -2]);
    phone.press('.ms-extra');
    phone.pressCard('Delete point');
    expect(view().active!.points.map((p) => p.id)).toEqual(['p2', 'p4']);
    phone.press('.ms-undo');
    expect(view().active!.points).toHaveLength(3);
  });

  // Why: a tap says where the person looks on the screen, and a press of a
  // button must never be one as well.
  it('opens what is tapped, and nothing for a press of a button', () => {
    phone.measure(A);
    phone.measure([0, 1, -3]);
    phone.aim(A, 90);
    const tap = (x: number, y: number) =>
      document
        .getElementById('measuring-picture')!
        .dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y }));
    // One metre further along the line, 5 m away: half of it is beside.
    const perMetre = innerHeight / 2 / Math.tan(Math.PI / 6) / 5;
    tap(innerWidth / 2 + perMetre / 2, innerHeight / 2);
    expect(phone.text('card h2')).toBe('Length');
    expect(phone.text('card dl')).toMatch(/Height difference0\.00 m/);
    tap(5, 5);
    expect(document.querySelector<HTMLElement>('.ms-card')!.hidden).toBe(true);
    phone.press('.ms-undo');
    expect(document.querySelector<HTMLElement>('.ms-card')!.hidden).toBe(true);
    tap(innerWidth / 2, innerHeight / 2);
    expect(phone.text('text')).toBe('Finish this point first');
  });
});

describe('when the tracking is lost or moves', () => {
  // Why: rays from before and after do not belong together, and the person
  // has to hear why the point starts again.
  it.each([
    ['a loss that recovers', [poseLost(), POSE]],
    ['a reset of the origin', [originReset(null)]],
  ])('starts the open point again after %s', (_, moves) => {
    store.dispatch(POSE);
    phone.measure(A);
    phone.shoot(B, -30);
    moves.forEach((move) => store.dispatch(move));
    phone.aim(B, 0, 1);
    expect(phone.text('text')).toBe('The view jumped');
    expect(view().open).toBeNull();
    expect(view().active!.points).toHaveLength(1);
    phone.measure(B);
    expect(view().active!.isUncertain).toBe(true);
  });

  it('shoots nothing while the view is lost', () => {
    store.dispatch(POSE);
    phone.aim(A, 0, 1);
    phone.press('.ms-shutter');
    store.dispatch(poseLost());
    phone.frame(null);
    expect(phone.text('text')).toBe('View lost');
    phone.press('.ms-shutter');
    store.dispatch(POSE);
    phone.aim(A);
    expect(view().open).toBeNull();
  });

  // Why: undo is the one way a point from before the move can come back.
  it('does not go on with old rays after an undo', () => {
    phone.measure(A);
    store.dispatch(originReset(null));
    phone.aim(A, 0, 1);
    phone.press('.ms-undo');
    expect(view().open!.rays).toHaveLength(2);
    phone.aim(A, 0, 1);
    expect(view().open).toBeNull();
  });
});

describe('a failure in the measuring code', () => {
  // Why: the recording is worth more than any measurement. It must go on,
  // with its Stop button in reach.
  it('closes the mode and lets the recording go on', () => {
    phone.measure(A);
    const broken = {
      get views(): never {
        throw new Error('broken');
      },
    };
    expect(() => phone.frame(broken as unknown as XRViewerPose)).not.toThrow();
    expect(isOpen()).toBe(false);
    expect(app().hasAttribute('data-measuring')).toBe(false);
    expect(store.getState().recording.isRecording).toBe(true);
    button().click();
    phone.measure(B);
    expect(view().active!.points).toHaveLength(2);
  });

  // Why: the store calls listeners inside the dispatch that records a GPS
  // fix. A throw there would lose the fix.
  it('never throws into a dispatch', () => {
    vibrate.mockImplementation(() => {
      throw new Error('no motor');
    });
    phone.shoot(A);
    expect(isOpen()).toBe(false);
    vibrate.mockReset();
    button().click();
    document.querySelector('.ms-text')!.remove();
    Object.defineProperty(app(), 'toggleAttribute', {
      value: () => {
        throw new Error('no DOM');
      },
    });
    expect(() => phone.press('.ms-undo')).not.toThrow();
    expect(() => store.dispatch(stopStepReached('stopping'))).not.toThrow();
  });
});
