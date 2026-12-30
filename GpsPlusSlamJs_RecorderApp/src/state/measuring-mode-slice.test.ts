/**
 * Why these tests matter: a mode that stays open hides the Stop button, and a
 * frame move that is not counted mixes rays that do not belong together.
 */
import { describe, expect, it } from 'vitest';
import type { UnknownAction } from '@reduxjs/toolkit';
import { odometryTrackingRestarted } from 'gps-plus-slam-app-framework/core';
import { endSession } from 'gps-plus-slam-app-framework/state/recording-slice';
import {
  originReset,
  poseLost,
  poseReceived,
} from 'gps-plus-slam-app-framework/state/tracking-slice';
import {
  cardClosed,
  cardOpened,
  measuringModeReducer,
  modeClosed,
  modeOpened,
  noticeShown,
} from './measuring-mode-slice';
import { stopStepReached } from './session-export-slice';

const run = (...actions: UnknownAction[]) =>
  actions.reduce(
    measuringModeReducer,
    measuringModeReducer(undefined, { type: 'start' })
  );
const notice = noticeShown({
  text: 'Point set',
  detail: '',
  isDone: true,
  untilMs: 5,
});
const card = cardOpened({ kind: 'shape', id: 'm1' });
const pose = poseReceived({
  pose: {
    position: { x: 0, y: 0, z: 0 },
    orientation: { x: 0, y: 0, z: 0, w: 1 },
  },
  sensorOrientation: null,
});

describe('measuringMode', () => {
  // Why: every way out of a recording passes one of these, and each must
  // give the recording controls back.
  it.each([modeClosed(), stopStepReached('stopping'), endSession()])(
    '$type closes the mode with everything in it',
    (way) => {
      expect(run(modeOpened(), notice, card, notice, way)).toEqual(run());
    }
  );

  // Why: a message left over from before would hide what the card is about.
  it('a card takes the place of a message', () => {
    expect(run(modeOpened(), notice, card)).toMatchObject({
      card: { kind: 'shape', id: 'm1' },
      notice: null,
    });
    expect(run(card, cardClosed()).card).toBeNull();
  });

  // Why: found again without a reset, the phone may still be off, so a loss
  // that recovers has to count like the moves the recorder knows.
  it('counts moves of the frame and losses that recover', () => {
    expect(run(pose, pose).frame).toBe(0);
    expect(run(pose, poseLost(), poseLost())).toMatchObject({
      frame: 0,
      isLost: true,
    });
    expect(run(pose, poseLost(), pose, pose)).toMatchObject({
      frame: 1,
      isLost: false,
    });
    expect(run(originReset(null)).frame).toBe(1);
    expect(run({ type: odometryTrackingRestarted.type }).frame).toBe(1);
  });
});
