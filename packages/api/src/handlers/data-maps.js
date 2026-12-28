/**
 * Serve map data files from R2.
 *
 * For binary FGB streams, callers fetch `.fgb.gz` explicitly and decompress
 * with pako, so we serve the pre-compressed `.br` / `.gz` keys directly
 * with the appropriate Content-Encoding when the client advertises support.
 *
 * For JSON files (chunk indices, feature indices) the browser uses
 * fetch().json() which relies on the runtime to auto-decode the body. The
 * Pages-Function path through Cloudflare does not reliably decode a
 * manually-set `Content-Encoding: br` for the browser, so JSON is served
 * uncompressed from the base key — Cloudflare's edge compresses it on the
 * wire to the client.
 */
import { blobStore } from '@civgraph/storage/blob-bindings.js';
/**
 * The name a download is given (?name=provinces-current: a map's ID in the catalogue), with the
 * file's own extension; '' for a plain request or a name that is not such an ID.
 * @param {string} url @param {string} key
 */
function downloadName(url, key) {
    const name = new URL(url).searchParams.get('name') || '';
    if (name.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) return '';
    return `${name}${/\.[a-z0-9]+$/i.exec(key)?.[0] || ''}`;
}

/** @param {CatchAllContext} context */
export async function onRequestGet(context) {
    // decodeURIComponent, matching ./data-browse.js.
    //
    // This was missing here, and it was a real bug rather than a stylistic
    // difference. Pages hands `context.params.path` over STILL PERCENT-ENCODED,
    // so any key containing a space or a non-ASCII character was unreachable
    // through this Function. Measured 2026-08-16:
    //
    //   civgraph.net/data/maps/physical/East%20and%20West%20of%20the%20Bann.fgb   404
    //   data.civgraph.net/... (same key, direct)                                  200, 23 MB
    //
    // The malformed-input worry that kept this open is not reachable: Cloudflare
    // rejects a bad percent sequence at the edge with 400 before the Function
    // runs, so decodeURIComponent cannot throw here. Verified with
    // /data/browse/foo%zz.json, which returns 400 rather than a 1101.
    // /data/maps/ with nothing after it has no path segments (params.path is undefined, not an
    // empty array), which used to throw here and answer 500. There is no file to serve: 404.
    const raw = context.params.path;
    const parts = Array.isArray(raw) ? raw : (raw ? [raw] : []);
    if (!parts.length) return new Response('Not found', { status: 404 });
    const key = `data/maps/${parts.map(decodeURIComponent).join('/')}`;
    const accept = (context.request.headers.get('Accept-Encoding') || '').toLowerCase();
    const lowerKey = key.toLowerCase();
    const isJson = lowerKey.endsWith('.json');

    // through the storage adapter (packages/storage/src/blob.js): the same reads over R2 or a test store
    const bucket = blobStore(context.env, 'MAPS_BUCKET');
    if (!bucket) {
        // R2 not bound — pass through to origin (static files)
        return context.next();
    }

    // Cache-Control note: previously 'immutable, max-age=31536000', but that
    // makes browsers serve stale bytes for up to a year even after we
    // re-upload an FGB to the same R2 key (no revalidation, even on
    // Ctrl+F5). When boundaries get updated (e.g., the 2026-05-09 ingest
    // of fresh ROI ED / Local Authority / Dáil files), users would keep
    // seeing the old version. Switched to a 1-day TTL with stale-while-
    // revalidate so the browser uses cache for routine reloads but
    // refreshes within a day after we update a file.
    const baseHeaders = {
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
        'Access-Control-Allow-Origin': '*',
    };

    // A named download is the plain file, so what is saved is the file itself.
    const saveAs = downloadName(context.request.url, key);
    if (saveAs) {
        const obj = await bucket.get(key);
        if (!obj) return new Response('Not found', { status: 404 });
        return new Response(obj.body, {
            headers: {
                ...baseHeaders,
                'Content-Type': 'application/octet-stream',
                'Content-Disposition': `attachment; filename="${saveAs}"`,
                ...(obj.size ? { 'Content-Length': String(obj.size) } : {}),
            },
        });
    }

    if (isJson) {
        const obj = await bucket.get(key);
        if (!obj) return new Response('Not found', { status: 404 });
        return new Response(obj.body, {
            headers: { ...baseHeaders, 'Content-Type': 'application/json' }
        });
    }

    const binaryHeaders = { ...baseHeaders, 'Content-Type': 'application/octet-stream' };

    // Try Brotli first
    if (accept.includes('br')) {
        const brObj = await bucket.get(key + '.br');
        if (brObj) {
            return new Response(brObj.body, {
                headers: { ...binaryHeaders, 'Content-Encoding': 'br' }
            });
        }
    }

    // Try gzip
    if (accept.includes('gzip')) {
        const gzObj = await bucket.get(key + '.gz');
        if (gzObj) {
            return new Response(gzObj.body, {
                headers: { ...binaryHeaders, 'Content-Encoding': 'gzip' }
            });
        }
    }

    // Uncompressed fallback
    const obj = await bucket.get(key);
    if (!obj) return new Response('Not found', { status: 404 });
    return new Response(obj.body, { headers: binaryHeaders });
}
