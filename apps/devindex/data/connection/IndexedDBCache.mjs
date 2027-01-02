import Base             from '../../../../node_modules/neo.mjs/src/data/connection/Base.mjs';
import StreamConnection from '../../../../node_modules/neo.mjs/src/data/connection/Stream.mjs';
import StreamParser     from '../../../../node_modules/neo.mjs/src/data/parser/Stream.mjs';

/**
 * @summary Worker-side IndexedDB cache-first connection wrapping streaming NDJSON delivery for DevIndex contributors.
 *
 * Manages an IndexedDB database (`meta` and `chunks` object stores) inside the executing worker thread so returning
 * sessions hydrate the full contributor dataset immediately without re-downloading `users.jsonl`. Validates freshness
 * against `manifest.json` (`sha256`, with HTTP `ETag`/`Last-Modified` fallback when a manifest is absent), stages
 * replacement streams off-Store with monotonic refresh generations, cancels superseded or aborted fetches through
 * real `AbortController` signals, and degrades cleanly to live streaming when IndexedDB is unavailable or corrupt.
 *
 * @class DevIndex.data.connection.IndexedDBCache
 * @extends Neo.data.connection.Base
 */
class IndexedDBCache extends Base {
    static config = {
        /**
         * @member {String} className='DevIndex.data.connection.IndexedDBCache'
         * @protected
         */
        className: 'DevIndex.data.connection.IndexedDBCache',
        /**
         * @member {String} ntype='connection-indexeddb-cache'
         * @protected
         */
        ntype: 'connection-indexeddb-cache',
        /**
         * Maximum number of contributor rows serialized per chunk record when chunking an in-memory array.
         * @member {Number} cacheChunkSize_=10000
         * @reactive
         */
        cacheChunkSize_: 10000,
        /**
         * IndexedDB database name used to persist contributor snapshots in the worker.
         * @member {String} cacheDbName_='devindex-cache'
         * @reactive
         */
        cacheDbName_: 'devindex-cache',
        /**
         * IndexedDB schema version.
         * @member {Number} cacheDbVersion_=1
         * @reactive
         */
        cacheDbVersion_: 1,
        /**
         * Record key inside the metadata object store identifying the active contributor snapshot.
         * @member {String} cacheKey_='contributors'
         * @reactive
         */
        cacheKey_: 'contributors',
        /**
         * Object store name holding snapshot metadata (`digest`, `generatedAt`, `schemaVersion`, `userCount`).
         * @member {String} cacheMetaStoreName_='meta'
         * @reactive
         */
        cacheMetaStoreName_: 'meta',
        /**
         * Object store name holding serialized contributor row chunks.
         * @member {String} cacheStoreName_='chunks'
         * @reactive
         */
        cacheStoreName_: 'chunks',
        /**
         * Optional compression algorithm passed through to the stream transport (`'gzip'`, `'deflate'`, or `null`).
         * @member {String|null} compression_=null
         * @reactive
         */
        compression_: null,
        /**
         * Optional injectable `fetch(url, init)` implementation for isolated testing without mutating globals.
         * Falls back to `globalThis.fetch` when `null`.
         * @member {Function|null} fetchProvider_=null
         * @reactive
         */
        fetchProvider_: null,
        /**
         * Optional injectable `IDBFactory` implementation for isolated testing without mutating globals.
         * Falls back to `globalThis.indexedDB` when `null`.
         * @member {Object|null} indexedDbProvider_=null
         * @reactive
         */
        indexedDbProvider_: null,
        /**
         * URL for the published dataset manifest (`manifest.json`) used to detect digest changes.
         * @member {String|null} manifestUrl_=null
         * @reactive
         */
        manifestUrl_: null,
        /**
         * True to enable progressive chunk sizing during cold streaming loads.
         * @member {Boolean} progressiveChunkSize=true
         */
        progressiveChunkSize: true,
        /**
         * Expected cached snapshot schema version; snapshots with a mismatched version are ignored.
         * @member {Number} schemaVersion=1
         */
        schemaVersion: 1,
        /**
         * Optional explicit stream URL for `users.jsonl`. Falls back to `url` when `null`.
         * @member {String|null} streamUrl_=null
         * @reactive
         */
        streamUrl_: null
    }

    /**
     * AbortController for the latest active stream or background refresh generation.
     * @member {AbortController|null} activeAbortController=null
     * @protected
     */
    activeAbortController = null
    /**
     * Cached open `IDBDatabase` handle for the active `cacheDbName`.
     * @member {IDBDatabase|null} database=null
     * @protected
     */
    database = null
    /**
     * In-flight database open promise shared by concurrent readers and writers.
     * @member {Promise<IDBDatabase|null>|null} databaseOpenPromise=null
     * @protected
     */
    databaseOpenPromise = null
    /**
     * Monotonic counter identifying the active load or background refresh generation.
     * @member {Number} refreshGeneration=0
     * @protected
     */
    refreshGeneration = 0
    /**
     * Serializes IndexedDB write transactions so overlapping commits never race each other.
     * @member {Promise<*>} writeQueue=Promise.resolve()
     * @protected
     */
    writeQueue = Promise.resolve()

    /**
     * @summary Aborts the active stream or refresh request.
     * @param {Object} [options={}]            Abort options forwarded to {@link #abortRefresh}.
     * @param {Number} [options.generation]    Optional generation guard; only aborts if matching.
     * @param {*}      [options.reason]        Optional abort reason forwarded to `AbortController#abort`.
     * @returns {Boolean} True when an active controller was aborted.
     */
    abort(options={}) {
        return this.abortRefresh(options)
    }

    /**
     * @summary Cancels the active background refresh or stream request via its real `AbortController` signal.
     * @param {Object} [options={}]            Abort options.
     * @param {Number} [options.generation]    When provided, aborts only if it matches `refreshGeneration`.
     * @param {*}      [options.reason]        Optional abort reason forwarded to `AbortController#abort`.
     * @returns {Boolean} True when an active controller was aborted.
     * @protected
     */
    abortRefresh(options={}) {
        let me         = this,
            generation = options?.generation ?? null;

        if (generation !== null && generation !== me.refreshGeneration) {
            return false
        }

        if (me.activeAbortController && !me.activeAbortController.signal.aborted) {
            me.activeAbortController.abort(options?.reason);
            return true
        }

        return false
    }

