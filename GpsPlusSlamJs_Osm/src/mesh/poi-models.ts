/**
 * A procedural low-polygon model for each of the fifty most common POI kinds.
 *
 * WHY IT IS FIFTY. The sheet has ~700 rows, so these are the fifty most common
 * by the sheet's own `Count` column. The ranking is checked over the captured
 * counts in `scripts/poi-usage-counts.test.mjs`; the shapes are here.
 *
 * WHAT MAKES THESE "BESPOKE" RATHER THAN A SHAPE FAMILY. Covering fifty values
 * with ~12 parametrised primitives was rejected, because it would make a bench
 * and a park seat the same shape at different sizes. Each entry below is its
 * OWN composition: a picnic table is a slab with two benches beside it, a fuel
 * station is a canopy over a pump, a post box is a rounded pillar. They share
 * primitives the way buildings share an extruder.
 *
 * REAL-WORLD DIMENSIONS ARE THE POINT, not decoration. `POI_HEIGHT_M = 6` used
 * to apply to every marker, so a bench and a hospital entrance were the same 6 m
 * orange cone. Scale is most of what makes a bench read as a bench, and it is
 * per KIND rather than per instance — which is why it is baked into the geometry
 * and the consumer places an instance with a translation alone.
 *
 * COLOURS ARE MUTED ON PURPOSE. The affordance heat ramp owns the loud end of
 * the palette and must stay the loudest thing on screen (the scene is already
 * close to too colourful). These are material colours — timber, galvanised
 * steel, painted metal, stone — not category codes.
 *
 * @see poi-models.ts.md
 */

import { mergeMeshes } from "./extrude.js";
import type { MeshData } from "./mesh-data.js";
import {
  box,
  composed,
  fittedSymbol,
  groundedMesh,
  liftedMesh,
  POI_COLUMN_HEIGHT_M,
  poiColumn,
  prism,
  scaledToHeight,
} from "./poi-primitives.js";
import { A_SYMBOLS } from "./poi-symbols-a.js";
import { B_SYMBOLS, D_SYMBOLS, E_SYMBOLS } from "./poi-symbols-bde.js";
import { C_PROPS, C_SYMBOLS } from "./poi-symbols-c.js";
import { D_VARIANTS } from "./poi-variants-d.js";
import { G_VARIANTS } from "./poi-variants-g.js";
import { H_VARIANTS } from "./poi-variants-hybrid.js";
import { L_VARIANTS } from "./poi-variants-l.js";
import { M_VARIANTS } from "./poi-variants-m.js";
import { P_VARIANTS } from "./poi-variants-p.js";

/** One kind's model: its geometry, its footprint and how it is coloured. */
export interface PoiModel {
  /** `key=value`, the same form `poiKind` returns. */
  readonly kind: string;
  /** Packed `0xrrggbb`. */
  readonly colour: number;
  /**
   * Overall height, metres.
   *
   * DERIVED from the built mesh, never declared. Twenty-five of the fifty
   * models disagreed with a hand-written figure on the first run — an awning
   * two centimetres above the roof, a spire counted twice — and every one of
   * those was a second source of truth for how tall the thing is. Measuring the
   * geometry makes the disagreement unrepresentable instead of caught.
   */
  readonly heightM: number;
  /** Built once, shared by every instance of this kind. */
  readonly mesh: MeshData;
  /**
   * The symbol ALONE, without the column, for a family-S marker.
   *
   * `undefined` for family L — a bench has no symbol and no column; it is the
   * thing itself at real-world size.
   *
   * WHY BOTH FORMS ARE STORED. `mesh` keeps its current meaning, so the
   * renderer is untouched during the largest port attempted here;
   * `poi-hosts.ts` reads this field to float a symbol over a building's roof
   * rather than changing how markers are drawn. It is also what makes "a symbol
   * stands alone" TESTABLE: the contract can assert a symbol has geometry and a
   * bounding box that does not depend on the column, which is impossible if
   * only the merged form exists.
   *
   * **The symbol's own base is at `y = 0`**, not at the column top. It is
   * positioned by whoever draws it — on the column in `mesh`, over a roof by
   * `poi-hosts.ts` — and a geometry that baked in one of those could not
   * serve the other.
   *
   * Accepted cost: the column geometry is duplicated across every family-S
   * model. Negligible in bytes, and the alternative — one shared instanced
   * column for the whole city — breaks the one-mesh-per-marker assumption in
   * bucketing, `poiMarkerPosition` and the pick table. It stays available later
   * as a pure optimisation.
   */
  readonly symbol?: MeshData;
}

