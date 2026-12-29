/**
 * The 3D view's inspector dock, drawn from its model
 * (`inspector-model.ts`): the selection's name, what it is, its fields,
 * and the position folded away under a disclosure (a station's "Place",
 * its radius first, a slider beside its number (`radius-slider.ts`); an
 * item's "Position"), a station's items under its Contents
 * (`inspector-contents.ts`). A story shows its Entries, a story's block its
 * texts and how it moves on, a choice or a quiz a summary, an item with no
 * place in the world (a video) its texts, each with its Delete. Text only,
 * never markup.
 *
 * The fields a creator types carry `data-field` (a station's `title` and
 * `description`, labelled Name and Description at the top of the body, the
 * head showing the name as text (AU-2: a borderless name in the head read
 * as a heading); its `radius`, `east`, `north` and `heading`; a pin's `title`
 * (its text, one line or several: a text area labelled Text at the top of
 * the body, as a station's description is, the head showing it as text);
 * an item's `east`, `north`, `height`, `heading` and a
 * model's `size`; a plain folder's `scale` and, under its Place, its
 * `east`, `north`, `height` and `heading`), each drawn with the tour's
 * value as its default, so
 * the host commits a field only when its text differs; a locked
 * station's place and heading are read-only. The rest are `<output>`s.
 * Every value is tied to its label, so a screen reader reads the two
 * together.
 *
 * The buttons carry `data-act`, and the host answers them: the head's
 * fold and close (`fold`, `close`), the disclosures (`position`,
 * `contents`), Contents' rows and its add (`goto:<id>`, `add-content`), a
 * station's lock beside its Place (`lock`, pressed while locked), its
 * Earlier and Later beside its place in the tour (`earlier`, `later`, off
 * at the ends), the card picture's choices (`image:<id>`, the shown one
 * pressed), and the selection's commands in words: a station's
 * `ground-items` and `delete`, its own `ground` under Place; an item's
 * `split` ("Move to a new station"), `ground` and `delete`, and one in a
 * plain folder its `select:folder:<id>` ("Select the folder"); a story's
 * `add-entry` and `delete`; a story block's `entry-advance:<id>:<mode>` -
 * Delete last, behind a separator. A command the
 * shell is running (`busy`) shows as waiting.
 *
 * A kind's own part of an item (a long text's title, buttons and writer,
 * a model's size, view, notes and sections) is its panel's
 * (`../kind-panels/kind-panel.ts`), handed in as a `KindPanelDraw` and
 * placed without naming the kind: its title in the head, its head
 * buttons before the fold, its kept node under the head (kept in the
 * page across draws, so a writer's focus, selection and undo survive
 * them) and its parts after the item's fields.
 *
 * @see shell-inspector.ts.md
 */
import type { ShellPictures } from "./shell-pictures.js";
import { FREE_LIST } from "../../station-children-moves.js";
import { FOLDER_PREFIX } from "../editor-model.js";
import { shellIcon, type ShellIcon } from "../../shell-icons.js";
import { fileFieldPart } from "./inspector-file.js";
import {
  TOUR_STORY_TITLE_RULE,
  type TourStepAdvance,
} from "gps-plus-slam-app-framework/ar/tour-story";
import { KIND_EDIT, kindNoun } from "../../kinds/edit-kinds.js";
import {
  CHARACTER_VIEW_CHOICES,
  ON_GROUND_M,
  type InspectorCharacter,
  type InspectorCrumb,
  type InspectorExtent,
  type InspectorModel,
  type InspectorPosition,
} from "./inspector-model.js";
import {
  chipGroup,
  el,
  fieldId,
  fixed,
  iconButton,
  labelled,
  lineField,
  numberBox,
  numberField,
  oneLine,
  typed,
} from "./inspector-fields.js";
import type { KindPanelDraw } from "../kind-panels/kind-panel.js";
import {
  contentsBody,
  contentsSummary,
  entriesList,
} from "./inspector-contents.js";
import type { StoryCard, StoryCardJump } from "./story-cards.js";
import { extentRange } from "./extent-slider.js";
import { radiusRange } from "./radius-slider.js";
import { fieldRange, loudnessCurve } from "./field-sliders.js";
import { wirePinTextCounter, wireTextCounter } from "../../pin-text.js";
import { blockFieldPlaceholder, type BlockField } from "../block-fields.js";

/** A read-only number: its label and its value (with a unit). */
function readOnlyNumber(label: string, value: string, unit = ""): HTMLElement {
  const box = el("div", "num ro");
  const out = el("output", "val", value);
  box.append(out);
  if (unit !== "") box.append(el("span", "unit", unit));
  return labelled(label, out, box);
}

/** The id of a typed pin text's or story name's count, which the field
 *  names. */
const PIN_COUNT_ID = "inspector-pin-count";

/** Prose to type, named `field`: a text area, which keeps line breaks
 *  (Enter starts a new line there; the host writes it when it is left).
 *  Its default is the tour's value with its line ends as a text area
 *  reads them (one character each), so an untouched one reads as
 *  untyped. */
function proseField(
  label: string,
  field: string,
  value: string,
  placeholder: string,
): HTMLElement {
  const area = el("textarea", "tfield");
  // Three lines to start with, a box to write in (AU-2); it grows with
  // its text (`field-sizing` in the stylesheet).
  area.rows = 3;
  area.spellcheck = false;
  area.autocomplete = "off";
  area.dataset["field"] = field;
  area.placeholder = placeholder;
  area.defaultValue = value.replace(/\r\n?/g, "\n");
  const row = labelled(label, area);
  row.classList.add("top");
  return row;
}

/** A pin's text to type (`title`), one line or several: a text area,
 *  which keeps its lines and lets a creator start a new one, its count
 *  against the pin text's cap under it as it is typed (`pin-text.ts`; the
 *  edit refuses a longer text, `object-edits.ts`). */
function pinTextParts(text: string): HTMLElement {
  const section = el("div", "isec");
  const row = proseField("Text", "title", text, "");
  const out = el("output", "note count");
  out.id = PIN_COUNT_ID;
  const area = row.querySelector("textarea");
  if (area !== null) {
    area.setAttribute("aria-describedby", PIN_COUNT_ID);
    wirePinTextCounter(area, out);
  }
  section.append(row, out);
  return section;
}

function readOnlyText(label: string, value: string): HTMLElement {
  const row = labelled(label, el("output", "ro-text", value));
  row.classList.add("top");
  return row;
}

/** One axis of a vector field: its letter, its name, its field and its
 *  value. */
type Axis = readonly [axis: string, name: string, field: string, value: string];

/** A vector's axes in one row: the row's label names the group, and each
 *  axis is named by it ("Offset east"). */
function vectorField(
  label: string,
  axes: readonly Axis[],
  unit: string,
  locked = false,
): HTMLElement {
  const row = el("div", "f");
  const tag = el("span", "flabel", label);
  tag.id = fieldId();
  const vec = el("div", `vec n${String(axes.length)}`);
  vec.setAttribute("role", "group");
  vec.setAttribute("aria-labelledby", tag.id);
  for (const [axis, name, field, value] of axes) {
    const { box, input } = numberBox(field, value, unit, locked, axis);
    input.setAttribute("aria-label", `${label} ${name}`);
    vec.append(box);
  }
  row.append(tag, vec);
  return row;
}

function headingText(deg: number | null): string {
  return deg === null ? "-" : fixed(deg, 1);
}

/** How far off a visitor may see an item: its place on site comes from
 *  aligning the phone's GPS, both figures. */
const PRECISION_LINE =
  "Placed from GPS alignment: about 0.1-0.7 m near a code, 1-3 m further away.";

/** The folded position's one-line summary. */
function positionSummary(p: InspectorPosition): string {
  const heading =
    p.headingDeg === null ? "" : `  ${fixed(p.headingDeg, 0)} deg`;
  return `E ${fixed(p.eastM, 1)}  N ${fixed(p.northM, 1)}${heading}`;
}