    /**
     * @summary Closes any open database handle when `cacheDbName` changes.
     * @param {String} value    New IndexedDB database name.
     * @param {String} oldValue Previous IndexedDB database name.
     * @protected
     */
    afterSetCacheDbName(value, oldValue) {
        if (oldValue !== undefined && value !== oldValue) {
            this.closeDatabase()
        }
    }

    /**
     * @summary Closes any open database handle when `indexedDbProvider` changes.
     * @param {Object|null} value    New `IDBFactory` provider.
     * @param {Object|null} oldValue Previous `IDBFactory` provider.
     * @protected
     */
    afterSetIndexedDbProvider(value, oldValue) {
        if (oldValue !== undefined && value !== oldValue) {
            this.closeDatabase()
        }
    }

    /**
     * @summary Mirrors an updated `streamUrl` onto `url` when no distinct base `url` is configured.
     * @param {String|null} value    New stream URL.
     * @param {String|null} oldValue Previous stream URL.
     * @protected
     */
    afterSetStreamUrl(value, oldValue) {
        let me = this;

        if (value && (!me.url || me.url === oldValue)) {
            me.url = value
        }
    }

    /**
     * @summary Validates that `cacheChunkSize` stays a positive integer.
     * @param {Number} value    Proposed chunk size.
     * @param {Number} oldValue Previous chunk size.
     * @returns {Number}
     * @protected
     */
    beforeSetCacheChunkSize(value, oldValue) {
        return Number.isInteger(value) && value > 0 ? value : (oldValue ?? 10000)
    }

    /**
     * @summary Validates that `cacheDbVersion` stays a positive integer.
     * @param {Number} value    Proposed IndexedDB schema version.
     * @param {Number} oldValue Previous IndexedDB schema version.
     * @returns {Number}
     * @protected
     */
    beforeSetCacheDbVersion(value, oldValue) {
        return Number.isInteger(value) && value > 0 ? value : (oldValue ?? 1)
    }

    /**
     * @summary Clears persisted metadata and chunk records from the worker IndexedDB cache.
     * @param {Object} [options={}] Optional execution controls.
     * @returns {Promise<{cleared: Boolean, error?: Error}>}
     */
    async clearCache(options={}) {
        let me = this,
            db = await me.openDatabase(options);

        if (!db) {
            return {cleared: false}
        }

        try {
            await new Promise((resolve, reject) => {
                let tx = db.transaction([me.cacheMetaStoreName, me.cacheStoreName], 'readwrite');

                tx.oncomplete = () => resolve();
                tx.onerror    = () => reject(tx.error || new Error('IndexedDB clear transaction failed'));
                tx.onabort    = () => reject(tx.error || new Error('IndexedDB clear transaction aborted'));

                tx.objectStore(me.cacheMetaStoreName).delete(me.cacheKey);
                tx.objectStore(me.cacheStoreName).clear()
            });

            return {cleared: true}
        } catch (error) {
            return {cleared: false, error}
        }
    }

    /**
     * @summary Safely closes and clears the cached IndexedDB database handle.
     * @param {Object} [options={}] Optional close controls.
     * @protected
     */
    closeDatabase(options={}) {
        let me = this,
            db = me.database;

        me.database            = null;
        me.databaseOpenPromise = null;

        if (db && typeof db.close === 'function') {
            try {
                db.close()
            } catch {}
        }
    }

    /**
     * @summary Creates the fallback `Neo.data.connection.Stream` instance for live NDJSON transport.
     * @param {Object} [options={}] Stream creation options.
     * @param {String} [options.url] Resolved or raw stream URL.
     * @returns {Neo.data.connection.Stream}
     * @protected
     */
    createStreamConnection(options={}) {
        let me = this;

        return Neo.create(StreamConnection, {
            compression: me.compression,
            url        : options?.url || me.resolveStreamUrl()
        })
    }

    /**
     * @summary Creates a `Neo.data.parser.Stream` configured for progressive cold boots or bulk off-Store staging.
     * @param {Object}  [options={}]                Parser creation options.
     * @param {Boolean} [options.progressive=true]  True for progressive cold rendering; false for bulk staging.
     * @returns {Neo.data.parser.Stream}
     * @protected
     */
    createStreamParser(options={}) {
        let me          = this,
            progressive = options?.progressive !== false;

        if (progressive) {
            return Neo.create(StreamParser, {
                progressiveChunkSize: me.progressiveChunkSize
            })
        }

        return Neo.create(StreamParser, {
            chunkSize           : me.cacheChunkSize,
            initialBurstCount   : 0,
            initialChunkSize    : me.cacheChunkSize,
            progressiveChunkSize: false
        })
    }

    /**
     * @summary Aborts in-flight requests and closes the open IndexedDB handle before destroying the connection.
     * @param {...*} args Optional arguments forwarded to `super.destroy`.
     */
    destroy(...args) {
        this.abortRefresh();
        this.closeDatabase();
        super.destroy(...args)
    }

    /**
     * @summary Extracts HTTP `ETag` and `Last-Modified` validators for cache keying when `manifest.json` is absent.
     * @param {Object}   [options={}]          Extraction options.
     * @param {Response} [options.response]    Fetch `Response` carrying HTTP headers.
     * @returns {{digest: String|null, etag: String|null, lastModified: String|null}}
     * @protected
     */
    extractResponseValidator(options={}) {
        let headers      = options?.response?.headers,
            etag         = headers?.get?.('etag')?.trim() || null,
            lastModified = headers?.get?.('last-modified')?.trim() || null,
            digest       = etag ? `etag:${etag}` : (lastModified ? `last-modified:${lastModified}` : null);

        return {digest, etag, lastModified}
    }

    /**
     * @summary Resolves the active `fetch` implementation (`fetchProvider` override or `globalThis.fetch`).
     * @returns {Function|null}
     * @protected
     */
    getFetchProvider() {
        if (typeof this.fetchProvider === 'function') {
            return this.fetchProvider
        }

        return typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null
    }

