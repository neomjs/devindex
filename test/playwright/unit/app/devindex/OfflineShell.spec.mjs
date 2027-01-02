import {setup} from '../../../setup.mjs';

const appName = 'DevIndexOfflineShellTest';

setup({
    appConfig: {
        name: appName
    }
});

import {test, expect} from '@playwright/test';
import ServiceWorker    from '../../../../../ServiceWorker.mjs';

const
    MOUNT   = 'https://example.test/devindex/',
    SHELL   = '<!doctype html><html><body>shell</body></html>',
    MANIFEST = {
        buildId: 'build-a',
        files  : [
            './',
            './dist/production/main.js',
            './dist/production/apps/devindex/neo-config.json'
        ]
    };

/**
 * @summary A minimal in-memory CacheStorage that mirrors the URL matching the shell relies on: requests and strings
 * are keyed by absolute URL, and `ignoreSearch` compares origin and pathname.
 */
class MemoryCache {
    entries = new Map()

    keyOf(request, ignoreSearch=false) {
        const url = new URL(typeof request === 'string' ? request : request.url);

        return ignoreSearch ? `${url.origin}${url.pathname}` : url.href
    }

    async match(request, options={}) {
        const key = this.keyOf(request, options.ignoreSearch);

        if (options.ignoreSearch) {
            for (const [entryKey, response] of this.entries) {
                const url = new URL(entryKey);

                if (`${url.origin}${url.pathname}` === key) {
                    return response.clone()
                }
            }

            return undefined
        }

        return this.entries.has(key) ? this.entries.get(key).clone() : undefined
    }

    async put(request, response) {
        this.entries.set(this.keyOf(request), response.clone())
    }

    async delete(request, options={}) {
        return this.entries.delete(this.keyOf(request, options.ignoreSearch))
    }

    async keys() {
        return [...this.entries.keys()].map(url => new Request(url))
    }
}

function installCaches() {
    const stores = new Map();

    globalThis.caches = {
        async open(name) {
            if (!stores.has(name)) {
                stores.set(name, new MemoryCache())
            }

            return stores.get(name)
        },
        async keys() {
            return [...stores.keys()]
        },
        async delete(name) {
            return stores.delete(name)
        },
        async match(request, options) {
            for (const cache of stores.values()) {
                const found = await cache.match(request, options);

                if (found) {
                    return found
                }
            }
        },
        async has(name) {
            return stores.has(name)
        }
    };

    return stores
}

function mockNetwork(responses) {
    const calls = [];

    globalThis.fetch = async (input, init) => {
        const url = typeof input === 'string' ? input : input.url;

        calls.push({url, request: input, init});

        const hit = responses[url] ?? responses[new URL(url).pathname];

        if (hit instanceof Error) {
            throw hit
        }

        if (hit === undefined) {
            return new Response('missing', {status: 404})
        }

        return new Response(typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body), {
            status   : hit.status ?? 200,
            headers  : {'content-type': hit.type ?? 'text/javascript'}
        })
    };

    return calls
}

function fetchEvent(request) {
    let responded;

    return {
        request,
        respondWith(promise) {
            responded = promise
        },
        response() {
            return responded
        }
    }
}

function request(url, options={}) {
    return {
        method : options.method  ?? 'GET',
        mode   : options.mode    ?? 'cors',
        url
    }
}

await import('../../../../../node_modules/neo.mjs/src/Neo.mjs');
await import('../../../../../node_modules/neo.mjs/src/core/_export.mjs');

const worker = ServiceWorker;

