// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createMeasuringHud,
  type HudModel,
  type MeasuringHud,
} from './measuring-hud';

const MODEL: HudModel = {
  text: 'Aim',
  detail: '',
  shutter: { kind: 'ready', label: 'Shoot', isHot: false, isBusy: false },
  canUndo: false,
  extra: null,
  side: null,
  ring: null,
  card: null,
};
const FINISH = { action: 'finish-line', label: 'Finish line' } as const;
const EDIT = { action: 'edit-point', label: 'Edit point' } as const;

const get = <T extends HTMLElement>(name: string) =>
  document.querySelector<T>(`.ms-${name}`)!;
const icon = () => document.querySelector('.ms-extra path')!.getAttribute('d');

let hud: MeasuringHud;
beforeEach(() => {
  document.body.innerHTML = '';
  hud = createMeasuringHud(document.body, {
    onShutter: vi.fn(),
    onUndo: vi.fn(),
    onExtra: vi.fn(),
    onExit: vi.fn(),
    onCard: vi.fn(),
    onPicture: vi.fn(),
  });
});

describe('the way out', () => {
  // Why: "Exit" alone reads as if it ended the recording, which goes on.
  it('says that it leaves only the measuring', () => {
    hud.render(MODEL);
    expect(get('exit').textContent).toBe('Exit measuring');
  });
});

describe('the pill beside the shutter', () => {
  // Why: an empty pill would stick out of the shutter before the first shot.
  it('is there only when one of its buttons can be pressed', () => {
    hud.render(MODEL);
    expect(get('pill').hidden).toBe(true);
    hud.render({ ...MODEL, canUndo: true });
    expect(get('pill').hidden).toBe(false);
    expect(get('extra').hidden).toBe(true);
  });

  // Why: if Undo went away, the other button would slide under the finger.
  it('keeps the place of Undo beside the other action', () => {
    hud.render({ ...MODEL, extra: FINISH });
    const undo = get<HTMLButtonElement>('undo');
    expect([undo.hidden, undo.disabled]).toEqual([false, true]);
    hud.render({ ...MODEL, extra: FINISH, canUndo: true });
    expect(undo.disabled).toBe(false);
  });

  // Why: one button stands for several actions; a stale icon would lie.
  it('gives each action its own icon with its label', () => {
    hud.render({ ...MODEL, extra: FINISH });
    const tick = icon();
    expect(get('extra-label').textContent).toBe('Finish line');
    hud.render({ ...MODEL, extra: EDIT });
    expect(get('extra-label').textContent).toBe('Edit point');
    expect(icon()).toBeTruthy();
    expect(icon()).not.toBe(tick);
  });
});
