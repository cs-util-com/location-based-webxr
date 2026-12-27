/** Every sentence a person reads, in one place. */

/** The trainer's reasons, as somebody would say them. "blurry" itself is
 *  left out: the verdict's own word already says it. */
const REASONS = {
  'photos far apart': 'photos far apart',
  'many blurry photos': 'many blurry photos',
  'ran out of time': 'the computer ran out of time',
  'no photos to check it on': 'too few photos to check it',
  'the graphics card stopped': 'the graphics card stopped',
  'the trainer stopped': 'the computer stopped early',
  blurry: null,
  'a little blurry': null,
};

const TIPS = {
  'photos far apart': 'Walking slower there gives more photos.',
  'many blurry photos': 'Holding the phone calmer there gives sharper photos.',
  'ran out of time': 'Giving this stretch more time may help.',
};

const LOOKS = {
  good: { word: 'Sharp', long: 'This stretch turned out well.' },
  weak: { word: 'Blurry', long: 'This stretch came out blurry.' },
  poor: { word: 'Foggy', long: 'This stretch did not turn out: it is mostly fog.' },
  missing: { word: 'Missing', long: 'This stretch is not in the file.' },
};

export const lookOf = (stretch) =>
  stretch.state === 'missing' ? 'missing' : LOOKS[stretch.info.verdict] ? stretch.info.verdict : 'weak';
export const wordOf = (stretch) => LOOKS[lookOf(stretch)].word;
export const longOf = (stretch) => LOOKS[lookOf(stretch)].long;

const list = (info) => (Array.isArray(info.reasons) ? info.reasons.map(String) : []);
export const reasonsOf = (info) =>
  list(info).map((r) => (r in REASONS ? REASONS[r] : r)).filter((r) => r !== null).join(', ');
export const tipOf = (info) => list(info).map((r) => TIPS[r]).find((t) => t !== undefined) ?? '';

/** What is said around the seam into `next`. */
export function seamWords(here, next, metres) {
  const look = lookOf(next);
  if (look === 'good') return lookOf(here) !== 'good' && metres <= 0 ? 'Sharp again from here' : '';
  const why = reasonsOf(next.info);
  const tail = why === '' ? '' : `: ${why}`;
  const word = wordOf(next);
  return metres > 0.5 ? `${word} in ${Math.ceil(metres)} m${tail}` : `${word} from here${tail}`;
}

export const REFUSALS = {
  'not-a-package': {
    title: 'This is not a saved walk',
    text: 'Choose the zip file you saved when your walk was finished. Its name ends in "-splat.zip".',
    action: 'Choose another file',
  },
  practice: {
    title: 'This was only a practice run',
    text: 'A practice run shows the steps but does not build the place. Run it for real, then open that file.',
    action: 'Choose another file',
  },
  newer: {
    title: 'This file is newer than this page',
    text: 'Reload the page to get its latest version, then open the file again.',
    action: 'Reload the page',
  },
  damaged: {
    title: 'This file is damaged',
    text: 'It may not have been copied to the end. Copy or download it again, then open the new copy.',
    action: 'Choose another file',
  },
  empty: {
    title: 'No stretch in this file is finished',
    text: 'There is nothing to walk through yet. Finish at least one stretch, save again, and open that file.',
    action: 'Choose another file',
  },
  'no-webgl': {
    title: 'This browser cannot show your walk',
    text: 'It needs 3D graphics, which are off or missing here. Try a current Chrome, Edge, Firefox or Safari.',
    action: null,
  },
  lost: {
    title: 'The picture stopped',
    text: 'The device took the graphics memory back. Your file is fine, and you go on where you were.',
    action: 'Show it again',
  },
};