/** The disclosure's button, and its fields when open (made only then);
 *  a station's is "Place" (its radius with its position), an item's
 *  "Position". */
function disclosure(
  open: boolean,
  summary: string,
  fields: () => readonly HTMLElement[],
  heading: {
    readonly label: string;
    readonly title: string;
    /** Its `data-act`, and its body's class; the position's by default. */
    readonly act?: string;
    readonly body?: string;
  } = {
    label: "Position",
    title: "Exact position and heading",
  },
): HTMLElement[] {
  const b = el("button", "disc");
  b.type = "button";
  b.dataset["act"] = heading.act ?? "position";
  b.classList.toggle("open", open);
  b.setAttribute("aria-expanded", String(open));
  b.title = heading.title;
  b.append(
    shellIcon("right"),
    el("span", "lab", heading.label),
    el("span", "sum", summary),
  );
  if (!open) return [b];
  const body = el("div", heading.body ?? "pos");
  body.append(...fields());
  return [b, body];
}

/** A station's position lock: pressed while locked. */
function lockButton(locked: boolean): HTMLButtonElement {
  const label = locked
    ? "Unlock the position (to move or turn the station)"
    : "Lock the position";
  const b = iconButton(locked ? "lock" : "unlock", label, "lock");
  b.classList.add("lock");
  b.classList.toggle("on", locked);
  b.setAttribute("aria-pressed", String(locked));
  return b;
}

/** A block's field to type (`block-fields.ts`): a text with its count
 *  against the format's cap under it as it is typed, or a number in a
 *  decimal box with its unit (the format's bounds refuse on the write). */
function blockTextField(field: BlockField): HTMLElement[] {
  const rows = blockTextRows(field);
  return field.mark === undefined
    ? rows
    : [...rows, el("div", "note use", field.mark)];
}

/** A block's field as typed: its row, and a text's counter. */
function blockTextRows(field: BlockField): HTMLElement[] {
  const hint = blockFieldPlaceholder(field);
  if (field.number !== undefined) {
    const { box, input } = numberBox(
      field.name,
      field.value,
      field.number.unit,
    );
    input.setAttribute("placeholder", hint);
    // A number set by feel takes a slider beside it (`field-sliders.ts`).
    const row = labelled(field.label, input, fieldRange(field, box) ?? box);
    const curve = field.number.curve;
    return curve === undefined
      ? [row]
      : [row, loudnessCurve(curve, field.number.scale)];
  }
  if (field.typed !== undefined) {
    return [lineField(field.label, field.name, field.value, hint)];
  }
  const row = field.prose
    ? proseField(field.label, field.name, field.value, hint)
    : lineField(field.label, field.name, field.value, hint);
  const input = row.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    "input, textarea",
  );
  const count = el("output", "note count");
  if (input !== null) {
    count.id = `${input.id}-count`;
    input.setAttribute("aria-describedby", count.id);
    wireTextCounter(input, count, field.max, field.unit);
  }
  return [row, count];
}

/** The page's Delete key, as the command shows and announces it. */
const DELETE_KEY = { shown: "Del", aria: "Delete" } as const;

/** What a command waiting for the ground says. */
const WAITING = "Waiting for the ground...";

/** A command of the selection in words (`data-act` names it), its key
 *  shown and announced when it has one, a short note beside it; while
 *  `busy` names it, it waits and takes no press (`aria-disabled`, not
 *  `disabled`: the button keeps the keyboard's focus while it waits, and
 *  the shell ignores its presses). */
function action(
  act: string,
  icon: ShellIcon,
  label: string,
  options: {
    readonly key?: { readonly shown: string; readonly aria: string };
    readonly note?: string;
    readonly disabled?: boolean;
    readonly busy?: string | null | undefined;
  } = {},
): HTMLButtonElement {
  const b = el("button", act === "delete" ? "act danger" : "act");
  b.type = "button";
  b.dataset["act"] = act;
  const waiting = options.busy === act;
  b.append(shellIcon(icon), el("span", "lbl", waiting ? WAITING : label));
  if (options.note !== undefined && options.note !== "" && !waiting) {
    b.append(el("span", "note", options.note));
  }
  if (options.key !== undefined) {
    const kbd = el("kbd", "", options.key.shown);
    kbd.setAttribute("aria-hidden", "true");
    b.append(kbd);
    b.setAttribute("aria-keyshortcuts", options.key.aria);
  }
  b.disabled = !waiting && options.disabled === true;
  if (waiting) {
    b.setAttribute("aria-disabled", "true");
    b.setAttribute("aria-busy", "true");
  }
  return b;
}

/** `button` marked as a locked station's, which the ground's update
 *  in place leaves off (`groundInPlace`). */
function lockedGround(
  button: HTMLButtonElement,
  locked: boolean,
): HTMLButtonElement {
  if (locked) button.dataset["locked"] = "true";
  return button;
}

/** The selection's commands, Delete last behind a separator. */
function actions(buttons: readonly HTMLButtonElement[]): HTMLElement {
  const box = el("div", "acts");
  for (const button of buttons) {
    if (button.dataset["act"] === "delete") {
      const sep = el("div", "asep");
      sep.setAttribute("role", "separator");
      box.append(sep);
    }
    box.append(button);
  }
  return box;
}

/** Whether `m` off the ground counts as on it (null: not known). */
function onGround(m: number | null): boolean {
  return m !== null && Math.abs(m) <= ON_GROUND_M;
}

/** What "Put on the ground" says and whether it is off, for the thing drawn
 *  as `model`: one pushed into the ground is not on it, wherever its pose is. */
function groundWords(model: {
  readonly groundOffM: number | null;
  readonly inGround?: true;
}): { readonly disabled: boolean; readonly note: string } {
  const { groundOffM: m, inGround } = model;
  const text = offText(m);
  return inGround === true
    ? { disabled: false, note: text === "" ? "in the ground" : text }
    : { disabled: onGround(m), note: text };
}

/** How far off the ground, in words ("1.5 m up", "0.4 m down"). */
function offText(m: number | null): string {
  if (m === null || onGround(m)) return "";
  return `${fixed(Math.abs(m), 1)} m ${m > 0 ? "up" : "down"}`;
}

/** The drawn "Put on the ground" set to the ground `m` below it, in
 *  place: its note and its off state (on the ground: nothing to do). A
 *  locked station's, or one the shell is running, is left as drawn. */
function groundInPlace(body: HTMLElement, model: InspectorModel): void {
  const button = body.querySelector<HTMLButtonElement>('[data-act="ground"]');
  if (
    button !== null &&
    button.dataset["locked"] !== "true" &&
    "groundOffM" in model
  ) {
    const { disabled, note } = groundWords(model);
    actionInPlace(button, disabled, note);
  }
  const items = body.querySelector<HTMLButtonElement>(
    '[data-act="ground-items"]',
  );
  if (items !== null && model.kind === "station") {
    const off = model.offGround;
    actionInPlace(items, off === 0, offCountText(off));
  }
}

/** How many items are off the ground, in words ("2 off"; none or not
 *  known yet: nothing). */
function offCountText(off: number | null): string {
  return off === null || off === 0 ? "" : `${String(off)} off`;
}

/** A drawn action's off state and note set in place, unless the shell is
 *  running it (it draws its own end state then). */
function actionInPlace(
  button: HTMLButtonElement,
  disabled: boolean,
  text: string,
): void {
  if (button.getAttribute("aria-busy") === "true") return;
  button.disabled = disabled;
  const note = button.querySelector(".note");
  if (text === "") note?.remove();
  else if (note !== null) note.textContent = text;
  else button.append(el("span", "note", text));
}

type StationModel = Extract<InspectorModel, { kind: "station" }>;
type StationTextsModel = Extract<InspectorModel, { kind: "stationTexts" }>;
type ItemModel = Extract<InspectorModel, { kind: "item" }>;
type FolderModel = Extract<InspectorModel, { kind: "folder" }>;
type CodeModel = Extract<InspectorModel, { kind: "code" }>;
type StoryModel = Extract<InspectorModel, { kind: "story" }>;
type StoryEntryModel = Extract<InspectorModel, { kind: "storyEntry" }>;
type StoryStepModel = Extract<InspectorModel, { kind: "storyStep" }>;

