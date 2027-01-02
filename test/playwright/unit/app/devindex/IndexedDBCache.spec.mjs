import {setup} from '../../../setup.mjs';

const appName = 'DevIndexIndexedDBCacheTest';

setup({
    appConfig: {
        name: appName
    }
});

import {test, expect} from '@playwright/test';
import Neo            from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import                     '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import Contributors   from '../../../../../apps/devindex/store/Contributors.mjs';
import IndexedDBCache from '../../../../../apps/devindex/data/connection/IndexedDBCache.mjs';

/**
 * @summary Minimal deterministic in-memory `IDBFactory` double supporting multi-store atomic transactions,
 * rollback on write errors, open failures, and direct store mutation for corruption tests.
 */
class MemoryIndexedDB {
    databases       = new Map()
    failOpenError   = null
    failWriteError  = null
    openCalls       = 0
    closedHandles   = 0

    /**
     * @summary Opens or upgrades an in-memory database matching the IndexedDB request lifecycle.
     * @param {String} name
     * @param {Number} [version=1]
     * @returns {Object}
     */
    open(name, version = 1) {
        this.openCalls++;

        const request = {
            error          : null,
            onblocked      : null,
            onerror        : null,
            onsuccess      : null,
            onupgradeneeded: null,
            result         : null
        };

        queueMicrotask(() => {
            if (this.failOpenError) {
                request.error = this.failOpenError;
                request.onerror?.({target: request});
                return
            }

            let record = this.databases.get(name);
            const isUpgrade = !record || version > record.version;

            if (!record) {
                record = {stores: new Map(), version};
                this.databases.set(name, record)
            } else if (version > record.version) {
                record.version = version
            }

            const db = this.createDatabaseHandle(record);
            request.result = db;

            if (isUpgrade) {
                request.onupgradeneeded?.({target: request})
            }

            request.onsuccess?.({target: request})
        });

        return request
    }

    /**
     * @summary Creates a database handle backed by `record.stores` with atomic transaction staging.
     * @param {{stores: Map<String, Map<*, *>>, version: Number}} record
     * @returns {Object}
     */
    createDatabaseHandle(record) {
        const self = this;

        return {
            closed         : false,
            onversionchange: null,
            objectStoreNames: {
                contains(storeName) {
                    return record.stores.has(storeName)
                }
            },
            createObjectStore(storeName) {
                if (!record.stores.has(storeName)) {
                    record.stores.set(storeName, new Map())
                }
                return {name: storeName}
            },
            close() {
                if (!this.closed) {
                    this.closed = true;
                    self.closedHandles++
                }
            },
            transaction(storeNames, mode = 'readonly') {
                const names    = Array.isArray(storeNames) ? storeNames : [storeNames],
                      staged   = new Map(),
                      tx       = {
                          error     : null,
                          onabort   : null,
                          oncomplete: null,
                          onerror   : null,
                          objectStore(storeName) {
                              if (!names.includes(storeName) || !staged.has(storeName)) {
                                  throw new Error(`Object store not in transaction: ${storeName}`)
                              }

                              const backing = staged.get(storeName);

                              return {
                                  clear() {
                                      if (mode !== 'readwrite') {
                                          throw new Error('Cannot clear in readonly transaction')
                                      }
                                      backing.clear();
                                      return createSuccessRequest(undefined)
                                  },
                                  delete(key) {
                                      if (mode !== 'readwrite') {
                                          throw new Error('Cannot delete in readonly transaction')
                                      }
                                      backing.delete(key);
                                      return createSuccessRequest(undefined)
                                  },
                                  get(key) {
                                      const val = backing.get(key);
                                      return createSuccessRequest(val === undefined ? undefined : structuredClone(val))
                                  },
                                  getAll() {
                                      const values = Array.from(backing.values()).map(v => structuredClone(v));
                                      return createSuccessRequest(values)
                                  },
                                  put(value, key) {
                                      if (mode !== 'readwrite') {
                                          throw new Error('Cannot put in readonly transaction')
                                      }
                                      if (self.failWriteError) {
                                          failedError = self.failWriteError;
                                          return createErrorRequest(failedError)
                                      }
                                      backing.set(key, structuredClone(value));
                                      return createSuccessRequest(key)
                                  }
                              }
                          }
                      };

                let failedError = null;

                for (const storeName of names) {
                    const live = record.stores.get(storeName);

                    if (!live) {
                        throw new Error(`Missing object store: ${storeName}`)
                    }

                    // Clone store map for readwrite transactions so failed writes roll back atomically
                    staged.set(storeName, mode === 'readwrite' ? new Map(live) : live)
                }

                const pendingRequests = [];

                function createSuccessRequest(result) {
                    const req = {error: null, onerror: null, onsuccess: null, result};
                    pendingRequests.push(() => req.onsuccess?.({target: req}));
                    return req
                }

                function createErrorRequest(error) {
                    const req = {error, onerror: null, onsuccess: null, result: undefined};
                    pendingRequests.push(() => req.onerror?.({target: req}));
                    return req
                }

                queueMicrotask(() => {
                    while (pendingRequests.length > 0) {
                        const batch = pendingRequests.splice(0, pendingRequests.length);

                        for (const fire of batch) {
                            fire()
                        }
                    }

                    queueMicrotask(() => {
                        if (failedError) {
                            tx.error = failedError;
                            tx.onabort?.({target: tx});
                            return
                        }

                        if (mode === 'readwrite') {
                            for (const [storeName, nextMap] of staged.entries()) {
                                record.stores.set(storeName, nextMap)
                            }
                        }

                        tx.oncomplete?.({target: tx})
                    })
                });

                return tx
            }
        }
    }