    /**
     * @summary Resolves the active `IDBFactory` (`indexedDbProvider` override or worker `globalThis.indexedDB`).
     * @returns {Object|null}
     * @protected
     */
    getIndexedDbProvider() {
        if (this.indexedDbProvider !== null) {
            return this.indexedDbProvider
        }

        return globalThis.indexedDB ?? null
    }

    /**
     * @summary Checks whether `generation` still owns the latest active load or refresh lifecycle.
     * @param {Object} [options={}]         Generation check options.
     * @param {Number} options.generation   Monotonic generation token to validate.
     * @returns {Boolean}
     * @protected
     */
    isCurrentGeneration(options={}) {
        return !this.isDestroyed && options?.generation === this.refreshGeneration
    }

    /**
     * @summary Validates an assembled cached snapshot payload before trusting it for Store hydration.
     * @param {Object} [options={}]          Validation options.
     * @param {Object} options.snapshot      Candidate snapshot `{digest, generatedAt, items, schemaVersion, userCount}`.
     * @returns {Boolean}
     * @protected
     */
    isValidSnapshot(options={}) {
        let me       = this,
            snapshot = options?.snapshot;

        if (!snapshot || typeof snapshot !== 'object') {
            return false
        }

        if (typeof snapshot.digest !== 'string' || !snapshot.digest.trim()) {
            return false
        }

        if (snapshot.schemaVersion !== me.schemaVersion) {
            return false
        }

        if (!Array.isArray(snapshot.items) || snapshot.items.length === 0) {
            return false
        }

        if (snapshot.userCount !== undefined && snapshot.userCount !== null && snapshot.userCount !== snapshot.items.length) {
            return false
        }

        let items   = snapshot.items,
            indices = [0, items.length >> 1, items.length - 1],
            i       = 0,
            len     = indices.length,
            sample, login;

        for (; i < len; i++) {
            sample = items[indices[i]];

            if (!sample || typeof sample !== 'object') {
                return false
            }

            login = sample.l ?? sample.login;

            if (typeof login !== 'string' || !login.trim()) {
                return false
            }
        }

        return true
    }

    /**
     * @summary Emits the separately observable `cacheHydrated` event once cached rows have been hydrated.
     * @param {Object}      [options={}]              Hydration event payload.
     * @param {String}      options.digest            Cached dataset digest.
     * @param {Boolean}     [options.fromCache=true]  Always true for IndexedDB warm hydration.
     * @param {String|null} [options.generatedAt]     Published dataset generation timestamp.
     * @param {Number|null} [options.hydrationMs]     Elapsed warm-hydration duration in milliseconds.
     * @param {Number}      [options.schemaVersion]   Snapshot schema version.
     * @param {Number}      options.userCount         Number of hydrated contributor rows.
     * @returns {Object} The emitted hydration payload.
     * @protected
     */
    notifyCacheHydrated(options={}) {
        let me      = this,
            payload = {
                digest       : options.digest ?? null,
                fromCache    : true,
                generatedAt  : options.generatedAt ?? null,
                hydrationMs  : options.hydrationMs ?? null,
                schemaVersion: options.schemaVersion ?? me.schemaVersion,
                userCount    : options.userCount ?? 0
            };

        if (!me.isDestroyed) {
            me.fire('cacheHydrated', payload)
        }

        return payload
    }

    /**
     * @summary Opens the worker IndexedDB database and provisions the `meta` and `chunks` object stores.
     * Returns `null` without throwing when IndexedDB is unavailable, blocked, or errors on open.
     * @param {Object} [options={}] Optional open controls.
     * @returns {Promise<IDBDatabase|null>}
     * @protected
     */
    async openDatabase(options={}) {
        let me = this;

        if (me.isDestroyed) {
            return null
        }

        if (me.database) {
            return me.database
        }

        if (me.databaseOpenPromise) {
            return me.databaseOpenPromise
        }

        let idb = me.getIndexedDbProvider();

        if (!idb || typeof idb.open !== 'function') {
            return null
        }

        let dbName        = me.cacheDbName,
            dbVersion     = me.cacheDbVersion,
            metaStoreName = me.cacheMetaStoreName,
            chunksName    = me.cacheStoreName,
            openPromise   = new Promise(resolve => {
                let request;

                try {
                    request = idb.open(dbName, dbVersion)
                } catch {
                    resolve(null);
                    return
                }

                if (!request) {
                    resolve(null);
                    return
                }

                request.onupgradeneeded = () => {
                    try {
                        let upgradeDb = request.result;

                        if (!upgradeDb.objectStoreNames.contains(metaStoreName)) {
                            upgradeDb.createObjectStore(metaStoreName)
                        }

                        if (!upgradeDb.objectStoreNames.contains(chunksName)) {
                            upgradeDb.createObjectStore(chunksName)
                        }
                    } catch {}
                };

                request.onsuccess = () => {
                    let db = request.result;

                    if (me.isDestroyed || me.cacheDbName !== dbName || !db) {
                        try {
                            db?.close?.()
                        } catch {}
                        resolve(null);
                        return
                    }

                    if (!db.objectStoreNames?.contains?.(metaStoreName) || !db.objectStoreNames?.contains?.(chunksName)) {
                        try {
                            db.close?.()
                        } catch {}
                        resolve(null);
                        return
                    }

                    db.onversionchange = () => {
                        me.closeDatabase()
                    };

                    me.database = db;
                    resolve(db)
                };

                request.onerror = () => resolve(null);
                request.onblocked = () => resolve(null)
            });

        me.databaseOpenPromise = openPromise;

        try {
            return await openPromise
        } finally {
            if (me.databaseOpenPromise === openPromise) {
                me.databaseOpenPromise = null
            }
        }
    }