/**
 * The one house colour with no equivalent among our material names.
 *
 * The rest of the house palette is reachable through the repointed constants
 * below — `TIMBER` is `woodMid`, `DARK_STEEL` is `metalDark`, `STONE` is
 * `stoneLight` — so only the second stone tone needs a name of its own. Two
 * names for one value is how a palette starts drifting.
 */
const STONE_MID = 0x6e7b85;

/*
 * The house accents (`MUSTARD`, `COPPER`, `WATER_BRIGHT`) were REMOVED when the
 * gallery's winners were adopted.
 *
 * They existed for the house-style rebuild's post box, memorial and drinking fountain —
 * three models since replaced by `B` and `D` ports, which carry their own colours
 * through `adopted()`. Nothing referenced them afterwards. Noted rather than silently
 * deleted because the rule that put them here still stands: the palette budget is
 * nearly spent, so an accent is added only when a model that was liked actually uses
 * it, never speculatively.
 */

/**
 * The material palette, REPOINTED AT THE HOUSE VALUES.
 *
 * These names are ours and the values are now `poi-markers-gallery (2)`'s. The
 * rename rather than a redesign is the point: our constants were already the
 * same materials by name — timber, steel, stone, water — so pointing each at
 * its house equivalent moves all FIFTY models onto one palette in one edit,
 * including the sixteen the rebuild leaves alone geometrically.
 *
 * **WHY ALL FIFTY AND NOT JUST THE REBUILT 34.** Copying each model from its
 * own source was rejected precisely to avoid "five palettes and five
 * primitive libraries in one scene", and leaving sixteen kinds on the old
 * constants would have reintroduced two of them for the whole duration of the
 * rebuild — in the gallery that is the surface for judging every model
 * against its source.
 *
 * **Accepted cost:** the sixteen untouched kinds change colour without
 * individual judgement. A few may have been deliberately tuned away from their
 * material default, so `/gallery.html` is worth one look for a kind that now
 * reads wrong.
 *
 * sRGB hex, as three's `Color` and our `MeshBuilder.paint` both read it. Do NOT
 * convert these to linear.
 */
const TIMBER = 0x8a6a4f;
const STEEL = 0xa6adb2;
const DARK_STEEL = 0x5a6167;
const PAINT_RED = 0xa8543f;
const PAINT_BLUE = 0x55697c;
const PAINT_GREEN = 0x9baf8e;
const STONE = 0x8894a0;
// `GLASS` (0x2b3540) LEFT WITH BATCH A. It coloured `clinic` and `doctors`,
// both of which are now symbols carrying their source's own palette. Removed
// rather than kept "in case", by the same rule that removed the house accents:
// the palette budget is nearly spent, so a colour earns its place by being
// used.
const WATER = 0x17878a;
const ASPHALT = 0xa99e8c;
const SAND = 0xc4b9a6;

/**
 * The highest point of a mesh, metres.
 *
 * One helper rather than the same three-line loop in both builders below —
 * `heightM` is DERIVED for every model, however the geometry arrived, and two
 * copies of the derivation is two places for it to stop agreeing.
 */
function peakOf(mesh: MeshData): number {
  let peak = 0;
  for (let i = 1; i < mesh.positions.length; i += 3) {
    peak = Math.max(peak, mesh.positions[i] as number);
  }
  return peak;
}

