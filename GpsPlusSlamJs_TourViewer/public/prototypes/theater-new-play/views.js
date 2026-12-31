// What the page shows for a state, as HTML. Nothing here changes anything:
// `data-do` names what a tap asks for, and `main.js` does it.
import { esc } from "./morph.js";
import { BUILT_IN, backgroundOfPic, drawingOf, EXAMPLES, hasMouths, letterOf } from "./pictures.js";
import { OUTLINES } from "./outlines.js";
import { factsOf, figureOf, HEIGHT, isChanged, linesOf, startsPart, textOf } from "./play.js";
import { isWriting, STARTS, topOf } from "./store.js";
import { promptFor, readText, WRONG } from "./text.js";

const icon = (d, extra = "") => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}" ${extra}/></svg>`;
const ICON = {
  back: icon("M15 5l-7 7 7 7"),
  plus: icon("M12 5v14M5 12h14"),
  go: icon("M9 5l7 7-7 7"),
  down: icon("M6 9l6 6 6-6"),
  photo: icon("M4 8h4l1.5-2.5h5L16 8h4v11H4zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7z"),
  pen: icon("M5 19l1-4L16.5 4.5l3 3L9 18z"),
  send: icon("M5 12h13M12 6l6 6-6 6"),
  voice: icon("M5 10v4M9 7v10M13 9v6M17 5v14M21 10v4"),
  warn: icon("M12 4l9 16H3zM12 10v4M12 17v.5"),
  turn: icon("M5 12a7 4 0 1014 0M5 12l-2 3M5 12l3 2"),
  spark: icon("M5 6h14v9h-7l-4 4v-4H5zM9 10.5h6"),
  examples: icon("M4 5h9v12H4zM16 8h4v11h-9"),
  maker: icon("M12 4a3.5 3.5 0 100 7 3.5 3.5 0 000-7zM5 20c0-5 3-7 7-7M18 14v6M15 17h6"),
};

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const nameOf = (figure) => figure?.name || "No name yet";
const btn = (what, label, cls = "", more = "") => `<button type="button" class="btn ${cls}" data-do="${esc(what)}" ${more}>${label}</button>`;
const canvas = (figure, mode, more = "") => `<canvas data-key="${mode}-${figure.id}" data-figure="${figure.id}" data-mode="${mode}" aria-hidden="true" ${more}></canvas>`;

const WHY = {
  [WRONG.noName]: "There is no name in front of it.",
  [WRONG.noWords]: "There are no words after the name.",
  [WRONG.bracket]: "A bracket is not closed.",
  [WRONG.longName]: "What stands before the colon is too long for a name.",
  [WRONG.notAName]: "What stands before the colon is no name.",
  left: "Whoever said it has left the play.",
};

export function protoView({ dir, start }) {
  const way = (id, label) => `<button type="button" role="radio" aria-checked="${dir === id}" data-do="dir:${id}">${label}</button>`;
  return `<div role="radiogroup" aria-label="Direction">${way("cast", "Cast first")}${way("text", "Text first")}</div>
    <button type="button" class="from" data-do="open:start" aria-haspopup="dialog"><span>${STARTS[start].name}</span>${ICON.down}</button>`;
}

const actButton = (cls = "") => btn("act", "Act it", `btn--accent ${cls}`);
const foot = (hint) => `<footer>${actButton("main")}<p class="dim">${hint}</p></footer>`;
const head = (title, back = "Back") => `<header class="bar">
    <button type="button" class="round" data-do="back" aria-label="${back}">${ICON.back}</button>
    ${title}${actButton("small")}</header>`;

/** What stands under the main button: that nothing is missing. */
function hintOf(play) {
  const { lines, changed } = factsOf(play);
  const bare = play.figures.filter((f) => !f.pic).length;
  if (!play.figures.length) return "You can start right now and add people and words later.";
  if (!lines) return "Works without a text too: say what comes to your mind.";
  if (changed) return "The changed line keeps its voice until you speak it anew.";
  if (bare) return `Ready. ${count(bare, "figure")} without a picture ${bare === 1 ? "stands" : "stand"} in with a letter.`;
  return "Ready. All figures and words are there.";
}

