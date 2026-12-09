# LANDING: w52-words-lawmakers

Branch `w52-words-lawmakers`, based on main 5e670db446 (no later main commits at the time of writing). Report: `D:/civgraph-intake/wave52-2026-12-09/reports/w52-words-lawmakers.md`.

## What lands
- Words in parliament becomes part of Lawmakers: `/lawmakers/words` (every chamber) and `/lawmakers/<chamber>/words` (dail, seanad, ni-assembly, commons, lords; Stormont has none and shows Not found).
- One copy of the code, in `site/apps/lawmakers/`: `words.js` (moved; now `mountWords({ chamber, signal })`), `words-url-state.js` (moved; pure state parse/serialise added), `words-view.js` (new; the markup), `words-parties.json` (moved). `site/apps/words/` is gone.
- `site/_redirects`: `/apps/words`, `/apps/words/` and `/apps/words/*` 301 to `/lawmakers/words`. Pages keeps the query, and the view reads the old query the same, so an old link opens the same chart.
- Apps page: Words card removed; the Lawmakers card names word counts. Homepage Apps sentence, accessibility page, sitemap (`/lawmakers/words` in, `/apps/words/` out), `live-site.mjs`, build and check lists updated.
- Chart colours: 16 role tokens `--lawmakers-stroke-[dark-]1..8` in `packages/ui/assets/tokens.css`.
- `docs/tasks/elections-go-public.patch`: two context lines refreshed (the removed `/apps/words/` lines), so `check:elections-go-public` still passes. The Elections app itself is not touched.

## Merge
1. Merge the branch into main. Conflicts are likely only in `data/database/sitemap-lastmod.tsv`, `site/sitemaps/pages.xml` and the `tokens.css?v=` cache tokens in `site/**/*.html`. Take main's and regenerate (step 2).
2. In the main checkout, delete the stale built `site/apps/words/index.html` (it is no longer ignored and is not published).
3. `npm run build:pages` (import maps, partials, cache tokens, i18n), `node scripts/build/build-sitemap.mjs`, then the usual landing rebuild (`npm run rebuild`).

## Tests run here
- `npm run check:stream`: OK (2,801 unit tests pass). `npm run check:fast`: 88 steps OK. `check:types:ui`, `check:architecture` (clean against the baseline), `check:boundaries`, `check:dir-names` (388, unchanged): pass.
- `node scripts/i18n/extract-ui-strings.mjs --missing`: 0 still to key.
- Browser: `words-explorer`, `lawmakers-app`, `layout-shift`, `site-shell`, `home-mobile` specs: 103 passed.

## Follow-up (not done here)
- The licence page and `data/database/source-ledger.json` still list `https://civgraph.net/apps/words/` (it redirects). They are generated from the private holdings master: change the URL there to `/lawmakers/words`, then rerun `scripts/build/holdings.mjs` and the licence-page build.

## Architecture rules
- Rules touched: R2, R4, R7, R8, R9, R10, R12, R13
- Exceptions added: none; baseline entries added: none
- check:architecture: new findings 0; baseline unchanged
- R2 no copies: yes (the Words code moved; one copy)
- R3 real seams, no new dependencies: yes
- R4 one data door: yes (the shard reader and the parties file are in `api.js`)
- R7 state machines in state-machines.js: yes (the chart tooltip toggle moved into Lawmakers' file)
- R8 cleanup beyond listeners: yes (the view's signal stops the drawing, the resize observer and the language listener; popstate is the router's)
- R9 tokens only: yes (chart series are role tokens; no colour literals in the CSS)
- R10 text keyed: yes (new text in `data/i18n/strings/lawmakers.txt`; Apps card and homepage prose triaged as before)
- R12 logic pure and tested: yes (`words-url-state.test.mjs`, `words-redirect.test.mjs`, `lawmakers-app.test.mjs`)
- R13 public surface: `/apps/words/` changes through a 301 redirect, approved by the owner 9 Dec 2026
- New sources recorded in the holdings list: none used
- Prototype deferrals (R14): none