    /**
     * @summary Validates and parses a single chunk entry from the `chunks` object store.
     * Supports both serialized JSON string payloads (`chunk.payload`) and array payloads (`chunk.items`).
     * @param {Object}      [options={}]              Parse options.
     * @param {Object}      options.chunk             Stored chunk entry.
     * @param {String|null} [options.expectedDigest]  Expected snapshot digest from `meta`.
     * @returns {Object[]|null} Parsed contributor array, or `null` when corrupt.
     * @protected
     */
    parseChunkPayload(options={}) {
        let chunk          = options?.chunk,
            expectedDigest = options?.expectedDigest ?? null;

        if (!chunk || typeof chunk !== 'object') {
            return null
        }

        if (expectedDigest && chunk.digest !== expectedDigest) {
            return null
        }

        if (typeof chunk.payload === 'string') {
            try {
                let parsed = JSON.parse(chunk.payload);
                return Array.isArray(parsed) ? parsed : null
            } catch {
                return null
            }
        }

        if (Array.isArray(chunk.items)) {
            return chunk.items
        }

        return null
    }

    /**
     * @summary Reads contributor data cache-first from worker IndexedDB, falling back to streaming `users.jsonl`.
     * @param {Object}   [options={}]                        Read options.
     * @param {Boolean}  [options.bypassCache=false]         True to skip reading IndexedDB and stream directly.
     * @param {Boolean}  [options.deferHydrationEvent=false] True when the owning Store emits `cacheHydrated` after committing rows.
     * @param {Number}   [options.generation]                Optional monotonic generation token owned by the caller.
     * @param {Object}   [options.headers]                   Optional HTTP headers for streaming fetches.
     * @param {Function} [options.onChunk]                   Optional progressive chunk callback during cold streaming.
     * @param {Function} [options.onProgress]                Optional byte progress callback during streaming.
     * @param {Boolean}  [options.progressive=true]          True to stream progressively; false for bulk staging.
     * @param {AbortSignal} [options.signal]                 Optional AbortSignal owned by the caller.
     * @param {String}   [options.url]                       Optional stream URL override.
     * @returns {Promise<Object>}
     */
    async read(options={}) {
        let me              = this,
            generation      = options?.generation ?? null,
            signal          = options?.signal ?? null,
            streamUrl       = me.resolveStreamUrl({url: options?.url}),
            startedAt       = performance.now(),
            ownedGeneration = false;

        if (generation === null || !signal) {
            let started = me.startRefreshGeneration();

            generation      = started.generation;
            signal          = started.signal;
            ownedGeneration = true
        }

        if (!options?.bypassCache) {
            let snapshot = await me.readCacheSnapshot({generation, streamUrl});

            if (signal.aborted || !me.isCurrentGeneration({generation})) {
                return {aborted: true, data: [], fromCache: false, userCount: 0}
            }

            if (snapshot) {
                let hydrationMs = Number((performance.now() - startedAt).toFixed(2));

                if (!options?.deferHydrationEvent) {
                    me.notifyCacheHydrated({
                        digest       : snapshot.digest,
                        generatedAt  : snapshot.generatedAt,
                        hydrationMs,
                        schemaVersion: snapshot.schemaVersion,
                        userCount    : snapshot.userCount
                    })
                }

                return {
                    data           : snapshot.items,
                    digest         : snapshot.digest,
                    etag           : snapshot.etag,
                    fromCache      : true,
                    generatedAt    : snapshot.generatedAt,
                    generation,
                    hydrationMs,
                    items          : snapshot.items,
                    lastModified   : snapshot.lastModified,
                    schemaVersion  : snapshot.schemaVersion,
                    streamUrl      : snapshot.streamUrl || streamUrl,
                    totalCount     : snapshot.userCount,
                    userCount      : snapshot.userCount,
                    validatorSource: snapshot.validatorSource
                }
            }
        }

        let manifestPromise = me.readManifest({signal}),
            streamResult    = await me.streamUsers({
                generation,
                headers    : options?.headers || null,
                onChunk    : options?.onChunk || null,
                onProgress : options?.onProgress || null,
                progressive: options?.progressive !== false,
                signal,
                url        : options?.url || null
            });

        if (streamResult.aborted || signal.aborted || !me.isCurrentGeneration({generation})) {
            return {aborted: true, data: [], fromCache: false, generation, userCount: 0}
        }

        let manifest        = await manifestPromise,
            hasManifest     = Boolean(manifest && !manifest.absent && !manifest.error && !manifest.aborted && manifest.digest),
            countMatches    = !hasManifest || manifest.userCount === null || manifest.userCount === streamResult.userCount,
            useManifest     = hasManifest && countMatches,
            digest          = useManifest ? manifest.digest : (streamResult.etag ? `etag:${streamResult.etag}` : (streamResult.lastModified ? `last-modified:${streamResult.lastModified}` : null)),
            validatorSource = useManifest ? 'manifest' : (digest ? 'http-header' : null),
            generatedAt     = useManifest ? manifest.generatedAt : null,
            schemaVersion   = useManifest ? manifest.schemaVersion : me.schemaVersion,
            result          = {
                aborted        : false,
                data           : streamResult.items,
                digest,
                etag           : streamResult.etag,
                fromCache      : false,
                generatedAt,
                generation,
                items          : streamResult.items,
                lastModified   : streamResult.lastModified,
                manifest       : useManifest ? manifest : null,
                rawChunks      : streamResult.rawChunks,
                schemaVersion,
                streamUrl,
                totalCount     : streamResult.userCount,
                userCount      : streamResult.userCount,
                validatorSource
            };

        if (ownedGeneration && digest && streamResult.userCount > 0 && !options?.skipCacheCommit) {
            await me.writeCacheSnapshot({
                digest,
                etag           : streamResult.etag,
                generatedAt,
                generation,
                items          : streamResult.items,
                lastModified   : streamResult.lastModified,
                rawChunks      : streamResult.rawChunks,
                schemaVersion,
                streamUrl,
                userCount      : streamResult.userCount,
                validatorSource: validatorSource || 'manifest'
            })
        }

        return result
    }