/** The card picture's choices: a button each, the shown one pressed. */
function imagePicker(
  model: StationModel,
  pictures: ShellPictures,
): HTMLElement {
  if (model.images.length === 0) {
    return readOnlyText(
      "Card image",
      "None - a photo of this station or an image of the tour can be its card",
    );
  }
  // Its label centred beside the pictures, as the prototype has it.
  const row = el("div", "f");
  const tag = el("span", "flabel", "Card image");
  const box = el("div", "thumbs");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Card image");
  for (const image of model.images) {
    const b = el("button", "thumb");
    b.type = "button";
    b.dataset["act"] = `image:${image.id}`;
    b.title = image.label;
    b.setAttribute("aria-label", image.label);
    const on = image.id === model.imageId;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
    pictures.show(b, image.path);
    box.append(b);
  }
  row.append(tag, box);
  return row;
}

/** A station's name and description to type. */
function stationTextFields(
  model: Pick<StationModel, "name" | "description">,
  number: number,
): HTMLElement[] {
  return [
    lineField("Name", "title", model.name, `Station ${String(number)}`),
    proseField(
      "Description",
      "description",
      model.description ?? "",
      "Optional",
    ),
  ];
}

/** A station's words and radius alone (`StationTextsInspector`). */
function stationTextsParts(model: StationTextsModel): HTMLElement[] {
  const section = el("div", "isec");
  section.append(
    ...stationTextFields(model, model.number),
    ...radiusParts(model),
  );
  return [section];
}

/** The radius's slider and number, and its note. */
function radiusParts(
  model: Pick<StationModel, "foundRadiusM" | "activateRadiusM">,
): HTMLElement[] {
  const { box, input } = numberBox("radius", fixed(model.foundRadiusM, 1), "m");
  return [
    labelled("Radius", input, radiusRange(box, model.foundRadiusM)),
    el(
      "div",
      "note",
      `Visitors who step inside this circle see the station's content; it starts loading ${fixed(model.activateRadiusM, 0)} m out.`,
    ),
  ];
}

/** How many items stand outside the circle: shown whether the place is
 *  open or not, since it asks for a change. */
function outsideWarn(model: StationModel): HTMLElement[] {
  if (model.outside <= 0) return [];
  const one = model.outside === 1;
  return [
    el(
      "div",
      "warn",
      `${String(model.outside)} ${one ? "item stands" : "items stand"} outside the circle: visitors see ${one ? "it" : "them"} only from inside the circle.`,
    ),
  ];
}

/** A station's place, height and heading, and its own ground command. */
function stationPosition(
  model: StationModel,
  p: InspectorPosition,
  state: InspectorState,
): HTMLElement[] {
  return [
    vectorField(
      "Anchor",
      [
        ["E", "east", "east", fixed(p.eastM, 2)],
        ["N", "north", "north", fixed(p.northM, 2)],
      ],
      "m",
      model.locked,
    ),
    numberField(
      "Heading",
      "heading",
      headingText(p.headingDeg),
      "deg",
      model.locked,
    ),
    readOnlyNumber("Height", fixed(p.altM, 1), "m"),
    actions([
      lockedGround(
        action("ground", "ground", "Put on the ground", {
          disabled: model.locked || onGround(model.groundOffM),
          note: offText(model.groundOffM),
          busy: state.busy,
        }),
        model.locked,
      ),
    ]),
    el(
      "div",
      "note",
      "Metres east / north of the tour's centre, where the 3D view is centred; the height over the ellipsoid, as the file writes it; the heading clockwise from north. Its items move and turn with it.",
    ),
  ];
}

/** Said under a character's view chips for a view they do not offer
 *  (an older tour's), so no chip being pressed reads as meant. */
const CHARACTER_OLDER_VIEW =
  "He stands in a view of an older tour; a chip moves him to a story view.";

/** Said under his advance chips when his step moves on by itself. */
const CHARACTER_AUTO_ADVANCE =
  "His step moves on by itself after a while; a chip sets it otherwise.";

/** A story block's texts to type, each named `block:<id>:<field>`
 *  (`inspector-edits.ts`), its count under it. Each field is named by its
 *  own label only: its box is a group named by the block's head
 *  (`storyBox`), which a screen reader says once on entering it - so
 *  several blocks' "Title" fields are told apart by their group, and the
 *  head is not said again for every field. */
function storyTextFields(
  id: string,
  fields: readonly BlockField[],
): HTMLElement[] {
  return fields.flatMap((f) =>
    blockTextField({ ...f, name: `block:${id}:${f.name}` }),
  );
}

/** A story block's box: a group named by its head (`head`). */
function storyBox(id: string, className: string, head: string): HTMLElement {
  const box = el("div", className);
  box.dataset["block"] = id;
  const tag = el("span", "flabel", head);
  tag.id = fieldId();
  box.setAttribute("role", "group");
  box.setAttribute("aria-labelledby", tag.id);
  box.append(tag);
  return box;
}

/** A story block that is no character: its kind and name, its texts. */
function storyBlockParts(block: StoryEntryModel["block"]): HTMLElement {
  const box = storyBox(
    block.id,
    "isec story-text",
    `${block.kind} - ${block.title}`,
  );
  box.append(...storyTextFields(block.id, block.fields));
  return box;
}

/** A story character's view, how his step moves on and his facing, as a
 *  model's view is set: chips, the one in use pressed, and a number; his
 *  texts under them. The facing shows in the pop-up alone: it turns only
 *  that stage, a flat figure faces the visitor fully. */
function characterParts(
  id: string,
  name: string,
  c: InspectorCharacter,
  fields: readonly BlockField[],
): HTMLElement {
  const box = storyBox(id, "isec character", name);
  const views = CHARACTER_VIEW_CHOICES.map((v) => ({
    value: v.view,
    label: v.label,
  }));
  const offered = views.some((v) => v.value === c.view);
  box.append(...chipGroup("View", `character-view:${id}`, views, c.view));
  if (!offered) box.append(el("div", "note", CHARACTER_OLDER_VIEW));
  box.append(
    ...chipGroup(
      "Moves on",
      `character-advance:${id}`,
      [
        { value: "tap", label: ADVANCE_WORDS.tap },
        { value: "lineEnd", label: ADVANCE_WORDS.lineEnd },
      ],
      c.advance,
    ),
  );
  if (c.advance === "auto")
    box.append(el("div", "note", CHARACTER_AUTO_ADVANCE));
  if (c.view === "popup") {
    box.append(
      numberField(
        "Facing",
        `character-facing:${id}`,
        String(Math.round(c.facingDeg) % 360),
        "deg",
      ),
    );
  }
  box.append(...storyTextFields(id, fields));
  return box;
}

/** A station's items under their own fold. */
function stationContentsFold(
  model: StationModel,
  state: InspectorState,
): HTMLElement[] {
  return disclosure(
    state.contentsOpen ?? true,
    contentsSummary(model.contents),
    () =>
      contentsBody(
        model.contents,
        actions([action("add-content", "plus", "Add content...")]),
      ),
    {
      label: "Contents",
      title: "What this station holds",
      act: "contents",
      body: "contents",
    },
  );
}