/**
 * The marker for the ~650 kinds with no model of their own.
 *
 * THE COLUMN WITH NO SYMBOL ON IT — the same 1.605 m stand every family-S
 * marker uses, plus a plain neutral cap where a symbol would go. It says "there
 * is something here and we do not know what", in the family's own vocabulary.
 *
 * WHY THE PORT HAD TO FIX THIS. It was a 6 m orange cone, which was reasonable
 * when markers were 3-15 m volumes. With every known kind now at ~2.5 m, the
 * marker meaning "unknown" would be **2.4x taller than every marker that
 * knows** — and it is the single most numerous marker in the scene, ~650 kinds
 * against 50.
 *
 * A CAP RATHER THAN A BARE COLUMN, deliberately: a bare column is
 * indistinguishable from a family-S marker whose symbol failed to build, which
 * turns a rendering failure into something that looks intentional. The cap says
 * "no symbol for this kind" instead of "no symbol".
 *
 * **Accepted cost, stated rather than discovered:** the loud orange cone is how
 * unmapped density currently reads at a glance, and a quiet cap gives that up.
 * If that turns out to matter, the answer is the cap's COLOUR, not its height —
 * going back to 6 m would restore exactly the problem this fixes.
 *
 * `kind` is the empty string, which is the same key `mesh-layers.ts` already
 * buckets the long tail under.
 */
export const POI_FALLBACK_MODEL: PoiModel = (() => {
  const mesh = composed((b) => {
    poiColumn(b);
    // A squat drum in the symbol slot: unmistakably part of the family and
    // unmistakably not carrying anything.
    b.paint(STEEL);
    prism(b, 0.19, 0.16, 0.28, 10, POI_COLUMN_HEIGHT_M);
  });
  return { kind: "", colour: STEEL, heightM: peakOf(mesh), mesh };
})();