    /**
     * @summary Reads and validates the active contributor snapshot from worker IndexedDB in one `readonly` transaction.
     * Catches unavailable, corrupt, or truncated IndexedDB state and returns `null` without throwing.
     * @param {Object} [options={}]         Read options.
     * @param {String} [options.streamUrl]  Optional expected stream URL to match against cached provenance.
     * @returns {Promise<Object|null>}
     * @protected
     */
    async readCacheSnapshot(options={}) {
        let me = this;

        try {
            let db = await me.openDatabase(options);

            if (!db) {
                return null
            }

            let raw = await new Promise((resolve, reject) => {
                let tx          = db.transaction([me.cacheMetaStoreName, me.cacheStoreName], 'readonly'),
                    metaStore   = tx.objectStore(me.cacheMetaStoreName),
                    chunksStore = tx.objectStore(me.cacheStoreName),
                    metaReq     = metaStore.get(me.cacheKey),
                    settled     = false,
                    finish      = value => {
                        if (!settled) {
                            settled = true;
                            resolve(value)
                        }
                    },
                    fail        = error => {
                        if (!settled) {
                            settled = true;
                            reject(error)
                        }
                    };

                metaReq.onsuccess = () => {
                    let meta = metaReq.result ?? null;

                    if (
                        !meta || typeof meta !== 'object' ||
                        meta.schemaVersion !== me.schemaVersion ||
                        typeof meta.digest !== 'string' || !meta.digest.trim() ||
                        (options?.streamUrl && meta.streamUrl && meta.streamUrl !== options.streamUrl) ||
                        !Number.isInteger(meta.chunkCount) || meta.chunkCount <= 0
                    ) {
                        finish(null);
                        return
                    }

                    let chunkCount   = meta.chunkCount,
                        parsedChunks = new Array(chunkCount),
                        remaining    = chunkCount,
                        totalLength  = 0,
                        i            = 0;

                    // Issue indexed gets inside the same readonly transaction so V8 parses arriving chunks
                    // while IndexedDB reads subsequent chunks off disk.
                    for (; i < chunkCount; i++) {
                        let chunkIndex = i,
                            chunkReq   = chunksStore.get(chunkIndex);

                        chunkReq.onsuccess = () => {
                            if (settled) {
                                return
                            }

                            let chunkEntry = chunkReq.result;

                            if (!chunkEntry || chunkEntry.index !== chunkIndex) {
                                finish(null);
                                return
                            }

                            let parsed = me.parseChunkPayload({
                                chunk         : chunkEntry,
                                expectedDigest: meta.digest
                            });

                            if (!parsed) {
                                finish(null);
                                return
                            }

                            parsedChunks[chunkIndex] = parsed;
                            totalLength             += parsed.length;
                            remaining--;

                            if (remaining === 0) {
                                finish({chunkCount, meta, parsedChunks, totalLength})
                            }
                        };

                        chunkReq.onerror = () => fail(chunkReq.error || new Error('Failed to read IndexedDB chunk'))
                    }
                };

                metaReq.onerror = () => fail(metaReq.error || new Error('Failed to read IndexedDB metadata'));
                tx.onerror      = () => fail(tx.error || new Error('IndexedDB read transaction failed'));
                tx.onabort      = () => fail(tx.error || new Error('IndexedDB read transaction aborted'))
            });

            if (!raw) {
                return null
            }

            let {chunkCount, meta, parsedChunks, totalLength} = raw,
                items;

            if (chunkCount === 1) {
                items = parsedChunks[0]
            } else {
                items = new Array(totalLength);

                let offset = 0,
                    i      = 0,
                    part, j, partLen;

                for (; i < chunkCount; i++) {
                    part    = parsedChunks[i];
                    partLen = part.length;

                    for (j = 0; j < partLen; j++) {
                        items[offset++] = part[j]
                    }
                }
            }

            let snapshot = {
                digest         : meta.digest,
                etag           : meta.etag ?? null,
                generatedAt    : meta.generatedAt ?? null,
                items,
                lastModified   : meta.lastModified ?? null,
                schemaVersion  : meta.schemaVersion,
                streamUrl      : meta.streamUrl ?? null,
                userCount      : meta.userCount,
                validatorSource: meta.validatorSource || 'manifest'
            };

            return me.isValidSnapshot({snapshot}) ? snapshot : null
        } catch {
            return null
        }
    }

    /**
     * @summary Fetches and validates the published `manifest.json` without using stale browser HTTP cache.
     * Returns a structured status object and never throws uncaught network or parse exceptions.
     * @param {Object}      [options={}]            Manifest fetch options.
     * @param {String}      [options.manifestUrl]   Optional manifest URL override.
     * @param {AbortSignal} [options.signal]        Optional AbortSignal cancelling the manifest request.
     * @returns {Promise<Object>}
     * @protected
     */
    async readManifest(options={}) {
        let me          = this,
            resolvedUrl = me.resolveManifestUrl({manifestUrl: options?.manifestUrl}),
            fetchFn     = me.getFetchProvider(),
            signal      = options?.signal || undefined;

        if (!resolvedUrl || !fetchFn) {
            return {absent: true, digest: null}
        }

        if (signal?.aborted) {
            return {aborted: true, digest: null}
        }

        try {
            let response = await fetchFn(resolvedUrl, {
                cache: 'no-store',
                signal
            });

            if (signal?.aborted) {
                return {aborted: true, digest: null}
            }

            if (!response?.ok) {
                if (response?.status === 404) {
                    return {absent: true, digest: null, status: 404}
                }

                return {
                    absent: false,
                    digest: null,
                    error : new Error(`Manifest HTTP error! status: ${response?.status ?? 0}`),
                    status: response?.status ?? 0
                }
            }

            let text = await response.text(),
                data = me.parseJson(text);

            if (!data || typeof data !== 'object' || typeof data.sha256 !== 'string' || !data.sha256.trim()) {
                return {
                    absent: false,
                    digest: null,
                    error : new Error('Invalid manifest.json payload: missing sha256 digest')
                }
            }

            return {
                absent       : false,
                byteLength   : Number.isFinite(data.byteLength) ? data.byteLength : null,
                digest       : data.sha256.trim(),
                generatedAt  : typeof data.generatedAt === 'string' ? data.generatedAt : null,
                rankCutoffTc : Number.isFinite(data.rankCutoffTc) ? data.rankCutoffTc : null,
                schemaVersion: Number.isInteger(data.schemaVersion) ? data.schemaVersion : me.schemaVersion,
                source       : 'manifest',
                userCount    : Number.isInteger(data.userCount) ? data.userCount : null
            }
        } catch (error) {
            if (error?.name === 'AbortError' || signal?.aborted) {
                return {aborted: true, digest: null}
            }

            return {absent: false, digest: null, error}
        }
    }

