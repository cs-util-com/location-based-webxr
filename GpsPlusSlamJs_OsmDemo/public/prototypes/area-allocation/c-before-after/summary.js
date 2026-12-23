/**
 * The two parts that are always there: the card with what the last change did,
 * and the chart of what is asked for and what is reached, which is also the
 * way to pick a kind.
 */
(function (app) {
  "use strict";

  const { state, looks, kinds, icon, nameFor } = app;
  const card = document.getElementById("card");
  const chart = document.getElementById("chart");
  const legend = document.getElementById("legend");

  // -------------------------------------------------------------- the card

  const many = (n) => n.toLocaleString("en-US");
  const subjectOf = () => app.openValue()?.subject ?? null;
  const ofKind = (list, kind) =>
    kind ? list.filter((place) => place.kind === kind) : list;
  const nounFor = (kind, n) =>
    kind ? nameFor(kind, n) : n === 1 ? "place" : "places";

  function numbersFor(c, kind) {
    const pick = (list) => ofKind(list, kind).length;
    return {
      kind,
      now: pick(c.nowPlaces),
      before: pick(c.beforePlaces),
      went: pick(c.went),
      came: pick(c.came),
      moved: c.moved.filter(({ to }) => !kind || to.kind === kind).length,
      allWent: c.went.length,
      allCame: c.came.length,
    };
  }

  const baseWords = () =>
    app.comparesLast() ? "before the last change" : "in the sheet";

  const SWAP =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4 3.5 7.5 7 11M4 7.5h15M17 13l3.5 3.5L17 20M20 16.5H5"/></svg>';

  /** The words for "before"; a button as soon as there are two of them. */
  function baseline() {
    return app.canCompareLast()
      ? `<button type="button" class="base" data-act="base">${baseWords()}${SWAP}</button>`
      : baseWords();
  }

  const heroOf = (number, words, className = "") =>
    `<p class="hero ${className}"><b>${number}</b> <span>${words}</span></p>`;

  function cardHeld(n) {
    return (
      heroOf(many(n.before), `${nounFor(n.kind, n.before)} before`, "held") +
      `<p class="line">This is the town ${app.comparesLast() ? "before the last change" : "as the sheet makes it"}.</p>`
    );
  }

  function cardLoading(n) {
    return (
      heroOf(many(n.now), `${nounFor(n.kind, n.now)} so far`) +
      `<p class="line">Still reading the map, near you first: ${state.decided.size} of ${app.map.fields.length} fields done.</p>` +
      `<div class="progress"><i style="width:${(state.decided.size / app.map.fields.length) * 100}%"></i></div>`
    );
  }

  function cardUnchanged(n) {
    if (!n.kind) {
      return (
        heroOf(many(n.now), "places in this town") +
        `<p class="line">Exactly as the sheet says.</p>`
      );
    }
    const { byPromise } = app.compare().nowCounts[n.kind];
    const how = byPromise
      ? `${n.now - byPromise} by chance, ${byPromise} by promise.`
      : "All of them by chance.";
    return (
      heroOf(many(n.now), nounFor(n.kind, n.now)) +
      `<p class="line">${how} As the sheet says.</p>`
    );
  }

  function tally(n) {
    const kind = n.kind ?? "restingArea";
    const went =
      n.went || !n.came
        ? `<span class="went">${icon(kind, "went")}<span><b>${n.went}</b> went</span></span>`
        : "";
    const came = n.came
      ? `<span class="came"><i class="ring">${icon(kind)}</i><span><b>${n.came}</b> came</span></span>`
      : "";
    const others = [n.allWent - n.went, n.allCame - n.came];
    const rest =
      others[0] || others[1]
        ? `<span>others: ${others[0]} went, ${others[1]} came</span>`
        : "";
    return `<p class="tally">${went}${came}${rest || movedWords(n)}</p>`;
  }

  const movedWords = (n) =>
    n.moved ? `<span>${n.moved} moved a little</span>` : "";

  function cardChanged(n) {
    const by = n.now - n.before;
    const hero = by
      ? heroOf(
          `${by > 0 ? "+" : "\u2212"}${Math.abs(by)}`,
          nounFor(n.kind, Math.abs(by)),
          "changed",
        )
      : heroOf(many(n.now), `${nounFor(n.kind, n.now)}, as many as before`);
    return (
      hero +
      `<p class="line"><span>${n.before} ${baseline()},</span> <b>${n.now} now</b></p>` +
      tally(n)
    );
  }

  function changesButton() {
    const count = app.changes().length;
    return count
      ? `<button type="button" class="changes" data-act="changes" aria-label="${count} values differ from the sheet"><b>${count}</b><span>changed</span></button>`
      : "";
  }

  let shownCard = "";

  function renderCard(held) {
    const c = app.compare();
    const n = numbersFor(c, subjectOf());
    let html;
    if (held) {
      html = cardHeld(n);
    } else if (state.decided) {
      html = cardLoading(n);
    } else {
      html = c.changed ? cardChanged(n) : cardUnchanged(n);
    }
    html = `<div class="told">${html}</div>${held ? "" : changesButton()}`;
    if (html !== shownCard) {
      card.innerHTML = html;
      card.classList.toggle("is-before", Boolean(held));
      shownCard = html;
    }
  }

  // ------------------------------------------------------------- the chart

  const STEPS = [12, 20, 30, 40, 50, 60, 80, 100, 130, 160, 200, 250, 340];
  const topFor = (n) => STEPS.find((step) => step >= n) ?? 340;

  const GRID =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M5 4h4v4H5zM15 4h4v4h-4zM10 10h4v4h-4zM5 16h4v4H5zM15 16h4v4h-4z"/></svg>';

  /** A bar with everything there is to compare; used here and in the knob. */
  const barParts =
    '<i class="was"></i><i class="bar"></i><i class="more"></i><i class="asked"></i>';

  function setBar(element, { reached, asked, before }, top) {
    const height = (n) => `${Math.min(1, n / top) * 100}%`;
    const kept = before === null ? reached : Math.min(reached, before);
    const [was, bar, more, tick] = element.querySelectorAll("i");
    bar.style.height = height(kept);
    more.style.height = height(reached - kept);
    more.style.bottom = height(kept);
    was.style.height = height(before ?? 0);
    was.hidden = before === null || before <= reached;
    more.hidden = reached <= kept;
    tick.style.bottom = height(asked);
    tick.hidden = asked > top;
  }

  function buildChart() {
    const column = (id, label, picture, bars) =>
      `<button type="button" class="column" data-kind="${id}">` +
      `<b class="count"></b><span class="bars">${bars}</span>` +
      `${picture}<span class="label">${label}</span></button>`;
    chart.innerHTML =
      column("all", "All", GRID, "") +
      kinds
        .map((kind) => column(kind, looks[kind].short, icon(kind), barParts))
        .join("") +
      '<i class="between" hidden></i>';
  }

  let top = 0;

  function renderChart(isDragging) {
    const c = app.compare();
    const counts = kinds.map((kind) => ({
      reached: c.nowCounts[kind].reached,
      asked: c.nowCounts[kind].asked,
      before: c.changed ? c.beforeCounts[kind].reached : null,
    }));
    // The scale rests while a finger drags, so that a longer bar means more.
    if (!isDragging || !top) {
      top = topFor(
        Math.max(...counts.flatMap((n) => [n.reached, n.asked, n.before ?? 0])),
      );
    }
    const { pick } = state;
    const [all, ...columns] = chart.querySelectorAll(".column");
    all.querySelector(".count").textContent = c.nowPlaces.length;
    all.classList.toggle(
      "is-changed",
      c.nowPlaces.length !== c.beforePlaces.length,
    );
    all.setAttribute("aria-pressed", pick.type === "all");
    all.setAttribute("aria-label", `All kinds, ${c.nowPlaces.length} places`);
    columns.forEach((column, i) => {
      const kind = kinds[i];
      const n = counts[i];
      const by = n.before === null ? 0 : n.reached - n.before;
      column.querySelector(".count").textContent = n.reached;
      column.classList.toggle("is-changed", by !== 0);
      column.setAttribute(
        "aria-pressed",
        pick.kind === kind || Boolean(pick.kinds?.includes(kind)),
      );
      column.setAttribute(
        "aria-label",
        `${looks[kind].many}: ${n.reached} on the map, ${n.asked} asked for` +
          (by ? `, ${n.before} before` : ""),
      );
      setBar(column, n, top);
    });
    chart.classList.toggle("has-pick", pick.type !== "all");
    renderBetween(columns);
    renderLegend(c);
  }

  /** The line that ties the two kinds of a pair together. */
  function renderBetween(columns) {
    const line = chart.querySelector(".between");
    const { pick } = state;
    line.hidden = pick.type !== "pair";
    if (pick.type === "pair") {
      const [a, b] = pick.kinds
        .map((kind) => columns[kinds.indexOf(kind)])
        .sort((x, y) => x.offsetLeft - y.offsetLeft);
      const start = a.offsetLeft + a.offsetWidth / 2;
      line.style.left = `${start}px`;
      line.style.width = `${b.offsetLeft + b.offsetWidth / 2 - start}px`;
    }
  }

  function askedWords(n) {
    const asked = `asked for ${app.everyField(n.askedOneIn)} good field`;
    if (state.decided) {
      return `${asked}, still counting`;
    }
    if (!n.reached) {
      return `${asked}, <b>no room for any</b>`;
    }
    const got = Math.round(n.reachedOneIn);
    const isShort = n.reached < n.asked * 0.8;
    const words = `room for ${app.everyField(got)}`;
    return `${asked}, ${isShort ? `<b>${words}</b>` : words}`;
  }

  function renderLegend(c) {
    const kind = state.pick.kind;
    const html = kind
      ? `<span>${app.capital(askedWords(c.nowCounts[kind]))}</span>`
      : '<span><i class="key key-bar"></i>on the map</span>' +
        '<span><i class="key key-asked"></i>asked for</span>' +
        (c.changed ? '<span><i class="key key-was"></i>before</span>' : "");
    if (legend.innerHTML !== html) {
      legend.innerHTML = html;
    }
  }

  buildChart();

  Object.assign(app, {
    renderCard,
    renderChart,
    setBar,
    barParts,
    topFor,
    baseWords,
  });
})(globalThis.BeforeAfter);