function stationParts(
  model: StationModel,
  state: InspectorState,
  pictures: ShellPictures,
  sub: HTMLElement,
): HTMLElement[] {
  const { number, count } = model.place;
  const earlier = iconButton("earlier", "Earlier in the tour", "earlier");
  earlier.disabled = number <= 1;
  const later = iconButton("later", "Later in the tour", "later");
  later.disabled = number >= count;
  sub.append(el("span", "sp"), earlier, later);
  const off = model.offGround;
  const section = el("div", "isec");
  section.append(
    ...stationTextFields(model, number),
    imagePicker(model, pictures),
  );
  const parts: HTMLElement[] = [
    actions([
      action("ground-items", "ground", "Put items on the ground", {
        disabled: off === 0,
        note: offCountText(off),
        busy: state.busy,
      }),
      action("delete", "trash", "Delete station", { key: DELETE_KEY }),
    ]),
    section,
  ];
  const p = model.position;
  if (p === null) {
    // Nothing for the lock to keep still: the radius and the note stand
    // alone.
    section.append(...radiusParts(model), ...outsideWarn(model));
    parts.push(
      el("div", "note pad", "The file gives this station no position."),
      ...stationContentsFold(model, state),
    );
    return parts;
  }
  const [disc, ...open] = disclosure(
    state.positionOpen,
    `r ${fixed(model.foundRadiusM, 0)} m  ${positionSummary(p)}`,
    () => [...radiusParts(model), ...stationPosition(model, p, state)],
    { label: "Place", title: "Radius, position and heading" },
  );
  // The lock sits on the Place row: the disclosure and the lock side by
  // side.
  const row = el("div", "posrow");
  if (disc !== undefined) row.append(disc);
  row.append(lockButton(model.locked));
  parts.push(
    row,
    ...outsideWarn(model),
    ...open,
    ...stationContentsFold(model, state),
  );
  return parts;
}

/** A jump chip: a button showing the step it names (`card-show:<id>`),
 *  else words (the end, a step that is gone). */
function jumpChip(jump: StoryCardJump): HTMLElement {
  if (jump.to === null) return el("span", `jump ${jump.type}`, jump.text);
  const chip = el("button", `jump ${jump.type}`, jump.text);
  chip.type = "button";
  chip.dataset["act"] = `card-show:${jump.to}`;
  chip.title = "Show that step";
  return chip;
}

/** A card's answers: each with its jump chip, a quiz's with its right
 *  mark and its "After the answer". */
function cardAnswers(card: StoryCard): HTMLElement | null {
  if (card.answers.length === 0) return null;
  const list = el("ul", "answers");
  for (const answer of card.answers) {
    const row = el(
      "li",
      answer.jump !== null && answer.right === null && card.kind === "quiz"
        ? "ans after"
        : "ans",
    );
    if (answer.right !== null) {
      const mark = el("span", answer.right ? "mark right" : "mark");
      if (answer.right) {
        mark.append(shellIcon("check"));
        mark.title = "The right answer";
      }
      row.append(mark);
    }
    const said = answer.label.trim();
    row.append(
      el(
        "span",
        said === ""
          ? "albl empty"
          : card.kind === "quiz" && answer.jump !== null
            ? "albl quiet"
            : "albl",
        said === "" ? "empty answer" : said,
      ),
    );
    if (answer.jump !== null) row.append(jumpChip(answer.jump));
    list.append(row);
  }
  return list;
}

/** A step's card: its grip (`data-drag`, the shell's drag to reorder)
 *  beside its head (a press opens it in place, or on a phone goes to the
 *  step: `card:<id>`), its answers, the loop warning with its fix, and,
 *  open, its inspector's parts. Every control inside answers for the step
 *  (`data-card`). */
function storyCard(
  card: StoryCard,
  opened: InspectorModel | undefined,
  drill: boolean,
): HTMLElement {
  const box = el("article", `scard k-${card.kind}`);
  box.dataset["card"] = card.id;
  box.classList.toggle("open", opened !== undefined);
  box.classList.toggle("bad", card.issue !== null);
  const head = el("button", "chead");
  head.type = "button";
  head.dataset["act"] = `card:${card.id}`;
  const shown = card.title.trim();
  if (!drill) head.setAttribute("aria-expanded", String(opened !== undefined));
  head.setAttribute(
    "aria-label",
    `Step ${String(card.number)}: ${shown === "" ? card.tag : shown}. ${!drill && opened !== undefined ? "Close" : "Open to edit"}`,
  );
  const icon = el("span", `ic ${card.kind}`);
  icon.append(shellIcon(card.kind));
  const sum = el("span", "sum");
  sum.append(
    el("span", `kindtag ${card.kind}`, card.tag),
    el(
      "span",
      shown === "" ? "ttl empty" : "ttl",
      shown === ""
        ? card.kind === "choice" || card.kind === "quiz"
          ? "No question yet"
          : "No name yet"
        : shown,
    ),
  );
  if (card.line !== null) sum.append(el("span", "l2", card.line));
  if (card.chips.length > 0) {
    const chips = el("span", "chips");
    for (const chip of card.chips) chips.append(el("span", "chip", chip));
    sum.append(chips);
  }
  const chev = el("span", "chev");
  chev.append(shellIcon(drill ? "right" : "down"));
  head.append(el("span", "num", String(card.number)), icon, sum, chev);
  // The grip is no button (a pointer's alone, and a button holds none):
  // the step's Earlier and Later are the keyboard's way to move it.
  const grip = el("span", "grip");
  grip.dataset["drag"] = card.id;
  grip.title = "Drag to reorder";
  grip.setAttribute("aria-hidden", "true");
  grip.append(shellIcon("grip"));
  const row = el("div", "crow");
  row.append(grip, head);
  box.append(row);
  const answers = cardAnswers(card);
  if (answers !== null) box.append(answers);
  if (card.issue !== null) {
    const issue = el("div", "issue");
    issue.append(el("span", "", card.issue));
    if (card.fix !== null) {
      const fix = el("button", "act fix", card.fix);
      fix.type = "button";
      fix.dataset["act"] = `card-fix:${card.id}`;
      issue.append(fix);
    }
    box.append(issue);
  }
  if (opened !== undefined) {
    const body = el("div", "cbody");
    body.append(
      ...(opened.kind === "storyEntry"
        ? storyEntryParts(opened)
        : opened.kind === "storyStep"
          ? storyStepParts(opened)
          : []),
    );
    box.append(body);
  }
  return box;
}

/** A story: its steps as cards in order (`story-cards.ts`), each open
 *  in place or, on a phone (`InspectorState.drill`), a way into its
 *  step, and its Delete saying what goes with it. The way to add one is
 *  in its footer (`storyFoot`). */
function storyParts(model: StoryModel, state: InspectorState): HTMLElement[] {
  const n = model.cards.length;
  const drill = state.drill === true;
  const list = el("div", "scards");
  list.append(
    el(
      "p",
      "note",
      n === 0
        ? "This story has no steps yet. Visitors are offered it once it has one."
        : drill
          ? "What the visitor meets in this story, in order. Tap a step to edit it."
          : "What the visitor meets in this story, in order. Open a card to edit it; open several to compare them.",
    ),
  );
  for (const [at, card] of model.cards.entries()) {
    if (!drill) list.append(insertGap(at));
    const opened = drill
      ? undefined
      : model.opened?.find(
          (m) =>
            (m.kind === "storyEntry" || m.kind === "storyStep") &&
            m.id === card.id,
        );
    list.append(storyCard(card, opened, drill));
  }
  if (n > 0) list.append(el("div", "endmark", "end of the story"));
  const goes = n === 1 ? "1 entry" : `${String(n)} entries`;
  return [
    list,
    actions([
      action(
        "delete",
        "trash",
        n === 0 ? "Delete story" : `Delete story and its ${goes}...`,
        { key: DELETE_KEY },
      ),
    ]),
  ];
}

/** A story's footer, the dock body's last part (`editor-shell.css` keeps
 *  it at the dock's foot while the cards scroll): "Add step...", and
 *  "Preview the story" once it has a step; none for anything else. */
function storyFoot(model: InspectorModel): HTMLElement[] {
  if (model.kind !== "story") return [];
  const add = action("add-entry", "plus", "Add step...");
  add.classList.add("wide");
  const buttons = [add];
  if (model.cards.length > 0) {
    const preview = action("preview-story", "eye", "Preview the story");
    preview.classList.add("pri");
    buttons.push(preview);
  }
  const foot = actions(buttons);
  foot.classList.add("sfoot");
  return [foot];
}

/** The gap above the card at `at` (0-based) on a desktop: a button,
 *  shown on hover or focus, that adds a step before it (`insert:<at>`). */