    /**
     * @summary Issues a lightweight `HEAD` probe against `users.jsonl` to validate `ETag` or `Last-Modified`
     * when `manifest.json` is absent.
     * @param {Object}      [options={}]     Probe options.
     * @param {AbortSignal} [options.signal] Optional AbortSignal cancelling the probe.
     * @param {String}      [options.url]    Optional stream URL override.
     * @returns {Promise<Object>}
     * @protected
     */
    async readStreamHeaders(options={}) {
        let me          = this,
            resolvedUrl = me.resolveStreamUrl({url: options?.url}),
            fetchFn     = me.getFetchProvider(),
            signal      = options?.signal || undefined;

        if (!resolvedUrl || !fetchFn) {
            return {digest: null}
        }

        if (signal?.aborted) {
            return {aborted: true, digest: null}
        }

        try {
            let response = await fetchFn(resolvedUrl, {
                cache : 'no-store',
                method: 'HEAD',
                signal
            });

            if (signal?.aborted) {
                return {aborted: true, digest: null}
            }

            if (!response?.ok) {
                return {
                    digest: null,
                    error : new Error(`HEAD validation failed! status: ${response?.status ?? 0}`),
                    status: response?.status ?? 0
                }
            }

            return me.extractResponseValidator({response})
        } catch (error) {
            if (error?.name === 'AbortError' || signal?.aborted) {
                return {aborted: true, digest: null}
            }

            return {digest: null, error}
        }
    }

    /**
     * @summary Resolves the manifest URL through `Base#resolveUrl` for package-hosted and workspace workers.
     * @param {Object} [options={}]            Resolution options.
     * @param {String} [options.manifestUrl]   Optional manifest URL override.
     * @returns {String|null}
     * @protected
     */
    resolveManifestUrl(options={}) {
        let raw = options?.manifestUrl || this.manifestUrl;

        return raw ? this.resolveUrl(raw) : null
    }

    /**
     * @summary Resolves the contributor NDJSON stream URL through `Base#resolveUrl`.
     * @param {Object} [options={}]     Resolution options.
     * @param {String} [options.url]    Optional stream URL override.
     * @returns {String|null}
     * @protected
     */
    resolveStreamUrl(options={}) {
        let me  = this,
            raw = options?.url || me.streamUrl || me.url;

        return raw ? me.resolveUrl(raw) : null
    }

    /**
     * @summary Stages a complete replacement stream off-Store without mutating live Store state.
     * Invoked through `Pipeline#execute('stageReplacement', options)` during background digest refreshes and reloads.
     * @param {Object}      [options={}]          Replacement staging options.
     * @param {Number}      options.generation    Monotonic generation token owned by the caller.
     * @param {Object}      [options.headers]     Optional request headers.
     * @param {Object}      [options.manifest]    Optional already-fetched manifest metadata.
     * @param {Function}    [options.onProgress]  Optional progress listener.
     * @param {AbortSignal} options.signal        AbortSignal bound to this refresh generation.
     * @param {String}      [options.url]         Optional stream URL override.
     * @returns {Promise<Object>}
     * @protected
     */
    async stageReplacement(options={}) {
        let me              = this,
            generation      = options?.generation ?? null,
            signal          = options?.signal ?? null,
            streamUrl       = me.resolveStreamUrl({url: options?.url}),
            manifestPromise = options?.manifest ? Promise.resolve(options.manifest) : me.readManifest({signal}),
            streamResult    = await me.streamUsers({
                generation,
                headers    : options?.headers || null,
                onProgress : options?.onProgress || null,
                progressive: false,
                signal,
                url        : options?.url || null
            });

        if (streamResult.aborted || signal?.aborted || (generation !== null && !me.isCurrentGeneration({generation}))) {
            return {aborted: true, generation, items: [], rawChunks: [], userCount: 0}
        }

        let manifest        = await manifestPromise,
            hasManifest     = Boolean(manifest && !manifest.absent && !manifest.error && !manifest.aborted && manifest.digest),
            countMatches    = !hasManifest || manifest.userCount === null || manifest.userCount === streamResult.userCount,
            useManifest     = hasManifest && countMatches,
            digest          = useManifest ? manifest.digest : (streamResult.etag ? `etag:${streamResult.etag}` : (streamResult.lastModified ? `last-modified:${streamResult.lastModified}` : null)),
            validatorSource = useManifest ? 'manifest' : (digest ? 'http-header' : null),
            generatedAt     = useManifest ? manifest.generatedAt : null,
            schemaVersion   = useManifest ? manifest.schemaVersion : me.schemaVersion;

        return {
            aborted        : false,
            digest,
            etag           : streamResult.etag,
            generatedAt,
            generation,
            items          : streamResult.items,
            lastModified   : streamResult.lastModified,
            manifest       : useManifest ? manifest : null,
            rawChunks      : streamResult.rawChunks,
            schemaVersion,
            streamUrl,
            userCount      : streamResult.userCount,
            validatorSource
        }
    }

    /**
     * @summary Advances the monotonic refresh generation, aborts any earlier in-flight controller, and returns a fresh one.
     * @param {Object} [options={}] Optional generation metadata.
     * @returns {{abortController: AbortController, generation: Number, signal: AbortSignal}}
     * @protected
     */
    startRefreshGeneration(options={}) {
        let me              = this,
            previous        = me.activeAbortController,
            abortController = new AbortController();

        me.refreshGeneration++;
        me.activeAbortController = abortController;

        if (previous && !previous.signal.aborted) {
            previous.abort()
        }

        return {
            abortController,
            generation: me.refreshGeneration,
            signal    : abortController.signal
        }
    }

