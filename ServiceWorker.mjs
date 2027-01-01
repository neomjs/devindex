import Neo         from './node_modules/neo.mjs/src/Neo.mjs';
import * as core   from './node_modules/neo.mjs/src/core/_export.mjs';
import ServiceBase from './node_modules/neo.mjs/src/worker/ServiceBase.mjs';

/**
 * @summary DevIndex's service worker keeps the assembled production shell at the project mount: it precaches one
 * complete build and serves the saved entry document plus that build's assets from its own build-keyed cache.
 *
 * `ServiceBase` provides the registration scope, engine version and build id in the cache name, the network-first
 * data route and the old-cache cleanup. This subclass adds the mount-scoped offline shell:
 * - navigation to the mount entry answers from the complete build cache, keeping the public URL and query intact;
 * - production build requests answer from that same cache, so a shell never mixes files of two builds;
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
     * @summary Only index data stays network-first. The shell keeps its own build's config and main files so a
     * partially deployed build cannot combine a new `neo-config.json` with the previous build's scripts.
     * @member {String[]} networkFirstPaths=['/resources/data/']
     */
    networkFirstPaths = [
        '/resources/data/'
    ]
    /**
     * @member {String} workerId='service'
     * @protected
     */
    workerId = 'service'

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
     * @summary Whether a request is for a production build asset inside this registration's mount. Data belongs to
     * the index layer, never to the shell cache, so `/resources/data/` stays out of this route.
     * @param {Request} request
     * @returns {Boolean}
     */
    isProductionAssetRequest(request) {
        if (request.method !== 'GET') {
            return false
        }

        const
            url  = new URL(request.url),
            root = this.getProductionRootUrl();

        return url.origin === root.origin &&
            url.pathname.startsWith(root.pathname) &&
            !url.pathname.includes('/resources/data/')
    }

    /**
     * @summary Routes the shell navigation and production build requests through the shell cache and leaves every
     * other request, data included, to `ServiceBase`.
     * @param {FetchEvent} event
     */
    onFetch(event) {
        const {request} = event;

        if (this.isShellNavigation(request)) {
            event.respondWith(this.respondShellNavigation(request));
            return
        }

        // Config, data and any other network-first request keep ServiceBase's live-first route, even inside the
        // production build: the shell cache must not pin a previous build's `neo-config.json`.
        if (this.networkFirstPaths.some(key => request.url.includes(key))) {
            super.onFetch(event);
            return
        }

        if (this.isProductionAssetRequest(request)) {
            event.respondWith(this.respondShellAsset(request));
            return
        }

        super.onFetch(event)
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
     * @summary Cache-first production asset lookup. A cache failure falls back to the network instead of blocking an
     * online boot; a missing cached asset is fetched and cached when available.
     * @param {Request} request
     * @returns {Promise<Response>}
     */
    async respondShellAsset(request) {
        let cache;

        try {
            cache = await caches.open(this.cacheName);
            const cached = await cache.match(request, {ignoreSearch: true});

            if (cached) {
                return cached
            }
        } catch {}

        const response = await fetch(request);

        if (response?.ok) {
            try {
                cache ??= await caches.open(this.cacheName);
                await cache.put(request, response.clone())
            } catch {}
        }

        return response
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