function issues(play) {
  const { noSpeaker, changed } = factsOf(play);
  const all = [];
  if (noSpeaker) all.push(`${count(noSpeaker, "line")} nobody says yet`);
  if (changed) all.push(`${count(changed, "line")} changed after it was spoken`);
  return all.length ? `<span class="mark">${ICON.warn}${all.join(", ")}</span>` : "";
}
const sizeOf = ({ lines, parts }) => (lines ? `${count(lines, "line")}${parts > 1 ? ` in ${count(parts, "part")}` : ""}` : "Nothing yet");

/* ---- cast first ---- */

const standing = (play, what, { selected } = {}) =>
  play.figures
    .map(
      (f) => `<button type="button" class="one" data-key="one-${f.id}" data-do="${what}:${f.id}" ${selected === undefined ? "" : `aria-pressed="${selected === f.id}"`}>
        ${canvas(f, "stand")}<span class="name">${esc(nameOf(f))}</span>${selected === undefined && !f.pic ? '<span class="dim">no picture yet</span>' : ""}</button>`,
    )
    .join("");

const GHOST = `<svg class="ghost" viewBox="0 0 100 200" aria-hidden="true"><path d="M42 66v12C18 80 14 120 15 196h70C86 120 82 80 58 78V66M50 6c-17 0-27 14-27 32s10 32 27 32 27-14 27-32S67 6 50 6z"/><path d="M50 116v36M32 134h36"/></svg>`;

function castHome(state) {
  const { play } = state;
  const facts = factsOf(play);
  const isEmpty = play.figures.length === 0;
  const first = play.rows.find((r) => r.kind === "line");
  const words = facts.lines || facts.noSpeaker
    ? `<strong>${sizeOf(facts)}</strong>${issues(play) || (first ? `<span class="dim cut">${esc(nameOf(figureOf(play, first.who)))}: ${esc(first.words)}</span>` : "")}`
    : `<strong>What they say</strong><span class="dim">${isEmpty ? "Comes later, or never: they can act without a text." : "Nothing yet. Give them their words."}</span>`;
  return `<div class="cast home">
    <h1>${esc(play.title || "New play")}</h1>
    <section class="stage ${isEmpty ? "is-empty" : ""}" data-fit="1" aria-label="Who takes part">
      ${isEmpty ? `<button type="button" class="one add" data-key="add" data-do="newFigure">${GHOST}<span class="name">Who takes part?</span><span class="dim">Tap to put the first one on the stage</span></button>` : standing(play, "figure")}
    </section>
    ${isEmpty ? "" : `<button type="button" class="more" data-do="newFigure">${ICON.plus}<span>Add somebody</span></button>`}
    <button type="button" class="card tap" data-do="open:words"><span>${words}</span>${ICON.go}</button>
    ${foot(hintOf(play))}
  </div>`;
}

const rowMark = (r) => (isChanged(r) ? `<span class="mark">${ICON.warn}Words changed after it was spoken</span>` : r.take ? `<span class="spoken">${ICON.voice}Spoken</span>` : "");

function lineRow(play, r) {
  if (r.kind === "wrong") {
    return `<button type="button" class="line wrong" data-key="${r.id}" data-do="line:${r.id}"><span class="face none">?</span><span><span class="words">${esc(r.raw)}</span><span class="mark">${ICON.warn}Nobody says it yet</span></span></button>`;
  }
  const f = figureOf(play, r.who);
  return `<button type="button" class="line ${isChanged(r) ? "changed" : ""}" data-key="${r.id}" data-do="line:${r.id}">${canvas(f, "head", 'class="face"').replace(/data-key="[^"]*"/, "")}<span><span class="who">${esc(nameOf(f))}${r.note ? ` <i>${esc(r.note)}</i>` : ""}</span><span class="words">${esc(r.words)}</span>${rowMark(r)}</span></button>`;
}

