/**
 * What the panel says. Every function here takes the state of the page and
 * gives back a piece of HTML; app.js puts it in and handles the touches.
 */
(() => {
  const { looks, symbol, values, valuesOf, pairsElsewhere, nth } =
    globalThis.OneKind;
  const { sheet, brokenSheet } = globalThis.AreaPlaces;

  const capital = (text) => text[0].toUpperCase() + text.slice(1);
  const ruleOf = (rules, kind) =>
    rules.kinds.find((rule) => rule.kind === kind);
  const kindOf = (placeId) => placeId.slice(0, placeId.lastIndexOf("-"));
  const amount = (kind, n) =>
    `${n} ${n === 1 ? looks[kind].name : looks[kind].many}`;

  const head = (
    title,
    { icon = "", back = true } = {},
  ) => `<header class="head">
    ${back ? '<button class="back" type="button" data-do="back" aria-label="Back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7l7 7" fill="none" stroke="currentColor" stroke-width="2.500" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' : ""}
    ${icon}<h1>${title}</h1></header>`;

  // ------------------------------------------------------------ sentences

  /** How far along its stops a value is, in percent. */
  function along(value, rules, current) {
    const stops = value.stops(rules);
    return (stops.indexOf(current) / Math.max(1, stops.length - 1)) * 100;
  }

  function sentence(value, rules, write) {
    const parts = value.say(value.read(rules), rules).map((part) => {
      if (typeof part === "string") {
        return part;
      }
      return part.kind
        ? `<span class="who">${symbol(part.kind, "small")} ${looks[part.kind].name}</span>`
        : write(part.value);
    });
    return parts.join("");
  }

  function valueChip(value, rules, text) {
    const current = value.read(rules);
    const stops = value.stops(rules);
    return `<span class="value" role="slider" tabindex="0" aria-label="${value.title}" aria-valuemin="0" aria-valuemax="${stops.length - 1}" aria-valuenow="${stops.indexOf(current)}" aria-valuetext="${value.short(current, rules)}">${text}<span class="track" style="--at: ${along(value, rules, current)}%"></span></span>`;
  }

  const sentenceWithChip = (value, rules) =>
    sentence(value, rules, (text) => valueChip(value, rules, text));

  const sheetSays = (value) => value.short(value.read(sheet), sheet);

  function ruleRow(value, { rules, changes }) {
    const putBack = changes.has(value.id)
      ? `<button class="put-back" type="button" data-do="put-back" data-id="${value.id}">The sheet says ${sheetSays(value)}. <u>Put it back</u></button>`
      : "";
    return `<div class="rule" data-row="${value.id}"><p>${sentenceWithChip(value, rules)}</p>${putBack}</div>`;
  }

  function pairElsewhere(value, { rules }) {
    const current = value.read(rules);
    const name = looks[value.kind].one;
    const text =
      {
        inside: `${capital(name)} may lie inside`,
        apart: `Shares no field with ${name}`,
      }[current] ?? `${capital(name)} keeps ${current} m away`;
    return `<button class="row" type="button" data-do="value" data-id="${value.id}">${symbol(value.kind)}<span>${text}</span></button>`;
  }

  // -------------------------------------------------------- asked, reached

  function everyNth(n) {
    const whole = Math.max(1, Math.round(n));
    return whole === 1 ? "every field" : `every ${nth(whole)} field`;
  }

  /** The fields that were picked, but where another place was in the way. */
  function lostFields(kind, result) {
    const lost = { takenBy: 0, tooNear: 0 };
    for (const reasons of result.reasons) {
      const why = reasons[kind]?.why;
      if (why in lost) {
        lost[why]++;
      }
    }
    const parts = [];
    if (lost.takenBy) {
      parts.push(`${lost.takenBy} had another place on it`);
    }
    if (lost.tooNear) {
      parts.push(`${lost.tooNear} lay too near to another`);
    }
    return { total: lost.takenBy + lost.tooNear, text: parts.join(", ") };
  }

  function askedAndReached(kind, { result, rules, decided }) {
    const { asked, askedOneIn, reached, reachedOneIn, fitting } =
      result.counts[kind];
    if (decided) {
      return "The rest of the town is still on its way.";
    }
    if (fitting === 0) {
      return "<b>No field in this town suits it.</b> Its ground rules are too strict here.";
    }
    const promise = ruleOf(rules, kind).atLeastOnePer
      ? ", with the promise on top"
      : "";
    if (reached >= asked) {
      return `It asks for ${everyNth(askedOneIn)} that suits it and gets that${promise}.`;
    }
    const gets =
      reached === 0
        ? "there is room for none"
        : `there is room for <b>${everyNth(reachedOneIn).replace(" field", "")}</b>`;
    const { total, text } = lostFields(kind, result);
    const why = total
      ? ` ${total} more ${total === 1 ? "field was" : "fields were"} picked: ${text}.`
      : "";
    return `It asks for ${everyNth(askedOneIn)} that suits it, ${gets}.${why}`;
  }

  // ---------------------------------------------------------- the big pages

  const PIN_HINT = "Pick a kind to see where it can be, or ask any spot why.";

  function allPage(state) {
    const total = state.shown.length;
    const tiles = sheet.kinds.map(({ kind }) => {
      const got = state.shown.filter((place) => place.kind === kind).length;
      const { asked } = state.result.counts[kind];
      const most = Math.max(got, asked, 1);
      const note = state.decided
        ? "so far"
        : got >= asked
          ? "all it asks for"
          : `of ${asked} asked for`;
      const bar = state.decided
        ? ""
        : `<span class="reach" style="--got: ${(got / most) * 100}%; --asked: ${(asked / most) * 100}%"><i></i></span>`;
      return `<button class="tile" type="button" data-do="kind" data-kind="${kind}" style="--kind: ${looks[kind].color}">${symbol(kind)}<span><span class="name">${capital(looks[kind].many)}</span><br><span class="got"><b data-count="${kind}">${got}</b> ${note}</span></span>${bar}</button>`;
    });
    const where = state.decided ? "so far" : "in this town";
    return `${head(`<span data-count="all">${total}</span> places ${where}`, { back: false })}
      <p class="soft">${PIN_HINT}</p><div class="tiles">${tiles.join("")}</div>`;
  }

  function kindPage(kind, state) {
    const got = state.shown.filter((place) => place.kind === kind).length;
    const broken = state.result.brokenPromises.filter(
      (promise) => promise.kind === kind,
    ).length;
    const groups = new Map();
    for (const value of valuesOf(kind)) {
      const list = groups.get(value.group) ?? [];
      list.push(ruleRow(value, state));
      groups.set(value.group, list);
    }
    const elsewhere = pairsElsewhere(kind).map((value) =>
      pairElsewhere(value, state),
    );
    groups.get("How far apart").push(...elsewhere);
    const parts = [...groups].map(
      ([title, rows]) => `<h2>${title}</h2>${rows.join("")}`,
    );
    const notice = broken
      ? `<p class="notice">In ${broken} ${broken === 1 ? "part" : "parts"} of town the promise cannot be kept: no ground there suits it.</p>`
      : "";
    const title = `<span data-count="${kind}" data-named="true">${amount(kind, got)}</span>`;
    return `${head(title, { back: false })}
      <p class="lead" id="reached">${askedAndReached(kind, state)}</p>${notice}${parts.join("")}`;
  }

  // ----------------------------------------------------- why is nothing here

  const down = (n) => (Math.floor(n * 10 + 1e-6) / 10).toFixed(1);

  const REASONS = {
    notDrawn: (r, kind, rules) => [
      "Not picked this time",
      `Only about ${everyNth(ruleOf(rules, kind).oneFieldIn)} gets one`,
    ],
    ratingTooLow: (r) => [
      "The ground is not good enough",
      `Rated ${down(r.best)} at best, it asks for ${r.needed.toFixed(1)}`,
    ],
    tooSteep: (r) => [
      "Too steep",
      `${Math.ceil(r.flattest)} % at the flattest, ${r.allowed} % is allowed`,
    ],
    noRoom: (r) => ["No room", `It needs ${r.needed} m of free ground across`],
    takenBy: (r) => [
      "Taken",
      `${capital(looks[kindOf(r.place)].one)} is already here`,
    ],
    tooNear: (r) => [
      `Too near to ${looks[kindOf(r.place)].one}`,
      `${r.distance} m away, it keeps ${r.needed} m`,
    ],
  };

  function reasonRow(kind, field, { result, rules }) {
    const name = capital(looks[kind].name);
    const own = result.places.find(
      (place) => place.kind === kind && place.field === field,
    );
    if (own) {
      return `<button class="row is-here" type="button" data-do="place" data-id="${own.id}">${symbol(kind)}<span><b>${name}</b><small>Stands here</small></span></button>`;
    }
    const reason = result.reasons[field][kind];
    const [short, detail] = REASONS[reason.why](reason, kind, rules);
    return `<button class="row" type="button" data-do="reason" data-kind="${kind}">${symbol(kind)}<span><b>${short}</b><small>${name}: ${detail[0].toLowerCase()}${detail.slice(1)}</small></span></button>`;
  }

  function fieldPage({ field, kind }, state) {
    if (state.decided && !state.decided.has(field)) {
      return `${head("Not decided yet")}<p class="lead">The map of this field is still on its way. It gets its places as soon as the map is here, and nothing is wrong.</p>
        <p class="soft">The fields near you come first.</p>`;
    }
    const isEmpty = !state.result.places.some((place) => place.field === field);
    const kinds = sheet.kinds.map((rule) => rule.kind);
    const isHere = (k) =>
      state.result.places.some((p) => p.kind === k && p.field === field);
    const weight = (k) => (k === kind ? 0 : isHere(k) ? 1 : 2);
    kinds.sort((a, b) => weight(a) - weight(b));
    return `${head(isEmpty ? "Why is nothing here?" : "What is in this field?")}
      <div>${kinds.map((k) => reasonRow(k, field, state)).join("")}</div>`;
  }

  // ---------------------------------------------------------- one place

  function squareMetres(area) {
    const size = 10 ** Math.max(1, Math.floor(Math.log10(area)) - 1);
    return `${(Math.round(area / size) * size).toLocaleString("en")} m²`;
  }

  function asPitches(area) {
    const pitches = area / 7000;
    if (pitches < 0.8) {
      return "smaller than a football pitch";
    }
    const n = Math.round(pitches);
    return n === 1 ? "about a football pitch" : `about ${n} football pitches`;
  }

  function whyHere(place, rules) {
    const rule = ruleOf(rules, place.kind);
    if (place.by === "promise") {
      const reach = values
        .get(`${place.kind}.atLeastOnePer`)
        .short(rule.atLeastOnePer)
        .replace("one in", "one within about");
      return `<b>Here by promise:</b> ${reach}.`;
    }
    return `<b>Here by chance:</b> its field was picked, about ${everyNth(rule.oneFieldIn).replace(" field", "")} is.`;
  }

  function placeNotices(place) {
    const parts = [];
    if (place.missing > 0) {
      const other = kindOf(place.missingTo);
      const which = other === place.kind ? "another" : "the";
      parts.push(
        `It stands <b>${place.missing} m nearer</b> to ${which} ${symbol(other, "small")} ${looks[other].name} than its rules ask for. The promise came first.`,
      );
    }
    if (place.guestOf) {
      const host = kindOf(place.guestOf);
      parts.push(`It lies inside ${symbol(host, "small")} ${looks[host].one}.`);
    }
    if (place.guest) {
      const guest = kindOf(place.guest);
      parts.push(
        `${symbol(guest, "small")} ${capital(looks[guest].one)} lies inside it.`,
      );
    }
    return parts.map((text) => `<p class="notice">${text}</p>`).join("");
  }

  function placePage(place, area, { rules }) {
    const look = looks[place.kind];
    const behind = area
      ? `<div class="wide"><dt>Good ground around it, lit on the map</dt><dd>${squareMetres(area.squareMetres)} <small>${asPitches(area.squareMetres)}${area.goesOn ? ", and it goes on" : ""}</small></dd></div>`
      : "";
    return `${head(capital(look.name), { icon: symbol(place.kind) })}
      <p class="lead">${whyHere(place, rules)}</p>${placeNotices(place)}
      <dl class="facts">
        <div><dt>Ground</dt><dd>${down(place.rating)} <small>of 3</small></dd></div>
        <div><dt>Slope</dt><dd>${Math.round(place.slope)} %</dd></div>
        <div><dt>It takes</dt><dd>${Math.round(place.radius * 2)} m <small>across</small></dd></div>${behind}
      </dl>
      <button class="row" type="button" data-do="kind" data-kind="${place.kind}"><span>The rules of all ${look.many}</span></button>
      <button class="row" type="button" data-do="field" data-id="${place.field}"><span>Why not another kind here?</span></button>`;
  }

  // ------------------------------------------------ deal, changes, mistakes

  function dealPage(state) {
    const { seed, dealsBefore, result, before } = state;
    const last = dealsBefore.at(-1);
    const list = sheet.kinds.map(({ kind }) => {
      const n = result.counts[kind].reached;
      const more = before ? n - before.counts[kind].reached : null;
      const note =
        more === null
          ? looks[kind].many
          : more === 0
            ? "as many"
            : `${Math.abs(more)} ${more > 0 ? "more" : "fewer"}`;
      return `<li>${symbol(kind)}<b>${n}</b><small>${note}</small></li>`;
    });
    return `${head("Same rules, new luck")}
      <div class="side">
        <label class="deal-number">Deal <input id="deal-input" type="number" inputmode="numeric" min="1" max="999999" value="${seed}"></label>
        <button class="main-button" type="button" data-do="deal-anew">Deal anew</button>
        ${last === undefined ? "" : `<button class="quiet-button" type="button" data-do="deal-back">Back to deal ${last}</button>`}
      </div>
      ${before ? `<h2>Against deal ${last}</h2>` : ""}
      <ul class="tallies">${list.join("")}</ul>
      <p class="soft lead">A deal is the luck of one town. The same number always brings back the same places.</p>`;
  }

  function changesPage({ rules, changes, link }) {
    if (changes.size === 0) {
      return `${head("Nothing changed")}<p class="lead">All values are the ones from the sheet.</p>`;
    }
    const rows = [...changes.keys()].map((id) => {
      const value = values.get(id);
      return `<li class="row">${symbol(value.kind)}<span><b>${capital(looks[value.kind].name)}: ${value.title.toLowerCase()}</b><s>${sheetSays(value)}</s> → <span class="new-value">${value.short(value.read(rules), rules)}</span></span>
        <button class="quiet-button is-slim" type="button" data-do="put-back" data-id="${id}">Put back</button></li>`;
    });
    return `${head(`${changes.size} ${changes.size === 1 ? "value is" : "values are"} not as in the sheet`)}
      <ul>${rows.join("")}</ul>
      <div class="side"><button class="main-button" type="button" data-do="copy-link">Copy a link with them</button>
      ${changes.size > 1 ? '<button class="quiet-button" type="button" data-do="put-all-back">Put all back</button>' : ""}</div>
      ${link ? `<input class="link-field" readonly aria-label="Link with your values" value="${link}">` : ""}`;
  }

  function mistakesPage() {
    const list = brokenSheet.map(
      (m) =>
        `<li class="cell"><b>${m.tab}, cell ${m.cell}</b><div class="found"><span>${m.cell}</span><code>${m.found}</code></div>${capital(m.write)}.</li>`,
    );
    return `${head(`${brokenSheet.length} mistakes in the sheet`)}
      <p class="lead soft">Until they are corrected, the town keeps the last good rules.</p><ul>${list.join("")}</ul>`;
  }

  // ---------------------------------------------------------- the editor

  /** A symbol as the map draws it: gone is hollow, new has a white ring. */
  function glyph(kind, manner) {
    const { shape, color } = looks[kind];
    const inner =
      manner === "went"
        ? `<path d="${shape}" fill="none" stroke="${color}" stroke-width="3" stroke-dasharray="5 3"/>`
        : `<path d="${shape}" fill="${color}" stroke="#fff" stroke-width="4"/>`;
    return `<svg class="symbol" viewBox="-2 -2 28 28" aria-hidden="true">${inner}</svg>`;
  }

  function effects(kind, change, hasMoved) {
    const own = (list) => list.filter((place) => place.kind === kind).length;
    const went = own(change.went);
    const came = own(change.came);
    const parts = [];
    if (went) {
      parts.push(`<span>${glyph(kind, "went")} ${went} went</span>`);
    }
    if (came) {
      parts.push(`<span>${glyph(kind, "came")} ${came} came</span>`);
    }
    const others = sheet.kinds
      .filter((rule) => rule.kind !== kind)
      .map((rule) => {
        const of = (list) => list.filter((p) => p.kind === rule.kind).length;
        const more = of(change.came) - of(change.went);
        const text = more > 0 ? `+${more}` : `−${-more}`;
        return more ? `<span>${symbol(rule.kind)}${text}</span>` : "";
      })
      .filter(Boolean);
    if (parts.length === 0) {
      const moved = own(change.moved.map(({ to }) => to));
      if (moved) {
        parts.push(`<span>${moved} moved to another spot</span>`);
      } else if (hasMoved) {
        parts.push(`<span>No ${looks[kind].name} came or went</span>`);
      }
    }
    const more = others.length
      ? `<p class="others">Others: ${others.join("")}</p>`
      : "";
    return `<p>${parts.join("")}</p>${more}`;
  }

  function editorFrame(value, rules) {
    const stops = value.stops(rules);
    const isShort = stops.length <= 6;
    const names = isShort
      ? `<div class="stop-names">${stops.map((stop) => `<span>${value.short(stop, rules)}</span>`).join("")}</div>`
      : `<div class="ends"><span>${value.ends[0]}</span><span>${value.ends[1]}</span></div>`;
    return `<div class="editor-top"><p class="title">${symbol(value.kind)} ${capital(looks[value.kind].many)}</p>
        <button class="quiet-button is-slim" type="button" data-do="to-sheet" hidden></button>
        <button class="done" type="button" data-do="done">Done</button></div>
      <div class="compare"><button type="button" data-do="before"></button><button type="button" data-do="now"></button></div>
      <div class="effects"></div><p class="saying"></p>
      <div class="ruler" role="slider" tabindex="0" aria-label="${value.title}" aria-valuemin="0" aria-valuemax="${stops.length - 1}">
        <div class="bars">${stops.map(() => '<span class="bar"><i></i></span>').join("")}</div>
        <div class="scale"><span class="sheet-mark"></span><span class="knob"></span></div>${names}
      </div>`;
  }

  Object.assign(globalThis.OneKind, {
    pages: {
      all: allPage,
      kind: kindPage,
      field: fieldPage,
      place: placePage,
      deal: dealPage,
      changes: changesPage,
      mistakes: mistakesPage,
    },
    amount,
    kindOf,
    ruleOf,
    sentence,
    sentenceWithChip,
    sheetSays,
    editorFrame,
    effects,
    askedAndReached,
  });
})();
