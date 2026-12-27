/**
 * How each kind of place looks and what it is called. Every kind has its own
 * outline, its own sign and its own colour, so that colour is never alone.
 * The shapes are drawn in a box of 24 x 24 and used by the canvas and the page.
 */
globalThis.OneKind = (() => {
  /** A star with short points, for the rarest kind. */
  function star(points, outer, inner) {
    const parts = [];
    for (let i = 0; i < points * 2; i++) {
      const angle = (i * Math.PI) / points - Math.PI / 2;
      const reach = i % 2 ? inner : outer;
      const x = (12 + Math.cos(angle) * reach).toFixed(2);
      const y = (12 + Math.sin(angle) * reach).toFixed(2);
      parts.push(`${x} ${y}`);
    }
    return `M${parts.join("L")}Z`;
  }

  const looks = {
    restingArea: {
      color: "#6fd58a",
      one: "a resting area",
      name: "resting area",
      many: "resting areas",
      goodFor: "resting",
      shape: "M12 1a11 11 0 1 1 0 22a11 11 0 1 1 0-22Z",
      sign: "M14.6 5.2a7.2 7.2 0 1 0 4.5 9.6a6 6 0 0 1-4.5-9.6Z",
    },
    questGiver: {
      color: "#93a8ff",
      one: "a quest giver",
      name: "quest giver",
      many: "quest givers",
      goodFor: "a quest giver",
      shape:
        "M5.5 1.5h13a4.5 4.5 0 0 1 4.5 4.5v8a4.5 4.5 0 0 1-4.5 4.5H15L12 23.5L9 18.5H5.5A4.5 4.5 0 0 1 1 14V6a4.5 4.5 0 0 1 4.5-4.5Z",
      sign: "M10.4 4.2h3.2l-.6 7h-2ZM10.5 12.8h3v3h-3Z",
    },
    rareBattle: {
      color: "#f77fdc",
      one: "a rare battle",
      name: "rare battle",
      many: "rare battles",
      goodFor: "a fight",
      shape: star(8, 12, 8.6),
      sign: "M6.2 8l3.2 2.7L12 6.4l2.6 4.3L17.8 8l-1.2 8.4H7.4Z",
    },
    battleArea: {
      color: "#ff7d66",
      one: "a battle area",
      name: "battle area",
      many: "battle areas",
      goodFor: "a fight",
      shape:
        "M12 .8l9.6 3.2v7.4c0 5.8-3.9 9.8-9.6 11.8c-5.700-2-9.600-6-9.600-11.800V4Z",
      sign: "M6.400 5.600l2.400.3l9 9.200l-1.800 1.800l-9.200-9ZM17.600 5.600l-2.400.3l-9 9.200l1.800 1.800l9.200-9Z",
    },
    spawnPoint: {
      color: "#58d6e8",
      one: "a spawn point",
      name: "spawn point",
      many: "spawn points",
      goodFor: "things to appear",
      shape: "M12 .3L23.700 12L12 23.700L.3 12Z",
      sign: "M12 5l1.900 5.100L19 12l-5.100 1.900L12 19l-1.900-5.100L5 12l5.100-1.900Z",
    },
    treasureReward: {
      color: "#ffe27a",
      one: "a treasure",
      name: "treasure",
      many: "treasures",
      goodFor: "hiding a treasure",
      shape:
        "M1.200 9.500A7 7 0 0 1 8.200 2.500h7.600a7 7 0 0 1 7 7v10a2 2 0 0 1-2 2H3.200a2 2 0 0 1-2-2Z",
      sign: "M1.200 10.200h8v2.400h-8ZM14.800 10.200h8v2.400h-8ZM10 8.400h4v6.400h-4Z",
    },
  };

  const INK = "#1a1f2e";

  /** The sign of a kind as inline SVG; `extra` is a class name. */
  function symbol(kind, extra = "") {
    const look = looks[kind];
    return `<svg class="symbol ${extra}" viewBox="-1.500 -1.500 27 27" aria-hidden="true"><path d="${look.shape}" fill="${look.color}" stroke="${INK}" stroke-width="1.500"/><path d="${look.sign}" fill="${INK}"/></svg>`;
  }

  return { INK, looks, symbol };
})();