function insertGap(at: number): HTMLElement {
  const gap = el("div", "gap");
  const b = el("button", "insert");
  b.type = "button";
  b.dataset["act"] = `insert:${String(at)}`;
  b.setAttribute("aria-label", `Insert a step before step ${String(at + 1)}`);
  b.append(shellIcon("plus"), el("span", "", "Insert step"));
  gap.append(b);
  return gap;
}

/** What a chip of how a block moves on says. */
const ADVANCE_WORDS = {
  tap: "On a tap",
  auto: "After a while",
  lineEnd: "When the line ends",
} as const satisfies { readonly [M in TourStepAdvance["mode"]]: string };

/** How a story's block moves on: chips, its seconds while automatic. A
 *  mode the chips do not offer shows as its own chip, so none being
 *  pressed never reads as meant. */
function advanceParts(id: string, advance: StoryEntryModel["advance"]) {
  const box = el("div", "isec");
  const modes: TourStepAdvance["mode"][] = [
    "tap",
    "auto",
    ...(advance.mode === "lineEnd" ? (["lineEnd"] as const) : []),
  ];
  box.append(
    ...chipGroup(
      "Moves on",
      `entry-advance:${id}`,
      modes.map((value) => ({ value, label: ADVANCE_WORDS[value] })),
      advance.mode,
    ),
  );
  if (advance.afterS !== null) {
    box.append(
      numberField("After", `entry-after:${id}`, String(advance.afterS), "s"),
    );
  }
  return box;
}

/** A story's block: a character's parts, or its texts and how it moves on,
 *  and its Delete. */
function storyEntryParts(model: StoryEntryModel): HTMLElement[] {
  const { block } = model;
  const parts: HTMLElement[] = [];
  if (block.character !== undefined) {
    parts.push(
      characterParts(block.id, block.title, block.character, block.fields),
    );
  } else {
    if (block.fields.length > 0) parts.push(storyBlockParts(block));
    parts.push(advanceParts(block.id, model.advance));
  }
  parts.push(
    actions([action("delete", "trash", "Delete entry", { key: DELETE_KEY })]),
  );
  return parts;
}

type StepForm = NonNullable<StoryStepModel["form"]>;

/** The jump picker of the answer `answer` (numbered `n`): the next
 *  step, the steps ahead and back in their groups, the end; its own way
 *  picked. The host answers its change (`step-goto:<answer id>`). */
function jumpPicker(
  form: StepForm,
  answer: StepForm["answers"][number],
  n: number,
): HTMLSelectElement {
  const pick = el("select", "tfield");
  pick.dataset["act"] = `step-goto:${answer.id}`;
  pick.setAttribute("aria-label", `Where answer ${String(n)} leads`);
  const groups = { ahead: "Jump ahead", back: "Go back" } as const;
  let group: HTMLOptGroupElement | null = null;
  for (const way of form.ways) {
    const option = el("option", "", way.label);
    option.value = way.value;
    if (way.group === "ahead" || way.group === "back") {
      if (group?.label !== groups[way.group]) {
        group = el("optgroup", "");
        group.label = groups[way.group];
        pick.append(group);
      }
      group.append(option);
    } else {
      group = null;
      pick.append(option);
    }
  }
  pick.value = answer.way;
  return pick;
}

/** An answer's Remove: off at the fewest answers a step takes. */
function removeAnswer(id: string, n: number, on: boolean): HTMLButtonElement {
  const b = el("button", "rbtn");
  b.type = "button";
  b.dataset["act"] = `step-remove:${id}`;
  b.setAttribute("aria-label", `Remove answer ${String(n)}`);
  b.title = on ? "Remove this answer" : "A step needs at least 2 answers";
  b.disabled = !on;
  b.append(shellIcon("close"));
  return b;
}

/** An answer's words to type (`step:label:<id>`), named by its number. */
function answerText(id: string, label: string, n: number): HTMLInputElement {
  const input = typed(`step:label:${id}`, label, "tfield");
  input.maxLength = 60;
  input.placeholder = `Answer ${String(n)}`;
  input.setAttribute("aria-label", `Answer ${String(n)}`);
  return input;
}

/** A choice's or a single quiz's controls: its question, each answer
 *  (its words, and where it leads or whether it is the right one, and its
 *  Remove), Add, a quiz's points and where its story goes on. */
function stepFormParts(model: StoryStepModel, form: StepForm): HTMLElement[] {
  const quiz = model.stepKind === "quiz";
  const question = proseField(
    "Question",
    "step:prompt",
    form.prompt,
    "What the visitor is asked",
  );
  const area = question.querySelector("textarea");
  if (area !== null) area.rows = 2;
  const answers = storyBox(
    model.id,
    "isec answers",
    quiz
      ? "Answers: tick the right one"
      : "Answers (2 to 4), and where each one leads",
  );
  form.answers.forEach((answer, i) => {
    const n = i + 1;
    const row = el("div", "optrow");
    if (quiz) {
      const right = el("input", "");
      right.type = "radio";
      right.name = `right-${model.id}`;
      right.checked = answer.right;
      right.dataset["act"] = `step-right:${answer.id}`;
      right.setAttribute("aria-label", `Answer ${String(n)} is the right one`);
      const radio = el("label", "radio");
      radio.title = "The right answer";
      radio.append(right);
      row.append(radio);
    }
    row.append(
      answerText(answer.id, answer.label, n),
      removeAnswer(answer.id, n, form.canRemove),
    );
    if (quiz) {
      answers.append(row);
      return;
    }
    const lead = el("div", "optrow lead");
    const leads = el("span", "leads", "leads to");
    lead.append(leads, jumpPicker(form, answer, n));
    const box = el("div", "optbox");
    box.append(row, lead);
    answers.append(box);
  });
  const add = el("button", "act");
  add.type = "button";
  add.dataset["act"] = "step-add";
  add.disabled = !form.canAdd;
  add.append(
    shellIcon("plus"),
    el(
      "span",
      "lbl",
      form.canAdd ? "Add an answer" : "Four answers is the most",
    ),
  );
  answers.append(add);
  const parts = [question, answers];
  if (!quiz) {
    answers.append(
      el(
        "p",
        "note",
        "An answer goes on to the next step unless you choose otherwise. It can also jump ahead, go back to an earlier step (to try again, say), or end the story.",
      ),
    );
    return parts;
  }
  const then = el("div", "isec");
  const said = form.then ?? "";
  const thenBox = el("div", "thenbox", /[.?!]$/.test(said) ? said : `${said}.`);
  then.append(
    el("div", "flabel", "Then"),
    thenBox,
    el(
      "p",
      "note",
      "A quiz does not branch. To lead somewhere by the visitor's wish, add a choice after it.",
    ),
  );
  return [
    question,
    answers,
    numberField("Points", "step:points", String(form.points ?? 0), ""),
    then,
  ];
}

/** A choice or a quiz: its controls (`form`) or, for a quiz the
 *  inspector does not edit, what it says; and its Delete. */
function storyStepParts(model: StoryStepModel): HTMLElement[] {
  const parts: HTMLElement[] = [];
  if (model.form !== undefined) {
    parts.push(...stepFormParts(model, model.form));
  } else {
    const box = el("div", "isec");
    const list = el("ul", "steplines");
    for (const line of model.lines) list.append(el("li", "", line));
    box.append(el("div", "flabel", model.heading), list);
    parts.push(box);
  }
  parts.push(
    actions([
      action("delete", "trash", `Delete ${model.stepKind}`, {
        key: DELETE_KEY,
      }),
    ]),
  );
  return parts;
}

/** An item's Delete, with its key. */
function itemDelete(model: ItemModel): HTMLButtonElement {
  return action("delete", "trash", `Delete ${kindNoun(model.itemKind)}`, {
    key: DELETE_KEY,
  });
}

/** The size an item's white dots change, to type (beside its slider, for
 *  a kind that has one), with what it means, and the `dots` named where
 *  they are drawn. */
