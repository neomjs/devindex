import Neo         from './node_modules/neo.mjs/src/Neo.mjs';
import * as core   from './node_modules/neo.mjs/src/core/_export.mjs';
import ServiceBase from './node_modules/neo.mjs/src/worker/ServiceBase.mjs';

/**
 * @summary DevIndex's service worker keeps the assembled production shell at the project mount: it precaches one
 * complete build and serves the saved entry document plus that build's assets from its own build-keyed cache.
 *
 * `ServiceBase` provides the registration scope, engine version and build id in the cache name, the build-keyed
 * cache cleanup and the asset preload helper. This subclass owns the fetch route:
 * - navigation to the mount entry answers from the complete build cache, keeping the public URL and query intact;
 * - production build and root image requests answer from that same cache, so a shell never mixes files of two builds;
 * - the mount document and production `neo-config.json` refresh online with the cached complete build as the offline
 *   fallback, so an online visit discovers a new build while a failed install never overwrites the active build;
 * - `users.jsonl` under the mount uses a dedicated `dataCacheName` (separate from the build-keyed shell cache):
 *   a cached complete snapshot answers immediately while a background revalidation refreshes it, commits only after
 *   the entire body arrives intact, and notifies window clients when the dataset changed;
 * - other `/resources/data/*` files (such as `manifest.json` or `threshold.json`) stay network-only;
 * - `cachePaths` and `networkFirstPaths` stay empty, so no unmatched request is dynamically cached under the mount;
 * - `install` precaches the assembler's shell manifest and activates only after every file succeeded.
 *
 * A failed or partial precache rejects `install`, leaving the last complete worker active and its cache untouched.
 * @class Neo.ServiceWorker
 * @extends Neo.worker.ServiceBase
 * @singleton
 */
class ServiceWorker extends ServiceBase {
    static config = {
        /**
         * @member {String} className='Neo.ServiceWorker'
         * @protected
         */
        className: 'Neo.ServiceWorker',
        /**
         * @summary Scope-qualified CacheStorage name for the last complete `users.jsonl` snapshot, kept separate from
         * the build-keyed shell cache so shell upgrades and failed installs never delete cached index data.
         * @member {String} dataCacheName_='devindex-data-v1'
         * @reactive
         */
        dataCacheName_: 'devindex-data-v1',
        /**
         * @summary The shell manifest the assembler writes at the project mount, beside this worker.
         * @member {String} shellManifestPath='devindex-shell.json'
         */
        shellManifestPath: 'devindex-shell.json',
        /**
         * @member {Boolean} singleton=true
         * @protected
         */
        singleton: true,
        /**
         * @summary Follows the engine version so `Neo.worker.Manager#checkServiceWorkerVersion` accepts this worker and
         * an engine upgrade retires old caches.
         * @member {String} version=Neo.config.version
         */
        version: Neo.config.version
    }

    /**
     * @summary Disabled: this worker caches only the build's precached shell, never arbitrary requests it happens
     * to see under the mount. `ServiceBase#onFetch` would otherwise dynamically cache `/resources/` or `/node_modules`.
     * @member {String[]} cachePaths=[]
     */
    cachePaths = []
    /**
     * @summary Disabled: `ServiceBase#onFetch` treats its network-first list as network-first with a cache fallback
     * and stores every `200 OK` in the shell cache. {@link #onFetch} routes `users.jsonl` to `dataCacheName` and
     * keeps every other `/resources/data/*` request network-only before any `ServiceBase` route runs.
     * @member {String[]} networkFirstPaths=[]
     */
    networkFirstPaths = []
    /**
     * @member {String} workerId='service'
     * @protected
     */
    workerId = 'service'

    /**
     * @summary Qualifies `dataCacheName` with this registration's scope path so sibling mounts on the same origin
     * keep isolated data caches and shell {@link #cleanUpCaches} never deletes cached index data.
     * @param {String} value
     * @returns {String}
     * @protected
     */
    beforeGetDataCacheName(value) {
        const {scope} = globalThis.registration || {};

        return `${value}:${scope ? new URL(scope).pathname : ''}`
    }

    /**
     * @summary The mount URL this registration's scope covers, with its trailing slash.
     * @returns {URL}
     */
    getMountUrl() {
        const scope = globalThis.registration?.scope || globalThis.location?.href;

        return new URL('./', scope)
    }

    /**
     * @summary The cached public bookmark document URL for this registration's mount.
     * @returns {String}
     */
    getShellDocumentUrl() {
        return this.getMountUrl().href
    }

    /**
     * @summary The production build root inside this registration's mount.
     * @returns {URL}
     */
    getProductionRootUrl() {
        return new URL('dist/production/', this.getMountUrl())
    }