function linesView(play) {
  const { parts } = factsOf(play);
  let part = 1;
  const title = () => (parts > 1 ? `<h2 data-key="part-${part}">Part ${part++}</h2>` : "");
  return title() + play.rows.map((r) => (r.kind === "gap" ? title() : lineRow(play, r))).join("");
}

const otherWays = `<div class="ways">
  <button type="button" class="deed" data-do="open:all">${ICON.pen}<span>Write or paste the whole text</span></button>
  <button type="button" class="deed" data-do="open:ask">${ICON.spark}<span>Let an AI app of yours write it</span></button></div>`;

function castWords(state) {
  const { play, selected } = state;
  const who = figureOf(play, selected) ?? play.figures[0];
  const isNobody = !who;
  return `<div class="cast words">
    ${head("<h1>What they say</h1>")}
    <section class="stage small" data-fit="1" aria-label="Who speaks">
      ${isNobody ? `<button type="button" class="one add" data-key="add" data-do="newFigure">${GHOST}<span class="name">Add somebody</span></button>` : standing(play, "select", { selected: who.id })}
    </section>
    <div class="lines" id="lines">${play.rows.length ? linesView(play) : `<p class="empty">${isNobody ? "Nobody is here yet. Write a name with the words, and that person comes on the stage." : "Tap who speaks, then write the words. Tap the next one, and so on."}</p>`}${otherWays}</div>
    <form class="say" data-form="say">
      <label for="say" class="unseen">${isNobody ? "Name and words" : `What ${esc(nameOf(who))} says`}</label>
      <input id="say" data-own type="text" autocomplete="off" enterkeyhint="send" placeholder="${isNobody ? "King: Who is there?" : `${esc(nameOf(who))} says ...`}" />
      <button class="round send" aria-label="Add this line">${ICON.send}</button>
    </form>
  </div>`;
}

/* ---- text first ---- */

const FORM = "King: Who took my crown?\nFox (a pause): Not me.\n\nKing: Then who?";

function writingNote({ play, typing }) {
  const isEmpty = play.rows.length === 0;
  if (isEmpty) return "The name comes before the colon. A note in brackets is not spoken. An empty line starts a new part.";
  const wrong = play.rows.filter((r) => r.kind === "wrong" && r.raw !== typing);
  const facts = factsOf(play);
  if (!wrong.length) return `${sizeOf(facts)}, ${count(new Set(play.rows.map((r) => r.who).filter(Boolean)).size, "figure")}`;
  const [r] = wrong;
  const text = r.raw.length > 34 ? `${r.raw.slice(0, 32)} ...` : r.raw;
  return `<span class="mark">${ICON.warn}<span>“${esc(text)}”: ${WHY[r.why]} It is kept${wrong.length > 1 ? `, with ${wrong.length - 1} more` : ""}.</span></span>`;
}
const writer = (state) => `<textarea id="all" data-key="all" spellcheck="true" aria-label="The whole text" placeholder="${esc(FORM)}">${esc(textOf(state.play))}</textarea><p class="note" id="note">${writingNote(state)}</p>`;

function castRow(play) {
  const waiting = play.figures.filter((f) => !f.pic);
  if (!play.figures.length) return "";
  return `<section class="heads" aria-label="Who takes part">
    <div class="row">${play.figures
      .map((f) => `<button type="button" class="head ${f.pic ? "" : "waits"}" data-key="h-${f.id}" data-do="figure:${f.id}">${canvas(f, "head")}<span class="name">${esc(nameOf(f))}</span></button>`)
      .join("")}<button type="button" class="head" data-key="h-add" data-do="newFigure" aria-label="Add somebody who says nothing yet"><span class="plus">${ICON.plus}</span><span class="name">Add</span></button></div>
    ${waiting.length ? `<p class="dim">Dashed: no picture yet. Tap to give one.</p>` : ""}</section>`;
}

