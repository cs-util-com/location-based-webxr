/**
 * The dial: the one control every value is changed with. A strip of marks that
 * is pulled under a fixed needle, so the thumb can start anywhere on it and
 * never covers the value. One global, `AreaDial`.
 */
globalThis.AreaDial = (function () {
  /**
   * - `stops`: the values, in order; `tick` and `major` label them.
   * - `value`: where it stands. `sheet`: the stop that carries the flag.
   * - `onChange(value)`: at most once per frame while it is pulled.
   * - `onHold(isHeld)`: when a finger takes it and when it comes to rest.
   */
  function create(options) {
    const { stops, tick, major, label, speak, onChange, onHold } = options;
    const step = stops.length <= 5 ? 86 : stops.length <= 8 ? 58 : 30;
    // Where each stop lies on the strip. Stops with a word take more room.
    const spots = [0];
    for (let i = 1; i < stops.length; i++) {
      const isWord = [stops[i - 1], stops[i]].some(
        (stop) => typeof stop === "string",
      );
      spots.push(spots[i - 1] + (isWord ? Math.max(step, 76) : step));
    }
    const roomAfter = (i) => (spots[i + 1] ?? spots[i] + step) - spots[i];
    /** From a stop, with its fraction, to a spot on the strip and back. */
    const spotOf = (at) => {
      const i = Math.floor(at);
      return spots[i] + (at - i) * roomAfter(i);
    };
    const stopAt = (spot) => {
      const i = Math.max(
        0,
        spots.findLastIndex((one) => one <= spot),
      );
      return i + (spot - spots[i]) / roomAfter(i);
    };
    const root = document.createElement("div");
    root.className = "dial";
    root.tabIndex = 0;
    root.setAttribute("role", "slider");
    root.setAttribute("aria-label", label);
    root.setAttribute("aria-valuemin", "0");
    root.setAttribute("aria-valuemax", String(stops.length - 1));
    const strip = document.createElement("div");
    strip.className = "dial-strip";
    const trail = document.createElement("div");
    trail.className = "dial-trail";
    strip.append(trail);
    const sheetIndex = stops.indexOf(options.sheet);
    stops.forEach((stop, i) => {
      const mark = document.createElement("div");
      mark.className = "dial-mark";
      mark.style.left = `${spots[i]}px`;
      if (major(stop)) {
        mark.classList.add("is-major");
        mark.dataset.text = tick(stop);
      }
      if (i === sheetIndex) {
        mark.classList.add("is-sheet");
      }
      strip.append(mark);
    });
    const needle = document.createElement("div");
    needle.className = "dial-needle";
    root.append(strip, needle);

    let index = Math.max(0, stops.indexOf(options.value));
    let at = index;
    let pull = null;
    let motion = 0;
    let frame = 0;

    function paint() {
      const [here, flag] = [spotOf(at), spotOf(sheetIndex)];
      strip.style.transform = `translateX(${-here}px)`;
      trail.style.left = `${Math.min(here, flag)}px`;
      trail.style.width = `${Math.abs(here - flag)}px`;
      root.setAttribute("aria-valuenow", String(index));
      root.setAttribute("aria-valuetext", speak(stops[index]));
    }

    function moveTo(next) {
      at = Math.min(stops.length - 1, Math.max(0, next));
      const nearest = Math.round(at);
      if (nearest !== index) {
        index = nearest;
        onChange(stops[index]);
      }
      paint();
    }

    /** Runs on to a stop and rests there. */
    function rollTo(target) {
      cancelAnimationFrame(motion);
      const goal = Math.min(stops.length - 1, Math.max(0, Math.round(target)));
      const from = at;
      const start = performance.now();
      const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
      const time = calm ? 1 : Math.min(420, 140 + 40 * Math.abs(goal - from));
      const roll = (now) => {
        const t = Math.min(1, Math.max(0, (now - start) / time));
        moveTo(from + (goal - from) * (1 - (1 - t) ** 3));
        if (t < 1) {
          motion = requestAnimationFrame(roll);
        } else {
          onHold(false);
        }
      };
      motion = requestAnimationFrame(roll);
    }

    root.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) {
        return;
      }
      root.setPointerCapture(event.pointerId);
      cancelAnimationFrame(motion);
      pull = {
        id: event.pointerId,
        x: event.clientX,
        startX: event.clientX,
        speed: 0,
        time: event.timeStamp,
        moved: false,
      };
    });
    root.addEventListener("pointermove", (event) => {
      if (event.pointerId !== pull?.id) {
        return;
      }
      if (!pull.moved) {
        if (Math.abs(event.clientX - pull.startX) < 4) {
          return;
        }
        pull.moved = true;
        onHold(true);
      }
      const passed = Math.max(1, event.timeStamp - pull.time);
      const by = pull.x - event.clientX;
      pull.speed = 0.6 * pull.speed + (0.4 * by) / passed;
      pull.x = event.clientX;
      pull.time = event.timeStamp;
      pull.by = (pull.by ?? 0) + by;
      if (!frame) {
        frame = requestAnimationFrame(applyPull);
      }
    });
    const applyPull = () => {
      frame = 0;
      if (pull?.by) {
        moveTo(stopAt(spotOf(at) + pull.by));
        pull.by = 0;
      }
    };
    const release = (event) => {
      if (event.pointerId !== pull?.id) {
        return;
      }
      applyPull();
      const { moved, speed, time } = pull;
      pull = null;
      if (moved) {
        const isFlick = event.timeStamp - time < 50;
        rollTo(stopAt(spotOf(at) + (isFlick ? speed * 110 : 0)));
      } else if (event.type === "pointerup") {
        const box = root.getBoundingClientRect();
        rollTo(stopAt(spotOf(at) + event.clientX - box.left - box.width / 2));
      }
    };
    root.addEventListener("pointerup", release);
    root.addEventListener("pointercancel", release);
    root.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        moveTo(index + Math.sign(event.deltaY || event.deltaX));
        rollTo(index);
      },
      { passive: false },
    );
    root.addEventListener("keydown", (event) => {
      const next = {
        ArrowLeft: index - 1,
        ArrowDown: index - 1,
        ArrowRight: index + 1,
        ArrowUp: index + 1,
        Home: 0,
        End: stops.length - 1,
      }[event.key];
      if (next !== undefined) {
        event.preventDefault();
        moveTo(next);
        rollTo(next);
      }
    });

    paint();
    return {
      root,
      rollTo: (value) => rollTo(Math.max(0, stops.indexOf(value))),
      stop: () => cancelAnimationFrame(motion),
    };
  }

  return { create };
})();