    /**
     * @summary The root images folder inside this registration's mount, which the production theme CSS references.
     * @returns {URL}
     */
    getImagesRootUrl() {
        return new URL('resources/images/', this.getMountUrl())
    }

    /**
     * @summary Whether a request is a navigation to the saved mount entry, its query and hash aside.
     * @param {Request} request
     * @returns {Boolean}
     */
    isShellNavigation(request) {
        if (request.method !== 'GET' || request.mode !== 'navigate') {
            return false
        }

        const
            url       = new URL(request.url),
            mount     = this.getMountUrl(),
            indexPath = `${mount.pathname}index.html`;

        return url.origin === mount.origin && (url.pathname === mount.pathname || url.pathname === indexPath)
    }

    /**
     * @summary The production config URL whose `buildId` the page reads to register this build's worker.
     * @returns {String}
     */
    getProductionConfigUrl() {
        return new URL('dist/production/neo-config.json', this.getMountUrl()).href
    }

    /**
     * @summary Whether a request is for the production config inside this mount.
     * @param {Request} request
     * @returns {Boolean}
     */
    isConfigRequest(request) {
        if (request.method !== 'GET') {
            return false
        }

        const url = new URL(request.url);

        return url.href === this.getProductionConfigUrl()
    }

    /**
     * @summary Whether a request is index data, which belongs to the data layer and never to the shell cache.
     * @param {Request} request
     * @returns {Boolean}
     */
    isDataRequest(request) {
        return new URL(request.url).pathname.includes('/resources/data/')
    }

    /**
     * @summary Whether a request is a same-mount GET for `users.jsonl`, handled by the dedicated data cache.
     * @param {Request} request
     * @returns {Boolean}
     */
    isUsersDataRequest(request) {
        if (request.method !== 'GET') {
            return false
        }

        const
            url   = new URL(request.url),
            mount = this.getMountUrl();

        return url.origin === mount.origin
            && url.pathname.startsWith(mount.pathname)
            && url.pathname.endsWith('/resources/data/users.jsonl')
    }

    /**
     * @summary Whether a request is for a shell asset this build precached: the production build files or the root
     * images its theme CSS references. Index data never matches, so it is never served from the shell cache.
     * @param {Request} request
     * @returns {Boolean}
     */
    isShellAssetRequest(request) {
        if (request.method !== 'GET' || this.isDataRequest(request) || this.isConfigRequest(request)) {
            return false
        }

        const
            url    = new URL(request.url),
            mount  = this.getMountUrl(),
            root   = this.getProductionRootUrl(),
            images = this.getImagesRootUrl();

        if (url.origin !== mount.origin) {
            return false
        }

        return url.pathname.startsWith(root.pathname) || url.pathname.startsWith(images.pathname)
    }

    /**
     * @summary Routes only the shell navigation, production config, network-only data and shell assets. Every other
     * request gets no `respondWith`, so the browser handles it directly and nothing is cached indiscriminately.
     * @param {FetchEvent} event
     */
    onFetch(event) {
        const {request} = event;

        if (this.isShellNavigation(request)) {
            event.respondWith(this.respondShellNavigation(request));
            return
        }

        if (this.isConfigRequest(request)) {
            event.respondWith(this.respondShellConfig(request));
            return
        }

        if (this.isUsersDataRequest(request)) {
            event.respondWith(this.respondUsersData(event));
            return
        }

        if (this.isDataRequest(request)) {
            event.respondWith(fetch(request));
            return
        }

        if (this.isShellAssetRequest(request)) {
            event.respondWith(this.respondShellAsset(request))
        }
    }

    /**
     * @summary Network-first production config: an online visit reads the live `buildId` so it registers the new
     * build's worker, while an offline visit falls back to the config that matches the cached complete build.
     * @param {Request} request
     * @returns {Promise<Response>}
     */
    async respondShellConfig(request) {
        try {
            return await fetch(request, {cache: 'reload'})
        } catch {}

        const cache = await caches.open(this.cacheName),
              cached = await cache.match(request, {ignoreSearch: true});

        if (cached) {
            return cached
        }

        throw new Error(`DevIndex production config is unavailable offline: ${request.url}`)
    }

    /**
     * @summary Cache-first shell navigation: returns the cached complete document for this build, and fetches and
     * caches it only when no shell is stored yet. Offline, a cached shell opens exactly as saved.
     * @param {Request} request
     * @returns {Promise<Response>}
     */
    async respondShellNavigation(request) {
        const documentUrl = this.getShellDocumentUrl();
        let cache;

        try {
            cache = await caches.open(this.cacheName);
            const cached = await cache.match(documentUrl, {ignoreSearch: true});

            if (cached) {
                return cached
            }
        } catch {}

        const response = await fetch(request);

        if (response?.ok && cache) {
            await cache.put(documentUrl, response.clone()).catch(() => {})
        }

        return response
    }