    /**
     * @summary Streams and parses contributor NDJSON lines via `StreamConnection` (or injected `fetchProvider`) and `StreamParser`.
     * Captures clean serialized chunks prior to consumer mutation so IndexedDB persists raw records with zero rank artifacts.
     * @param {Object}      [options={}]                Stream execution options.
     * @param {Number|null} [options.generation=null]   Monotonic generation guard for chunk and completion admission.
     * @param {Object|null} [options.headers=null]      Optional HTTP headers.
     * @param {Function}    [options.onChunk=null]      Optional callback invoked for each parsed chunk when current.
     * @param {Function}    [options.onProgress=null]   Optional progress callback invoked with `{loaded, total}`.
     * @param {Boolean}     [options.progressive=true]  True for progressive cold rendering; false for bulk staging.
     * @param {AbortSignal} [options.signal=null]       AbortSignal cancelling the underlying fetch and stream reader.
     * @param {String|null} [options.url=null]          Optional stream URL override.
     * @returns {Promise<Object>}
     * @protected
     */
    async streamUsers(options={}) {
        let me          = this,
            generation  = options?.generation ?? null,
            headers     = options?.headers || undefined,
            onChunk     = typeof options?.onChunk === 'function' ? options.onChunk : null,
            onProgress  = typeof options?.onProgress === 'function' ? options.onProgress : null,
            progressive = options?.progressive !== false,
            signal      = options?.signal || null,
            resolvedUrl = me.resolveStreamUrl({url: options?.url}),
            isStale     = () => me.isDestroyed || Boolean(signal?.aborted) || (generation !== null && !me.isCurrentGeneration({generation}));

        if (!resolvedUrl) {
            throw new Error('No URL specified for DevIndex.data.connection.IndexedDBCache')
        }

        if (isStale()) {
            return {aborted: true, etag: null, items: [], lastModified: null, rawChunks: [], total: 0, userCount: 0}
        }

        let streamConnection = null,
            parser           = null,
            abortCleanup     = null,
            response, stream, total;

        try {
            if (typeof me.fetchProvider === 'function') {
                response = await me.fetchProvider(resolvedUrl, {headers, signal: signal || undefined});

                if (isStale()) {
                    try {
                        response?.body?.cancel?.().catch?.(() => {})
                    } catch {}
                    return {aborted: true, etag: null, items: [], lastModified: null, rawChunks: [], total: 0, userCount: 0}
                }

                if (!response?.ok) {
                    throw new Error(`HTTP error! status: ${response?.status ?? 0}`)
                }

                if (!response.body) {
                    throw new Error('ReadableStream not supported in this environment.')
                }

                stream = response.body;

                if (me.compression) {
                    if (typeof DecompressionStream === 'undefined') {
                        throw new Error('DecompressionStream not supported in this environment.')
                    }

                    stream = stream.pipeThrough(new DecompressionStream(me.compression))
                }

                total = parseInt(response.headers?.get?.('content-length') || 0, 10)
            } else {
                streamConnection = me.createStreamConnection({url: resolvedUrl});

                if (signal) {
                    let forwardAbort = () => streamConnection?.abort();

                    signal.addEventListener('abort', forwardAbort, {once: true});
                    abortCleanup = () => signal.removeEventListener('abort', forwardAbort)
                }

                let raw = await streamConnection.read({headers});

                if (raw?.aborted || isStale()) {
                    try {
                        raw?.stream?.cancel?.().catch?.(() => {})
                    } catch {}
                    return {aborted: true, etag: null, items: [], lastModified: null, rawChunks: [], total: 0, userCount: 0}
                }

                response = raw.response;
                stream   = raw.stream;
                total    = raw.total || 0
            }

            let {etag, lastModified} = me.extractResponseValidator({response}),
                items                = [],
                rawChunks            = [],
                onParserData         = chunk => {
                    if (isStale() || !Array.isArray(chunk) || chunk.length === 0) {
                        return
                    }

                    // Snapshot pure raw JSON prior to Store mutation (ranks, soft-hydrated fields)
                    rawChunks.push(JSON.stringify(chunk));

                    let i   = 0,
                        len = chunk.length;

                    for (; i < len; i++) {
                        items.push(chunk[i])
                    }

                    onChunk?.(chunk)
                },
                onParserProgress     = progress => {
                    if (!isStale()) {
                        onProgress?.(progress)
                    }
                };

            parser = me.createStreamParser({progressive});
            parser.on({
                data    : onParserData,
                progress: onParserProgress
            });

            let parsePromise = parser.read({stream, total}),
                parseResult;

            if (signal) {
                let onSignalAbort,
                    abortPromise = new Promise(resolve => {
                        if (signal.aborted) {
                            resolve({aborted: true, count: 0, success: true});
                            return
                        }

                        onSignalAbort = () => resolve({aborted: true, count: 0, success: true});
                        signal.addEventListener('abort', onSignalAbort, {once: true})
                    });

                // Prevent unhandled rejections if the underlying parser rejects after abort already won the race
                parsePromise.catch(() => {});

                try {
                    parseResult = await Promise.race([parsePromise, abortPromise])
                } finally {
                    onSignalAbort && signal.removeEventListener('abort', onSignalAbort)
                }
            } else {
                parseResult = await parsePromise
            }

            if (parseResult?.aborted || isStale()) {
                return {aborted: true, etag: null, items: [], lastModified: null, rawChunks: [], total: 0, userCount: 0}
            }

            return {
                aborted  : false,
                etag,
                items,
                lastModified,
                rawChunks,
                response,
                total,
                userCount: items.length
            }
        } catch (error) {
            if (error?.name === 'AbortError' || signal?.aborted) {
                return {aborted: true, etag: null, items: [], lastModified: null, rawChunks: [], total: 0, userCount: 0}
            }

            throw error
        } finally {
            abortCleanup?.();
            parser?.destroy?.();
            streamConnection?.destroy?.()
        }
    }