    /**
     * @summary Directly inspects raw stored entries in a database object store for test assertions or corruption injection.
     * @param {String} dbName
     * @param {String} storeName
     * @returns {Map<*, *>|null}
     */
    getRawStore(dbName, storeName) {
        return this.databases.get(dbName)?.stores.get(storeName) || null
    }
}

/**
 * @summary Creates a multi-chunk NDJSON `Response` from an array of contributor rows.
 * @param {Object[]} rows
 * @param {Object}   [options={}]
 * @returns {Response}
 */
function createJsonlResponse(rows, {chunkCount = 2, headers = {}, status = 200} = {}) {
    const encoder  = new TextEncoder(),
          lines    = rows.map(row => `${JSON.stringify(row)}\n`),
          perChunk = Math.max(1, Math.ceil(lines.length / Math.max(1, chunkCount))),
          chunks   = [];

    for (let i = 0; i < lines.length; i += perChunk) {
        chunks.push(encoder.encode(lines.slice(i, i + perChunk).join('')))
    }

    const totalBytes = chunks.reduce((sum, part) => sum + part.byteLength, 0),
          stream     = new ReadableStream({
              start(controller) {
                  for (const part of chunks) {
                      controller.enqueue(part)
                  }
                  controller.close()
              }
          });

    return new Response(stream, {
        headers: {'content-length': String(totalBytes), ...headers},
        status
    })
}

/**
 * @summary Creates a manually controlled NDJSON stream and `Response` for deterministic cancellation and overlap tests.
 * @param {Object} [options={}]
 * @returns {{close: Function, error: Function, pushRows: Function, response: Response}}
 */
function createControlledStream({headers = {}, signal = null, respectAbort = true, status = 200} = {}) {
    const encoder = new TextEncoder();
    let controllerRef   = null,
        closed          = false,
        cancelled       = false,
        resolveReading  = null;

    const readingPromise = new Promise(resolve => {
        resolveReading = resolve
    });

    const stream = new ReadableStream({
        start(controller) {
            controllerRef = controller;

            if (respectAbort && signal) {
                const onAbort = () => {
                    if (!closed) {
                        closed = true;
                        const err = new Error('Stream aborted');
                        err.name = 'AbortError';
                        try {
                            controller.error(err)
                        } catch {}
                    }
                };

                if (signal.aborted) {
                    onAbort()
                } else {
                    signal.addEventListener('abort', onAbort, {once: true})
                }
            }
        },
        pull() {
            resolveReading?.()
        },
        cancel() {
            cancelled = true;
            closed    = true
        }
    });

    return {
        get isCancelled() {
            return cancelled
        },
        readingPromise,
        close() {
            if (!closed) {
                closed = true;
                try {
                    controllerRef?.close()
                } catch {}
            }
        },
        error(err) {
            if (!closed) {
                closed = true;
                try {
                    controllerRef?.error(err)
                } catch {}
            }
        },
        pushRows(rows) {
            if (!closed) {
                const payload = rows.map(row => `${JSON.stringify(row)}\n`).join('');
                controllerRef?.enqueue(encoder.encode(payload))
            }
        },
        response: new Response(stream, {headers, status})
    }
}

/**
 * @summary Creates a JSON `Response` for `manifest.json`.
 * @param {Object} manifest
 * @param {Number} [status=200]
 * @returns {Response}
 */
function createManifestResponse(manifest, status = 200) {
    return new Response(JSON.stringify(manifest), {
        headers: {'content-type': 'application/json'},
        status
    })
}

/**
 * @summary Extracts comparable visible and unfiltered row projections (login, tc, initialRank, rank) from a Store.
 * @param {DevIndex.store.Contributors} store
 * @returns {{all: Object[], visible: Object[]}}
 */
function projectStoreState(store) {
    const project = items => items.map(item => ({
        countryCode: item.isRecord ? item.countryCode : (item.cc ?? item.countryCode ?? null),
        initialRank: item.initialRank,
        login      : item.isRecord ? item.login : (item.l ?? item.login),
        rank       : item.rank,
        tc         : item.isRecord ? item.totalContributions : (item.tc ?? item.totalContributions)
    }));

    return {
        all    : project(store.allItems ? store.allItems._items : store._items),
        visible: project(store._items)
    }
}

/**
 * @summary Instantiates an isolated `Contributors` store wired to injectable `fetchProvider` and `indexedDbProvider`.
 * @param {Object} options
 * @returns {DevIndex.store.Contributors}
 */
function createTestStore({
    cacheChunkSize    = 10000,
    cacheDbName       = 'devindex-unit-cache',
    fetchProvider     = null,
    indexedDbProvider = null,
    manifestUrl       = '/data/manifest.json',
    url               = '/data/users.jsonl'
} = {}) {
    return Neo.create(Contributors, {
        autoLoad: false,
        pipeline: {
            connection: {
                cacheChunkSize,
                cacheDbName,
                fetchProvider,
                indexedDbProvider,
                manifestUrl,
                module: IndexedDBCache,
                url
            }
        }
    })
}