function textHome(state) {
  const { play } = state;
  const isField = isWriting(state);
  const isEmpty = play.rows.length === 0;
  const way = (is, label) => `<button type="button" role="radio" aria-checked="${isField === is}" data-do="writing:${is ? 1 : 0}">${label}</button>`;
  return `<div class="text home ${isField ? "is-field" : ""}">
    <div class="side"><h1>${esc(play.title || "New play")}</h1>${castRow(play)}</div>
    <section class="paper" aria-label="The text">
      <div class="tools"><h2>${isEmpty ? "Write or paste what they say" : sizeOf(factsOf(play))}</h2>${isEmpty ? "" : `<div role="radiogroup" aria-label="How the text is shown">${way(false, "Lines")}${way(true, "Write")}</div>`}</div>
      ${isField ? writer(state) : `<div class="lines">${issues(play)}${linesView(play)}</div>`}
      ${isEmpty || !isField ? `<button type="button" class="deed" data-do="open:ask">${ICON.spark}<span>${isEmpty ? "No idea yet? Let an AI app of yours write it" : "Let an AI app of yours write more"}</span></button>` : ""}
    </section>
    ${foot(hintOf(play))}
  </div>`;
}

/* ---- one figure ---- */

/** A drawn person of 1.70 m to compare with. */
const PERSON = `<svg viewBox="0 0 60 170" aria-hidden="true"><path d="M30 2c-8 0-12 6-12 13s4 13 12 13 12-6 12-13S38 2 30 2zM22 31c-9 1-13 6-13 15v38c0 6 7 6 7 0V52h2v110c0 8 10 8 10 0V98h4v64c0 8 10 8 10 0V52h2v32c0 6 7 6 7 0V46c0-9-4-14-13-15z"/></svg>`;

const TABS = [["picture", "Picture"], ["head", "Head"], ["height", "Height"], ["back", "Back"]];

function pictureTab(f) {
  const tile = (what, label, inner, isOn = false) => `<button type="button" class="tile" data-do="${what}" aria-pressed="${isOn}">${inner}<span>${label}</span></button>`;
  const is = (id) => f.pic?.id === id;
  const behind = backgroundOfPic(f.pic);
  let note = "";
  if (behind.kind === "plain") {
    note = `<div class="card notice" role="alert"><strong>This picture has an even background.</strong><p>So the figure would be a rectangle. The page can take that colour away.</p>${btn("cutOut", "Take the background away")}</div>`;
  } else if (behind.kind === "busy") {
    note = `<div class="card notice" role="alert"><strong>There is something behind the figure.</strong><p>As it is, the whole photo moves like a card. For a cut-out figure, open the photo in your gallery app, hold a finger on the person, save what it cuts out, and choose that picture here.</p>${btn("file:front", "Choose the cut-out picture")}</div>`;
  } else if (f.pic?.from === "own" && f.neckAt === null) {
    const { sure } = drawingOf(f).found;
    note = sure === "neck"
      ? `<p class="dim">The head was found. If it nods at the wrong place, <button type="button" class="link" data-do="tab:head">move the neck</button>.</p>`
      : `<div class="card notice"><strong>No neck can be seen in this picture.</strong><p>The head was cut where it might be. Look at the nod.</p>${btn("tab:head", "Move the neck")}</div>`;
  }
  // Something is to be done about it: that comes before the other pictures.
  const isAsk = note.startsWith("<div");
  const isOwn = f.pic?.from === "own";
  return `${isAsk ? note : ""}<div class="tiles">
      ${tile("file:front", "Photo or file", isOwn ? canvas(f, "head").replace("head-", "own-") : ICON.photo, isOwn)}
      ${BUILT_IN.map((b) => tile(`builtin:${b.id}`, b.name, `<canvas data-figure="" data-builtin="${b.id}" data-mode="head" aria-hidden="true"></canvas>`, is(b.id))).join("")}
      ${tile("noPicture", "None yet", `<b>${esc(letterOf(f.name))}</b>`, !f.pic)}
      ${tile("open:examples", "Examples", ICON.examples, false)}
      <a class="tile" href="../../theater-skeleton.html?start=new" target="_blank" rel="noopener">${ICON.maker}<span>Make one</span></a>
    </div>${isAsk ? "" : note}`;
}

