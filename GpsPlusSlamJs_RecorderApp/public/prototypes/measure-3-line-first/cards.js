// The small cards that grow out of a bead or a length, as HTML text. Their
// buttons carry the name of what they do in `data-action`.
import { formatLength } from '../measure-shared/shape.js';
import { about } from './guide.js';

export const button = (action, text, kind = '') =>
  `<button data-action="${action}" class="${kind}">${text}</button>`;

export const leaveCard = () => `<h2>Stop measuring?</h2>
  <p>The lines go away. You can still copy the log.</p>
  <div class="buttons">
    ${button('dismiss', 'Go on')}
    ${button('stop', 'Stop', 'main')}
  </div>`;

/**
 * @param question of the controller
 * @param isAiming another point is being aimed at
 * @param isFromPicture the point was chosen by aiming at it
 * @param closingM the side that closing would add, null when it cannot close
 */
export function pointCard({
  number,
  point,
  question,
  isAiming,
  isFromPicture,
  closingM,
}) {
  const canClose = closingM !== null;
  const facts = [
    closingM === null
      ? `Set to ${about(point.quality.errorM)}.`
      : `The last side is ${formatLength(closingM)}.`,
  ];
  if (point.acceptedAs === 'weak') {
    facts.push('Measuring it again would help.');
  }
  if (question.closeProblem === 'crosses') {
    facts.push('The outline crosses itself, so it cannot become an area yet.');
  }
  if (isAiming) {
    facts.push('Measuring it again drops the point you are aiming at now.');
  }
  return `<h2>${canClose ? 'Close this as an area?' : `Point ${number}`}</h2>
    <p>${facts.join(' ')}</p>
    <div class="buttons">
      ${canClose ? button('close', 'Close area', 'main wide') : ''}
      ${button('retake', 'Measure again', canClose ? '' : 'main')}
      ${button('delete', 'Delete')}
      ${isFromPicture && !canClose ? button('here', 'New point here', 'wide') : ''}
    </div>`;
}

/** A length with its height difference and level distance, seen from the side. */
export function lengthCard(a, b, segment) {
  const { lengthM, levelM, heightM, errorM, isUncertain } = segment;
  const upM = Math.abs(heightM);
  const isFlat = upM < 0.005;
  // To scale, but a small side stays visible.
  const scale = Math.min(96 / Math.max(levelM, 0.01), 50 / Math.max(upM, 0.01));
  const w = Math.max(10, levelM * scale);
  const h = isFlat ? 0 : Math.max(10, upM * scale);
  const [left, right, low, high] = [
    60 - w / 2,
    60 + w / 2,
    34 + h / 2,
    34 - h / 2,
  ];
  const isRising = heightM > 0;
  const [ya, yb] = isRising ? [low, high] : [high, low];
  const doubt = isUncertain
    ? ' The view jumped in between, so it may be off.'
    : '';
  const higher = isFlat ? '' : `<small>${isRising ? b : a} is higher</small>`;
  return `<h2>${formatLength(lengthM)}</h2>
    <p>From point ${a} to ${b}, ${about(errorM)}.${doubt}</p>
    <div class="side">
      <svg viewBox="0 0 120 68" aria-hidden="true">
        <path class="help" d="M${left} ${low}H${right}" />
        <path class="help" d="M${isRising ? right : left} ${low}V${high}" />
        <path class="length" d="M${left} ${ya}L${right} ${yb}" />
        <circle cx="${left}" cy="${ya}" r="5" />
        <circle cx="${right}" cy="${yb}" r="5" />
      </svg>
      <dl>
        <dt>Height difference</dt>
        <dd>${formatLength(upM)} ${higher}</dd>
        <dt>Level distance</dt>
        <dd>${formatLength(levelM)}</dd>
      </dl>
    </div>`;
}
