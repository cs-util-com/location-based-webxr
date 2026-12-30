# `choice.ts`

**Purpose:** the link's switches for looks that are tried side by side. Each
is a number; 0, or no key, is the shipped look.

- `areas=1..18`: the game areas (`area-looks.ts`)
- `statues=1..4`: monuments and works of art (`statues.ts`)
- `signs=1..4`: shops and restaurants (`signs.ts`)
- `roofdetails=1..3`: small things on roofs (`roof-details.ts`)

**Public API:** `variantsAtBoot(search)` gives a `VariantChoice`,
`NO_VARIANTS` is the shipped page. It never throws: a value that names no look
counts as 0.

**Invariants:** read once at boot and never written back. The worker gets the
choice with its first message (`init`), so it holds for the whole visit. The
looks not chosen are to be deleted, each with its own file or table row.

**Tests:** `choice.test.ts`; `perf-log-link-keys.test.ts` checks that a perf log
names the keys.