test.describe('DevIndex worker IndexedDB contributors cache', () => {

    test('cold miss streams users.jsonl, populates IndexedDB with pure raw rows, and keeps load, cacheCommitted, and cacheHydrated separate', async () => {
        const idb       = new MemoryIndexedDB(),
              datasetV1 = [
                  {l: 'alpha', tc: 201, cc: 'DE', n: 'Alpha'},
                  {l: 'old',   tc: 101, cc: 'US', n: 'Old'}
              ],
              manifestV1 = {
                  byteLength   : 120,
                  generatedAt  : '2027-01-01T00:00:00.000Z',
                  rankCutoffTc : null,
                  schemaVersion: 1,
                  sha256       : 'sha-v1',
                  userCount    : 2
              },
              requests  = [],
              timeline  = [];

        const fetchProvider = async (url) => {
            requests.push(url);

            if (url === '/data/manifest.json') {
                return createManifestResponse(manifestV1)
            }

            if (url === '/data/users.jsonl') {
                return createJsonlResponse(datasetV1, {chunkCount: 2})
            }

            return new Response('not found', {status: 404})
        };

        const store = createTestStore({fetchProvider, indexedDbProvider: idb});

        try {
            let hydratedCount  = 0,
                committedEvent = null;

            store.on('load', data => {
                if (!data.isLoading) {
                    timeline.push(`load:count=${store.count}:loaded=${store.isLoaded}`)
                }
            });
            store.on('cacheHydrated', () => {
                hydratedCount++;
                timeline.push('cacheHydrated')
            });
            store.on('cacheCommitted', data => {
                committedEvent = data;
                timeline.push(`cacheCommitted:digest=${data.digest}:count=${data.userCount}`)
            });

            await store.load();

            expect(store.isLoaded).toBe(true);
            expect(store.isLoading).toBe(false);
            expect(store.isStreaming).toBe(false);
            expect(store.count).toBe(2);
            expect(hydratedCount).toBe(0);
            expect(committedEvent).toMatchObject({
                committed    : true,
                digest       : 'sha-v1',
                generatedAt  : '2027-01-01T00:00:00.000Z',
                schemaVersion: 1,
                userCount    : 2
            });

            // Visible Store load settles before IndexedDB commit finishes (separately observable phases)
            expect(timeline).toEqual([
                'load:count=2:loaded=true',
                'cacheCommitted:digest=sha-v1:count=2'
            ]);

            expect(requests.filter(u => u === '/data/users.jsonl')).toHaveLength(1);
            expect(projectStoreState(store).visible).toEqual([
                {countryCode: 'DE', initialRank: 1, login: 'alpha', rank: 1, tc: 201},
                {countryCode: 'US', initialRank: 2, login: 'old',   rank: 2, tc: 101}
            ]);

            // Stored chunks must preserve raw records without leaked rank or soft-hydrated keys
            const rawChunks = Array.from(idb.getRawStore('devindex-unit-cache', 'chunks').values());
            const storedRows = rawChunks.flatMap(entry => JSON.parse(entry.payload));
            expect(storedRows).toEqual(datasetV1);
            expect(storedRows[0].initialRank).toBeUndefined();
            expect(storedRows[0].rank).toBeUndefined();
            expect(storedRows[0].totalContributions).toBeUndefined()
        } finally {
            store.destroy()
        }
    });

    test('warm hit with matching manifest digest hydrates from IndexedDB with zero users.jsonl downloads and separately observable events', async () => {
        const idb       = new MemoryIndexedDB(),
              datasetV1 = [
                  {l: 'alpha', tc: 201, cc: 'DE', n: 'Alpha'},
                  {l: 'old',   tc: 101, cc: 'US', n: 'Old'}
              ],
              manifestV1 = {
                  generatedAt  : '2027-01-01T00:00:00.000Z',
                  schemaVersion: 1,
                  sha256       : 'sha-v1',
                  userCount    : 2
              };

        // 1. Seed IndexedDB via cold load
        const coldFetch = async url => url === '/data/manifest.json'
            ? createManifestResponse(manifestV1)
            : createJsonlResponse(datasetV1);

        const coldStore = createTestStore({fetchProvider: coldFetch, indexedDbProvider: idb});
        await coldStore.load();
        const coldProjection = projectStoreState(coldStore);
        coldStore.destroy();

        // 2. Warm reload with matching manifest digest
        const warmRequests   = [],
              timeline       = [],
              committed      = [],
              validated      = [];
        let   hydratedEvent  = null;

        const warmFetch = async url => {
            warmRequests.push(url);

            if (url === '/data/manifest.json') {
                return createManifestResponse(manifestV1)
            }

            throw new Error(`Unexpected network fetch during warm hit: ${url}`)
        };

        const warmStore = createTestStore({fetchProvider: warmFetch, indexedDbProvider: idb});

        try {
            warmStore.on('load', data => {
                timeline.push(`load:fromCache=${Boolean(data.fromCache)}:count=${warmStore.count}`)
            });
            warmStore.on('cacheHydrated', data => {
                hydratedEvent = data;
                timeline.push(`cacheHydrated:count=${warmStore.count}:userCount=${data.userCount}`)
            });
            warmStore.on('cacheCommitted', data => {
                committed.push(data);
                timeline.push('cacheCommitted')
            });
            warmStore.on('cacheValidated', data => {
                validated.push(data);
                timeline.push(`cacheValidated:changed=${data.changed}`)
            });

            await warmStore.load();

            // Hydrated synchronously before manifest validation completes
            expect(warmStore.isLoaded).toBe(true);
            expect(warmStore.isLoading).toBe(false);
            expect(warmStore.count).toBe(2);
            expect(projectStoreState(warmStore)).toEqual(coldProjection);
            expect(hydratedEvent).toMatchObject({
                digest       : 'sha-v1',
                fromCache    : true,
                generatedAt  : '2027-01-01T00:00:00.000Z',
                schemaVersion: 1,
                userCount    : 2
            });
            expect(typeof hydratedEvent.hydrationMs).toBe('number');
            expect(hydratedEvent.hydrationMs).toBeGreaterThanOrEqual(0);

            await warmStore.backgroundRefreshPromise;

            expect(warmRequests).toEqual(['/data/manifest.json']);
            expect(warmRequests.filter(u => u.includes('users.jsonl'))).toHaveLength(0);
            expect(committed).toHaveLength(0);
            expect(validated).toHaveLength(1);
            expect(validated[0]).toMatchObject({changed: false, digest: 'sha-v1', fromCache: true});
            expect(timeline).toEqual([
                'load:fromCache=true:count=2',
                'cacheHydrated:count=2:userCount=2',
                'cacheValidated:changed=false'
            ])
        } finally {
            warmStore.destroy()
        }
    });

    test('digest change stages replacement off-Store and achieves exact cold-load parity on membership, scores, initialRank, and rank (unfiltered and structurally filtered)', async () => {
        const idb       = new MemoryIndexedDB(),
              datasetV1 = [
                  {l: 'alpha',  tc: 500, cc: 'DE', n: 'Alpha'},
                  {l: 'us_top', tc: 400, cc: 'US', n: 'US Top'},
                  {l: 'old_de', tc: 300, cc: 'DE', n: 'Old DE'},
                  {l: 'de_low', tc: 100, cc: 'DE', n: 'DE Low'}
              ],
              datasetV2 = [
                  {l: 'new_de', tc: 600, cc: 'DE', n: 'New DE'},
                  {l: 'us_top', tc: 450, cc: 'US', n: 'US Top'},
                  {l: 'alpha',  tc: 250, cc: 'DE', n: 'Alpha Updated'},
                  {l: 'de_mid', tc: 200, cc: 'DE', n: 'DE Mid'}
              ],
              manifestV1 = {generatedAt: '2027-01-01T00:00:00.000Z', schemaVersion: 1, sha256: 'sha-v1', userCount: 4},
              manifestV2 = {generatedAt: '2027-01-02T00:00:00.000Z', schemaVersion: 1, sha256: 'sha-v2', userCount: 4};

        // 1. Seed IndexedDB with v1
        const seedStore = createTestStore({
            fetchProvider    : async url => url === '/data/manifest.json' ? createManifestResponse(manifestV1) : createJsonlResponse(datasetV1),
            indexedDbProvider: idb
        });
        await seedStore.load();
        seedStore.destroy();

        // 2. Build fresh cold reference Stores for v2 (unfiltered + structurally filtered + search filtered)
        const coldUnfiltered = createTestStore({
            fetchProvider    : async url => url === '/data/manifest.json' ? createManifestResponse(manifestV2) : createJsonlResponse(datasetV2),
            indexedDbProvider: new MemoryIndexedDB()
        });
        await coldUnfiltered.load();
        const expectedUnfiltered = projectStoreState(coldUnfiltered);

        coldUnfiltered.getFilter('countryCode').value = 'DE';
        const expectedCountryOnly = projectStoreState(coldUnfiltered);

        coldUnfiltered.getFilter('login').value = 'alpha';
        const expectedCountryAndSearch = projectStoreState(coldUnfiltered);
        coldUnfiltered.destroy();

        // 3. Warm-load v1 while manifest reports sha-v2; hold v2 stream open so we verify zero premature clear
        let controlledV2 = null,
            streamOpened = null;

        const streamOpenedPromise = new Promise(resolve => {
            streamOpened = resolve
        });

        const warmFetch = async (url, init) => {
            if (url === '/data/manifest.json') {
                return createManifestResponse(manifestV2)
            }

            if (url === '/data/users.jsonl') {
                controlledV2 = createControlledStream({signal: init?.signal});
                streamOpened();
                return controlledV2.response
            }

            return new Response('missing', {status: 404})
        };

        const warmStore = createTestStore({fetchProvider: warmFetch, indexedDbProvider: idb});

        try {
            const committedEvents = [];
            warmStore.on('cacheCommitted', data => committedEvents.push(data));

            await warmStore.load();

            // Apply structural + search filters BEFORE background refresh arrives
            warmStore.getFilter('countryCode').value = 'DE';
            warmStore.getFilter('login').value       = 'alpha';

            await streamOpenedPromise;

            // While replacement stream is still open, cached v1 snapshot remains completely intact
            expect(warmStore.isLoaded).toBe(true);
            expect(warmStore.count).toBe(1);
            expect(warmStore.getAt(0).login).toBe('alpha');
            expect(warmStore.getAt(0).rank).toBe(1);
            expect(warmStore.allItems.count).toBe(4);

            // Emit v2 in two chunks and close
            controlledV2.pushRows(datasetV2.slice(0, 2));
            controlledV2.pushRows(datasetV2.slice(2));
            controlledV2.close();

            await warmStore.backgroundRefreshPromise;

            // Exact parity under structural (countryCode=DE) + search (login=alpha) filters
            expect(projectStoreState(warmStore)).toEqual(expectedCountryAndSearch);
            expect(warmStore.getAt(0).login).toBe('alpha');
            expect(warmStore.getAt(0).initialRank).toBe(3);
            expect(warmStore.getAt(0).rank).toBe(2);

            // Clear search filter -> exact parity under countryCode=DE (new_de: rank 1, alpha: rank 2, de_mid: rank 3)
            warmStore.getFilter('login').value = null;
            expect(projectStoreState(warmStore)).toEqual(expectedCountryOnly);

            // Clear structural filter -> exact parity unfiltered (ranks 1..4, zero retired rows, zero 5..8 drift)
            warmStore.getFilter('countryCode').value = null;
            expect(projectStoreState(warmStore)).toEqual(expectedUnfiltered);
            expect(warmStore.get('old_de')).toBeNull();
            expect(warmStore.get('de_low')).toBeNull();
            expect(warmStore.get('NEW_DE')?.login).toBe('new_de');

            // IndexedDB committed the new v2 digest
            expect(committedEvents).toHaveLength(1);
            expect(committedEvents[0]).toMatchObject({committed: true, digest: 'sha-v2', userCount: 4})
        } finally {
            warmStore.destroy()
        }
    });

    test('pre-chunk and mid-stream cancelled or failed refreshes cancel fetch cleanly and preserve warm snapshot, ranks, and isLoaded', async () => {
        const idb       = new MemoryIndexedDB(),
              datasetV1 = [
                  {l: 'alpha', tc: 201, cc: 'DE'},
                  {l: 'old',   tc: 101, cc: 'US'}
              ],
              manifestV1 = {generatedAt: '2027-01-01T00:00:00.000Z', schemaVersion: 1, sha256: 'sha-v1', userCount: 2},
              manifestV2 = {generatedAt: '2027-01-02T00:00:00.000Z', schemaVersion: 1, sha256: 'sha-v2', userCount: 2};

        const seedStore = createTestStore({
            fetchProvider    : async url => url === '/data/manifest.json' ? createManifestResponse(manifestV1) : createJsonlResponse(datasetV1),
            indexedDbProvider: idb
        });
        await seedStore.load();
        const expectedV1 = projectStoreState(seedStore);
        seedStore.destroy();

        // 1. Pre-chunk cancellation during background manifest refresh
        let capturedSignal = null,
            abortCount     = 0,
            fetchStarted   = null;

        const fetchStartedPromise = new Promise(resolve => {
            fetchStarted = resolve
        });

        const preChunkFetch = (url, init) => {
            if (url === '/data/manifest.json') {
                return Promise.resolve(createManifestResponse(manifestV2))
            }

            capturedSignal = init?.signal;
            fetchStarted();

            return new Promise((_, reject) => {
                init?.signal?.addEventListener('abort', () => {
                    abortCount++;
                    const err = new Error('Aborted');
                    err.name = 'AbortError';
                    reject(err)
                }, {once: true})
            })
        };

        const store = createTestStore({fetchProvider: preChunkFetch, indexedDbProvider: idb});

        try {
            const abortedEvents = [];
            store.on('refreshAborted', data => abortedEvents.push(data));

            await store.load();
            await fetchStartedPromise;

            expect(store.count).toBe(2);
            expect(store.isLoaded).toBe(true);

            store.abort();
            await store.backgroundRefreshPromise;

            expect(capturedSignal?.aborted).toBe(true);
            expect(abortCount).toBe(1);
            expect(abortedEvents).toHaveLength(1);
            expect(store.isLoaded).toBe(true);
            expect(store.isLoading).toBe(false);
            expect(store.isStreaming).toBe(false);
            expect(projectStoreState(store)).toEqual(expectedV1);
            expect(idb.getRawStore('devindex-unit-cache', 'meta').get('contributors').digest).toBe('sha-v1');

            // 2. Mid-stream network failure during background refresh preserves v1 intact
            const failedEvents = [];
            store.on('refreshFailed', data => failedEvents.push(data));

            store.pipeline.connection.fetchProvider = async (url, init) => {
                if (url === '/data/manifest.json') {
                    return createManifestResponse(manifestV2)
                }

                const partial = createControlledStream({signal: init?.signal});
                queueMicrotask(() => {
                    partial.pushRows([{l: 'partial_only', tc: 999, cc: 'FR'}]);
                    partial.error(new Error('Connection reset mid-stream'))
                });
                return partial.response
            };

            const failResult = await store.refresh();

            expect(failResult.failed).toBe(true);
            expect(failedEvents).toHaveLength(1);
            expect(store.isLoaded).toBe(true);
            expect(projectStoreState(store)).toEqual(expectedV1);
            expect(store.get('partial_only')).toBeNull();
            expect(idb.getRawStore('devindex-unit-cache', 'meta').get('contributors').digest).toBe('sha-v1');

            // 3. Explicit store.load() cancelled before first chunk on populated Store keeps v1 intact
            let explicitSignal = null,
                explicitOpen   = null;
            const explicitOpenPromise = new Promise(resolve => {
                explicitOpen = resolve
            });

            store.pipeline.connection.fetchProvider = (url, init) => {
                if (url === '/data/manifest.json') {
                    return Promise.resolve(createManifestResponse(manifestV2))
                }

                explicitSignal = init?.signal;
                explicitOpen();

                return new Promise((_, reject) => {
                    init?.signal?.addEventListener('abort', () => {
                        const err = new Error('Aborted');
                        err.name = 'AbortError';
                        reject(err)
                    }, {once: true})
                })
            };

            const reloadPromise = store.load({url: '/data/replacement.jsonl'});
            await explicitOpenPromise;

            // Existing rows were NOT cleared before replacement data arrived
            expect(projectStoreState(store)).toEqual(expectedV1);

            store.abort();
            await reloadPromise;

            expect(explicitSignal?.aborted).toBe(true);
            expect(store.isLoaded).toBe(true);
            expect(projectStoreState(store)).toEqual(expectedV1)
        } finally {
            store.destroy()
        }
    });

    test('overlapping replacement loads preserve exact keys and ranks in both completion orders', async () => {
        for (const olderResolvesFirst of [false, true]) {
            const streams   = new Map(),
                  opened    = new Map(),
                  resolvers = new Map();

            for (const key of ['/data/url1.jsonl', '/data/url2.jsonl']) {
                opened.set(key, new Promise(resolve => resolvers.set(key, resolve)))
            }

            // Deliberately set respectAbort=false to verify generation fencing even against stubborn streams
            const fetchProvider = async (url, init) => {
                if (url === '/data/manifest.json') {
                    return new Response('missing', {status: 404})
                }

                const controlled = createControlledStream({respectAbort: false, signal: init?.signal});
                streams.set(url, controlled);
                resolvers.get(url)?.();
                return controlled.response
            };

            const store = createTestStore({
                fetchProvider,
                indexedDbProvider: new MemoryIndexedDB(),
                manifestUrl      : '/data/manifest.json',
                url              : '/data/url1.jsonl'
            });

            try {
                const p1 = store.load({url: '/data/url1.jsonl'});
                await opened.get('/data/url1.jsonl');
                await streams.get('/data/url1.jsonl').readingPromise;

                const p2 = store.load({url: '/data/url2.jsonl'});
                await opened.get('/data/url2.jsonl');
                await streams.get('/data/url2.jsonl').readingPromise;

                if (olderResolvesFirst) {
                    // Order B: older stream pushes stale row and closes while newer stream is still open
                    streams.get('/data/url1.jsonl').pushRows([{l: 'stale-only', tc: 1}]);
                    streams.get('/data/url1.jsonl').close();
                    await p1;

                    expect(store.get('stale-only')).toBeNull();
                    expect(store.count).toBe(0);

                    streams.get('/data/url2.jsonl').pushRows([{l: 'current', tc: 201}, {l: 'retained', tc: 101}]);
                    streams.get('/data/url2.jsonl').close();
                    await p2
                } else {
                    // Order A: newer stream commits first, then older stream emits stale row and closes late
                    streams.get('/data/url2.jsonl').pushRows([{l: 'current', tc: 201}, {l: 'retained', tc: 101}]);
                    streams.get('/data/url2.jsonl').close();
                    await p2;

                    streams.get('/data/url1.jsonl').pushRows([{l: 'stale-only', tc: 1}]);
                    streams.get('/data/url1.jsonl').close();
                    await p1
                }

                expect(store.isLoaded).toBe(true);
                expect(store.count).toBe(2);
                expect(store.get('stale-only')).toBeNull();
                expect(projectStoreState(store).visible).toEqual([
                    {countryCode: null, initialRank: 1, login: 'current',  rank: 1, tc: 201},
                    {countryCode: null, initialRank: 2, login: 'retained', rank: 2, tc: 101}
                ])
            } finally {
                store.destroy()
            }
        }
    });

    test('mid-stream superseded load replaces earlier partial chunks atomically with zero rank drift or leaked rows', async () => {
        const streams   = new Map(),
              opened    = new Map(),
              resolvers = new Map();

        for (const key of ['/data/url1.jsonl', '/data/url2.jsonl']) {
            opened.set(key, new Promise(resolve => resolvers.set(key, resolve)))
        }

        const fetchProvider = async (url, init) => {
            if (url === '/data/manifest.json') {
                return new Response('missing', {status: 404})
            }

            const controlled = createControlledStream({respectAbort: false, signal: init?.signal});
            streams.set(url, controlled);
            resolvers.get(url)?.();
            return controlled.response
        };

        const store = createTestStore({
            fetchProvider,
            indexedDbProvider: new MemoryIndexedDB(),
            manifestUrl      : '/data/manifest.json',
            url              : '/data/url1.jsonl'
        });

        try {
            const p1 = store.load({url: '/data/url1.jsonl'});
            await opened.get('/data/url1.jsonl');
            await streams.get('/data/url1.jsonl').readingPromise;

            // Older stream emits an initial chunk before the replacement load starts
            streams.get('/data/url1.jsonl').pushRows([{l: 'stale-early', tc: 999}]);
            await new Promise(resolve => setTimeout(resolve, 10));

            const p2 = store.load({url: '/data/url2.jsonl'});
            await opened.get('/data/url2.jsonl');
            await streams.get('/data/url2.jsonl').readingPromise;

            streams.get('/data/url2.jsonl').pushRows([{l: 'current', tc: 201}, {l: 'retained', tc: 101}]);
            streams.get('/data/url2.jsonl').close();
            await p2;

            // Older stream tries to push a late row after replacement settled
            streams.get('/data/url1.jsonl').pushRows([{l: 'stale-late', tc: 1}]);
            streams.get('/data/url1.jsonl').close();
            await p1;

            expect(store.isLoaded).toBe(true);
            expect(store.get('stale-early')).toBeNull();
            expect(store.get('stale-late')).toBeNull();
            expect(projectStoreState(store).visible).toEqual([
                {countryCode: null, initialRank: 1, login: 'current',  rank: 1, tc: 201},
                {countryCode: null, initialRank: 2, login: 'retained', rank: 2, tc: 101}
            ])
        } finally {
            store.destroy()
        }
    });

    test('overlapping background digest refreshes prevent a slower older refresh from displacing a newer Store or IndexedDB snapshot in both completion orders', async () => {
        for (const olderResolvesFirst of [false, true]) {
            const idb       = new MemoryIndexedDB(),
                  datasetV1 = [{l: 'alpha', tc: 201}, {l: 'old', tc: 101}],
                  datasetV2 = [{l: 'stale_v2', tc: 180}, {l: 'alpha', tc: 90}],
                  datasetV3 = [{l: 'newest', tc: 300}, {l: 'alpha', tc: 120}],
                  manifestV1 = {generatedAt: '2027-01-01T00:00:00.000Z', schemaVersion: 1, sha256: 'sha-v1', userCount: 2},
                  manifestV2 = {generatedAt: '2027-01-02T00:00:00.000Z', schemaVersion: 1, sha256: 'sha-v2', userCount: 2},
                  manifestV3 = {generatedAt: '2027-01-03T00:00:00.000Z', schemaVersion: 1, sha256: 'sha-v3', userCount: 2};

            // Seed v1
            const seed = createTestStore({
                fetchProvider    : async url => url === '/data/manifest.json' ? createManifestResponse(manifestV1) : createJsonlResponse(datasetV1),
                indexedDbProvider: idb
            });
            await seed.load();
            seed.destroy();

            let activeManifest = manifestV1,
                streamCounter  = 0;

            const streams   = [],
                  opened    = [],
                  resolvers = [];

            for (let i = 0; i < 2; i++) {
                opened.push(new Promise(resolve => resolvers.push(resolve)))
            }

            const fetchProvider = async (url, init) => {
                if (url === '/data/manifest.json') {
                    return createManifestResponse(activeManifest)
                }

                const idx        = streamCounter++,
                      controlled = createControlledStream({respectAbort: false, signal: init?.signal});

                streams[idx] = controlled;
                resolvers[idx]?.();
                return controlled.response
            };

            const store = createTestStore({fetchProvider, indexedDbProvider: idb});

            try {
                await store.load();
                await store.backgroundRefreshPromise;

                // Start slow refresh for v2 and wait until reader is actively pulling from v2's stream
                activeManifest = manifestV2;
                const r2 = store.refresh();
                await opened[0];
                await streams[0].readingPromise;

                // Start newer refresh for v3 before v2 settles
                activeManifest = manifestV3;
                const r3 = store.refresh();
                await opened[1];
                await streams[1].readingPromise;

                if (olderResolvesFirst) {
                    streams[0].pushRows(datasetV2);
                    streams[0].close();
                    await r2;

                    // Stale v2 must NOT overwrite v1 in Store or IndexedDB while v3 is in flight
                    expect(store.get('stale_v2')).toBeNull();
                    expect(idb.getRawStore('devindex-unit-cache', 'meta').get('contributors').digest).toBe('sha-v1');

                    streams[1].pushRows(datasetV3);
                    streams[1].close();
                    await r3
                } else {
                    streams[1].pushRows(datasetV3);
                    streams[1].close();
                    await r3;

                    streams[0].pushRows(datasetV2);
                    streams[0].close();
                    await r2
                }

                expect(store.get('stale_v2')).toBeNull();
                expect(store.get('old')).toBeNull();
                expect(projectStoreState(store).visible).toEqual([
                    {countryCode: null, initialRank: 1, login: 'newest', rank: 1, tc: 300},
                    {countryCode: null, initialRank: 2, login: 'alpha',  rank: 2, tc: 120}
                ]);
                expect(idb.getRawStore('devindex-unit-cache', 'meta').get('contributors').digest).toBe('sha-v3')
            } finally {
                store.destroy()
            }
        }
    });

    test('corrupt, unavailable, or quota-failing IndexedDB gracefully falls back to streaming users.jsonl with zero uncaught errors', async () => {
        const dataset  = [{l: 'alpha', tc: 201}, {l: 'beta', tc: 101}],
              manifest = {generatedAt: '2027-01-01T00:00:00.000Z', schemaVersion: 1, sha256: 'sha-v1', userCount: 2},
              mkFetch  = counter => async url => {
                  counter.push(url);
                  return url === '/data/manifest.json' ? createManifestResponse(manifest) : createJsonlResponse(dataset)
              };

        // 1. Unavailable IndexedDB (null provider, no global indexedDB in Node)
        const reqsUnavailable = [],
              storeNoIdb      = createTestStore({fetchProvider: mkFetch(reqsUnavailable), indexedDbProvider: null});

        try {
            await storeNoIdb.load();
            expect(storeNoIdb.isLoaded).toBe(true);
            expect(storeNoIdb.count).toBe(2);
            expect(reqsUnavailable.filter(u => u === '/data/users.jsonl')).toHaveLength(1)
        } finally {
            storeNoIdb.destroy()
        }

        // 2. IndexedDB open error (SecurityError)
        const brokenIdb = new MemoryIndexedDB();
        brokenIdb.failOpenError = new Error('SecurityError: IndexedDB denied');

        const reqsBroken  = [],
              storeBroken = createTestStore({fetchProvider: mkFetch(reqsBroken), indexedDbProvider: brokenIdb});

        try {
            await storeBroken.load();
            expect(storeBroken.isLoaded).toBe(true);
            expect(storeBroken.count).toBe(2);
            expect(reqsBroken.filter(u => u === '/data/users.jsonl')).toHaveLength(1)
        } finally {
            storeBroken.destroy()
        }

        // 3. Corrupt JSON chunk payload inside IndexedDB -> falls back to stream & repairs cache
        const corruptIdb = new MemoryIndexedDB();
        const seed       = createTestStore({fetchProvider: mkFetch([]), indexedDbProvider: corruptIdb});
        await seed.load();
        seed.destroy();

        corruptIdb.getRawStore('devindex-unit-cache', 'chunks').set(0, {
            digest : 'sha-v1',
            index  : 0,
            payload: '{not valid json'
        });

        const reqsCorrupt  = [],
              storeCorrupt = createTestStore({fetchProvider: mkFetch(reqsCorrupt), indexedDbProvider: corruptIdb});

        try {
            let hydratedCount = 0;
            storeCorrupt.on('cacheHydrated', () => hydratedCount++);

            await storeCorrupt.load();

            expect(hydratedCount).toBe(0);
            expect(storeCorrupt.isLoaded).toBe(true);
            expect(storeCorrupt.count).toBe(2);
            expect(reqsCorrupt.filter(u => u === '/data/users.jsonl')).toHaveLength(1);

            // Cache repaired cleanly on commit
            const repaired = await storeCorrupt.pipeline.connection.readCacheSnapshot();
            expect(repaired?.userCount).toBe(2)
        } finally {
            storeCorrupt.destroy()
        }

        // 4. QuotaExceededError on write -> Store loads cleanly, cacheCommitted does NOT falsely fire
        const quotaIdb = new MemoryIndexedDB();
        quotaIdb.failWriteError = Object.assign(new Error('Quota exceeded'), {name: 'QuotaExceededError'});

        const storeQuota = createTestStore({fetchProvider: mkFetch([]), indexedDbProvider: quotaIdb});

        try {
            const commits = [];
            storeQuota.on('cacheCommitted', data => commits.push(data));

            await storeQuota.load();

            expect(storeQuota.isLoaded).toBe(true);
            expect(storeQuota.count).toBe(2);
            expect(commits).toHaveLength(0)
        } finally {
            storeQuota.destroy()
        }
    });

    test('HTTP ETag fallback validates cache when manifest.json is absent, and offline manifest failures preserve warm snapshots', async () => {
        const idb       = new MemoryIndexedDB(),
              datasetV1 = [{l: 'alpha', tc: 201}, {l: 'beta', tc: 101}];

        // Cold load without manifest.json, carrying ETag header
        const seedStore = createTestStore({
            fetchProvider: async (url) => {
                if (url === '/data/manifest.json') {
                    return new Response('not found', {status: 404})
                }
                return createJsonlResponse(datasetV1, {headers: {etag: '"etag-v1"'}})
            },
            indexedDbProvider: idb
        });
        await seedStore.load();
        seedStore.destroy();

        // Warm reload with matching ETag on HEAD -> ZERO GET requests to users.jsonl
        const methods = [];
        const warmEtagStore = createTestStore({
            fetchProvider: async (url, init) => {
                const method = init?.method || 'GET';
                methods.push(`${method} ${url}`);

                if (url === '/data/manifest.json') {
                    return new Response('not found', {status: 404})
                }

                if (method === 'HEAD') {
                    return new Response(null, {headers: {etag: '"etag-v1"'}, status: 200})
                }

                throw new Error('Unexpected GET download on matching ETag')
            },
            indexedDbProvider: idb
        });

        try {
            await warmEtagStore.load();
            await warmEtagStore.backgroundRefreshPromise;

            expect(warmEtagStore.count).toBe(2);
            expect(methods).toEqual([
                'GET /data/manifest.json',
                'HEAD /data/users.jsonl'
            ])
        } finally {
            warmEtagStore.destroy()
        }

        // Offline reload (manifest fetch throws network error) -> preserves warm hydrated snapshot cleanly
        const offlineFailures = [];
        const offlineStore    = createTestStore({
            fetchProvider: async () => {
                throw new TypeError('Failed to fetch')
            },
            indexedDbProvider: idb
        });

        try {
            offlineStore.on('refreshFailed', data => offlineFailures.push(data));

            await offlineStore.load();
            await offlineStore.backgroundRefreshPromise;

            expect(offlineStore.isLoaded).toBe(true);
            expect(offlineStore.count).toBe(2);
            expect(offlineStore.getAt(0).rank).toBe(1);
            expect(offlineStore.getAt(1).rank).toBe(2);
            expect(offlineFailures).toHaveLength(1)
        } finally {
            offlineStore.destroy()
        }
    });

    test('reactive config guards and @protected override seams behave cleanly on IndexedDBCache subclasses', async () => {
        const idb        = new MemoryIndexedDB(),
              connection = Neo.create(IndexedDBCache, {
                  cacheChunkSize   : 2500,
                  cacheDbName      : 'devindex-db-a',
                  indexedDbProvider: idb,
                  manifestUrl      : '/data/manifest.json',
                  streamUrl        : '/data/users.jsonl'
              });

        try {
            expect(connection.url).toBe('/data/users.jsonl');
            expect(connection.cacheChunkSize).toBe(2500);

            // Invalid reactive values fall back to previous valid values
            connection.cacheChunkSize = -10;
            expect(connection.cacheChunkSize).toBe(2500);

            connection.cacheDbVersion = 0;
            expect(connection.cacheDbVersion).toBe(1);

            // Opening and switching cacheDbName closes the earlier DB handle
            await connection.openDatabase();
            expect(idb.closedHandles).toBe(0);

            connection.cacheDbName = 'devindex-db-b';
            expect(idb.closedHandles).toBe(1);

            // Protected single-options-object seams remain overridable on instances/subclasses
            for (const methodName of ['readCacheSnapshot', 'writeCacheSnapshot', 'readManifest', 'streamUsers', 'abortRefresh']) {
                expect(typeof connection[methodName]).toBe('function')
            }
        } finally {
            connection.destroy()
        }
    });
});
