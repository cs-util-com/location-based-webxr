import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * The landing page's links, read from the static markup.
 *
 * Why these tests matter: the demo hub is the page's whole purpose, and its
 * cards, the GitHub call to action, the FAQ and the legal link are plain
 * `index.html` markup that no script writes. So a parse of the file proves
 * what a browser run proved one slow round-trip at a time, in milliseconds:
 * every demo stays launchable in a new tab, no card repeats a retired claim
 * (a stale "Desktop only" sat on the OSM card for weeks because only the
 * hrefs were checked), and every external link leaves the landing open.
 */

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8")
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, "");

interface Anchor {
  href: string;
  classes: string[];
  target: string | undefined;
  rel: string | undefined;
  inner: string;
}

const attribute = (attrs: string, name: string): string | undefined =>
  new RegExp(`(?<![\\w-])${name}="([^"]*)"`).exec(attrs)?.[1];

const anchors: Anchor[] = [
  ...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/g),
].map(([, attrs = "", inner = ""]) => ({
  href: attribute(attrs, "href") ?? "",
  classes: (attribute(attrs, "class") ?? "").split(/\s+/),
  target: attribute(attrs, "target"),
  rel: attribute(attrs, "rel"),
  inner,
}));

/** The trimmed text of the first `<tag>` inside `inner`, "" when absent. */
const textOf = (inner: string, tag: string): string =>
  new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}\\s*>`)
    .exec(inner)?.[1]
    ?.trim() ?? "";

const card = (href: string): Anchor | undefined =>
  anchors.find((a) => a.classes.includes("demo-card") && a.href === href);

describe("the landing page's static links", () => {
  // Keep in sync with requiredDemoLinks in scripts/build-site.mjs, which only
  // checks that each href exists at deploy time.
  it.each([
    "/starter/",
    "/minimal/",
    "/qr-demo/",
    "/recorder/",
    "/physics/",
    "/wayfinding/",
    "/osm/",
    "/tour/",
    "/tour/edit?start=example",
    "/splat/",
  ])(
    "the %s card opens in a new tab with a title and a description",
    (href) => {
      const found = card(href);
      expect(found, `no demo card for ${href}`).toBeDefined();
      expect(found?.target).toBe("_blank");
      expect(found?.rel).toMatch(/noopener/);
      expect(textOf(found?.inner ?? "", "strong")).not.toBe("");
      expect(textOf(found?.inner ?? "", "small")).not.toBe("");
      expect(found?.inner).not.toContain("Desktop only");
    },
  );

  it("names the two renamed cards for what they are", () => {
    expect(textOf(card("/osm/")?.inner ?? "", "strong")).toBe(
      "OpenStreetMap Demo",
    );
    expect(textOf(card("/tour/")?.inner ?? "", "strong")).toBe(
      "Tour Viewer Demo",
    );
  });

  // Why this test matters: the map opens on the whole Earth, and a card that
  // names only the hex grid hides that from everyone who is not making a game.
  it("says on the map card that the whole Earth can be explored", () => {
    expect(textOf(card("/osm/")?.inner ?? "", "small")).toMatch(
      /whole\s+Earth/,
    );
  });

  // Why this test matters: a visitor without a recording finds nothing to do
  // on the splat page, so the card has to say where the recording comes from.
  it("says on the splat card which app makes the recording", () => {
    expect(textOf(card("/splat/")?.inner ?? "", "small")).toMatch(
      /Recorder\s+App/,
    );
  });

  // Why this test matters: without WebGPU the page refuses, and nobody waits
  // for minutes they were not told of. Both have to be known before the click.
  it("says on the splat card what it needs, how long it takes and what comes out", () => {
    const text = textOf(card("/splat/")?.inner ?? "", "small");
    expect(text).toMatch(/WebGPU/);
    expect(text).toMatch(/12\s+minutes/);
    expect(text).toMatch(/SPZ/);
    expect(text).toMatch(/PLY/);
  });

  it("keeps one GitHub call to action, with the mark, and no separate badge", () => {
    const primary = anchors.filter(
      (a) =>
        a.classes.includes("btn-primary") &&
        a.href === "https://github.com/cs-util-com/location-based-webxr",
    );
    expect(primary).toHaveLength(1);
    expect(primary[0]?.target).toBe("_blank");
    expect(primary[0]?.inner).toContain("<svg");
    expect(anchors.filter((a) => a.classes.includes("github-badge"))).toEqual(
      [],
    );
  });

  it("opens every external link in a new tab, so the landing stays open", () => {
    const external = anchors.filter((a) => a.href.startsWith("https://"));
    expect(external.length).toBeGreaterThan(3);
    for (const link of external) {
      expect(link.target, link.href).toBe("_blank");
      expect(link.rel, link.href).toMatch(/noopener/);
    }
  });

  it("offers five FAQ expanders and the license as a link", () => {
    expect(html.match(/<details>/g)).toHaveLength(5);
    const license = anchors.find((a) => a.classes.includes("faq-link"));
    expect(license?.href).toBe(
      "https://github.com/cs-util-com/location-based-webxr/blob/main/LICENSE",
    );
    expect(license?.target).toBe("_blank");
    expect(license?.rel).toMatch(/noopener/);
  });

  // Why this test matters: the page itself, map tiles and other data come over
  // the network, so an offline promise would be false. Only the positioning
  // needs no cloud. The social card is the text people read before the page.
  it("promises positioning without a cloud, never offline use", () => {
    expect(html).toContain("<h2>Works anywhere. No cloud positioning.</h2>");
    expect(html).toMatch(
      /property="og:description"\s+content="[^"]*No cloud positioning service\./,
    );
    expect(html).not.toMatch(/\boffline\b/i);
  });

  // Why this test matters: a developer looks for the license key in the FAQ.
  // Anywhere else on the page it reads as a hurdle, and a "no signup" line
  // advertises something that each app built on the framework decides itself.
  it("answers the license key question once, as the last FAQ entry", () => {
    const entries = [...html.matchAll(/<details>([\s\S]*?)<\/details>/g)].map(
      ([, inner = ""]) => inner,
    );
    const last = entries.at(-1) ?? "";
    expect(textOf(last, "summary")).toBe("Do I need a license key?");
    const elsewhere = html.replace(last, "");
    expect(elsewhere).not.toMatch(/license\s+key/i);
    expect(html).not.toMatch(/\bsign[-\s]*up\b/i);
  });

  it("links the legal page by its name", () => {
    const legal = anchors.find((a) => a.href === "/legal/");
    expect(legal?.inner.trim()).toBe("Legal notice and privacy");
  });
});
