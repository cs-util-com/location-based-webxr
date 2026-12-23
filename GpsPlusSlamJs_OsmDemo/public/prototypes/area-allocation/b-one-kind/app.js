/**
 * The page itself: which kind is looked at, which values are changed, and what
 * a finger does. The rules are always "the sheet plus the changed values".
 */
(() => {
  const {
    looks,
    symbol,
    values,
    valueBehind,
    applyChanges,
    toLink,
    fromLink,
    pages,
    kindOf,
    ruleOf,
    sentence,
    sentenceWithChip,
    sheetSays,
    editorFrame,
    effects,
    askedAndReached,
    amount,
    createTown,
  } = globalThis.OneKind;
  const map = globalThis.AreaMap;
  const places = globalThis.AreaPlaces;
  const { sheet } = places;

  const $ = (selector) => document.querySelector(selector);
  const panel = $("#panel");
  const page = $("#page");
  const strip = $("#strip");
  const editorBox = $("#editor");
  const banner = $("#banner");
  const toast = $("#toast");
  const top = $(".top");

  const start = fromLink(location.hash.slice(1));
  let changes = start.changes;
  let seed = start.seed;
  let rules = applyChanges(changes);
  let view = { type: "all" };
  const past = [];
  const dealsBefore = [];
  let link = "";
  let editor = null;
  let progress = null;
  let isNew = true;

  // -------------------------------------------------------------- results

  const results = new Map();

  function resultFor(someRules, someSeed) {
    const key = JSON.stringify([someSeed, someRules]);
    let result = results.get(key);
    if (!result) {
      if (results.size > 80) {
        results.delete(results.keys().next().value);
      }
      result = places.allocate({ rules: someRules, seed: someSeed });
      results.set(key, result);
    }
    return result;
  }

  const result = () => resultFor(rules, seed);

  /** The fields that are decided, null once all of them are. */
  function decidedFields() {
    return progress === null
      ? null
      : new Set(places.loadingState(progress).decided);
  }

  function shownOf(someResult, decided = decidedFields()) {
    return decided
      ? someResult.places.filter((place) => decided.has(place.field))
      : someResult.places;
  }

  function pageState() {
    const decided = decidedFields();
    const now = result();
    const last = dealsBefore.at(-1);
    return {
      rules,
      changes,
      seed,
      dealsBefore,
      link,
      decided,
      result: now,
      shown: shownOf(now, decided),
      before: last === undefined ? null : resultFor(rules, last),
    };
  }

  // -------------------------------------------------------------- the map

  const isWide = () =>
    matchMedia(
      "(width >= 900px), (orientation: landscape) and (height <= 500px)",
    ).matches;

  const LOW_PANEL = 302;

  /** The part of the map that no panel covers; `atRest` while editing. */
  function freeRoom(atRest = false) {
    const box = panel.getBoundingClientRect();
    const under = top.getBoundingClientRect().bottom;
    const right = innerWidth;
    if (isWide()) {
      return { left: box.right, top: 0, right, bottom: innerHeight };
    }
    const bottom = atRest ? innerHeight - LOW_PANEL : box.top;
    return { left: 0, top: atRest ? 0 : under, right, bottom };
  }

  const town = createTown($("#town"), { freeRoom, onTap: tapMap });

  const placeById = (id, list = result().places) =>
    list.find((place) => place.id === id);

  function lightOf(kind, someRules = rules) {
    const rule = ruleOf(someRules, kind);
    return {
      rating: rule.ratingColumn ?? kind,
      minRating: rule.minRating ?? 1,
      maxSlope: rule.maxSlope,
    };
  }

  function fieldsThatSuit(kind, someResult) {
    const unfit = new Set(["ratingTooLow", "tooSteep", "noRoom"]);
    return map.fields.filter(
      (field) => !unfit.has(someResult.reasons[field.id][kind]?.why),
    );
  }

  const SHOWS_FIELDS = new Set(["oneFieldIn", "atLeastOnePer"]);

  function editorScene() {
    const { value, base, isBefore } = editor;
    const now = isBefore ? base : result();
    const change = places.diff(base, now);
    const decided = decidedFields();
    return {
      places: shownOf(now, decided),
      ghosts: shownOf({ places: change.went }, decided),
      manners: new Map(change.came.map((place) => [place.id, "came"])),
      focus: new Set([value.kind, value.other]),
      light: lightOf(value.kind, isBefore ? editor.baseRules : rules),
      suits: SHOWS_FIELDS.has(value.field)
        ? fieldsThatSuit(value.kind, now)
        : null,
      field: view.type === "field" ? view.field : null,
    };
  }

  function fieldScene() {
    const { x, y, corners } = map.fields[view.field];
    const scene = {
      field: view.field,
      light: { rings: [corners], soft: true },
      named: [],
      lines: [],
    };
    if (decidedFields()?.has(view.field) === false) {
      return { field: view.field };
    }
    for (const reason of Object.values(result().reasons[view.field])) {
      if (!reason.place) {
        continue;
      }
      const place = placeById(reason.place);
      if (reason.why === "tooNear") {
        scene.lines.push({ from: [x, y], to: [place.x, place.y] });
        const text = `${looks[place.kind].name}, ${reason.distance} m away`;
        scene.named.push({ place, text });
      }
    }
    return scene;
  }

  function areaBehind(place) {
    const { rating, minRating, maxSlope } = lightOf(place.kind);
    return map.areaAt(place.x, place.y, { rating, minRating, maxSlope });
  }

  function placeScene() {
    const place = placeById(view.id);
    const near = place.missing > 0 ? placeById(place.missingTo) : null;
    const { color } = looks[place.kind];
    const area = areaBehind(place);
    return {
      light: { rings: area?.rings ?? [], color },
      named: [
        { place },
        ...(near ? [{ place: near, text: `${place.missing} m too near` }] : []),
      ],
      lines: near ? [{ from: [place.x, place.y], to: [near.x, near.y] }] : [],
    };
  }

  const SCENES = {
    kind: () => ({ focus: new Set([view.kind]), light: lightOf(view.kind) }),
    field: fieldScene,
    place: placeScene,
  };

  function showScene() {
    const decided = decidedFields();
    town.setScene({
      places: shownOf(result(), decided),
      ...(editor ? editorScene() : SCENES[view.type]?.()),
      waiting: decided
        ? map.fields.map((f) => f.id).filter((id) => !decided.has(id))
        : null,
      you: decided !== null,
    });
  }

  // ------------------------------------------------------------ the panel

  function renderStrip() {
    strip.hidden = view.type !== "kind";
    if (strip.hidden) {
      return;
    }
    const buttons = sheet.kinds.map(
      ({ kind, label }) =>
        `<button type="button" data-do="kind" data-kind="${kind}" aria-label="${label}" title="${label}" ${kind === view.kind ? 'aria-current="true"' : ""}>${symbol(kind)}</button>`,
    );
    strip.innerHTML = `<button type="button" data-do="all">All</button>${buttons.join("")}`;
  }

  function pageHtml() {
    const state = pageState();
    if (view.type === "place") {
      const place = placeById(view.id);
      return pages.place(place, areaBehind(place), state);
    }
    return pages[view.type](
      ...(view.type === "kind" ? [view.kind, state] : []),
      ...(view.type === "field" ? [view, state] : []),
      ...(["kind", "field"].includes(view.type) ? [] : [state]),
    );
  }

  function renderChips() {
    $("#deal-label").textContent = `Deal ${seed}`;
    const button = $("#changed-button");
    button.hidden = changes.size === 0;
    button.textContent = `${changes.size} changed`;
    const text = toLink(changes, seed);
    try {
      history.replaceState(null, "", text ? `#${text}` : location.pathname);
    } catch {
      // Some browsers refuse this for a page opened from disk; the link
      // that is copied is put together without it.
    }
  }

  function render({ keepScroll = false } = {}) {
    // A place can be gone after a change; its field then says why.
    if (view.type === "place" && !placeById(view.id)) {
      view = { type: "field", field: Number(view.id.split("-").at(-1)) };
    }
    const { scrollTop } = page;
    renderStrip();
    page.innerHTML = pageHtml();
    page.classList.toggle("is-new", isNew && view.type === "kind");
    page.scrollTop = keepScroll ? scrollTop : 0;
    renderChips();
    showScene();
    town.nudge();
  }

  function go(next, { remember = true } = {}) {
    closeEditor();
    if (remember) {
      past.push({ ...view, scroll: page.scrollTop });
    }
    view = next;
    panel.dataset.size = "open";
    render();
  }

  function goBack() {
    if (editor) {
      finishEditor();
      return;
    }
    view = past.pop() ?? { type: "all" };
    render();
    page.scrollTop = view.scroll ?? 0;
  }

  function goAll() {
    closeEditor();
    past.length = 0;
    view = { type: "all" };
    render();
  }

  function spotsToShow() {
    if (view.type === "place") {
      const place = placeById(view.id);
      const near = place.missing > 0 ? placeById(place.missingTo) : place;
      return [
        [place.x, place.y],
        [near.x, near.y],
      ];
    }
    const { x, y } = map.fields[view.field];
    const named = fieldScene().named ?? [];
    return [[x, y], ...named.map(({ place }) => [place.x, place.y])];
  }

  function tapMap(place, fieldId) {
    const focus = editor?.value.kind ?? view.kind;
    const isInside = ["field", "place"].includes(view.type);
    if (place) {
      go({ type: "place", id: place.id, kind: focus }, { remember: !isInside });
    } else if (fieldId !== null) {
      const next = { type: "field", field: fieldId, kind: focus };
      go(next, { remember: !isInside });
    } else {
      return;
    }
    town.show(spotsToShow());
  }

  // ------------------------------------------------------- changed values

  function setChanges(next) {
    changes = next;
    rules = applyChanges(changes);
    link = "";
  }

  function setValue(value, wanted) {
    const next = new Map(changes);
    if (wanted === value.read(sheet)) {
      next.delete(value.id);
    } else {
      next.set(value.id, wanted);
    }
    setChanges(next);
  }

  function say(text, undo) {
    clearTimeout(say.timer);
    toast.innerHTML = `<p>${text}</p>`;
    if (undo) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "quiet-button is-slim";
      button.textContent = "Undo";
      button.addEventListener("click", () => {
        toast.hidden = true;
        undo();
      });
      toast.append(button);
    }
    toast.classList.toggle("is-below", !banner.hidden);
    toast.hidden = false;
    say.timer = setTimeout(() => {
      toast.hidden = true;
    }, 6000);
  }

  function putBack(ids, text) {
    const old = changes;
    setChanges(new Map([...changes].filter(([id]) => !ids.includes(id))));
    render({ keepScroll: true });
    say(text, () => {
      setChanges(old);
      closeEditor();
      render({ keepScroll: true });
    });
  }

  // ----------------------------------------------------------- the editor

  /** The rules with one value set, everything else as it is now. */
  function rulesWith(value, wanted) {
    const next = places.copyRules(rules);
    value.write(next, wanted);
    return next;
  }

  function openEditor(id, back = null) {
    const value = values.get(id);
    clearTimeout(editor?.curveTimer);
    editor = {
      value,
      back,
      base: result(),
      baseRules: rules,
      first: value.read(rules),
      stops: value.stops(rules),
      isBefore: false,
      curve: new Map(),
      curveTimer: 0,
    };
    panel.style.setProperty("--kind", looks[value.kind].color);
    editorBox.innerHTML = editorFrame(value, rules);
    editorBox.hidden = false;
    panel.classList.add("is-editing");
    panel.dataset.size = "open";
    page
      .querySelectorAll(".rule")
      .forEach((row) =>
        row.classList.toggle("is-open", row.dataset.row === id),
      );
    updateEditor();
    drawCurve();
    town.nudge();
  }

  function closeEditor() {
    if (!editor) {
      return;
    }
    clearTimeout(editor.curveTimer);
    editor = null;
    drag = null;
    editorBox.hidden = true;
    editorBox.innerHTML = "";
    panel.classList.remove("is-editing");
  }

  function finishEditor() {
    const { back, value } = editor;
    closeEditor();
    if (back) {
      view = back;
      past.pop();
    }
    isNew = false;
    render({ keepScroll: true });
    page
      .querySelector(`[data-row="${value.id}"] .value`)
      ?.focus({ preventScroll: true });
  }

  function countsText(someResult, kind) {
    const got = shownOf(someResult).filter((p) => p.kind === kind).length;
    const { asked } = someResult.counts[kind];
    return { got, note: progress === null ? `asked for ${asked}` : "so far" };
  }

  function updateEditor() {
    const { value, base, stops, isBefore } = editor;
    const now = result();
    const current = value.read(rules);
    const at = stops.indexOf(current);
    const { kind } = value;
    const [before, after] = editorBox.querySelectorAll(".compare button");
    before.innerHTML = `Before <b>${countsText(base, kind).got}</b>`;
    const { got, note } = countsText(now, kind);
    after.innerHTML = `Now <b>${got}</b><small>${note}</small>`;
    before.setAttribute("aria-pressed", String(isBefore));
    after.setAttribute("aria-pressed", String(!isBefore));
    editorBox.querySelector(".effects").innerHTML = effects(
      kind,
      places.diff(base, now),
      current !== editor.first,
    );
    editorBox.querySelector(".saying").innerHTML = sentence(
      value,
      rules,
      (text) => `<b>${text}</b>`,
    );
    const fromSheet = value.read(sheet);
    const toSheet = editorBox.querySelector('[data-do="to-sheet"]');
    toSheet.hidden = current === fromSheet;
    toSheet.textContent = `Sheet: ${sheetSays(value)}`;
    const ruler = editorBox.querySelector(".ruler");
    const middle = (i) => `${((i + 0.5) / stops.length) * 100}%`;
    ruler.style.setProperty("--at", middle(at));
    ruler.style.setProperty("--sheet", middle(stops.indexOf(fromSheet)));
    ruler.setAttribute("aria-valuenow", String(at));
    ruler.setAttribute("aria-valuetext", value.short(current, rules));
    editor.curve.set(at, now.counts[kind]);
    drawBars(at);
    updateRow(value);
    renderChips();
    showScene();
  }

  /** On a wide screen the sentence stays in view and follows the hand. */
  function updateRow(value) {
    const row = page.querySelector(`[data-row="${value.id}"] p`);
    if (row && isWide()) {
      row.innerHTML = sentenceWithChip(value, rules);
      showCounts();
      const { kind } = view;
      $("#reached").innerHTML = askedAndReached(kind, pageState());
    }
  }

  function drawBars(at) {
    const known = [...editor.curve.values()];
    const most = Math.max(1, ...known.map((c) => Math.max(c.reached, c.asked)));
    editorBox.querySelectorAll(".bar").forEach((bar, i) => {
      const count = editor.curve.get(i);
      bar.classList.toggle("is-now", i === at);
      bar.style.setProperty(
        "--got",
        `${((count?.reached ?? 0) / most) * 100}%`,
      );
      bar.style.setProperty(
        "--asked",
        `${((count?.asked ?? 0) / most) * 100}%`,
      );
    });
  }

  /** Works out the other stops in small pieces while nobody drags. */
  function drawCurve() {
    const mine = editor;
    const { value, stops, curve } = mine;
    const next = () => {
      if (editor !== mine) {
        return;
      }
      if (!drag) {
        const i = stops.findIndex((_, at) => !curve.has(at));
        if (i < 0) {
          drawBars(stops.indexOf(value.read(rules)));
          return;
        }
        const wanted = rulesWith(value, stops[i]);
        curve.set(
          i,
          places.allocate({ rules: wanted, seed }).counts[value.kind],
        );
        if (curve.size % 6 === 0) {
          drawBars(stops.indexOf(value.read(rules)));
        }
      }
      mine.curveTimer = setTimeout(next, drag ? 200 : 12);
    };
    mine.curveTimer = setTimeout(next, 300);
  }

  function compareWith(isBefore) {
    editor.isBefore = isBefore;
    updateEditor();
  }

  // ------------------------------------------------------ dragging a value

  let drag = null;
  let dragFrame = 0;

  /** One allocation per frame at most; the latest position wins. */
  function moveTo(index) {
    const last = editor.stops.length - 1;
    editor.wanted = Math.max(0, Math.min(last, index));
    dragFrame ||= requestAnimationFrame(() => {
      dragFrame = 0;
      if (!editor) {
        return;
      }
      const wanted = editor.stops[editor.wanted];
      if (wanted !== editor.value.read(rules) || editor.isBefore) {
        editor.isBefore = false;
        setValue(editor.value, wanted);
        updateEditor();
      }
    });
  }

  function indexNow() {
    return dragFrame
      ? editor.wanted
      : editor.stops.indexOf(editor.value.read(rules));
  }

  function rulerIndex(event) {
    const box = editorBox.querySelector(".bars").getBoundingClientRect();
    const share = (event.clientX - box.left) / box.width;
    return Math.floor(share * editor.stops.length);
  }

  panel.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) {
      return;
    }
    const ruler = event.target.closest(".ruler");
    if (ruler) {
      drag = { id: event.pointerId, isRuler: true };
      ruler.setPointerCapture(event.pointerId);
      moveTo(rulerIndex(event));
      return;
    }
    const row = event.target.closest("[data-row]");
    if (row && !event.target.closest("button")) {
      const { clientX: x, clientY: y, pointerId: id } = event;
      drag = { id, x, y, row, hasBegun: false };
      row.setPointerCapture(id);
    }
  });

  function beginRowDrag(event) {
    const dx = Math.abs(event.clientX - drag.x);
    if (dx < 6 || dx < Math.abs(event.clientY - drag.y)) {
      return;
    }
    const mine = drag;
    if (editor?.value.id !== mine.row.dataset.row) {
      openEditor(mine.row.dataset.row);
    }
    const width = editorBox.querySelector(".bars").clientWidth;
    mine.hasBegun = true;
    mine.x = event.clientX;
    mine.from = indexNow();
    mine.step = Math.max(9, Math.min(48, width / editor.stops.length));
  }

  panel.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) {
      return;
    }
    if (drag.isRuler) {
      moveTo(rulerIndex(event));
      return;
    }
    if (!drag.hasBegun) {
      beginRowDrag(event);
    }
    if (drag.hasBegun) {
      moveTo(drag.from + Math.round((event.clientX - drag.x) / drag.step));
    }
  });

  function endDrag(event) {
    if (drag?.id !== event.pointerId) {
      return;
    }
    const { row, hasBegun } = drag;
    drag = null;
    if (row && !hasBegun && event.type === "pointerup") {
      openEditor(row.dataset.row);
    }
  }
  panel.addEventListener("pointerup", endDrag);
  panel.addEventListener("pointercancel", endDrag);

  const STEPS = {
    ArrowLeft: -1,
    ArrowDown: -1,
    ArrowRight: 1,
    ArrowUp: 1,
    Home: -99,
    End: 99,
  };

  function keyOnSlider(event) {
    const row = event.target.closest("[data-row]");
    const step = STEPS[event.key];
    if (row && (step || event.key === "Enter" || event.key === " ")) {
      openEditor(row.dataset.row);
      editorBox.querySelector(".ruler").focus({ preventScroll: true });
    }
    if (step && editor) {
      event.preventDefault();
      moveTo(indexNow() + step);
    }
  }

  addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      goBack();
    } else if (event.target.closest?.('[role="slider"]')) {
      keyOnSlider(event);
    }
  });

  // ----------------------------------------------------------------- deals

  function deal(next) {
    if (!Number.isInteger(next) || next < 1 || next > 999999 || next === seed) {
      render();
      return;
    }
    dealsBefore.push(seed);
    seed = next;
    render();
  }

  // --------------------------------------------------------- what is tapped

  async function copyLink() {
    const base = location.href.split("#")[0];
    const text = `${base}#${toLink(changes, seed)}`;
    try {
      await navigator.clipboard.writeText(text);
      say("The link is copied. It opens this town with your values.");
    } catch {
      link = text;
      render({ keepScroll: true });
      page.querySelector(".link-field").select();
    }
  }

  function openReason({ kind }) {
    const reason = result().reasons[view.field][kind];
    const other = reason.place ? kindOf(reason.place) : null;
    openEditor(valueBehind(reason, kind, other, rules));
  }

  /** A pair is changed at one kind only; from the other one we go there. */
  function openPairAtHome({ id }) {
    const back = view;
    go({ type: "kind", kind: values.get(id).kind });
    openEditor(id, { ...back });
  }

  const ACTIONS = {
    all: goAll,
    back: goBack,
    kind: ({ kind }) =>
      go({ type: "kind", kind }, { remember: view.type !== "kind" }),
    place: ({ id }) => {
      go({ type: "place", id }, { remember: true });
      town.show(spotsToShow());
    },
    field: ({ id }) => go({ type: "field", field: Number(id) }),
    reason: openReason,
    value: openPairAtHome,
    deal: () => view.type === "deal" || go({ type: "deal" }),
    changes: () => view.type === "changes" || go({ type: "changes" }),
    mistakes: () => view.type === "mistakes" || go({ type: "mistakes" }),
    "deal-anew": () => deal(Math.max(seed, ...dealsBefore) + 1),
    "deal-back": () => {
      seed = dealsBefore.pop();
      render();
    },
    "put-back": ({ id }) =>
      putBack([id], `${values.get(id).title} is as in the sheet again.`),
    "put-all-back": () =>
      putBack([...changes.keys()], "All values are as in the sheet again."),
    "copy-link": copyLink,
    "to-sheet": () => moveTo(editor.stops.indexOf(editor.value.read(sheet))),
    done: finishEditor,
    before: () => compareWith(true),
    now: () => compareWith(false),
  };

  document.addEventListener("click", (event) => {
    const button = event.target.closest("[data-do]");
    if (button) {
      ACTIONS[button.dataset.do]?.(button.dataset);
    }
  });

  page.addEventListener("change", (event) => {
    if (event.target.id === "deal-input") {
      deal(Number(event.target.value));
    }
  });

  // The grip: a tap turns the panel small or open, a pull does the same.
  const grip = $(".grip");
  let pull = null;
  grip.addEventListener("pointerdown", (event) => {
    pull = event.clientY;
    grip.setPointerCapture(event.pointerId);
  });
  grip.addEventListener("click", (event) => {
    const way = pull === null ? 0 : event.clientY - pull;
    pull = null;
    if (editor) {
      finishEditor();
      return;
    }
    const isSmall = panel.dataset.size === "small";
    const toSmall = Math.abs(way) > 12 ? way > 0 : !isSmall;
    panel.dataset.size = toSmall ? "small" : "open";
    page.scrollTop = 0;
    town.nudge();
  });

  // -------------------------------------------- the states of the prototype

  let loadTimer = 0;

  function showCounts() {
    const shown = shownOf(result());
    document.querySelectorAll("[data-count]").forEach((element) => {
      const { count, named } = element.dataset;
      const got = shown.filter(
        (place) => count === "all" || place.kind === count,
      ).length;
      element.textContent = named ? amount(count, got) : got;
    });
  }

  function showLoading() {
    const { decided } = places.loadingState(progress);
    banner.innerHTML = `<p>The places near you come first.<small>${decided.length} of ${map.fields.length} fields are ready, the rest wait for their map.</small></p><span class="progress" style="--done: ${(decided.length / map.fields.length) * 100}%"><i></i></span>`;
    showCounts();
    showScene();
  }

  function stepLoading() {
    progress += 0.01;
    if (progress < 1) {
      showLoading();
      return;
    }
    $("#prototype-state").value = "normal";
    setPrototypeState("normal");
    say("The whole town has its places now.");
  }

  function setPrototypeState(name) {
    clearInterval(loadTimer);
    progress = name === "loading" ? 0.12 : null;
    banner.hidden = name === "normal";
    toast.hidden = true;
    banner.classList.toggle("is-broken", name === "broken");
    if (editor) {
      finishEditor();
    }
    if (name === "loading") {
      showLoading();
      loadTimer = setInterval(stepLoading, 300);
    }
    if (name === "broken") {
      banner.innerHTML = `<p>The sheet has ${places.brokenSheet.length} mistakes.<small>The last good rules stay in use.</small></p><button class="quiet-button is-slim" type="button" data-do="mistakes">Show them</button>`;
    }
    if (view.type === "mistakes") {
      view = { type: "all" };
    }
    render({ keepScroll: true });
  }

  $("#prototype-state").addEventListener("change", (event) =>
    setPrototypeState(event.target.value),
  );

  // ----------------------------------------------------------------- start

  addEventListener("resize", () => {
    town.resize();
    town.fit();
  });

  addEventListener("hashchange", () => {
    const next = fromLink(location.hash.slice(1));
    if (toLink(next.changes, next.seed) !== toLink(changes, seed)) {
      seed = next.seed;
      setChanges(next.changes);
      goAll();
    }
  });

  // A browser may bring back the old choice after a reload.
  $("#prototype-state").value = "normal";
  render();
  town.fit();
})();