function extentParts(extent: InspectorExtent, dots: boolean): HTMLElement {
  const section = el("div", "isec");
  const { box, input } = numberBox("size", fixed(extent.value, 2), "m");
  const shown =
    extent.slider === null
      ? box
      : extentRange(box, extent.label, extent.slider, extent.value);
  section.append(
    labelled(extent.label, input, shown),
    el(
      "div",
      "note",
      `${extent.meaning}, from ${String(extent.min)} m to ${String(extent.max)} m.${dots ? " Drag a white dot to resize." : ""}`,
    ),
  );
  return section;
}

/** An item's parts: its commands, its fields (unless its kind's panel
 *  types them itself), its panel's parts, its position. An item with no
 *  place in the world (a video) has its texts, its panel's parts and its
 *  Delete only: nothing to move, ground or split off. One placed by other
 *  means (`placedElsewhere`) has the same, and its size. */
function itemParts(
  model: ItemModel,
  state: InspectorState,
  panel: KindPanelDraw | null,
): HTMLElement[] {
  const parts: HTMLElement[] = [];
  const fields = panel?.ownsFields === true ? [] : model.fields;
  if (model.text !== null) parts.push(pinTextParts(model.text));
  const o = model.offset;
  const elsewhere = model.placedElsewhere === true;
  if (o === null || elsewhere) {
    if (fields.length > 0 || !elsewhere) {
      const box = el("div", "isec");
      box.append(...fields.flatMap(blockTextField));
      parts.push(box);
    }
    if (elsewhere && model.extent !== null) {
      parts.push(extentParts(model.extent, false));
    }
    if (panel !== null) parts.push(...panel.parts());
    parts.push(actions([itemDelete(model)]));
    return parts;
  }
  parts.push(
    actions([
      action("split", "split", "Move to a new station"),
      action("ground", "ground", "Put on the ground", {
        ...groundWords(model),
        busy: state.busy,
      }),
      itemDelete(model),
    ]),
  );
  // The 3D view's way to the folder: a click there picks its item alone.
  if (model.folder !== null) {
    parts.push(
      actions([
        action(
          `select:${FOLDER_PREFIX}${model.folder.id}`,
          "folder",
          "Select the folder",
          { note: model.folder.title },
        ),
      ]),
    );
  }
  if (fields.length > 0) {
    const section = el("div", "isec");
    section.append(...fields.flatMap(blockTextField));
    parts.push(section);
  }
  if (model.extent !== null) parts.push(extentParts(model.extent, true));
  if (panel !== null) parts.push(...panel.parts());
  // A heading only where turning it shows (its placement row's `turns`):
  // a pin, a reading sign or a sound faces the visitor whatever it is.
  const heading = model.headingDeg === null ? "-" : fixed(model.headingDeg, 0);
  parts.push(
    ...disclosure(
      state.positionOpen,
      model.turns
        ? `${fixed(o.upM, 1)} m up  ${heading} deg`
        : `${fixed(o.upM, 1)} m up`,
      () => [
        vectorField(
          "Offset",
          [
            ["E", "east", "east", fixed(o.eastM, 2)],
            ["N", "north", "north", fixed(o.northM, 2)],
          ],
          "m",
        ),
        numberField("Height", "height", fixed(o.upM, 2), "m"),
        ...(model.turns
          ? [
              numberField(
                "Heading",
                "heading",
                headingText(model.headingDeg),
                "deg",
              ),
            ]
          : []),
        el(
          "div",
          "note",
          model.turns
            ? "Metres east / north of its station's anchor, in the station's frame; the height up from the anchor; the heading relative to the station."
            : "Metres east / north of its station's anchor, in the station's frame; the height up from the anchor. It faces the visitor, so it has no heading.",
        ),
        el("div", "note", PRECISION_LINE),
      ],
    ),
  );
  return parts;
}

/** A plain folder's parts: its pivot, open under its own heading (its
 *  origin's offset, height and heading in its station's frame, and its
 *  scale to type; its items follow each), and Pivot to centre; then its
 *  items, each a row that selects it alone, Select its items and its
 *  Delete (everything in it goes, asked first). */
function folderParts(model: FolderModel): HTMLElement[] {
  const o = model.offset;
  const { scale } = model;
  const pivot = el("div", "isec");
  pivot.append(
    el("div", "isec-h", "Pivot (from the station centre)"),
    vectorField(
      "Position",
      [
        ["E", "east", "east", fixed(o.eastM, 2)],
        ["N", "north", "north", fixed(o.northM, 2)],
      ],
      "m",
    ),
    numberField("Height", "height", fixed(o.upM, 2), "m"),
    numberField("Heading", "heading", headingText(model.headingDeg), "deg"),
    numberField(scale.label, "scale", fixed(scale.value, 2), "x"),
    el(
      "div",
      "note",
      `Metres east / north of the station's anchor, in the station's frame; the height up from it; the heading relative to the station. ${scale.meaning}: typed from ${String(scale.min)} to ${String(scale.max)} times, dragged by a white dot from 0.2 to 5.`,
    ),
    actions([action("pivot-centre", "align", "Pivot to centre")]),
  );
  const items = el("div", "isec");
  items.append(
    el("div", "isec-h", "Items (each movable alone)"),
    model.items.length === 0
      ? el("div", "note", "No items in it yet.")
      : entriesList(model.items),
  );
  return [
    pivot,
    items,
    actions([
      action("select-items", "ul", "Select its items", {
        disabled: model.items.length === 0,
      }),
      action("delete", "trash", "Delete folder", { key: DELETE_KEY }),
    ]),
    el(
      "div",
      "note pad",
      "A folder is a group in the scene: its items keep their place relative to the pivot, so moving, turning or scaling the folder carries them along. It has no order and plays nothing - that is what stories are for.",
    ),
  ];
}

function codeParts(model: CodeModel, state: InspectorState): HTMLElement[] {
  const section = el("div", "isec");
  section.append(
    readOnlyNumber(
      "Print size",
      model.printSizeM === null ? "-" : fixed(model.printSizeM, 2),
      "m",
    ),
  );
  const p = model.position;
  if (p === null) {
    return [section, el("div", "note pad", "No position stored yet.")];
  }
  return [
    section,
    ...disclosure(state.positionOpen, positionSummary(p), () => [
      readOnlyNumber("Anchor east", fixed(p.eastM, 1), "m"),
      readOnlyNumber("Anchor north", fixed(p.northM, 1), "m"),
      readOnlyNumber("Height", fixed(p.altM, 1), "m"),
      readOnlyNumber("Heading", headingText(p.headingDeg), "deg"),
      el(
        "div",
        "note",
        "Measured on site, read-only here. Metres east / north of the tour's centre; the height over the ellipsoid; the heading clockwise from north.",
      ),
    ]),
  ];
}

/** What each dock was last drawn from: a draw from the same model and
 *  state changes nothing, so a store change that is not the inspector's
 *  (an autosave's status) leaves its controls, their focus and a field
 *  being typed in alone. */
const lastDrawn = new WeakMap<HTMLElement, string>();

/** The docks being drawn now. A draw takes the focused field out of the
 *  page, and the browser fires its `focusout` at once, in the middle of
 *  the draw: `inspectorDrawing` lets the host tell that from a field the
 *  creator left, and a draw asked for meanwhile is not run inside the one
 *  running. */
const drawing = new WeakSet<HTMLElement>();

/** Whether the inspector at `root` is being drawn right now. */
export function inspectorDrawing(root: HTMLElement): boolean {
  return drawing.has(root);
}

/** The control that has the focus in `root`, by the name it is drawn
 *  under again (`data-act` or `data-field`), with a field's selection and
 *  the text typed in it and not yet committed (null: none, the draw's own
 *  value stands). */
interface FocusKept {
  readonly selector: string;
  readonly field: {
    readonly typed: string | null;
    readonly start: number | null;
    readonly end: number | null;
  } | null;
}

/** `value` quoted for an attribute selector. */
function quoted(value: string): string {
  return `"${value.replace(/["\\]/g, "\\$&")}"`;
}

