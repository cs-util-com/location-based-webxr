// The current line as a measuring tape: beads for the points, lengths between.
// It grows out of its case on the right; the first bead stays in view.
import { formatLength } from '../measure-shared/shape.js';

const DROP_PX = 44;

export const segmentId = ({ fromId, toId }) => `${fromId}-${toId}`;

/**
 * @param on `{ point(id), segment(segment), close() }`; `close` is for the
 *   end of the tape brought back to the first bead
 */
export function createTape(root, on) {
  let lastKey = '';
  const find = (id) => root.querySelector(`[data-id="${id}"]`);
  const first = () => root.querySelector('.bead.first');

  function bead(number, { id, kinds = [], fill, label = `Point ${number}` }) {
    const button = document.createElement('button');
    button.className = ['bead', ...kinds].join(' ');
    button.setAttribute('aria-label', label);
    button.innerHTML = `<span>${number}</span>`;
    if (fill) {
      button.dataset.state = fill.state;
      button.style.setProperty('--fill', fill.level);
    }
    if (id) {
      button.dataset.id = id;
      button.onclick = () => on.point(id);
    }
    return button;
  }

  function piece(segment, isClosing) {
    const doubt = segment.isUncertain ? '? ' : '';
    const text = `${doubt}${formatLength(segment.lengthM)}`;
    const button = document.createElement('button');
    button.className = isClosing ? 'piece closing' : 'piece';
    button.dataset.id = segmentId(segment);
    // A longer length gets a longer piece, as far as a small screen allows.
    button.style.width = `${Math.min(150, 80 + segment.lengthM * 22)}px`;
    button.setAttribute('aria-label', `Length ${text}, show more`);
    button.innerHTML = `<span>${text}</span>`;
    button.onclick = () => on.segment(segment);
    return button;
  }

  /** The end can be pulled along the tape and dropped on the first bead. */
  function makePullable(end) {
    let startX = null;
    const isOver = (x) => {
      const { left, width } = first().getBoundingClientRect();
      return Math.abs(x - left - width / 2) < DROP_PX;
    };
    end.onpointerdown = (e) => {
      startX = e.clientX;
      end.setPointerCapture(e.pointerId);
      end.classList.add('pulled');
    };
    end.onpointermove = (e) => {
      if (startX === null) return;
      end.style.translate = `${Math.min(0, e.clientX - startX)}px`;
      first().classList.toggle('target', isOver(e.clientX));
    };
    end.onpointerup = end.onpointercancel = (e) => {
      if (startX === null) return;
      const isTap = Math.abs(e.clientX - startX) < 6;
      startX = null;
      end.style.translate = '';
      end.classList.remove('pulled');
      first().classList.remove('target');
      if (e.type === 'pointerup' && (isTap || isOver(e.clientX))) on.close();
    };
  }

  function makeEnd(number, fill, canClose) {
    const end = bead(number, {
      kinds: ['open', 'end'],
      fill: fill && !fill.isRetake ? fill : { state: 'empty', level: 0 },
      label: canClose
        ? 'Bring the end back to point 1'
        : `Point ${number}, not measured yet`,
    });
    if (canClose) makePullable(end);
    return end;
  }

  // The first bead lies on the tape once something slides under it.
  const shelf = root.parentElement;
  shelf.addEventListener('scroll', () =>
    root.classList.toggle('scrolled', shelf.scrollLeft > 12)
  );

  return {
    find,
    /**
     * @param measurement one of the view, or null before the first point
     * @param fill `{ pointId, isRetake, state, level }` of the open point
     * @param hasEnd whether new points go to this line
     * @param selected the id of a point or a length
     */
    show({ measurement, fill, hasEnd, canClose, selected }) {
      const { points = [], segments = [], isClosed } = measurement ?? {};
      const parts = points.flatMap((p, i) => {
        const isAgain = fill?.isRetake && fill.pointId === p.id;
        const kinds = [];
        if (i === 0) kinds.push('first');
        if (p.acceptedAs === 'weak') kinds.push('weak');
        if (isAgain) kinds.push('open');
        const own = bead(i + 1, {
          id: p.id,
          kinds,
          fill: isAgain ? fill : null,
        });
        const isLast = i === points.length - 1;
        return segments[i] ? [own, piece(segments[i], isLast)] : [own];
      });
      if (isClosed) parts.push(bead(1, { id: points[0].id }));
      if (hasEnd) {
        const slack = document.createElement('i');
        slack.className = 'slack';
        if (points.length) parts.push(slack);
        parts.push(makeEnd(points.length + 1, fill, canClose));
      }
      root.replaceChildren(...parts);
      root.classList.toggle('closable', canClose);
      if (selected) find(selected)?.classList.add('selected');

      const key = `${measurement?.id}/${points.length}/${isClosed}`;
      const isNew = key !== lastKey;
      lastKey = key;
      if (isNew) {
        const done = root.querySelectorAll('.bead:not(.end)');
        [...done].at(-1)?.classList.add('new');
      }
      const wanted = selected ?? (fill?.isRetake ? fill.pointId : null);
      if (wanted) {
        find(wanted)?.scrollIntoView({ block: 'nearest', inline: 'center' });
      } else if (isNew) {
        shelf.scrollLeft = root.scrollWidth;
      }
    },
  };
}