/** Every model, in ranking order. Built once at module load. */
function models(): PoiModel[] {
  const model = (
    kind: string,
    colour: number,
    build: Parameters<typeof composed>[0],
  ): PoiModel => {
    const mesh = composed(build);
    return { kind, colour, heightM: peakOf(mesh), mesh };
  };

  /**
   * A model ported from one of the gallery prototypes.
   *
   * 51 candidate models were compared with the 50 shipped ones, with a winner
   * for 31 kinds; 29 of those winners were not the incumbent. These are those 29.
   * The provenance letter is the source file the shape came from — see each
   * `poi-variants-*.ts`.
   *
   * GROUND FIRST, THEN SCALE, and the order is not cosmetic. `scaledToHeight`
   * scales about the origin and assumes the base is already there, so scaling an
   * un-grounded mesh multiplies its negative dip along with its height.
   *
   * WHY A TARGET HEIGHT IS PASSED AT ALL, when every other model derives its
   * own. The prototypes are dioramas: every kind was drawn to one display
   * envelope whatever the thing really is, so `D`'s place_of_worship is ~1.9 m
   * where a church is 12 m. The shape is right and the scale is not, so it is
   * scaled uniformly to a real-world height. `heightM` is still MEASURED from
   * the built mesh — the target is declared, the height is not.
   */
  const adopted = (
    kind: string,
    colour: number,
    variants: ReadonlyMap<string, () => MeshData>,
    targetHeightM: number,
  ): PoiModel => {
    const build = variants.get(kind);
    if (build === undefined) {
      throw new Error(`no ported variant builds "${kind}"`);
    }
    const mesh = scaledToHeight(groundedMesh(build()), targetHeightM);
    return { kind, colour, heightM: peakOf(mesh), mesh };
  };

  /**
   * A FAMILY-S marker: the shared column with a symbol standing on it.
   *
   * `build` draws the symbol alone, at whatever size and datum its source
   * author used. This does the three things that turn that into a marker, and
   * the ORDER is load-bearing:
   *
   *  1. `fittedSymbol` recentres it, floors it and scales it into the shared
   *     0.9 x 1.1 m envelope — reproducing what every one of the five galleries
   *     does before drawing, which is why the result is the thing that was
   *     actually picked rather than the raw authored geometry.
   *  2. The fitted symbol is kept as `symbol`, base at zero, so
   *     `poi-hosts.ts` can float it over a roof.
   *  3. `mesh` is the column plus that same symbol lifted onto it — the SAME
   *     geometry, not a second authoring of it.
   *
   * `heightM` is still MEASURED from the merged mesh, exactly as every other
   * model's is. The envelope declares a ceiling; the height is derived, and
   * `poi-models.contract.test.ts` asserts the two agree.
   */
  const symbolModel = (
    kind: string,
    colour: number,
    build: Parameters<typeof composed>[0],
  ): PoiModel => {
    const symbol = fittedSymbol(composed(build));
    const mesh = mergeMeshes([
      composed((b) => poiColumn(b)),
      liftedMesh(symbol, POI_COLUMN_HEIGHT_M),
    ]);
    return { kind, colour, heightM: peakOf(mesh), mesh, symbol };
  };

  /**
   * A family-S marker whose symbol comes from one of the ported source maps.
   *
   * **Throws when the kind is absent**, rather than falling back. A silently
   * missing symbol is a marker that quietly reverts to the generic pin, which
   * looks like a data gap rather than a build error — the silent-absence failure
   * this package keeps meeting. The registry is built at module load, so this
   * fails at import time and names the kind.
   */
  const symbolFrom = (
    kind: string,
    colour: number,
    symbols: ReadonlyMap<string, Parameters<typeof composed>[0]>,
  ): PoiModel => {
    const build = symbols.get(kind);
    if (build === undefined) {
      throw new Error(`no ported symbol builds "${kind}"`);
    }
    return symbolModel(kind, colour, build);
  };

  /** A symbol's shape at real-world height on the ground, without the column. */
  const standing = (
    kind: string,
    colour: number,
    symbols: ReadonlyMap<string, Parameters<typeof composed>[0]>,
    heightM: number,
  ): PoiModel => {
    const build = symbols.get(kind);
    if (build === undefined) {
      throw new Error(`no ported symbol builds "${kind}"`);
    }
    const mesh = scaledToHeight(groundedMesh(composed(build)), heightM);
    return { kind, colour, heightM: peakOf(mesh), mesh };
  };

  /**
   * A FAMILY-L model whose geometry is ported, at the source's real-world size.
   *
   * The counterpart of `symbolFrom` for three kinds: a gallery's re-drawing of a
   * marker we already shipped was preferred, but a bench is still a bench — it
   * keeps its real-world scale and gets no column, no envelope and no `symbol`.
   *
   * **No target height and no scaling**, unlike `adopted()`. Those prototypes
   * were dioramas drawn to one display envelope; a reference row is drawn at
   * true size already, so scaling it would be correcting something that is not
   * wrong.
   */
  const propFrom = (
    kind: string,
    colour: number,
    props: ReadonlyMap<string, Parameters<typeof composed>[0]>,
  ): PoiModel => {
    const build = props.get(kind);
    if (build === undefined) {
      throw new Error(`no ported prop builds "${kind}"`);
    }
    // GROUNDED, and this is not defensive — C's bench legs are boxes of height
    // 0.45 centred at 0.22, so they reach 5 mm BELOW zero. Invisible in a
    // gallery that draws them on a pad, and half a centimetre of buried leg in
    // the scene. The same defect the last port met with D's picnic-table
    // A-frames, caught the same way: by the contract test.
    const mesh = groundedMesh(composed(build));
    return { kind, colour, heightM: peakOf(mesh), mesh };
  };

  return [
    // 1 — a marked bay with a low kerb, not a building.
    model("amenity=parking", ASPHALT, (b) => {
      box(b, 5, 0.1, 2.5);
      box(b, 5, 0.12, 0.12, 0, 0, 1.25);
    }),
    // 2 — a pitch: a flat playing surface with a goal at one end.
    adopted("leisure=pitch", PAINT_GREEN, M_VARIANTS, 2.4200000762939453),
    // 3 — THE BENCH the notes name, REBUILT IN THE HOUSE STYLE.
    //
    // SOURCE: `poi-markers-gallery (2)`'s `k_bench` — the only kind in the
    // rebuild list with a stated winner, and the model to study first when
    // learning the vocabulary.
    //
    // WHAT WAS STRIPPED: its `plinth(p, 1.56, 0.62)` and the `PL_H` offset on
    // every part. Models keep real-world scale, so the bench stands on the
    // ground rather than on a 9 cm display slab. Nothing else changed.
    //
    // WHAT WAS CONVERTED: the prototype's `y` is a box CENTRE (three's
    // `BoxGeometry` is centred); our `box` takes a BASE. Every `y` below is
    // therefore the source's minus half its height — the one transformation
    // that had to be applied by hand, and the one to check first if this looks
    // wrong.
    //
    // Three slats, not one slab: the slatting IS the detail, and the previous
    // model (a `slabOnLegs` plus one backrest box) read as a plinth.
    propFrom("amenity=bench", TIMBER, C_PROPS),
    // 4 — a pool: water inset in a surround.
    model("leisure=swimming_pool", WATER, (b) => {
      box(b, 6, 0.2, 3, 0);
      box(b, 5.4, 0.06, 2.4, 0.2);
    }),
    // 5 — one bay, painted.
    model("amenity=parking_space", ASPHALT, (b) => {
      box(b, 5, 0.08, 2.5);
    }),
    // 6 — a church: a hut with a tower and a spire.
    symbolFrom("amenity=place_of_worship", STONE, C_SYMBOLS),
    // 7 — a restaurant: a shopfront with an awning and a table outside.
    symbolFrom("amenity=restaurant", STEEL, A_SYMBOLS),
    // 8 — a school: a long two-storey block with a flat roof.
    symbolFrom("amenity=school", STONE, B_SYMBOLS),
    // 9 — a park: a tree over a lawn.
    adopted("leisure=park", PAINT_GREEN, H_VARIANTS, 4.559999942779541),
    // 10 — an information board on two posts.
    // REBUILT. SOURCE: `k_information`, and **the first model to use the
    // rotation primitive** — its whole board is `rx: -0.14`, and an
    // information board that is not tilted back is a fence panel.
    //
    // `pushTransform` rotates about the part's OWN origin and then offsets, so
    // the board's centre is given as the offset and its geometry is built
    // around zero. That is why the boxes below are at base `-h/2` rather than
    // at their final height.
    adopted("tourism=information", 0x6b4e3d, D_VARIANTS, 1.3049999475479126),
    // 11 — a garden: a bed edged in stone, with a shrub.
    symbolFrom("leisure=garden", PAINT_GREEN, A_SYMBOLS),
    // 12 — a playground: a slide platform with a ladder.
    adopted("leisure=playground", PAINT_BLUE, D_VARIANTS, 2.7200000286102295),
    // 13 — THE WASTE BASKET the notes name: a tapered bin on a post.
    // REBUILT. SOURCE: `k_waste_basket`. The rebuild list has this
    // under G; the house file's version is taken because it has one.
    //
    // NOTE THE ARGUMENT ORDER, which is the trap in every `cyl` port: three's
    // `CylinderGeometry(radiusTop, radiusBottom, ...)` puts the TOP first and
    // our `prism(bottomRadius, topRadius, ...)` puts the bottom first. A bin
    // that tapers the wrong way still looks like a bin, so nothing catches it.
    adopted("amenity=waste_basket", STEEL, G_VARIANTS, 0.9024999737739563),
    // 14 — a fuel station: a canopy over a pump.
    adopted("amenity=fuel", STEEL, D_VARIANTS, 5),
    // 15 — bicycle parking: a row of hoops.
    adopted("amenity=bicycle_parking", STEEL, M_VARIANTS, 0.8100000023841858),
    // 16 — a cafe: a small shopfront with a parasol.
    symbolFrom("amenity=cafe", TIMBER, C_SYMBOLS),
    // 17 — fast food: a boxy unit with a service window and a sign.
    symbolFrom("amenity=fast_food", PAINT_RED, C_SYMBOLS),
    // 18 — a shelter: an open roof on four posts, with a bench in it.
    adopted("amenity=shelter", TIMBER, L_VARIANTS, 2.5),
    // 19 — a hotel: a tall block with a marked entrance canopy.
    symbolFrom("tourism=hotel", TIMBER, A_SYMBOLS),
    // 20 — a bank: a stone block with a portico.
    symbolFrom("amenity=bank", STONE, B_SYMBOLS),
    // 21 — toilets: a small block with two doors.
    symbolFrom("amenity=toilets", PAINT_BLUE, C_SYMBOLS),
    // 22 — recycling: three containers side by side.
    adopted("amenity=recycling", PAINT_GREEN, D_VARIANTS, 1.399999976158142),
    // 23 — a pharmacy: a shopfront with a cross above it.
    symbolFrom("amenity=pharmacy", PAINT_RED, A_SYMBOLS),
    // 24 — a post box: a rounded pillar with a slot hood.
    // REBUILT. SOURCE: `k_post_box`. The rebuild list has it under B; the
    // house file's is taken, which has one.
    symbolFrom("amenity=post_box", PAINT_RED, E_SYMBOLS),
    // 25 — a memorial: a plinth carrying a stele.
    // REBUILT. SOURCE: `k_memorial`. A stepped base, a stele, an inscribed
    // plate and a verdigris cap — where the old model was three plain boxes.
    adopted("historic=memorial", STONE, D_VARIANTS, 1.1200000047683716),
    // 26 — a kindergarten: a low bright block with a pitched roof.
    symbolFrom("amenity=kindergarten", PAINT_BLUE, C_SYMBOLS),
    // 27 — drinking water: a fountain bowl on a column.
    // REBUILT. SOURCE: `k_drinking_water`. The rebuild list has it under D (as
    // the typo'd `drinking_walter`); the house file's version is taken.
    adopted("amenity=drinking_water", STONE, D_VARIANTS, 1.024999976158142),
    // 28 — a picnic table: a table slab with a bench each side.
    propFrom("leisure=picnic_table", TIMBER, C_PROPS),
    // 29 — a sports centre: a wide hall with a curved-looking roof band.
    symbolFrom("leisure=sports_centre", STEEL, B_SYMBOLS),
    // 30 — an attraction: a plinth with a marker obelisk.
    symbolFrom("tourism=attraction", PAINT_RED, C_SYMBOLS),
    // 31 — artwork: an irregular sculpture on a base.
    adopted("tourism=artwork", DARK_STEEL, P_VARIANTS, 3.049999952316284),
    // 32 — a vending machine: a cabinet with a front panel.
    adopted(
      "amenity=vending_machine",
      PAINT_BLUE,
      D_VARIANTS,
      1.7999999523162842,
    ),
    // 33 — a bar: a shopfront with a projecting sign.
    symbolFrom("amenity=bar", DARK_STEEL, D_SYMBOLS),
    // 34 — a hunting stand: a raised box on four tall legs, with a ladder.
    adopted("amenity=hunting_stand", TIMBER, L_VARIANTS, 4.5),
    // 35 — a viewpoint: a railing on a small platform.
    adopted("tourism=viewpoint", STEEL, L_VARIANTS, 1.1299999952316284),
    // 36 — a hospital: a block with a cross and an ambulance canopy.
    symbolFrom("amenity=hospital", PAINT_RED, C_SYMBOLS),
    // 37 — an ATM: a wall unit on a short pedestal.
    symbolFrom("amenity=atm", PAINT_GREEN, A_SYMBOLS),
    // 38 — a post office: a block with a horizontal sign band.
    symbolFrom("amenity=post_office", PAINT_RED, B_SYMBOLS),
    // 39 — waste disposal: a large skip, tapered.
    adopted("amenity=waste_disposal", DARK_STEEL, L_VARIANTS, 1.5),
    // 40 — a pub: a hut with a hanging sign on a bracket.
    symbolFrom("amenity=pub", TIMBER, A_SYMBOLS),
    // 41 — a graveyard: headstones on grass.
    adopted("amenity=grave_yard", STONE, D_VARIANTS, 0.86 * 3),
    // 42 — a clinic: a small block with an entrance canopy and a sign.
    symbolFrom("amenity=clinic", STEEL, A_SYMBOLS),
    // 43 — an archaeological site: broken column stubs on a base.
    adopted(
      "historic=archaeological_site",
      SAND,
      M_VARIANTS,
      1.600000023841858,
    ),
    // 44 — a guest house: a house with a dormer.
    symbolFrom("tourism=guest_house", PAINT_GREEN, A_SYMBOLS),
    // 45 — a wayside cross: a cross on a stepped base.
    // REBUILT IN THE HOUSE STYLE.
    //
    // SOURCE: `poi-markers-gallery (2)`'s `k_wayside_cross`. The rebuild list has
    // this kind under D and L; the tie goes to L, whose vocabulary is
    // the one being adopted.
    //
    // Plinth stripped and every `y` converted from the source's box CENTRE to
    // our BASE. This one ports EXACTLY — it is pure boxes with no rotated
    // parts, which is why it went in the first batch.
    //
    // The stepped base and the two-tone stone are the detail the old model had
    // none of: it was four boxes in one colour, which reads as a signpost.
    model("historic=wayside_cross", STONE, (b) => {
      // A two-step stone base, darker than the shaft above it.
      b.paint(STONE_MID);
      box(b, 0.46, 0.09, 0.38, 0);
      box(b, 0.34, 0.08, 0.28, 0.09);
      // The pedestal, the shaft and the cross-arm, in lighter stone.
      b.paint(STONE);
      box(b, 0.17, 0.32, 0.15, 0.17);
      box(b, 0.13, 0.72, 0.12, 0.49);
      box(b, 0.44, 0.13, 0.12, 0.955);
      // The capstone, back to the darker stone.
      b.paint(STONE_MID);
      box(b, 0.15, 0.05, 0.13, 1.21);
    }),
    // 46 — `historic=yes`, unspecified: a plain marker stone. Deliberately
    // featureless, because the tag itself says nothing more than "old".
    symbolFrom("historic=yes", STONE, A_SYMBOLS),
    // 47 — a fountain: a two-tier basin on the ground, 2.4 m across. A jet
    // starts on the axis at `heightM`, the upper water surface.
    standing("amenity=fountain", STONE, A_SYMBOLS, 1.16),
    // 48 — a parking entrance: a ramp mouth with a headroom bar.
    adopted(
      "amenity=parking_entrance",
      ASPHALT,
      L_VARIANTS,
      2.5999999046325684,
    ),
    // 49 — a doctors' surgery: a house-scale block with a plaque.
    symbolFrom("amenity=doctors", DARK_STEEL, A_SYMBOLS),
    // 50 — a community centre: a wide hall with a canopy along its front.
    symbolFrom("amenity=community_centre", TIMBER, C_SYMBOLS),
  ];
}

