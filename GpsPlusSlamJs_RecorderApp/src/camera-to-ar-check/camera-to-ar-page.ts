/**
 * DOM side of `camera-to-ar-check.html`: shows the state and wires the
 * buttons.
 *
 * @see camera-to-ar-page.ts.md
 */

import type { CheckFlow } from './camera-to-ar-flow';
import { selectLastTry, type CheckState } from './camera-to-ar-slice';
import { entryTexts, timesText } from './camera-to-ar-view';

export const CAMERA_MESSAGES: Record<CheckState['camera'], string> = {
  opening: '',
  asking: 'Your camera is needed to see what you scan.',
  live: '',
  refused:
    'The camera is blocked for this page. To allow it again, tap the icon left of the address, open Permissions, allow the camera, then tap Try again.',
  failed: 'The camera did not start. Close other apps that use it.',
};

function messageText({ step, camera }: CheckState): string {
  if (step === 'camera') return CAMERA_MESSAGES[camera];
  return step === 'starting' ? 'Starting AR...' : '';
}

/** The still picture covers the change until AR has drawn with a pose. */
function showsStill(state: CheckState): boolean {
  if (state.step === 'starting') return true;
  return state.step === 'ar' && selectLastTry(state)?.poseMs === null;
}

export function createCheckPage(doc: Document) {
  const byId = <T extends HTMLElement>(id: string): T => {
    const node = doc.getElementById(id);
    if (node === null) {
      throw new Error(`#${id} missing from camera-to-ar-check.html`);
    }
    return node as T;
  };
  const video = byId<HTMLVideoElement>('ca-video');
  const still = byId<HTMLCanvasElement>('ca-still');
  const message = byId('ca-message');
  const times = byId('ca-times');
  const question = byId('ca-question');
  const results = byId('ca-results');
  const list = byId('ca-list');
  const start = byId('ca-start');
  const retry = byId('ca-retry');
  const end = byId<HTMLButtonElement>('ca-end');

  function render(state: CheckState): void {
    const { step, camera } = state;
    const onCamera = step === 'camera';
    const inAr = step === 'ar';
    const last = selectLastTry(state);
    const failed = camera === 'refused' || camera === 'failed';

    video.hidden = camera !== 'live' || inAr || step === 'starting';
    still.hidden = !showsStill(state);
    message.textContent = messageText(state);
    message.hidden = message.textContent === '';
    times.hidden = !inAr;
    times.textContent = inAr && last ? timesText(last) : '';
    question.hidden = step !== 'question';
    start.hidden = !(onCamera && camera === 'live');
    retry.hidden = !(onCamera && failed);
    end.hidden = !inAr;
    if (!inAr) end.disabled = false;
    results.hidden = !onCamera || state.entries.length === 0;
    list.replaceChildren(
      ...entryTexts(state.entries).map((text) => {
        const item = doc.createElement('li');
        item.textContent = text;
        return item;
      })
    );
  }

  return {
    overlayRoot: byId('ca-overlay'),
    video,
    still,
    copyButton: byId<HTMLButtonElement>('ca-copy'),
    render,
    /** The text to copy by hand, after a failed copy. */
    showText(text: string): void {
      const box = byId<HTMLTextAreaElement>('ca-text');
      box.value = text;
      box.hidden = false;
    },
    connect(flow: CheckFlow): void {
      start.addEventListener('click', () => void flow.start());
      retry.addEventListener('click', () => void flow.openCamera());
      end.addEventListener('click', () => {
        end.disabled = true;
        void flow.end();
      });
      byId('ca-no').addEventListener('click', () => flow.answer(false));
      byId('ca-yes').addEventListener('click', () => flow.answer(true));
    },
  };
}