test.describe('DevIndex offline shell worker', () => {
    let originalRegistration, originalSkipWaiting, stores;

    test.beforeEach(() => {
        originalRegistration = globalThis.registration;
        originalSkipWaiting  = globalThis.skipWaiting;
        stores               = installCaches();

        globalThis.registration = {scope: MOUNT};
        globalThis.skipWaiting  = async () => {};
        worker.buildId          = 'build-a'
    });

    test.afterEach(() => {
        globalThis.registration = originalRegistration;
        globalThis.skipWaiting  = originalSkipWaiting;
        worker.buildId          = null
    });

    test('shell cache names stay scoped to the mount, version and build', () => {
        expect(worker.cacheName).toBe('neo-runtime:/devindex/:14.3.0:build-a');

        // A sibling mount's name must not share this prefix, or one registration's cleanup could delete the other
        globalThis.registration = {scope: 'https://example.test/devindex/other/'};
        expect(worker.cacheName).toBe('neo-runtime:/devindex/other/:14.3.0:build-a');

        globalThis.registration = {scope: 'https://example.test/other/'};
        expect(worker.getCachePrefix('neo-runtime')).toBe('neo-runtime:/other/:');
        expect(worker.cacheName.startsWith(worker.getCachePrefix('neo-runtime'))).toBe(true)
    });

    test('install precaches the complete build and activates only after every file arrived', async () => {
        let skipped = false;

        globalThis.skipWaiting = async () => {
            skipped = true
        };

        const
            calls = mockNetwork({
                [new URL('devindex-shell.json', MOUNT).href]: {body: MANIFEST, type: 'application/json'},
                [`${MOUNT}devindex-shell.json`]: {body: MANIFEST, type: 'application/json'},
                [`${MOUNT}dist/production/main.js`]: {body: 'main()'},
                [`${MOUNT}dist/production/apps/devindex/neo-config.json`]: {body: '{}'},
                [MOUNT]: {body: SHELL, type: 'text/html'}
            });

        await worker.installShell();

        expect(skipped).toBe(true);

        const cache = await caches.open(worker.cacheName);

        expect(await (await cache.match(MOUNT)).text()).toBe(SHELL);
        expect(await cache.match(`${MOUNT}dist/production/main.js`)).toBeTruthy();
        expect(await cache.match(`${MOUNT}dist/production/apps/devindex/neo-config.json`)).toBeTruthy();
        expect(calls.some(({url}) => url.endsWith('devindex-shell.json'))).toBe(true);
        expect(stores.get(worker.cacheName).entries.size).toBe(3)
    });

    test('a missing required file rejects install, does not activate, and leaves the previous build cache intact', async () => {
        const
            previousCache = await caches.open('neo-runtime:/devindex/:14.3.0:build-old'),
            previousBody  = new Response('<?>', {status: 200, headers: {'content-type': 'text/html'}});

        await previousCache.put(MOUNT, previousBody);

        let skipped = false;

        globalThis.skipWaiting = async () => {
            skipped = true
        };

        mockNetwork({
            [new URL('devindex-shell.json', MOUNT).href]: {body: MANIFEST, type: 'application/json'},
            [`${MOUNT}devindex-shell.json`]: {body: MANIFEST, type: 'application/json'},
            [`${MOUNT}dist/production/main.js`]: {body: 'main()'},
            [`${MOUNT}dist/production/apps/devindex/neo-config.json`]: new Error('offline')
        });

        await expect(worker.installShell()).rejects.toThrow(/precache incomplete/);
        expect(skipped).toBe(false);

        // Old build stays complete and usable
        expect(await (await previousCache.match(MOUNT)).text()).toBe('<?>');
        expect(stores.has('neo-runtime:/devindex/:14.3.0:build-old')).toBe(true);
        expect(stores.has(worker.cacheName)).toBe(false)
    });

    test('a manifest from another build is refused before any file is cached', async () => {
        let skipped = false;

        globalThis.skipWaiting = async () => {
            skipped = true
        };

        worker.buildId = 'build-b';
        mockNetwork({
            [`${MOUNT}devindex-shell.json`]: {body: MANIFEST, type: 'application/json'}
        });

        await expect(worker.precacheShell()).rejects.toThrow(/does not match worker build/);
        expect(skipped).toBe(false);
        expect(stores.has(worker.cacheName)).toBe(false)
    });

    test('a navigation to the saved bookmark is answered from the cached shell with query and hash ignored', async () => {
        globalThis.fetch = async () => {
            throw new Error('offline')
        };

        const cache = await caches.open(worker.cacheName);

        await cache.put(MOUNT, new Response(SHELL, {status: 200, headers: {'content-type': 'text/html'}}));

        const
            event = fetchEvent(request(`${MOUNT}?country=DE#/home`, {mode: 'navigate'})),
            onFetch = worker.onFetch.bind(worker);

        onFetch(event);

        const response = await event.response();

        expect(await response.text()).toBe(SHELL);
        expect(response.headers.get('content-type')).toContain('text/html')
    });

    test('a missing asset request is not answered with the shell document', async () => {
        const
            cache = await caches.open(worker.cacheName),
            calls = mockNetwork({
                [`${MOUNT}dist/production/missing.js`]: {status: 404, body: 'not found', type: 'text/plain'}
            });

        globalThis.skipWaiting = async () => {};
        await cache.put(MOUNT, new Response(SHELL, {status: 200, headers: {'content-type': 'text/html'}}));

        const
            event = fetchEvent(request(`${MOUNT}dist/production/missing.js`)),
            onFetch = worker.onFetch.bind(worker);

        // The cached document alone does not make an asset a shell response
        onFetch(event);

        const response = await event.response();

        expect(response.status).toBe(404);
        expect(calls.some(({url}) => url.endsWith('missing.js'))).toBe(true)
    });

    test('index data is network-only: a 200 is never stored in any cache and an offline fetch fails', async () => {
        const
            dataUrl = `${MOUNT}apps/devindex/resources/data/users.jsonl`,
            calls   = mockNetwork({
                [dataUrl]: {body: '{"l":"live"}', type: 'application/json'},
                [`${MOUNT}dist/production/apps/devindex/resources/data/users.jsonl`]: {body: '{"l":"build"}', type: 'application/json'}
            });

        await (await caches.open(worker.cacheName)).put(MOUNT, new Response(SHELL, {status: 200, headers: {'content-type': 'text/html'}}));

        const onFetch = worker.onFetch.bind(worker);

        for (const url of [dataUrl, `${MOUNT}dist/production/apps/devindex/resources/data/users.jsonl`]) {
            expect(worker.isShellAssetRequest(request(url)), `${url} is not a shell asset`).toBe(false);
            expect(worker.networkFirstPaths).toEqual([]);
            expect(worker.cachePaths).toEqual([]);

            const event = fetchEvent(request(url));

            onFetch(event);

            const response = await event.response();

            expect(await response.text()).toBe(url.includes('dist/production') ? '{"l":"build"}' : '{"l":"live"}');

            for (const name of await caches.keys()) {
                expect(await (await caches.open(name)).match(url, {ignoreSearch: true}), `${url} must stay out of ${name}`).toBeUndefined()
            }
        }

        // Offline: the data request fails instead of answering with cached data or the shell document
        globalThis.fetch = async () => {
            throw new Error('offline')
        };

        const offline = fetchEvent(request(dataUrl));

        onFetch(offline);

        await expect(offline.response()).rejects.toThrow(/offline/)
    });

    test('unmatched requests are not intercepted or dynamically cached under the mount', async () => {
        const
            cache = await caches.open(worker.cacheName),
            calls = mockNetwork({
                [`${MOUNT}node_modules/pkg/file.mjs`]: {body: 'external()'},
                [`${MOUNT}resources/css/app.css`]: {body: 'body{}'},
                ['https://cdn.example.test/library.js']: {body: 'lib()'}
            });

        await cache.put(MOUNT, new Response(SHELL, {status: 200, headers: {'content-type': 'text/html'}}));

        const onFetch = worker.onFetch.bind(worker);

        for (const url of [
            `${MOUNT}node_modules/pkg/file.mjs`,
            `${MOUNT}resources/css/app.css`,
            'https://cdn.example.test/library.js'
        ]) {
            const event = fetchEvent(request(url));

            onFetch(event);

            expect(event.response(), `${url} has no respondWith`).toBeUndefined()
        }

        expect(calls).toHaveLength(0);
        expect(worker.cachePaths).toEqual([])
    });

    test('root images the production theme CSS references are served from the shell cache', async () => {
        const
            cache = await caches.open(worker.cacheName),
            image = `${MOUNT}resources/images/logo/neo_logo_primary.svg`;

        await cache.put(image, new Response('<svg/>', {status: 200, headers: {'content-type': 'image/svg+xml'}}));
        globalThis.fetch = async () => {
            throw new Error('network must not be reached for a cached shell image')
        };

        const
            event = fetchEvent(request(image)),
            onFetch = worker.onFetch.bind(worker);

        onFetch(event);

        expect(await (await event.response()).text()).toBe('<svg/>')
    });

    test('a complete production asset is served from this build cache, including worker URLs with a query', async () => {
        const
            cache = await caches.open(worker.cacheName),
            asset = `${MOUNT}dist/production/appworker.js`;

        await cache.put(asset, new Response('app()', {status: 200, headers: {'content-type': 'text/javascript'}}));
        globalThis.fetch = async () => {
            throw new Error('network must not be reached for a cached build asset')
        };

        const
            event = fetchEvent(request(`${asset}?buildId=build-a`)),
            onFetch = worker.onFetch.bind(worker);

        onFetch(event);

        const response = await event.response();

        expect(response.status).toBe(200);
        expect(await response.text()).toBe('app()')
    });

    test('production config is network-first online and falls back to the complete cached build offline', async () => {
        const
            cache  = await caches.open(worker.cacheName),
            config = `${MOUNT}dist/production/neo-config.json`;

        await cache.put(config, new Response('{"buildId":"build-a"}', {status: 200, headers: {'content-type': 'application/json'}}));
        mockNetwork({[config]: {body: {buildId: 'build-b'}, type: 'application/json'}});

        const onFetch = worker.onFetch.bind(worker);

        // Online: the live config reaches the page, so it can register the new build's worker
        const online = fetchEvent(request(config));

        onFetch(online);

        expect(JSON.parse(await (await online.response()).text()).buildId).toBe('build-b');

        // Offline: the cached complete build's config answers, matching the cache's scripts
        globalThis.fetch = async () => {
            throw new Error('offline')
        };

        const offline = fetchEvent(request(config));

        onFetch(offline);

        expect(await (await offline.response()).text()).toBe('{"buildId":"build-a"}');
        expect(worker.networkFirstPaths).toEqual([]);
        expect(worker.cachePaths).toEqual([])
    });

    test('activation cleanup keeps sibling mount caches untouched', async () => {
        const
            sibling = 'neo-runtime:/devindex/other/:14.3.0:build-x',
            older   = 'neo-runtime:/devindex/:14.3.0:build-old';

        await caches.open(sibling);
        await caches.open(older);
        await caches.open(worker.cacheName);

        await worker.cleanUpCaches();

        expect((await caches.keys()).sort()).toEqual([sibling, worker.cacheName].sort());
        expect(await caches.has(sibling)).toBe(true);
        expect(await caches.has(older)).toBe(false)
    });

    test('the shell manifest lists only mount-local shell files and never index data', async () => {
        const {files} = MANIFEST;
        const resolved = files.map(file => new URL(file, MOUNT).href);

        expect(resolved.every(url => url.startsWith(MOUNT))).toBe(true);
        expect(files.some(file => file.includes('/resources/data/'))).toBe(false);
        expect(files.some(file => file.includes('..'))).toBe(false)
    });
});
