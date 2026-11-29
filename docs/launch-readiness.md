# Launch readiness checklist: civgraph.net

> **Status: current, 29 November 2026 (owner-approved checklist).** Run it before a public launch
> or a promotion push, and again after any large landing. Each item names how it is checked. The
> latest run against the live site is `docs/launch-readiness-audit-2026-11-29.md`.

How to use it: work down the list. An item passes when its check passes. A command runs in a
worktree or the main checkout. A "live" check reads civgraph.net or data.civgraph.net: keep it to
one request at a time, never load-test, and never run `.claude/publish/publish.sh --check` (it
loads the live D1 database). `npm run audit:live` does the live checks of sections 1 to 3 and 8 in
one polite pass (about 5 minutes) and prints a pass/fail line for each.

Nothing in this list publishes anything. Fixes go through the usual landing and the owner's
approval to publish.

## 1. Every public page answers

- [ ] **Every page in the pages sitemap returns 200**, with no redirect loop.
  Check: `npm run audit:live` (section "pages"), or open each `<loc>` of
  https://civgraph.net/sitemaps/pages.xml.
- [ ] **Browse and PRONI records answer.** The first, middle and last record of each record
  sitemap return 200 and name themselves in `<title>`.
  Check: `npm run audit:live` (section "records"); `npm run test:browse-pages` (local render).
- [ ] **The sitemaps are current and valid.** The index lists every child sitemap; each child
  answers 200 as XML; the counts match the build.
  Check: `npm run check:sitemap` (local), https://civgraph.net/sitemap.xml (live).
- [ ] **`robots.txt` points at the sitemap** and blocks only what is meant to be blocked
  (`/admin/`, the speech-search API and result pages).
  Check: https://civgraph.net/robots.txt.
- [ ] **`www.civgraph.net` and `http://` redirect to `https://civgraph.net/`**, keeping path and
  query (301).
  Check: `npm run audit:live` (section "hosts"); `curl -I https://www.civgraph.net/maps/?x=1`.

## 2. No broken links

- [ ] **No internal link or asset on the main pages answers 4xx or 5xx.** The link set is every
  `href`/`src` on civgraph.net and data.civgraph.net found on the pages of section 1 and on the
  sampled records (resource hints such as `preconnect` excluded).
  Check: `npm run audit:live` (section "links").
- [ ] **Asset references resolve in the build.** Check: `npm run check:asset-refs`,
  `npm run check:pages-assets`.
- [ ] **Every page carries the shared header and footer** with the same links.
  Check: `npm run check:site-nav`, `npm run check:site-partials`.
- [ ] **Renamed ids redirect.** Every rename has a 301 in `site/_redirects`.
  Check: `npm run check:routes-manifest`; review at landing.

## 3. What is listed, and what is deliberately not

Unlisted means: not on the Apps page, not in the sitemap, `noindex` (meta tag or `X-Robots-Tag`).

| Surface | Intended state (owner decision) | Check |
|---|---|---|
| Elections app, `/elections/` and `/apps/elections/` | Not public yet (11 Nov 2026): noindex at both addresses, not in the sitemap | `site/_headers`; `npm run audit:live` (section "listing") |
| Elections embed, `/apps/elections/embed/` | Framing limited to Civgraph's own pages (embedding off at launch, 28 Nov) | `site/_headers`; elections-app-prep unit test |
| Independent QUB Library Search, `/qub` | Listed on the Apps page and indexed (28 Nov 2026, commit bae74cd489) | `npm run audit:live` |
| Irish University Libraries Search, `/libraries` | Unlisted and noindex; its database not bound, so it answers 404 (28 Nov) | `npm run audit:live` |
| Lawmakers, `/lawmakers/` and chamber pages | Public (28 Nov 2026) and in the sitemap; each speech search result page noindex, nofollow, and blocked in `robots.txt` | `npm run audit:live`; https://civgraph.net/robots.txt |
| Words in parliament, `/apps/words/` | Public, in the sitemap | `npm run audit:live` |
| Draft pages: `/pages/privacy`, `/pages/downloads`, `/pages/accessibility` | Drafts: noindex, a draft banner, not linked, until the owner approves each | `npm run audit:live`; `npm run check:pages-assets` |
| Developer pages: `/pkg/*`, `/data/elections-source/demo`, retired `sw.js` files | noindex | `site/_headers` |

- [ ] Every row is in its intended state. A change of state is an owner decision; record it here.

## 4. About, licence, citation, privacy