/**
 * Kinds whose orientation is MEANINGFUL, so the per-instance yaw must not
 * touch them.
 *
 * Every entry is a flat ground marking — a painted bay, a playing surface, a
 * pool, a ramp mouth. These read as aligned to something real (a kerb, a
 * street, a building line), so a random spin reads as a defect rather than as
 * variety, in a way that a randomly-facing bench does not.
 *
 * AN OPT-OUT LIST RATHER THAN A PER-MODEL FLAG, and the trade is worth stating
 * because the opposite is the obvious design. A required field on all fifty
 * models would force each author to decide, which is the stronger design — but
 * thirty-four of those models were being rewritten, so fifty new declarations
 * would be written twice. The guard instead is a test: every kind named here
 * must exist in {@link POI_MODELS}, so a typo fails rather than silently
 * leaving a car park spinning.
 *
 * **A model added later gets rotation by default.** That is the accepted risk of
 * the opt-out form; if a future model is a ground marking, it belongs here.
 */
export const GROUND_ALIGNED_KINDS: ReadonlySet<string> = new Set([
  "amenity=parking",
  "amenity=parking_space",
  "amenity=parking_entrance",
  "leisure=pitch",
  "leisure=swimming_pool",
]);

/**
 * How many kinds get a model: the most common eligible kinds by worldwide
 * usage. `scripts/poi-usage-counts.test.mjs` checks the registry against a
 * ranking of the captured usage counts.
 */
export const POI_MODEL_LIMIT = 50;

/** Every model, keyed by `key=value`. */
export const POI_MODELS: ReadonlyMap<string, PoiModel> = new Map(
  models().map((entry) => [entry.kind, entry]),
);

/** The model for a POI kind, or `undefined` when it has none. */
export function poiModelFor(kind: string): PoiModel | undefined {
  return POI_MODELS.get(kind);
}