function headTab(f) {
  const way = (id, label) => `<button type="button" role="radio" aria-checked="${f.talk === id}" data-do="talk:${id}">${label}</button>`;
  return `<p>Pull the line to the neck. The head above it nods.${f.neckAt === null ? "" : ` <button type="button" class="link" data-do="neck:auto">Back to what was found</button>`}</p>
    ${hasMouths(f.pic)
      ? '<p class="dim">This figure has drawn mouths, so it speaks with them.</p>'
      : `<div class="field"><span>With one picture it talks by</span><div role="radiogroup" aria-label="How it talks">${way("nod", "Stretch and nod")}${way("open", "Head opens")}</div>
      <button type="button" class="link" data-do="open:compare">Compare them beside a drawn mouth</button></div>`}`;
}

const metres = (m) => `${m.toFixed(2)} m`;
const heightTab = (f) => `<label class="field" for="height"><span>Height <output id="metres">${metres(f.heightM)}</output></span>
    <input id="height" class="slider" type="range" min="${HEIGHT.min}" max="${HEIGHT.max}" step="0.05" value="${f.heightM}" /></label><p class="dim">The person beside it is 1.70 m tall.</p>`;

function backTab(f) {
  const isCard = backgroundOfPic(f.pic).kind !== "none";
  return `<p>${isCard ? "A photo looks the same from behind." : f.back ? "The back is your second picture." : "The back is made from the front: no face, the colours carried on."} Drag the figure to turn it.</p>
    ${isCard ? "" : `<div class="pair">${btn("file:back", f.back ? "Choose another back" : "Choose a picture of the back")}${f.back ? '<button type="button" class="link" data-do="back:made">Use the made one</button>' : ""}</div>`}`;
}

function figureView(state, frame) {
  const { play, dir } = state;
  const f = figureOf(play, frame.id);
  if (!f) return "";
  const tabs = f.pic && backgroundOfPic(f.pic).kind === "none" ? TABS : TABS.filter(([id]) => id === "picture" || id === "height");
  const tab = tabs.some(([id]) => id === frame.tab) ? frame.tab : "picture";
  const says = linesOf(play, f.id);
  const next = dir === "text" && play.figures.find((x) => !x.pic && x.id !== f.id);
  const body = { picture: pictureTab, head: headTab, height: heightTab, back: backTab }[tab](f);
  return `<div class="figure at-${tab}">
    ${head(`<input id="name" type="text" maxlength="40" autocomplete="off" enterkeyhint="done" aria-label="Name" placeholder="Name" value="${esc(f.name)}" />`)}
    <section class="stage one-figure" data-fit="${tab === "height" ? "person" : "big"}" aria-label="${esc(nameOf(f))} on the stage">
      ${tab === "height" ? `<span class="person">${PERSON}</span>` : ""}
      <span class="big">${canvas(f, "big")}</span>
      ${tab === "head" ? `<span id="neck" role="slider" tabindex="0" aria-label="Neck" aria-orientation="vertical" aria-valuemin="0" aria-valuemax="100"><i></i></span>` : ""}
      <p class="bubble" id="bubble" hidden>${esc(says[0]?.words ?? (f.name ? `Hello, I am ${f.name}.` : "Hello, this is how I speak."))}</p>
      ${tab === "height" ? "" : `<button type="button" class="round play" data-do="speak" aria-label="Let it speak">${ICON.voice}</button>`}
    </section>
    <div class="panel">
      <div class="tabs" role="tablist">${tabs.map(([id, label]) => `<button type="button" role="tab" aria-selected="${tab === id}" data-do="tab:${id}">${label}</button>`).join("")}</div>
      <div role="tabpanel" class="tab">${body}
      ${tab === "picture" ? `<div class="end">${next && f.pic ? btn(`next:${next.id}`, `Next: a picture for ${esc(nameOf(next))}`) : ""}<button type="button" class="link quiet" data-do="removeFigure">Take ${f.name ? esc(f.name) : "it"} out of the play</button></div>` : ""}</div>
    </div>
  </div>`;
}

