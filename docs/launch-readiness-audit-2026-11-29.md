# Launch readiness audit: civgraph.net, 29 November 2026

> **Status: point-in-time, 29 November 2026.** The live site checked against
> `docs/launch-readiness.md`. Fixes marked "fixed in w30-launch-readiness" are on that branch and
> reach the site only when the owner approves a publish. Re-run with `npm run audit:live`.

## How it was checked

- Live, one request at a time with a pause of 300 to 400 ms: every address of the pages sitemap,
  the first, middle and last record of each of the 12 record sitemaps, the surfaces of the
  checklist's section 3, error addresses, the API, and every civgraph.net and data.civgraph.net
  link found on those pages (1,786 links). No load test; the D1-backed searches were asked one
  query each; `.claude/publish/publish.sh --check` was not run.
- Headless Chromium with axe (WCAG 2 A and AA, serious and critical only) on 18 pages at
  1366 px and 15 at 375 px, with the base map tile hosts blocked so no tile was fetched.
- The repository: the R2 publication allowlist, `packages/api/src/handlers/_public-prefixes.js`,
  the map licence data, the base map code, the service worker and the translation lists.

## What is in good shape

- **Hosts.** `https://www.civgraph.net/maps/?x=1` answers 301 to `https://civgraph.net/maps/?x=1`,
  and `http://` answers 301 to `https://` (the www failure of the 11 November QA is fixed).
- **Every page answers.** All 16 addresses of the pages sitemap and all 36 sampled records answer
  200; the 13 sitemaps answer 200 (137,432 addresses in all).
- **Links.** `npm run audit:live` checked all 1,758 links on the sitemap pages and sampled records:
  every one answers 200 (after redirects). The first crawl, which also read the unlisted app
  shells (1,786 links), found only three non-200 answers: the Irish University Libraries
  shell's two links to `/libraries` (404 by design while its database is not bound; the shell is
  noindex and unlisted) and the `preconnect` hint to `https://data.civgraph.net` (an origin, not a
  page; the audit script now leaves resource hints out). The full list is in the audit script's
  output (`npm run audit:live -- --links 2500 --json <file>`).
- **Listing is as intended** (checklist section 3): the Elections app is noindex at both
  addresses; `/libraries` answers 404 with `X-Robots-Tag: noindex`; Lawmakers and its chamber pages
  are indexable and each speech-search result page is noindex, nofollow; `/qub` is listed and
  indexed as the owner decided on 28 November; the three draft pages are noindex with a banner.
- **Errors.** Unknown pages, `/pages/` addresses, Browse persons and elections, PRONI references
  and QUB ids all answer 404 with a branded page. The API answers a JSON 404 for an unknown route
  and 405 for a POST.
- **R2 publication.** `npm run check:public-prefixes` and `npm run check:r2-allowlist` pass. The
  public data index lists only allowlisted prefixes: a request for an unlisted prefix answers 404.
- **No private data found** in served code or data: a search of `site/`, `packages/api`,
  `packages/map/src`, `packages/ui`, `functions/`, `data/database/maps.json` and
  `data/catalogue/` for the terms of the private-source list (kept outside the repository)
  found none.
- **Base map tiles** come only from OpenStreetMap, OpenStreetMap Germany and OpenFreeMap; no
  Function, redirect or Civgraph host serves or proxies them.
- **Phone layout.** No page of the 15 checked scrolls sideways at 375 px.
- **Accessibility.** Every page checked has one `<main>`, a skip link, one `<h1>` once rendered,
  and `<html lang>`. axe found only the four issues listed below, all fixed.
- **Service worker.** Takes over at once (`skipWaiting`, `clients.claim`); the retired workers
  answer noindex and are revalidated.
- **Budgets.** Entry CSS 156.2 KB of 160 KB; split JS, lazy chunks and the metadata index within
  budget (`npm run build:test2:app`).

## Findings

Severity: **High** fix before launch; **Medium** fix before or soon after; **Low** polish.