    /**
     * @summary Cache-first shell asset lookup. Only the build's precached files answer from the cache; an asset the
     * precache did not store is fetched online without being cached, so the cache never mixes partial builds.
     * @param {Request} request
     * @returns {Promise<Response>}
     */
    async respondShellAsset(request) {
        try {
            const cache = await caches.open(this.cacheName),
                  cached = await cache.match(request, {ignoreSearch: true});

            if (cached) {
                return cached
            }
        } catch {}

        return fetch(request)
    }

    /**
     * @summary Stale-while-revalidate handler for `users.jsonl` backed by `dataCacheName`: serves the last complete
     * snapshot immediately on hit while refreshing in the background, or streams live on miss and commits only a
     * verified complete body.
     * @param {FetchEvent} event
     * @returns {Promise<Response>}
     */
    async respondUsersData(event) {
        const
            {request} = event,
            url       = new URL(request.url),
            cacheKey  = `${url.origin}${url.pathname}`;

        let cache, cached;

        try {
            cache  = await caches.open(this.dataCacheName);
            cached = await cache.match(cacheKey)
        } catch {}

        if (cached) {
            const refresh = this.refreshUsersData(cacheKey, {
                etag        : cached.headers.get('etag'),
                lastModified: cached.headers.get('last-modified')
            });

            event.waitUntil?.(refresh);
            return cached
        }

        const response = await fetch(request);

        if (cache && response?.ok && response.status === 200) {
            const
                clone  = response.clone(),
                commit = (async () => {
                    const entry = await this.verifyUsersResponse(clone);

                    entry && await cache.put(cacheKey, entry.response).catch(() => {})
                })();

            event.waitUntil?.(commit)
        }

        return response
    }

    /**
     * @summary Revalidates `users.jsonl` in the background, commits only a verified complete snapshot, and notifies
     * controlled window clients when the dataset changed.
     * @param {String}      cacheKey
     * @param {Object}      [validators={}]
     * @param {String|null} [validators.etag]
     * @param {String|null} [validators.lastModified]
     * @returns {Promise<Boolean>}
     * @protected
     */
    async refreshUsersData(cacheKey, {etag, lastModified}={}) {
        try {
            const headers = new Headers();

            etag ? headers.set('if-none-match', etag) : lastModified && headers.set('if-modified-since', lastModified);

            const response = await fetch(cacheKey, {cache: 'no-cache', headers});

            if (response.status === 304) {
                return false
            }

            const entry = await this.verifyUsersResponse(response);

            if (!entry) {
                return false
            }

            const
                cache    = await caches.open(this.dataCacheName),
                nextEtag = response.headers.get('etag');

            if (etag && nextEtag && etag === nextEtag) {
                return false
            }

            const
                previous      = await cache.match(cacheKey),
                previousBytes = previous ? new Uint8Array(await previous.arrayBuffer()) : null;

            let same = Boolean(previousBytes && previousBytes.byteLength === entry.bytes.byteLength);

            for (let i = 0; same && i < entry.bytes.byteLength; i++) {
                same = previousBytes[i] === entry.bytes[i]
            }

            if (same) {
                nextEtag && nextEtag !== etag && await cache.put(cacheKey, entry.response);
                return false
            }

            await cache.put(cacheKey, entry.response);

            for (const client of await globalThis.clients?.matchAll?.({type: 'window'}) || []) {
                client.postMessage({
                    action     : 'devindexDataUpdated',
                    destination: 'main',
                    type       : 'devindex-data-updated',
                    url        : cacheKey
                })
            }

            return true
        } catch {
            return false
        }
    }

