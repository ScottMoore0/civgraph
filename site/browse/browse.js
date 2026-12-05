// Browse's entry script (/browse/, /records/, /catalogue/): it starts the router once every module has
// loaded. Browse was one file until refactor R8c (5 Dec 2026); its parts are the modules beside it,
// reached through each page's import map. The packages' own escaping, slug and no-poll rules
// (packages/core, served at /pkg/ through packages/served.json; the imports resolve to site/pkg/ in
// Node and tsc): Browse keeps no copy.
import { escapeHtml } from '../pkg/core/src/html.js';
import { els } from './context.js';
import { init } from './router.js';

init().catch((error) => {
  console.error(error);
  els.results.innerHTML = `<div class="browse-empty">Browse data could not be loaded: ${escapeHtml(error.message)}</div>`;
});