/* ---- comparing, checking, acting ---- */

function compareView() {
  const one = (talk, title, text) => `<figure><canvas data-figure="" data-mode="talk" data-talk="${talk}" aria-hidden="true"></canvas><figcaption><strong>${title}</strong><span class="dim">${text}</span></figcaption></figure>`;
  return `<div class="compare">${head("<h1>How one picture talks</h1>")}
    <section class="stage three">${one("nod", "Stretch and nod", "The head grows with each loud sound")}${one("open", "Head opens", "It lifts at the line of the mouth")}${one("drawn", "Drawn mouths", "Three pictures, to compare with")}</section>
    <div class="foot">${btn("hear", `${ICON.voice}<span>Hear the made-up speech</span>`, "wide")}<p class="dim">The same sound moves all three. Look at them from an arm's length: that is how small a figure is in a room.</p></div></div>`;
}

function necksView() {
  return `<div class="necks">${head("<h1>Neck finder</h1>")}
    <p class="dim">The line is where the page cuts. The band is where a person would. The numbers were set on the first 26; the last 6 came afterwards.</p>
    <div class="grid">${OUTLINES.map((o) => `<figure data-outline="${o.id}"><canvas width="400" height="800"></canvas><figcaption>${esc(o.what)}<b></b></figcaption></figure>`).join("")}</div></div>`;
}

const ROOM = `<svg class="room" viewBox="0 0 400 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><path fill="#59607a" d="M0 0h400v470H0z"/><path fill="#474c61" d="M0 470h400v230H0z"/><path fill="#8fa3b8" d="M40 90h110v150H40z"/><path stroke="#6d748c" stroke-width="6" fill="none" d="M40 90h110v150H40zM95 90v150M40 165h110"/><path fill="#6a5b63" d="M250 350h170v110H250z"/><path fill="#7a6a72" d="M236 390h40v84h-40zM262 420h160v54H262z"/><path fill="#50566e" d="M0 700l130-190h180l110 190z" opacity=".6"/></svg>`;

function actView(state, frame) {
  const { play } = state;
  const lines = play.rows.filter((r) => r.kind === "line");
  const at = Math.min(frame.at ?? 0, lines.length);
  const line = lines[at];
  const me = figureOf(play, line?.who ?? frame.who) ?? play.figures[0];
  const isOver = lines.length > 0 && !line;
  const others = play.figures.filter((f) => f !== me);
  const after = lines[at + 1];
  let cue;
  if (isOver) cue = `<p class="you">The end</p><p class="cue">That was the last line.</p>`;
  else if (line) {
    cue = `<p class="you">You are <strong>${esc(nameOf(me))}</strong><span>${at + 1} of ${lines.length}</span></p>
      <p class="cue">${line.note ? `<i>${esc(line.note)}</i> ` : ""}${esc(line.words)}</p>${rowMark(line)}
      ${after ? `<p class="dim cut">Then ${esc(nameOf(figureOf(play, after.who)))}: ${esc(after.words)}</p>` : ""}`;
  } else {
    cue = `<p class="you">${me ? `You are <strong>${esc(nameOf(me))}</strong>` : "You are on"}</p><p class="cue">Say what you like. There is no text to follow.</p>
      ${others.length ? '<p class="dim">Tap a figure to be that one instead.</p>' : ""}`;
  }
  return `<div class="act">${ROOM}
    <header class="bar"><button type="button" class="round" data-do="back" aria-label="Back to the preparation">${ICON.back}</button><p class="badge">A picture of acting. Nothing is recorded.</p></header>
    <section class="stage in-room" data-fit="1" aria-label="The room">${standing({ figures: line || isOver ? play.figures : others }, "be", { selected: line ? me.id : null })}</section>
    <div class="prompter">${cue}${line ? btn("nextLine", after ? "Next line" : "Last line said", "btn--accent main") : btn("back", "Back to the preparation", "main")}</div></div>`;
}