    /**
     * @summary Reads and verifies a complete `users.jsonl` response (status 200, non-empty, matching uncompressed
     * `Content-Length`, valid JSON object first and last lines) and returns decoded bytes plus a cacheable Response.
     * @param {Response} response
     * @returns {Promise<{bytes: Uint8Array, response: Response}|null>}
     * @protected
     */
    async verifyUsersResponse(response) {
        try {
            if (!response?.ok || response.status !== 200) {
                return null
            }

            const
                bytes           = new Uint8Array(await response.arrayBuffer()),
                contentLength   = response.headers.get('content-length')?.trim(),
                contentEncoding = response.headers.get('content-encoding')?.trim().toLowerCase(),
                isSpace         = code => code === 32 || code === 9 || code === 10 || code === 13;

            if (!bytes.byteLength) {
                return null
            }

            if ((!contentEncoding || contentEncoding === 'identity') && contentLength) {
                if (!/^\d+$/.test(contentLength) || bytes.byteLength !== Number(contentLength)) {
                    return null
                }
            }

            let start = 0,
                end   = bytes.byteLength - 1;

            while (start <= end && isSpace(bytes[start])) start++;
            while (end >= start && isSpace(bytes[end]))   end--;

            if (start > end) {
                return null
            }

            let firstEnd  = start,
                lastStart = end;

            while (firstEnd <= end && bytes[firstEnd] !== 10 && bytes[firstEnd] !== 13) firstEnd++;
            while (lastStart > start && bytes[lastStart - 1] !== 10 && bytes[lastStart - 1] !== 13) lastStart--;

            const
                decoder = new TextDecoder('utf-8', {fatal: true}),
                isObj   = slice => {
                    const value = JSON.parse(decoder.decode(slice));

                    return Boolean(
                        value && typeof value === 'object' && !Array.isArray(value)
                        && typeof (value.l ?? value.login) === 'string'
                    )
                };

            if (!isObj(bytes.subarray(start, firstEnd)) || (lastStart > start && !isObj(bytes.subarray(lastStart, end + 1)))) {
                return null
            }

            const headers = new Headers({'content-length': String(bytes.byteLength)});

            for (const name of ['content-type', 'etag', 'last-modified']) {
                const value = response.headers.get(name);

                value && headers.set(name, value)
            }

            !headers.has('content-type') && headers.set('content-type', 'application/json');

            return {bytes, response: new Response(bytes, {status: 200, headers})}
        } catch {
            return null
        }
    }

    /**
     * @summary Preloads every file the assembler listed for the shell into this build's scoped cache and rejects an
     * incomplete transfer, so a build is never declared ready with missing files.
     * @returns {Promise<{files: Number, success: Boolean}>}
     */
    async precacheShell() {
        const
            mount       = this.getMountUrl(),
            manifestUrl = new URL(this.shellManifestPath, mount).href,
            response    = await fetch(manifestUrl, {cache: 'reload'});

        if (!response.ok) {
            throw new Error(`DevIndex shell manifest is unavailable (${response.status}): ${manifestUrl}`)
        }

        const manifest = await response.json();

        if ((this.buildId || manifest.buildId) && manifest.buildId !== this.buildId) {
            throw new Error(`DevIndex shell manifest build ${manifest.buildId} does not match worker build ${this.buildId}`)
        }

        const {files} = manifest;

        if (!Array.isArray(files) || files.length === 0) {
            throw new Error(`DevIndex shell manifest at ${manifestUrl} has no file list`)
        }

        const urls = [...new Set(files.map(file => {
            if (typeof file !== 'string' || !file.startsWith('./') || file.includes('\\')) {
                throw new Error(`DevIndex shell manifest at ${manifestUrl} has an invalid file entry: ${file}`)
            }

            const url = new URL(file, mount);

            if (url.origin !== mount.origin || !url.pathname.startsWith(mount.pathname)) {
                throw new Error(`DevIndex shell manifest entry leaves the mount: ${file}`)
            }

            if (url.pathname.includes('/resources/data/')) {
                throw new Error(`DevIndex shell manifest entry names index data: ${file}`)
            }

            return url.href
        }))];

        for (let offset = 0; offset < urls.length; offset += 60) {
            const result = await this.preloadAssets({
                cacheName  : this.cacheName,
                files      : urls.slice(offset, offset + 60).map(url => new Request(url, {cache: 'reload'})),
                forceReload: true
            });

            if (!result?.success || result.failed?.length) {
                const failed = (result?.failed || []).map(item => item?.url || String(item));

                throw new Error(`DevIndex shell precache incomplete: ${failed.join(', ')}`)
            }
        }

        const cache = await caches.open(this.cacheName);

        if (!await cache.match(this.getShellDocumentUrl(), {ignoreSearch: true})) {
            throw new Error(`DevIndex shell precache left the entry document uncached: ${this.getShellDocumentUrl()}`)
        }

        return {files: urls.length, success: true}
    }

    /**
     * @summary Handles `install` as a complete transfer: activates only after the shell precache succeeded, and
     * rejects otherwise so the previous build stays active.
     * @param {ExtendableEvent} event
     */
    onInstall(event) {
        event.waitUntil(this.installShell())
    }

    /**
     * @summary Completes installation by precaching the shell and then activating this build. A failed precache keeps
     * the active worker and its cache untouched.
     * @returns {Promise<void>}
     */
    async installShell() {
        try {
            await this.precacheShell();
            await globalThis.skipWaiting()
        } catch (error) {
            // Only this failed build's own cache is removed: the active build's cache has another build key.
            await caches.delete(this.cacheName).catch(() => {});
            console.error('DevIndex shell install incomplete; keeping the active build.', error);
            throw error
        }
    }
}

export default Neo.setupClass(ServiceWorker);