    /**
     * @summary Atomically commits a validated contributor snapshot into IndexedDB (`meta` + `chunks`) in one transaction.
     * Serializes overlapping writes, rejects stale generations before mutating storage, catches quota or storage
     * errors cleanly, and fires `cacheCommitted` only after the IndexedDB transaction completes.
     * @param {Object}        [options={}]                         Snapshot commit options.
     * @param {String}        options.digest                       Snapshot digest (`manifest.sha256` or HTTP fallback).
     * @param {String|null}   [options.etag=null]                  Optional HTTP `ETag` validator.
     * @param {String|null}   [options.generatedAt=null]           Published snapshot timestamp.
     * @param {Number|null}   [options.generation=null]            Monotonic generation guard; stale commits are skipped.
     * @param {Object[]|null} [options.items=null]                 Contributor rows used when `rawChunks` is omitted.
     * @param {String|null}   [options.lastModified=null]          Optional HTTP `Last-Modified` validator.
     * @param {String[]|null} [options.rawChunks=null]             Pre-serialized JSON chunk strings captured pre-mutation.
     * @param {Number}        [options.schemaVersion]              Snapshot schema version (defaults to `this.schemaVersion`).
     * @param {String|null}   [options.streamUrl=null]             Resolved stream URL provenance.
     * @param {Number|null}   [options.userCount=null]             Exact contributor row count.
     * @param {String}        [options.validatorSource='manifest'] Validator provenance (`'manifest'` or `'http-header'`).
     * @returns {Promise<Object>}
     * @protected
     */
    writeCacheSnapshot(options={}) {
        let me      = this,
            runTask = async () => {
                let generation = options?.generation ?? null;

                if (me.isDestroyed || (generation !== null && !me.isCurrentGeneration({generation}))) {
                    return {committed: false, reason: 'stale'}
                }

                let digest = typeof options?.digest === 'string' ? options.digest.trim() : '';

                if (!digest) {
                    return {committed: false, reason: 'missing-digest'}
                }

                let chunkPayloads = null,
                    userCount     = Number.isInteger(options?.userCount) ? options.userCount : null;

                if (Array.isArray(options?.rawChunks) && options.rawChunks.length > 0) {
                    chunkPayloads = options.rawChunks
                } else if (Array.isArray(options?.items) && options.items.length > 0) {
                    let items     = options.items,
                        chunkSize = me.cacheChunkSize,
                        offset    = 0;

                    chunkPayloads = [];
                    userCount     = items.length;

                    for (; offset < items.length; offset += chunkSize) {
                        chunkPayloads.push(JSON.stringify(items.slice(offset, offset + chunkSize)))
                    }
                }

                if (!chunkPayloads || chunkPayloads.length === 0 || !userCount || userCount <= 0) {
                    return {committed: false, reason: 'empty'}
                }

                let db = await me.openDatabase();

                if (!db) {
                    return {committed: false, reason: 'unavailable'}
                }

                if (me.isDestroyed || (generation !== null && !me.isCurrentGeneration({generation}))) {
                    return {committed: false, reason: 'stale'}
                }

                let committedAt   = new Date().toISOString(),
                    generatedAt   = options?.generatedAt ?? null,
                    schemaVersion = options?.schemaVersion ?? me.schemaVersion,
                    metaRecord    = {
                        chunkCount     : chunkPayloads.length,
                        committedAt,
                        digest,
                        etag           : options?.etag ?? null,
                        generatedAt,
                        lastModified   : options?.lastModified ?? null,
                        schemaVersion,
                        streamUrl      : options?.streamUrl ?? null,
                        userCount,
                        validatorSource: options?.validatorSource || 'manifest'
                    };

                try {
                    await new Promise((resolve, reject) => {
                        let tx          = db.transaction([me.cacheMetaStoreName, me.cacheStoreName], 'readwrite'),
                            metaStore   = tx.objectStore(me.cacheMetaStoreName),
                            chunksStore = tx.objectStore(me.cacheStoreName),
                            i           = 0,
                            len         = chunkPayloads.length;

                        tx.oncomplete = () => resolve();
                        tx.onerror    = () => reject(tx.error || new Error('IndexedDB write transaction failed'));
                        tx.onabort    = () => reject(tx.error || new Error('IndexedDB write transaction aborted'));

                        chunksStore.clear();

                        for (; i < len; i++) {
                            chunksStore.put({
                                digest,
                                index  : i,
                                payload: chunkPayloads[i]
                            }, i)
                        }

                        metaStore.put(metaRecord, me.cacheKey)
                    });

                    let payload = {
                        committed    : true,
                        committedAt,
                        digest,
                        generatedAt,
                        schemaVersion,
                        userCount
                    };

                    if (!me.isDestroyed) {
                        me.fire('cacheCommitted', payload)
                    }

                    return payload
                } catch (error) {
                    return {committed: false, error, reason: 'error'}
                }
            },
            queued  = me.writeQueue.catch(() => {}).then(runTask);

        me.writeQueue = queued.catch(() => {});

        return queued
    }
}

/**
 * Fires after an IndexedDB `readwrite` transaction completes committing a contributor snapshot.
 * @event cacheCommitted
 * @param {Object}      data
 * @param {Boolean}     data.committed     Always true on commit.
 * @param {String}      data.committedAt   ISO-8601 timestamp when the transaction completed.
 * @param {String}      data.digest        Committed snapshot digest.
 * @param {String|null} data.generatedAt   Published dataset generation timestamp.
 * @param {Number}      data.schemaVersion Snapshot schema version.
 * @param {Number}      data.userCount     Number of persisted contributor rows.
 */

/**
 * Fires when a warm snapshot is hydrated from worker IndexedDB.
 * @event cacheHydrated
 * @param {Object}      data
 * @param {String}      data.digest        Hydrated snapshot digest.
 * @param {Boolean}     data.fromCache     Always true.
 * @param {String|null} data.generatedAt   Published dataset generation timestamp.
 * @param {Number|null} data.hydrationMs   Measured warm-hydration duration in milliseconds.
 * @param {Number}      data.schemaVersion Snapshot schema version.
 * @param {Number}      data.userCount     Number of hydrated contributor rows.
 */

export default Neo.setupClass(IndexedDBCache);