| # | Severity | Where | What is wrong | Fix | State |
|---|---|---|---|---|---|
| 1 | High | Every Function answer: `/browse/<type>/<slug>`, `/proni`, `/qub`, `/libraries`, `/id/*`, `/api/*`, `/_api/*` | No `Strict-Transport-Security`, `X-Frame-Options`, CSP or `Referrer-Policy` (only `nosniff` on some). Cloudflare Pages applies `site/_headers` to static files only, so every Browse record page could be framed. | `functions/_middleware.js` adds the `/*` block's headers to any Function answer that lacks them (`packages/api/src/security-headers.js`; a unit test holds the values equal to `site/_headers`). | Fixed in w30-launch-readiness |
| 2 | High | 721 of 1,007 Browse map pages (`/browse/maps/<slug>`) | No licence of their own: the page shows only the fallback link to the Licence page. Largest groups by credit: Paddy Matthews 111, Tailte Éireann 65, Scott Moore 65, Dún Laoghaire-Rathdown County Council 62, Dublin City Council 47, OSNI 33, DAERA/NIEA 32. | Record a licence per map. Most can come from the publisher's standing licence (Tailte Éireann CC BY 4.0, OSNI and DAERA OGL 3.0, the councils' data.gov.ie CC BY 4.0), applied by a reviewed publisher-to-licence table rather than map by map. Paddy Matthews' and Scott Moore's maps need the owner's statement. | Owner decision (D1) |
| 3 | High | `/pages/privacy` | The privacy notice is still a draft (noindex, banner, not linked), while the site names living people, runs contributor sign-in and loads third-party tiles and portraits. | Owner reviews and approves it; then remove the draft markers and link it from the footer. Same for `/pages/accessibility` and `/pages/downloads`. | Owner decision (D2) |
| 4 | Medium | `/app/build/app.bundle.js`, `/build/main.css`, `/sw.js`, `/assets/site/site-chrome.js`, the retired `/render` app's `sw.js` | Live `Cache-Control` is `max-age=14400` where `site/_headers` says `no-cache` or `max-age=0`: the Cloudflare zone's Browser Cache TTL (4 hours) overrides the file. A returning reader can hold an old entry bundle or stylesheet for up to 4 hours after a publish. | Cloudflare dashboard, Caching, Browser Cache TTL: "Respect Existing Headers". | Owner decision (D3) |
| 5 | Medium | `/api/*`, `/_api/*` | Only the speech search has a per-client limit (40 database requests a minute). Every other endpoint relies on the edge cache and D1's own limits, so a scraper with varied queries reaches D1 unthrottled. | A Cloudflare rate-limiting rule on `/api/*` and `/_api/*` (for example 300 requests a minute per address, answering 429). | Owner decision (D4) |
| 6 | Medium | `/lawmakers/<chamber>/speeches?lang=` | The Lawmakers speech search uses `?lang=` for the speeches' language, the same clash as the Words app had: `?lang=` is the interface language. | Rename it to `?speech=`, reading the old form and rewriting the address, as Words now does (`site/apps/words/url-state.js`). | Follow-up (recommended) |
| 7 | Medium | Words app, `/apps/words/?lang=ga` | `?lang=ga` meant "Irish-language counts", clashing with the interface language. | The counts' language is `?speech=ga`; an old `?lang=ga` link (with the interface runtime off) is read and rewritten. | Fixed in w30-launch-readiness |
| 8 | Medium | `data/i18n/review/untranslated-ui.txt` | The list said 0 strings still to key; 82 were unkeyed. Its test looked for a tab character in the column line, which is written `<TAB>`, so it counted all 437 lines and never failed. | The test recognises the column line and holds the list's count to the source's; 25 strings that are code or data were classed; the list is regenerated: 57 interface strings still to key. | Fixed in w30-launch-readiness |
| 9 | Medium | Translations | Irish drafts cover 2,162 of 3,636 interface strings, none reviewed by a fluent speaker; Ulster-Scots 34; the Elections app's 650 strings have none; 57 strings have no key. The language control is preview-only. | Keep the interface languages preview-only at launch (recommended); key the 57; find a reviewer before switching Irish on. | Owner decision (D5) |
| 10 | Low | `/maps/` | The thumbnail hover preview's `<img>` had no `alt`. | `alt=""` and `aria-hidden` (it repeats a thumbnail already on the page). | Fixed in w30-launch-readiness |
| 11 | Low | `/pages/cite`, `/pages/status` at 375 px (also `/pages/privacy`, `/pages/downloads`) | Scrolling table boxes could not be reached by keyboard (axe scrollable-region-focusable). | `tabindex="0"`, `role="region"` and `aria-labelledby` the section heading (Status: in `scripts/build/build-status.mjs`). | Fixed in w30-launch-readiness |
| 12 | Low | `/catalogue/` | The "Records" link in the sentence under the title was told apart by colour only (axe link-in-text-block). | Underlined (`site/browse/browse.css`). | Fixed in w30-launch-readiness |
| 13 | Low | `/pages/cite`, `/pages/licence` | No Open Graph or Twitter tags: a shared link showed a bare title. | The same share set as the other pages; the share-meta test now lists both. | Fixed in w30-launch-readiness |
| 14 | Low | Every page | No `Permissions-Policy`. | `camera=(), microphone=(), geolocation=(), payment=(), usb=()` in `site/_headers` and the middleware (the site uses none of them). | Fixed in w30-launch-readiness |
| 15 | Low | `site/sw.js` (`isTileUrl`) | The service worker keeps OpenStreetMap tiles cache-first in the reader's browser with no expiry other than the entry cap, while the OpenStreetMap tile policy asks clients to follow the tiles' HTTP caching headers. Nothing is served from Civgraph. | Serve tiles stale-while-revalidate, or honour the response's `max-age`. | Follow-up (recommended) |
| 16 | Low | https://data.civgraph.net | No `Strict-Transport-Security` on the data host (R2 custom domain). Readers who have visited civgraph.net are covered by its `includeSubDomains`. | Cloudflare dashboard: HSTS on the zone's edge settings. | Owner decision (with D3) |
| 17 | Low | All 13 sitemaps | No `<lastmod>`, so search engines cannot tell changed records from unchanged ones. | Write each record's last-changed date from the records build. | Follow-up |
| 18 | Low | `/browse/places/youghal-tailte-centres-of-population-vector-test-68` and similar | "vector-test" in public addresses (the 11 November QA's M10). | Rename with permanent redirects (R13), when the map ids are next tidied. | Owner decision (D6) |
| 19 | Low | `/browse/persons/<slug>` | In one of three runs a person page asked for its component stylesheets at `/browse/persons/components/*.css` (404) instead of `/assets/ui/components/`. Not reproduced in two further runs, with and without the service worker installed. | Watch for it; bundling `components.css` (its header's step F1) removes the relative `@import`s. | Watch |
| 20 | Low | Entry CSS | 156.2 KB of a 160 KB budget: the next map-app style change may breach it. | Move more view CSS into the lazy stylesheets before adding to the entry. | Note |

Known and owner-decided, recorded so they are not re-raised: the LucidTalk files under
`data/polling/` on R2 stay (owner, 11 November 2026), and `site/llms.txt` describes them.

## Fixed in w30-launch-readiness

Findings 1, 7, 8, 10 to 14, and the live audit script (`npm run audit:live`,
`scripts/check/live-site.mjs`) that checks sections 1 to 3 and 7 to 10 of the checklist.
None of this is live until the owner approves a publish.

## Decisions for the owner

- **D1, map licences (finding 2).** Recommendation: approve a publisher-to-licence table for the
  public bodies (reviewed once, applied at build time), and state the licence for your own and
  Paddy Matthews' maps (CC BY-SA 4.0, as the support box says?). Until then the Licence page link
  stays as the fallback.
- **D2, privacy notice (finding 3).** Recommendation: approve `/pages/privacy` before launch
  (it is the only High item that is text, not code); the accessibility statement and downloads
  page can follow.
- **D3, Cloudflare caching (finding 4, also 16).** Recommendation: set Browser Cache TTL to
  "Respect Existing Headers" and turn on edge HSTS; both are dashboard settings, no deploy.
- **D4, API rate limit (finding 5).** Recommendation: one Cloudflare rate-limiting rule on
  `/api/*` and `/_api/*`, about 300 requests a minute per address.
- **D5, translations at launch (finding 9).** Recommendation: launch in English with the language
  preview hidden, as now.
- **D6, "test" in public addresses (finding 18).** Recommendation: rename with redirects after
  launch, not before.

## Commands

```bash
npm run audit:live                       # the live checks, about 5 minutes
npm run audit:live -- --links 2500 --json tmp/live-site.json

# Browse map pages with no licence of their own (needs a records build):
node -e "const m=require('./tmp/records/browse/maps.json'); const a=m.items||m; console.log(a.filter(x=>!(x.licence&&x.licence.name)).length, 'of', a.length)"

# Private-source terms in served code and data (expect no hits; the terms are in the private list):
git grep -n -i -E "<terms>" -- site packages functions data/database/maps.json data/catalogue
```