/* ---- from below ---- */

const top = (title, close = "Close") => `<header><h2>${title}</h2><button type="button" class="round" data-do="back" aria-label="${close}">${icon("M6 6l12 12M18 6L6 18")}</button></header>`;

function lineSheet({ play }, { id }) {
  const r = play.rows.find((x) => x.id === id);
  if (!r) return "";
  const isLost = r.kind === "wrong";
  const heads = `<div class="row" role="radiogroup" aria-label="Who says it">${play.figures
    .map((f) => `<button type="button" class="head" role="radio" aria-checked="${r.who === f.id}" data-key="p-${f.id}" data-do="give:${f.id}">${canvas(f, "head").replace("head-", "pick-")}<span class="name">${esc(nameOf(f))}</span></button>`)
    .join("")}</div>`;
  if (isLost) {
    return `${top("Who says this?")}<p class="quote">${esc(r.raw)}</p><p class="dim">${WHY[r.why]} The line is kept as it is.</p>
      ${play.figures.length ? heads : `<p>Nobody is in the play yet.</p>${btn("newFigure", "Add somebody", "btn--accent")}`}
      <button type="button" class="link quiet" data-do="removeLine">Remove this line</button>`;
  }
  const voice = !r.take
    ? ""
    : isChanged(r)
      ? `<div class="card voice"><span class="mark">${ICON.warn}The words changed after they were spoken</span><p>The voice still says: “${esc(r.take.words)}”</p>
          <div class="pair">${btn("speakAnew", "Speak it anew", "btn--accent")}${btn("hearLine", `${ICON.voice}<span>Hear it</span>`)}</div>
          <button type="button" class="link" data-do="keepVoice">The voice is fine as it is</button><button type="button" class="link" data-do="oldWords">Take the spoken words back</button></div>`
      : `<div class="card voice"><span class="spoken">${ICON.voice}Spoken. Change the words, and the voice stays.</span></div>`;
  const isFirst = play.rows[0].id === id;
  return `${top("A line", "Done")}${voice}${heads}
    <label class="field" for="words"><span>Words</span><textarea id="words" rows="3">${esc(r.words)}</textarea></label>
    <label class="field" for="line-note"><span>Note, not spoken</span><input id="line-note" type="text" autocomplete="off" placeholder="a pause, whispers ..." value="${esc(r.note)}" /></label>
    ${isFirst ? "" : `<label class="check"><input type="checkbox" id="part" ${startsPart(play, id) ? "checked" : ""}/><span>A new part starts here</span></label>`}
    <div class="end">${btn("back", "Done", r.take && isChanged(r) ? "wide" : "btn--accent wide")}<button type="button" class="link quiet" data-do="removeLine">Remove this line</button></div>`;
}