- [ ] **About** (https://civgraph.net/pages/about) says who runs Civgraph, what it holds and how
  to get in touch.
- [ ] **Licence** (https://civgraph.net/pages/licence) lists every licence in use, with what it
  allows and how to credit it, generated from the source ledger.
  Check: `npm run check:licence-page`, `npm run check:source-ledger`.
- [ ] **How to cite** (https://civgraph.net/pages/cite) gives a citation for a record, a map, a
  dataset snapshot and the API.
- [ ] **Privacy notice** is approved by the owner, linked from the footer and indexed. Until then
  it stays a draft (section 3).
- [ ] **Accessibility statement** is approved and linked, or stays a draft.
- [ ] **`/.well-known/security.txt`** answers as plain text with a current `Expires`.
  Check: https://civgraph.net/.well-known/security.txt; `tests/unit/security-txt.test.mjs`.

## 5. Attribution and licences for every map and dataset

- [ ] **Every public map's Browse page names its licence** (not only the fallback "see the
  Licence page"), its credit and its sources' credits.
  Check: count the Browse map records with no `licence.name` (the audit gives the one-liner);
  `npm run check:shared-file-attribution`; `npm run check:map-references`.
- [ ] **The map shows the attribution its licence asks for** while a layer is on, and the base
  map's attribution (OpenStreetMap contributors, OpenFreeMap) is always visible.
  Check: open https://civgraph.net/maps/ with a layer on; `npm run test:browser:maps`.
- [ ] **Every downloadable dataset names its licence** in its manifest.
  Check: the downloads manifest under `data/downloads/` on data.civgraph.net; `npm run check:approved-publication`.
- [ ] **Phelim Birch's descriptions are verbatim** and credited; no AI-written description of a
  map or person is on the site. Check: review at landing (owner rule, 19 Nov 2026).

## 6. No private data exposed

Private, never on the site in any form (files, API answers, R2 public prefixes, page text,
metadata, file names, credits): every source the owner's private notes mark private, and the
fact that Civgraph holds some of them; raw candidate or agent addresses (addresses go to the
smallest census unit, else ward or DED). The list of private sources, and the terms to search
for, are kept outside this repository; this public checklist does not name them.

- [ ] **The R2 publication allowlist is well formed and every prefix has a rights basis.**
  Check: `npm run check:r2-allowlist`, `npm run check:approved-publication`.
- [ ] **The public data index serves only allowlisted prefixes**, and the generated list matches
  the allowlist. Check: `npm run check:public-prefixes`
  (`packages/api/src/handlers/_public-prefixes.js`); live:
  https://civgraph.net/api/v1/data-index lists nothing outside it.
- [ ] **No local or private path is in a tracked file.** Check: `npm run check:local-paths`.
- [ ] **No private term appears in a served file.** Check: search `site/`, `packages/`,
  `functions/`, the generated records and the built sitemaps for the terms in the private list
  (`git grep -n -i -E "<terms>" -- site packages functions data/catalogue`); review at landing.
- [ ] **API answers carry no field outside their v1 contract.** Check: `npm run test:unit`
  (`api-v1-contracts.test`); the speeches API returns snippets as text only.
- [ ] Known, owner-decided exceptions are recorded here and not re-raised: `data/polling/` on R2
  stays (owner, 11 Nov 2026).

## 7. Security headers and CSP

- [ ] **Every HTML page and Function answer carries** `Strict-Transport-Security`,
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` (except the embed),
  `Referrer-Policy` and the site CSP (`frame-ancestors`, `object-src 'none'`, `base-uri 'self'`,
  `form-action 'self'`, `upgrade-insecure-requests`).
  Check: `npm run audit:live` (section "headers"); `site/_headers` (the `/*` block reaches
  static files only; `functions/_middleware.js` gives Function answers the same headers, and
  `tests/unit/security-headers.test.mjs` keeps the two equal).
- [ ] **The live cache headers are the ones `site/_headers` sets** (the Cloudflare zone's
  Browser Cache TTL must not override them). Check: `curl -I https://civgraph.net/sw.js` shows
  `no-cache`.
- [ ] **A `Permissions-Policy`** denies what the site never uses (camera, microphone,
  geolocation, payment, USB). Check: as above.
- [ ] **A script CSP** (`script-src`) once the inline handlers are gone: tracked, not a launch
  blocker (see the comment in `site/_headers`).

## 8. API: limits, caching, errors

- [ ] **`/api/`, `/api/v1/` answer JSON**, and an unknown route answers a JSON 404 that points
  at `/api/`. Check: `npm run audit:live` (section "api").
- [ ] **Each endpoint sends a `Cache-Control`** that lets the edge cache answer repeats.
  Check: `npm run audit:live`; `packages/api/src/handlers/` (each handler's headers).
- [ ] **Rate limits.** The speech search limits each client to 40 database requests a minute
  (`packages/api/src/handlers/speeches/_edge.js`), answering 429 with `Retry-After`. Other
  endpoints rely on the edge cache and D1's own limits; a Cloudflare rate-limiting rule for
  `/api/*` and `/_api/*` is an owner decision (dashboard, not in the repository).
- [ ] **A write method on a read endpoint answers 405.** Check: `npm run check:method-guards`.

## 9. Error and offline pages

- [ ] **An unknown page answers 404 with the site's 404 page** (not 200, not a blank page).
  Unknown Browse, PRONI and QUB records answer 404 too.
  Check: `npm run audit:live` (section "errors").
- [ ] **The offline page** (`site/offline.html`) is noindex and shown by the service worker
  when a navigation fails offline.

## 10. Service worker updates

- [ ] **`/sw.js` revalidates on every load** (`Cache-Control: no-cache`) and a new version takes
  over at once (`skipWaiting` and `clients.claim`).
  Check: `npm run check:app-shell-cache`; `tests/unit/service-worker-lifecycle.test.mjs`;
  live header via `npm run audit:live`.
- [ ] **The retired workers are killed** (`/render/sw.js`, `/test/sw.js`, `/test2/sw.js`).
  Check: `npm run test:browser:maps` (retired-service-worker spec).
- [ ] **Cache tokens are current** after a landing. Check: `npm run check:browse-cache`,
  `npm run check:app-shell-cache`.

## 11. Phone layout

- [ ] **No page scrolls sideways at 375 px**; the header menu works by touch and keyboard.
  Check: `npm run test:browser:shell`, `tests/browser/home-mobile.spec.cjs`, the "fits a phone
  screen" cases of each app's spec; spot-check the pages of section 1 at 375 px.

## 12. Accessibility basics

- [ ] **Landmarks:** one `<main>`, a header and footer, a skip link, one `<h1>` per page.
- [ ] **Alt text:** every `<img>` has `alt` (empty for decoration).
- [ ] **Focus:** visible focus on every control; dialogs and menus trap and return focus.
- [ ] **Contrast:** WCAG AA in light and dark themes.
- [ ] **Language:** `<html lang>` is set, and text in Irish carries `lang="ga"`.
  Check: `npm run audit:live` (section "pages": main, h1, alt, lang);
  `tests/browser/contrast-audit.spec.cjs`, `tests/browser/accessible-names.spec.cjs` and the axe
  cases in each app's spec (`npm run test:browser`).

## 13. Performance

- [ ] **Shared CSS within budget** (240 KB, `scripts/build/shell-assets.mjs`) and the map app's
  entry CSS within budget (160 KB, "Entry CSS" in `npm run check:test2`).
- [ ] **Cold load within budget.** Check: `npm run check:performance:test2:cold`.
- [ ] **No layout shift on the main pages.** Check: `tests/browser/layout-shift.spec.cjs`.
- [ ] **Page weight:** content pages under about 300 KB transferred before images; the map page's
  first load as measured by the cold-load check. Check: `npm run audit:live` prints each page's
  HTML size; the browser's network panel for the rest.

## 14. Base map tiles

- [ ] **Base map tiles are never served from Civgraph's servers.** The chain is OpenStreetMap's
  own tiles first, then OpenStreetMap Germany, OpenFreeMap Bright and Positron (owner, 27 Nov
  2026), all fetched by the reader's browser from those services. No Function or redirect
  proxies them. Check: `packages/map/src/renderer/basemap.mjs`; `npm run test:browser:maps`
  (basemap spec); a search of `functions/`, `packages/api/` and `site/_redirects` for the tile
  hosts finds nothing.
- [ ] **The default base map is light in both themes** (owner, 27 Nov 2026). Check: basemap spec.

## 15. Translations

- [ ] **The interface languages are preview-only** until a fluent reviewer signs off (the
  language files' `_status` is `draft`); `?lang=` changes nothing without the preview.
  Check: `npm run test:i18n`; `npm run check:i18n`.
- [ ] **`?lang=` means only the interface language on every page.** An app's own language
  setting has its own parameter (Words: `?speech=`; Lawmakers speech search: see the audit).
- [ ] **The untranslated-strings list is current**: its count of strings still to key is the
  source's. Check: `node --test tests/unit/i18n-untranslated.test.mjs` (part of `npm run test:unit`).
- [ ] **Coverage** is reported: `npm run check:i18n` prints interface strings per language;
  `data/i18n/review/coverage.json`.

## Before launch day

- [ ] All checks above pass, or each failure is in the audit with an owner decision.
- [ ] `npm run check:fast` and `npm run check:architecture` pass on the commit to be published.
- [ ] The owner has approved the publish (CLAUDE.md).
