import { describe, expect, it } from "vitest";

import { CORPUS_SITES, siteById, type CorpusSite } from "./sites.js";

/**
 * WHY THESE TESTS MATTER. This table has two consumers that must never drift
 * apart: the offline fixture suite captures an extract per entry, and the
 * demo's location picker offers the same entries to a human. A site that
 * exists in one and not the other reproduces exactly the condition that
 * produced the cathedral's undetected defect — the demo was only ever looked
 * at in one place, and that place was the only place the tests covered.
 *
 * So the assertions here are about the table being *usable as a key*: unique
 * ids, real coordinates, and a stated reason, because "why is this place in the
 * corpus" is the thing that gets lost first and is unrecoverable afterwards.
 */
describe("CORPUS_SITES", () => {
  it("has the eight sites", () => {
    // MORE THAN ONE, deliberately: the demo had been tested at exactly one
    // spot, which is the condition that let the cathedral's defect stand. A
    // shrinking table is a decision being quietly reversed, so the count is
    // asserted rather than implied.
    //
    // EIGHT, because London is reachable from the picker: without a fixture
    // there, every number for what is seen there comes from somewhere else. The
    // two London picker entries are different shapes, so both are captured.
    expect(CORPUS_SITES).toHaveLength(8);
  });

  it("gives every site a unique id", () => {
    const ids = CORPUS_SITES.map((site) => site.id);
    // A duplicate id would make `siteById` return whichever came first and the
    // fixture capture overwrite one extract with another's data — silently, and
    // in a way that looks like the site simply has odd data.
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("uses ids that are safe as filenames and URL parameters", () => {
    // The id becomes `src/testdata/sites/<id>.json` and is a candidate for a
    // URL parameter. Anything outside this class turns a path into a traversal
    // or a query string into a parse error.
    for (const site of CORPUS_SITES) {
      expect(site.id).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it("places every site at real, in-range coordinates", () => {
    for (const site of CORPUS_SITES) {
      expect(Number.isFinite(site.position.lat)).toBe(true);
      expect(Number.isFinite(site.position.lng)).toBe(true);
      expect(Math.abs(site.position.lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(site.position.lng)).toBeLessThanOrEqual(180);
      // 0,0 is the Gulf of Guinea and is what an unset pair looks like — the
      // same defect `parseStartPosition` guards against in the demo.
      expect(site.position.lat === 0 && site.position.lng === 0).toBe(false);
    }
  });

  it("states why each site is in the corpus", () => {
    for (const site of CORPUS_SITES) {
      expect(site.name.length).toBeGreaterThan(0);
      // The reason is the whole value of the table over a list of coordinates.
      // Without it a later reader cannot tell whether a site may be replaced.
      expect(site.reason.length).toBeGreaterThan(20);
    }
  });

  it("covers each of the eight reasons exactly once", () => {
    // They are a SPREAD, not a sample: each site was chosen for a different way
    // of being awkward. Two sites sharing a trait would mean one kind of
    // awkwardness is untested while the table still looks complete — which is
    // why the two London entries could NOT simply reuse `messy-tagging`, and why
    // adding them was a decision rather than an edit.
    const traits = CORPUS_SITES.map((site) => site.trait).sort();
    expect(traits).toEqual([
      "bridge-structure",
      "coastline",
      "dense-highrise",
      "gated-perimeter",
      "landmark-parts",
      "messy-tagging",
      "non-european-tagging",
      "relief",
    ]);
  });

  it("resolves a site by id and reports an unknown one as undefined", () => {
    const first = CORPUS_SITES[0] as CorpusSite;
    expect(siteById(first.id)).toBe(first);
    // `undefined` rather than a throw: the id may come from a URL, and an
    // unknown one means "fall back to the default", not "the app is broken".
    expect(siteById("nowhere-at-all")).toBeUndefined();
  });

  it("keeps the cathedral, the only site that reproduces the flat-topped towers", () => {
    // The towers were drawn with flat tops, and the cause could not be found
    // without this site's real tags. If it left the table, a return of the
    // defect would go unseen.
    const cathedral = siteById("cologne-cathedral");
    expect(cathedral).toBeDefined();
    expect(cathedral?.trait).toBe("landmark-parts");
  });
});