function askSheet({ play, about }, { copied, failed }) {
  const names = play.figures.map((f) => f.name).filter(Boolean);
  const prompt = promptFor({ names, about });
  return `${top("Let an AI app write it")}
    <p>This page uses no AI and sends nothing. It gives you a prompt; you take it to an app you like and bring the answer back.</p>
    <label class="field" for="about"><span>What is it about? You can leave this empty</span><input id="about" type="text" autocomplete="off" placeholder="a birthday cake that disappears" value="${esc(about)}" /></label>
    ${btn("copyPrompt", copied ? "Copied. Copy again" : "Copy the prompt", `wide ${copied ? "" : "btn--accent"}`)}
    ${failed ? '<p class="bad">This browser did not let the page copy. Hold a finger on the text below and copy it.</p>' : ""}
    <details ${failed ? "open" : ""}><summary>Read the prompt</summary><pre id="prompt">${esc(prompt)}</pre></details>
    <label class="field" for="answer"><span>Then paste the answer here</span><textarea id="answer" data-own rows="${copied ? 5 : 3}" placeholder="Name: words"></textarea></label>
    <p class="note" id="answer-note">One line each: the name, a colon, the words.</p>
    ${btn("takeAnswer", play.rows.length ? "Add it to the text" : "Use this text", `wide ${copied ? "btn--accent" : ""}`, "disabled id='take-answer'")}`;
}
/** What the page makes of an answer before it is taken. */
export function answerNote(text) {
  const rows = readText(text);
  const [lines, wrong] = ["line", "wrong"].map((k) => rows.filter((r) => r.kind === k).length);
  if (!rows.length) return "One line each: the name, a colon, the words.";
  if (!lines) return "No line has a name and a colon. It can be taken anyway; nothing is lost.";
  return `${count(lines, "line")} can be read${wrong ? `, ${wrong} ${wrong === 1 ? "has" : "have"} no speaker and ${wrong === 1 ? "is" : "are"} kept` : ""}.`;
}

function startSheet({ start }) {
  const TEXT = {
    nothing: "Nobody and no text. A name and a picture are enough.",
    handed: "A game gave four figures and 21 lines. One has no picture.",
    spoken: "The same play. Two lines have a voice, one of them was changed since.",
  };
  const row = (what, name, text, isOn) => `<button type="button" class="deed two" data-do="${what}" ${isOn === undefined ? "" : `aria-pressed="${isOn}"`}><span><strong>${name}</strong><span class="dim">${text}</span></span></button>`;
  return `${top("This prototype")}<h3>Start again</h3>${Object.entries(STARTS).map(([id, s]) => row(`start:${id}`, s.name, TEXT[id], id === start)).join("")}
    <h3>To check</h3>${row("open:compare", "How one picture talks", "Two ways beside drawn mouths, with sound")}${row("open:necks", "Neck finder", "32 outlines, and where it cuts them")}
    <p class="dim">Nothing is stored: a reload starts anew.</p>`;
}

const examplesSheet = () => `${top("Example pictures")}<p class="dim">As if they came from your phone: one picture each, no drawn mouths.</p>
  <div class="tiles">${EXAMPLES.map((e) => `<button type="button" class="tile tall" data-do="example:${e.id}"><canvas data-example="${e.id}" width="400" height="800"></canvas><span>${esc(e.what)}</span></button>`).join("")}</div>`;

const allSheet = (state) => `${top("The whole text", "Done")}${writer(state)}${btn("back", "Done", "btn--accent wide")}`;

const PAGES = {
  home: (s) => (s.dir === "cast" ? castHome(s) : textHome(s)),
  words: castWords,
  figure: figureView,
  compare: compareView,
  necks: necksView,
  act: actView,
};
const SHEETS = { line: lineSheet, ask: askSheet, start: startSheet, examples: examplesSheet, all: allSheet };

export const pageFrame = (state) => state.stack.findLast((s) => PAGES[s.view]);
export const pageView = (state) => PAGES[pageFrame(state).view](state, pageFrame(state));
export const sheetView = (state) => SHEETS[topOf(state).view]?.(state, topOf(state)) ?? null;
export const saysView = ({ says }) =>
  says ? `<p class="${says.isBad ? "bad" : ""}"><span>${esc(says.text)}</span>${says.before ? '<button type="button" data-do="undo">Undo</button>' : '<button type="button" data-do="hush" aria-label="Close this message">OK</button>'}</p>` : "";