/** The name `target` is drawn under in the dock at `root` (a selector
 *  by its `data-act` or `data-field`), so the control drawn again in
 *  its place is found by it; null for anything else. */
export function controlName(
  root: HTMLElement,
  target: EventTarget | null,
): string | null {
  if (!(target instanceof HTMLElement) || !root.contains(target)) return null;
  const act = target.dataset["act"];
  const name = target.dataset["field"];
  // Inside a story's card: the same control of that card, as each open
  // card draws the same fields.
  const card = target.closest<HTMLElement>("[data-card]")?.dataset["card"];
  const within = card === undefined ? "" : `[data-card=${quoted(card)}] `;
  return act !== undefined
    ? `${within}[data-act=${quoted(act)}]`
    : name !== undefined
      ? `${within}[data-field=${quoted(name)}]`
      : null;
}

/** The control drawn under `name` in `root`, unless it is disabled
 *  (Earlier at the first place) or there is none. */
function controlNamed(root: HTMLElement, name: string): HTMLElement | null {
  const control = root.querySelector<HTMLElement>(name);
  return control === null || (control as HTMLButtonElement).disabled === true
    ? null
    : control;
}

/** The focus put on the control drawn under `name` (`controlName`) in
 *  the dock at `root`: where the focus was going when a draw took that
 *  control out of the page (Chromium then drops the focus to the page).
 *  None, or a disabled one, leaves the focus where it is. `tabbed`: Tab
 *  brought it there, so a one-line field has its text selected, as Tab
 *  selects it in a field no draw replaced. */
export function focusControl(
  root: HTMLElement,
  name: string | null,
  tabbed = false,
): void {
  if (name === null) return;
  const control = controlNamed(root, name);
  if (control === null || control === document.activeElement) return;
  control.focus();
  if (tabbed && control instanceof HTMLInputElement) control.select();
}

/** A press for the control drawn under `name` (`controlName`) in the dock at
 *  `root`: none, or a disabled one, takes none. */
export function pressControl(root: HTMLElement, name: string): void {
  controlNamed(root, name)?.click();
}

function focusIn(root: HTMLElement): FocusKept | null {
  const active = document.activeElement;
  const selector = controlName(root, active);
  if (selector === null || !(active instanceof HTMLElement)) return null;
  const typedIn =
    active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
      ? active
      : null;
  return {
    selector,
    // A control without a caret (a slider) carries nothing: its value is the
    // document's by the time of a draw, and it has no selection to set.
    field:
      typedIn === null || typedIn.selectionStart === null
        ? null
        : {
            // Only text typed and not yet committed is carried over.
            typed:
              typedIn.value !== typedIn.defaultValue ? typedIn.value : null,
            start: typedIn.selectionStart,
            end: typedIn.selectionEnd,
          },
  };
}

/** The focus put back on the control drawn again under the same name; a
 *  disabled one (Earlier at the first place) leaves it where it fell. */
function focusAgain(root: HTMLElement, kept: FocusKept | null): void {
  if (kept === null) return;
  const again = controlNamed(root, kept.selector);
  if (again === null) return;
  if (
    kept.field !== null &&
    (again instanceof HTMLInputElement || again instanceof HTMLTextAreaElement)
  ) {
    if (kept.field.typed !== null) again.value = kept.field.typed;
    again.focus();
    again.setSelectionRange(kept.field.start, kept.field.end);
    return;
  }
  again.focus();
}

/** The dock's own state: folded to its head, the position open, and the
 *  command the shell is running (its `data-act`), if any. */
export interface InspectorState {
  readonly folded: boolean;
  readonly positionOpen: boolean;
  /** A station's Contents unfolded (none said: it is). */
  readonly contentsOpen?: boolean;
  readonly busy?: string | null;
  /** Where the selection stands (`inspectorCrumb`): drawn as buttons
   *  over its details, its last-but-one part naming the Back button's
   *  way up. None given: no crumb, and Back goes to the list. */
  readonly crumb?: readonly InspectorCrumb[];
  /** The page has no docks: no fold is drawn, and no way back to a list
   *  (none said: it has them). */
  readonly dockless?: boolean;
  /** A story's cards go to their step on a press, never open in place
   *  (a phone either way round: `cardsDrill`); none said: they open in
   *  place. */
  readonly drill?: boolean;
}

/** The crumb: every part a button that goes to its level
 *  (`nav:<selection>`, `nav:` for the whole tour), the last one the
 *  selection itself, marked current. */
function crumbNav(crumb: readonly InspectorCrumb[]): HTMLElement {
  const nav = el("nav", "crumbs");
  nav.setAttribute("aria-label", "Where you are");
  crumb.forEach((part, k) => {
    if (k > 0) {
      const sep = el("span", "csep", "\u203a");
      sep.setAttribute("aria-hidden", "true");
      nav.append(sep);
    }
    const b = el("button", "crumb", part.label);
    b.type = "button";
    if (k === crumb.length - 1) {
      b.setAttribute("aria-current", "page");
    } else {
      b.title = `Go to ${part.label}`;
      b.dataset["act"] = `nav:${part.select ?? ""}`;
    }
    nav.append(b);
  });
  return nav;
}

/** Whether Back goes up to a level rather than to the list. */
function backGoesUp(crumb: readonly InspectorCrumb[] | undefined): boolean {
  const up = crumb?.at(-2);
  return up !== undefined && up.select !== null;
}

/** The Back button's name: the level it goes up to. */
function backLabel(crumb: readonly InspectorCrumb[] | undefined): string {
  const up = crumb?.at(-2);
  return up === undefined || up.select === null
    ? "Back to the list"
    : `Back to ${up.label}`;
}

/**
 * The dock drawn from `model` (null: hidden), folded to its head or not,
 * its position disclosure open or not. Drawn again only when one of them
 * changed - when only the ground under the selection did (it loads and
 * refines while the view shows, and the shell draws 5 times a second),
 * just its "Put on the ground" is updated in place - and never from
 * inside a draw (`inspectorDrawing`); the
 * control that had the focus has it again after a draw, with text typed
 * in it and not yet committed. `panel`, the selected item's kind's own
 * part (`../kind-panels/kind-panel.ts`), is drawn in its places: its
 * title in the head (else the head's own), its buttons before the fold,
 * its kept node (a long text's writer) under the head, staying in the
 * page while the next draw shows it too, and its parts after the item's
 * fields.
 */
export function drawInspector(
  dock: {
    readonly root: HTMLElement;
    readonly head: HTMLElement;
    readonly body: HTMLElement;
  },
  model: InspectorModel | null,
  state: InspectorState,
  pictures: ShellPictures,
  panel: KindPanelDraw | null = null,
): void {
  if (drawing.has(dock.root)) return;
  const key = JSON.stringify([
    model === null ? null : { ...model, groundOffM: null, offGround: null },
    state,
    panel === null ? null : [panel.key, panel.kept !== null],
  ]);
  if (lastDrawn.get(dock.root) === key) {
    if (model !== null) groundInPlace(dock.body, model);
    return;
  }
  drawing.add(dock.root);
  try {
    lastDrawn.set(dock.root, key);
    const kept = focusIn(dock.root);
    drawDock(dock, model, state, pictures, panel);
    focusAgain(dock.root, kept);
  } finally {
    drawing.delete(dock.root);
  }
}

/** A story's or its step's pill on its place's line (`story-check`): "Story
 *  valid", or how many of the Problems tab's rows the story has
 *  (`InspectorModel` `check`); none for anything else. */
function storyPill(model: InspectorModel): HTMLElement[] {
  if (
    model.kind !== "story" &&
    model.kind !== "storyEntry" &&
    model.kind !== "storyStep"
  ) {
    return [];
  }
  const n = model.check.length;
  const pill = el("button", n === 0 ? "vpill" : "vpill bad");
  pill.type = "button";
  pill.dataset["act"] = "story-check";
  pill.title =
    n === 0
      ? "Every path of the story can reach the end"
      : "Show what needs fixing";
  pill.append(
    shellIcon(n === 0 ? "check" : "problems"),
    el(
      "span",
      "",
      n === 0 ? "Story valid" : `${String(n)} problem${n === 1 ? "" : "s"}`,
    ),
  );
  return [pill];
}

