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

        if (typeof hit === 'function') {
            return hit(input, init)
        }

        if (hit instanceof Error) {
            throw hit
        }

        if (hit === undefined) {
            return new Response('missing', {status: 404})
        }

        const
            status  = hit.status ?? 200,
            headers = {'content-type': hit.type ?? 'text/javascript', ...(hit.headers || {})};

        if (status === 204 || status === 304) {
            return new Response(null, {status, headers})
        }

        return new Response(typeof hit.body === 'string' ? hit.body : JSON.stringify(hit.body), {status, headers})
    };

    return calls
}

function fetchEvent(request) {
    let responded;
    const waits = [];

    return {
        request,
        respondWith(promise) {
            responded = promise
        },
        waitUntil(promise) {
            waits.push(promise)
        },
        response() {
            return responded
        },
        async settled() {
            await Promise.allSettled(waits)
        }
    }
}

function mockWindowClients() {
    const messages = [];

    globalThis.clients = {
        async matchAll() {
            return [{postMessage: msg => messages.push(msg)}]
        }
    };

    return messages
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
    let originalClients, originalRegistration, originalSkipWaiting, stores;

    test.beforeEach(() => {
        originalClients      = globalThis.clients;
        originalRegistration = globalThis.registration;
        originalSkipWaiting  = globalThis.skipWaiting;
        stores               = installCaches();

        globalThis.registration = {scope: MOUNT};
        globalThis.skipWaiting  = async () => {};
        worker.buildId          = 'build-a'
    });

    test.afterEach(() => {
        globalThis.clients        = originalClients;
        globalThis.registration   = originalRegistration;
        globalThis.skipWaiting    = originalSkipWaiting;
        worker.buildId            = null;
        worker.dataNetworkTimeout = 8000
    });

    test('shell and data cache names stay scoped to the mount and separated from each other', () => {
        expect(worker.cacheName).toBe('neo-runtime:/devindex/:14.3.0:build-a');
        expect(worker.dataCacheName).toBe('devindex-data-v1:/devindex/');
        expect(worker.dataCacheName.startsWith(worker.getCachePrefix('neo-runtime'))).toBe(false);

        // A sibling mount's name must not share this prefix, or one registration's cleanup could delete the other
        globalThis.registration = {scope: 'https://example.test/devindex/other/'};
        expect(worker.cacheName).toBe('neo-runtime:/devindex/other/:14.3.0:build-a');
        expect(worker.dataCacheName).toBe('devindex-data-v1:/devindex/other/');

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

    test('non-users /resources/data/* files stay strictly network-only and never enter any cache', async () => {
        const
            manifestUrl  = `${MOUNT}apps/devindex/resources/data/manifest.json`,
            thresholdUrl = `${MOUNT}apps/devindex/resources/data/threshold.json`;

        mockNetwork({
            [manifestUrl] : {body: '{"userCount":50000}', type: 'application/json'},
            [thresholdUrl]: {body: '{"min":100}', type: 'application/json'}
        });

        await (await caches.open(worker.cacheName)).put(MOUNT, new Response(SHELL, {status: 200, headers: {'content-type': 'text/html'}}));

        const onFetch = worker.onFetch.bind(worker);

        for (const url of [manifestUrl, thresholdUrl]) {
            expect(worker.isShellAssetRequest(request(url))).toBe(false);
            expect(worker.isUsersDataRequest(request(url))).toBe(false);

            const event = fetchEvent(request(url));

            onFetch(event);

            const response = await event.response();

            await event.settled();
            expect(response.status).toBe(200);

            for (const name of await caches.keys()) {
                expect(await (await caches.open(name)).match(url, {ignoreSearch: true}), `${url} must stay out of ${name}`).toBeUndefined()
            }
        }

        globalThis.fetch = async () => {
            throw new Error('offline')
        };

        const offline = fetchEvent(request(manifestUrl));

        onFetch(offline);
        await expect(offline.response()).rejects.toThrow(/offline/)
    });

    test('users.jsonl is network-first: changed list shows no old row, skips matching ETag, and stays out of shell cache', async () => {
        const
            dataUrl  = `${MOUNT}apps/devindex/resources/data/users.jsonl`,
            v1       = '{"l":"alice","tc":100}\n{"l":"bob","tc":50}\n',
            v2       = '{"l":"carol","tc":200}\n{"l":"dave","tc":75}\n',
            messages = mockWindowClients();

        mockNetwork({
            [dataUrl]: {
                body   : v1,
                type   : 'application/json',
                headers: {etag: '"v1"', 'last-modified': 'Fri, 01 Jan 2027 06:00:00 GMT'}
            }
        });

        await (await caches.open(worker.cacheName)).put(MOUNT, new Response(SHELL, {status: 200, headers: {'content-type': 'text/html'}}));

        const
            onFetch = worker.onFetch.bind(worker),
            first   = fetchEvent(request(dataUrl));

        expect(worker.isShellAssetRequest(request(dataUrl))).toBe(false);
        expect(worker.isUsersDataRequest(request(dataUrl))).toBe(true);

        onFetch(first);
        expect(await (await first.response()).text()).toBe(v1);
        await first.settled();

        // Stored strictly in dataCacheName, never in the build-keyed shell cache
        expect(await (await caches.open(worker.cacheName)).match(dataUrl, {ignoreSearch: true})).toBeUndefined();

        const dataCache = await caches.open(worker.dataCacheName);

        expect(await (await dataCache.match(dataUrl)).text()).toBe(v1);
        expect(messages.at(-1)).toEqual({action: 'devindexOfflineData', date: null, destination: 'main', offline: false});

        // Matching ETag skips cache.put() completely
        let puts = 0;
        const originalPut = dataCache.put.bind(dataCache);

        dataCache.put = (...args) => {
            puts++;
            return originalPut(...args)
        };

        const same = fetchEvent(request(dataUrl));

        onFetch(same);
        expect(await (await same.response()).text()).toBe(v1);
        await same.settled();
        expect(puts).toBe(0);

        // Changed list online streams v2 directly with zero old rows and updates the cache
        mockNetwork({
            [dataUrl]: {
                body   : v2,
                type   : 'application/json',
                headers: {etag: '"v2"', 'last-modified': 'Sat, 02 Jan 2027 06:00:00 GMT'}
            }
        });

        const changed = fetchEvent(request(dataUrl));

        onFetch(changed);

        const changedText = await (await changed.response()).text();

        await changed.settled();

        expect(changedText).toBe(v2);
        expect(changedText).not.toContain('alice');
        expect(puts).toBe(1);
        expect(await (await dataCache.match(dataUrl)).text()).toBe(v2);
        expect(messages.at(-1)).toEqual({action: 'devindexOfflineData', date: null, destination: 'main', offline: false})
    });

    test('users.jsonl falls back to stored list with date when offline or non-OK, and fails cleanly on cold miss', async () => {
        const
            dataUrl  = `${MOUNT}apps/devindex/resources/data/users.jsonl`,
            v1       = '{"l":"alice","tc":100}\n{"l":"bob","tc":50}\n',
            date     = 'Fri, 01 Jan 2027 06:00:00 GMT',
            messages = mockWindowClients(),
            onFetch  = worker.onFetch.bind(worker);

        // Cold miss offline rejects; cold miss 500 passes through
        globalThis.fetch = async () => {
            throw new Error('offline')
        };

        const coldOffline = fetchEvent(request(dataUrl));

        onFetch(coldOffline);
        await expect(coldOffline.response()).rejects.toThrow(/offline/);

        mockNetwork({[dataUrl]: {body: 'error', status: 500, type: 'text/plain'}});

        const coldError = fetchEvent(request(dataUrl));

        onFetch(coldError);
        expect((await coldError.response()).status).toBe(500);
        await coldError.settled();

        // Populate data cache, then verify both offline rejection and HTTP 500 serve cached v1 with date
        const cache = await caches.open(worker.dataCacheName);

        await cache.put(dataUrl, new Response(v1, {
            status : 200,
            headers: {'content-type': 'application/json', etag: '"v1"', 'last-modified': date}
        }));

        for (const scenario of [new Error('offline'), {body: 'error', status: 503, type: 'text/plain'}]) {
            messages.length = 0;
            mockNetwork({[dataUrl]: scenario});

            const event = fetchEvent(request(dataUrl));

            onFetch(event);
            expect(await (await event.response()).text()).toBe(v1);
            await event.settled();
            expect(messages).toEqual([{action: 'devindexOfflineData', date, destination: 'main', offline: true}])
        }
    });

    test('users.jsonl returns the new list when storage is full or cache.put rejects, keeping stored v1 intact', async () => {
        const
            dataUrl  = `${MOUNT}apps/devindex/resources/data/users.jsonl`,
            v1       = '{"l":"alice","tc":100}\n',
            v2       = '{"l":"carol","tc":200}\n',
            messages = mockWindowClients(),
            cache    = await caches.open(worker.dataCacheName);

        await cache.put(dataUrl, new Response(v1, {status: 200, headers: {'content-type': 'application/json', etag: '"v1"'}}));

        cache.put = async () => {
            throw new DOMException('Quota exceeded', 'QuotaExceededError')
        };

        mockNetwork({[dataUrl]: {body: v2, type: 'application/json', headers: {etag: '"v2"'}}});

        const
            onFetch = worker.onFetch.bind(worker),
            event   = fetchEvent(request(dataUrl));

        onFetch(event);

        const text = await (await event.response()).text();

        await event.settled();

        expect(text).toBe(v2);
        expect(await (await cache.match(dataUrl)).text()).toBe(v1);
        expect(messages.at(-1)).toEqual({action: 'devindexOfflineData', date: null, destination: 'main', offline: false})
    });

    test('users.jsonl falls back to stored list when network hangs past dataNetworkTimeout, and stops clone on reader cancel', async () => {
        const
            dataUrl  = `${MOUNT}apps/devindex/resources/data/users.jsonl`,
            v1       = '{"l":"alice","tc":100}\n',
            date     = 'Fri, 01 Jan 2027 06:00:00 GMT',
            messages = mockWindowClients(),
            cache    = await caches.open(worker.dataCacheName),
            onFetch  = worker.onFetch.bind(worker);

        worker.dataNetworkTimeout = 40;
        await cache.put(dataUrl, new Response(v1, {
            status : 200,
            headers: {'content-type': 'application/json', etag: '"v1"', 'last-modified': date}
        }));

        let aborted = false;

        globalThis.fetch = (_input, init) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
                aborted = true;
                reject(new DOMException('Aborted', 'AbortError'))
            })
        });

        const hanging = fetchEvent(request(dataUrl));

        onFetch(hanging);
        expect(await (await hanging.response()).text()).toBe(v1);
        await hanging.settled();

        expect(aborted).toBe(true);
        expect(messages).toEqual([{action: 'devindexOfflineData', date, destination: 'main', offline: true}]);

        // Caller abort must not fall back to the cached copy
        const callerController = new AbortController();

        callerController.abort();

        const callerAbortEvent = fetchEvent({...request(dataUrl), signal: callerController.signal});

        globalThis.fetch = async () => {
            throw new DOMException('Aborted by caller', 'AbortError')
        };

        onFetch(callerAbortEvent);
        await expect(callerAbortEvent.response()).rejects.toThrow(/Aborted by caller/);

        // Reader cancel on a live streaming response aborts the upstream fetch so the clone stops reading
        let streamAborted = false;

        globalThis.fetch = async (_input, init) => new Response(new ReadableStream({
            start(controller) {
                controller.enqueue(new TextEncoder().encode('{"l":"carol"}\n'));
                init?.signal?.addEventListener('abort', () => {
                    streamAborted = true;
                    controller.error(new DOMException('Aborted', 'AbortError'))
                })
            }
        }), {status: 200, headers: {'content-type': 'application/json', etag: '"v2"'}});

        const cancelEvent = fetchEvent(request(dataUrl));

        onFetch(cancelEvent);

        const
            streamRes = await cancelEvent.response(),
            reader    = streamRes.body.getReader();

        await reader.read();
        await reader.cancel();
        expect(streamAborted).toBe(true)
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

    test('activation cleanup and failed shell install preserve dataCacheName and sibling caches', async () => {
        const
            sibling = 'neo-runtime:/devindex/other/:14.3.0:build-x',
            older   = 'neo-runtime:/devindex/:14.3.0:build-old',
            dataUrl = `${MOUNT}apps/devindex/resources/data/users.jsonl`;

        await caches.open(sibling);
        await caches.open(older);
        await caches.open(worker.cacheName);
        await (await caches.open(worker.dataCacheName)).put(dataUrl, new Response('{"l":"alice"}\n', {status: 200}));

        await worker.cleanUpCaches();

        expect((await caches.keys()).sort()).toEqual([worker.dataCacheName, sibling, worker.cacheName].sort());
        expect(await caches.has(sibling)).toBe(true);
        expect(await caches.has(older)).toBe(false);
        expect(await caches.has(worker.dataCacheName)).toBe(true);

        // A failed next-build install removes only that build's shell cache, never dataCacheName
        worker.buildId = 'build-failed';
        mockNetwork({
            [`${MOUNT}devindex-shell.json`]: new Error('offline')
        });

        await expect(worker.installShell()).rejects.toThrow();
        expect(await caches.has(worker.dataCacheName)).toBe(true);
        expect(await (await (await caches.open(worker.dataCacheName)).match(dataUrl)).text()).toBe('{"l":"alice"}\n')
    });

    test('the shell manifest lists only mount-local shell files and never index data', async () => {
        const {files} = MANIFEST;
        const resolved = files.map(file => new URL(file, MOUNT).href);

        expect(resolved.every(url => url.startsWith(MOUNT))).toBe(true);
        expect(files.some(file => file.includes('/resources/data/'))).toBe(false);
        expect(files.some(file => file.includes('..'))).toBe(false)
    });
});
