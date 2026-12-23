/**
 * The one place where a value is changed: a slider whose track is a row of
 * bars, one per setting, so that the hand sees what every setting would give
 * before it goes there.
 */
(function (app) {
  "use strict";

  const { state, looks, icon } = app;
  const below = document.getElementById("below");

  const drag = { on: false, x: 0, isWaiting: false, top: 0 };

  // ----------------------------------------------------------------- parts

  const CROSS =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

  function chips() {
    const { kind } = state.pick;
    const changed = new Set(app.changes().map(({ code }) => code[0]));
    const chip = (value) => {
      const now = value.short(value.read(app.ruleOf(state.rules, kind)));
      const isOther = changed.has(`${kind}.${value.id}`);
      return (
        `<button type="button" class="chip${isOther ? " is-changed" : ""}" ` +
        `data-value="${value.id}" aria-pressed="${value.id === state.valueId}">` +
        `<span>${value.name}</span><b>${now}</b></button>`
      );
    };
    const pairs = [...changed].filter((key) => key.split("|").includes(kind));
    return (
      `<div class="chips">${app.values.map(chip).join("")}` +
      `<button type="button" class="chip chip-pair${pairs.length ? " is-changed" : ""}" data-act="pair">` +
      `<span>Near other kinds</span><b>${pairs.length ? `${pairs.length} changed` : "choose one"}</b></button></div>`
    );
  }

  function pairHead() {
    const [a, b] = state.pick.kinds;
    return (
      `<div class="head">${icon(a)}${icon(b)}` +
      `<h2>${app.capital(looks[a].one)} and ${looks[b].one}</h2>` +
      `<button type="button" class="close" data-act="unpair" aria-label="Back to one kind">${CROSS}</button></div>`
    );
  }

  function knob(open) {
    const stops = app.stopsOf(open);
    const { value } = open;
    const labels = value.labels
      ? `<div class="names">${stops.map((v) => `<span>${value.short(v)}</span>`).join("")}</div>`
      : `<div class="ends"><span>${value.ends[0]}</span><span>${value.ends[1]}</span><b></b></div>`;
    return (
      `<div class="knob"><p class="say"></p>` +
      `<div class="slider${value.labels ? " is-few" : ""}" role="slider" tabindex="0" ` +
      `aria-valuemin="0" aria-valuemax="${stops.length - 1}">` +
      stops.map(() => `<span class="stop">${app.barParts}</span>`).join("") +
      `<i class="flag"></i></div>${labels}</div>`
    );
  }

  // ----------------------------------------------------------- live values

  function renderSentence(open) {
    const now = open.read(state.rules);
    const before = open.read(app.beforeRules());
    const [pre, strong, post] = open.say(now);
    const was =
      now === before
        ? ""
        : `<button type="button" class="putback" data-act="putback">back to ${open.value.short(before)}</button>`;
    const hint =
      open.value.hint && now === before
        ? ` <small>${open.value.hint}</small>`
        : "";
    below.querySelector(".say").innerHTML =
      `<span>${pre}<b>${strong}</b>${post}${hint}</span>${was}`;
  }

  const plain = (parts) => parts.join("").trim();

  /** Where the flag of the old value stands, and what it is called. */
  function renderFlag(open, stops, slider) {
    const before = open.read(app.beforeRules());
    const flag = slider.querySelector(".flag");
    const at = stops.indexOf(before);
    flag.style.left = `${((at + 0.5) / stops.length) * 100}%`;
    const isHere = before === open.read(state.rules);
    slider.classList.toggle("is-changed", !isHere);
    renderEnds(open, isHere ? null : (at + 0.5) / stops.length);
  }

  /** The words below the track; the old value's own word goes first. */
  function renderEnds(open, share) {
    const ends = below.querySelector(".ends");
    if (!ends) {
      return;
    }
    const [low, high, flag] = ends.children;
    flag.textContent = app.comparesLast() ? "before" : "sheet";
    flag.hidden = share === null;
    flag.style.left = `${Math.min(0.94, Math.max(0.06, share)) * 100}%`;
    low.hidden = share !== null && share < 0.34;
    high.hidden = share !== null && share > 0.66;
  }

  function renderKnob() {
    const open = app.openValue();
    const slider = below.querySelector(".slider");
    if (!open || !slider) {
      return;
    }
    const stops = app.stopsOf(open);
    const now = open.read(state.rules);
    const counts = stops.map((v) => app.countsAt(open, v, v === now));
    if (!drag.on || !drag.top) {
      const known = counts.filter(Boolean);
      drag.top = app.topFor(
        Math.max(...known.flatMap((n) => [n.reached, n.asked])),
      );
    }
    slider.querySelectorAll(".stop").forEach((stop, i) => {
      const n = counts[i];
      stop.classList.toggle("is-now", stops[i] === now);
      stop.classList.toggle("is-unknown", !n);
      if (n) {
        app.setBar(stop, { ...n, before: null }, drag.top);
      }
    });
    const at = stops.indexOf(now);
    slider.setAttribute("aria-valuenow", at);
    slider.setAttribute("aria-valuetext", plain(open.say(now)));
    slider.setAttribute("aria-label", open.value.name ?? "Between them");
    slider.style.setProperty("--at", `${((at + 0.5) / stops.length) * 100}%`);
    renderFlag(open, stops, slider);
    renderSentence(open);
  }

  // ------------------------------------------------------------ ahead of time

  let aheadTimer = 0;

  /** Works out the bars one by one while nothing moves, nearest first. */
  function workAhead() {
    clearTimeout(aheadTimer);
    aheadTimer = setTimeout(() => {
      if (app.isBusy()) {
        workAhead();
        return;
      }
      const open = below.querySelector(".slider") && app.openValue();
      if (!open) {
        return;
      }
      const stops = app.stopsOf(open);
      const at = stops.indexOf(open.read(state.rules));
      const next = stops
        .map((v, i) => ({ v, far: Math.abs(i - at) }))
        .sort((a, b) => a.far - b.far)
        .find(({ v }) => !app.isKnown(app.withValue(open, v)));
      if (next) {
        app.countsAt(open, next.v, true);
        renderKnob();
        workAhead();
      }
    }, 24);
  }

  // -------------------------------------------------------------- the hand

  /** Sets the open value; true when that changed anything. */
  function setTo(index) {
    const open = app.openValue();
    const stops = app.stopsOf(open);
    const v = stops[Math.min(stops.length - 1, Math.max(0, index))];
    if (v === open.read(state.rules)) {
      return false;
    }
    state.rules = app.withValue(open, v);
    return true;
  }

  function indexAt(x) {
    const box = below.querySelector(".slider").getBoundingClientRect();
    const count = below.querySelectorAll(".stop").length;
    return Math.floor(((x - box.left) / box.width) * count);
  }

  /** Once per frame, with the newest position of the finger. */
  function applyDrag() {
    if (!drag.isWaiting) {
      return;
    }
    drag.isWaiting = false;
    if (setTo(indexAt(drag.x))) {
      app.render();
    }
  }

  function follow(event) {
    drag.x = event.clientX;
    drag.isWaiting = true;
    app.view.invalidate();
  }

  below.addEventListener("pointerdown", (event) => {
    const slider = event.target.closest(".slider");
    if (!slider || !event.isPrimary) {
      return;
    }
    slider.setPointerCapture(event.pointerId);
    drag.on = true;
    state.dragStart = state.rules;
    slider.classList.add("is-held");
    follow(event);
  });

  below.addEventListener("pointermove", (event) => {
    if (drag.on && event.isPrimary) {
      follow(event);
    }
  });

  function letGo(event) {
    if (!drag.on || !event.isPrimary) {
      return;
    }
    applyDrag();
    drag.on = false;
    below.querySelector(".slider")?.classList.remove("is-held");
    app.endDrag();
    app.render();
    workAhead();
  }
  below.addEventListener("pointerup", letGo);
  below.addEventListener("pointercancel", letGo);

  below.addEventListener("keydown", (event) => {
    if (!event.target.matches(".slider")) {
      return;
    }
    const at = Number(event.target.getAttribute("aria-valuenow"));
    const last = Number(event.target.getAttribute("aria-valuemax"));
    const to = {
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      Home: 0,
      End: last,
    }[event.key];
    if (to === undefined) {
      return;
    }
    event.preventDefault();
    state.dragStart = state.rules;
    setTo(to);
    app.endDrag();
    app.render();
    workAhead();
  });

  Object.assign(app, {
    chips,
    pairHead,
    knob,
    renderKnob,
    workAhead,
    applyDrag,
    isDragging: () => drag.on,
    isBusy: () => drag.on || app.view.isMoving(),
    CROSS,
  });
})(globalThis.BeforeAfter);