/** The head's title: its kind's panel's or a story's name to type, else
 *  the title in words (a station's name and a pin's text are typed in
 *  their labelled fields in the body). */
function headTitle(
  model: InspectorModel,
  panel: KindPanelDraw | null,
): HTMLElement {
  const own = panel?.title() ?? null;
  if (own !== null) return own;
  if (model.kind === "story") {
    const input = typed("story-title", model.title, "ttlin");
    input.setAttribute("aria-label", "Name of the story");
    input.title = "The story's name (Enter keeps it)";
    return input;
  }
  if (model.kind === "item" && model.text !== null) {
    // Typed in the body's text area (`pinTextParts`): named here as
    // text, on one line.
    const shown = oneLine(model.text);
    const title = el("span", "ttl", shown);
    title.title = shown;
    return title;
  }
  const title = el("span", "ttl", model.title);
  title.title = model.title;
  return title;
}

/** A typed story name's count against its cap, counted as it is typed,
 *  or null when the head offers no story name to type. (A pin's text is
 *  counted under its text area, `pinTextParts`.) */
function storyNameCount(
  model: InspectorModel,
  head: HTMLElement,
): HTMLElement | null {
  if (model.kind !== "story") return null;
  if (!(head instanceof HTMLInputElement) || head.readOnly) return null;
  const out = el("output", "note pad");
  out.id = PIN_COUNT_ID;
  head.setAttribute("aria-describedby", PIN_COUNT_ID);
  const { max, unit } = TOUR_STORY_TITLE_RULE;
  wireTextCounter(head, out, max, unit);
  return out;
}

/** What the head shows of `model`: its look (the icon's style class)
 *  and its icon. A block's are its kind's look (`KIND_EDIT`). */
function headLook(model: InspectorModel): {
  readonly look: string;
  readonly icon: ShellIcon;
} {
  switch (model.kind) {
    case "item": {
      const { look } = KIND_EDIT[model.itemKind];
      return { look, icon: look };
    }
    case "storyEntry":
      return { look: model.rowKind, icon: model.rowKind };
    case "storyStep":
      return { look: model.stepKind, icon: model.stepKind };
    case "station":
    case "stationTexts":
      return { look: "station", icon: "station" };
    case "folder":
      return { look: "fold", icon: "folder" };
    case "story":
      return { look: "story", icon: "storyOpen" };
    case "code":
      return { look: "code", icon: "qr" };
  }
}

/** A station's item's or story's moves within its station: Earlier and
 *  Later beside its place (as a station's are), and a "Move" button per
 *  list it may go into (`move-to:<list>`) and a picker of the other
 *  stations it may go onto (`data-move-station`); none for a code or a
 *  station. */
function moveParts(model: InspectorModel, sub: HTMLElement): HTMLElement[] {
  const moves = "moves" in model ? model.moves : undefined;
  if (moves === undefined) return [];
  const { step, targets } = moves;
  if (step !== null) {
    const where = model.kind === "story" ? "among the stories" : "in the story";
    const earlier = iconButton("earlier", `Earlier ${where}`, "earlier");
    earlier.disabled = !step.earlier;
    const later = iconButton("later", `Later ${where}`, "later");
    later.disabled = !step.later;
    sub.append(el("span", "sp"), earlier, later);
  }
  const parts: HTMLElement[] = [];
  if (targets.length > 0) {
    parts.push(
      actions(
        targets.map((t) =>
          action(
            `move-to:${t.list}`,
            t.list === FREE_LIST ? "station" : "story",
            t.label,
          ),
        ),
      ),
    );
  }
  if (moves.stations.length > 0) parts.push(stationPicker(moves.stations));
  return parts;
}

/** The words of the station picker's first, unchosen line. */
const MOVE_TO_STATION = "Move to station…";

/** The inspector's Move to station: a native picker of the other stations
 *  the item may go onto (a finger's list on a phone, the arrow keys on a
 *  desktop), `data-move-station`; choosing one moves it there. */
function stationPicker(
  stations: readonly { readonly id: string; readonly label: string }[],
): HTMLElement {
  const box = el("div", "acts move-station");
  box.append(shellIcon("station"));
  const select = el("select", "move-station-pick");
  select.dataset["moveStation"] = "";
  select.setAttribute("aria-label", "Move to station");
  const first = new Option(MOVE_TO_STATION, "", true, true);
  first.disabled = true;
  select.append(first, ...stations.map((st) => new Option(st.label, st.id)));
  box.append(select);
  return box;
}

/** The dock's parts for `model`, the station's commands beside `sub`. */
function partsOf(
  model: InspectorModel,
  state: InspectorState,
  pictures: ShellPictures,
  sub: HTMLElement,
  panel: KindPanelDraw | null,
): HTMLElement[] {
  switch (model.kind) {
    case "station":
      return stationParts(model, state, pictures, sub);
    case "stationTexts":
      return stationTextsParts(model);
    case "item":
      return itemParts(model, state, panel);
    case "folder":
      return folderParts(model);
    case "story":
      return storyParts(model, state);
    case "storyEntry":
      return storyEntryParts(model);
    case "storyStep":
      return storyStepParts(model);
    default:
      return codeParts(model, state);
  }
}

function drawDock(
  dock: {
    readonly root: HTMLElement;
    readonly head: HTMLElement;
    readonly body: HTMLElement;
  },
  model: InspectorModel | null,
  state: InspectorState,
  pictures: ShellPictures,
  panel: KindPanelDraw | null,
): void {
  dock.root.hidden = model === null;
  if (model === null) {
    dock.head.replaceChildren();
    dock.body.replaceChildren();
    return;
  }
  dock.root.classList.toggle("collapsed", state.folded);
  const { look, icon: drawn } = headLook(model);
  const icon = el("span", `hic ic ${look}`);
  icon.append(shellIcon(drawn));
  const head = headTitle(model, panel);
  const count = storyNameCount(model, head);
  const back = iconButton("right", backLabel(state.crumb), "back");
  // Up to a level (not to the list, which Deselect already is): shown on
  // every layout, where Back to the list is a phone's alone.
  const goesUp = backGoesUp(state.crumb);
  back.classList.toggle("up", goesUp);
  const docked = state.dockless !== true;
  dock.head.replaceChildren(
    ...(docked || goesUp ? [back] : []),
    icon,
    head,
    ...(panel?.head() ?? []),
    ...(docked
      ? [
          iconButton(
            state.folded ? "down" : "up",
            state.folded ? "Show the details" : "Collapse the details",
            "fold",
          ),
        ]
      : []),
    iconButton("close", docked ? "Deselect (Esc)" : "Close", "close"),
  );
  const sub = el("div", "sub");
  sub.append(el("span", "", model.sub), ...storyPill(model));
  const parts = [
    ...partsOf(model, state, pictures, sub, panel),
    ...moveParts(model, sub),
    ...(model.file === undefined ? [] : [fileFieldPart(model.file)]),
    ...storyFoot(model),
  ];
  const before = [
    ...(state.crumb === undefined ? [] : [crumbNav(state.crumb)]),
    sub,
    ...(count === null ? [] : [count]),
  ];
  placeAround(dock.body, before, panel?.kept ?? null, parts);
}

/** `body` holding `before`, `middle` and `after` in that order. A
 *  `middle` already in it stays in the page (only the nodes around it
 *  change), so a text area in it keeps its focus and its undo. */
function placeAround(
  body: HTMLElement,
  before: readonly HTMLElement[],
  middle: HTMLElement | null,
  after: readonly HTMLElement[],
): void {
  if (middle === null || middle.parentNode !== body) {
    body.replaceChildren(
      ...before,
      ...(middle === null ? [] : [middle]),
      ...after,
    );
    return;
  }
  for (const node of [...body.childNodes]) {
    if (node !== middle) node.remove();
  }
  for (const node of before) body.insertBefore(node, middle);
  body.append(...after);
}
