import ContributorModel from '../model/Contributor.mjs';
import IndexedDBCache   from '../data/connection/IndexedDBCache.mjs';
import Store            from '../../../node_modules/neo.mjs/src/data/Store.mjs';

const
    noValueSymbol   = Symbol.for('noValue'),
    ownValuesSymbol = Symbol.for('ownValues');

/**
 * @summary Shared Turbo-mode store for the 50,000 DevIndex GitHub contributors with worker IndexedDB hydration,
 * staged off-Store manifest refreshes, and contextual structural ranking.
 *
 * Hydrates returning sessions directly from worker IndexedDB without re-downloading `users.jsonl`, validates the
 * published `manifest.json` digest in the background, and stages digest-changed replacements completely off-Store
 * before resetting rank and index caches and swapping Store membership atomically.
 *
 * @class DevIndex.store.Contributors
 * @extends Neo.data.Store
 */
class Contributors extends Store {
    static config = {
        /**
         * @member {String} className='DevIndex.store.Contributors'
         * @protected
         */
        className: 'DevIndex.store.Contributors',
        /**
         * @member {Boolean} autoInitRecords=false
         */
        autoInitRecords: false,
        /**
         * @member {Boolean} autoLoad=true
         */
        autoLoad: true,
        /**
         * @member {Object[]} filters
         */
        filters: [
            {property: 'bio',          operator: 'like', value: null},
            {property: 'commitRatio',  operator: '<=',   value: null},
            {property: 'countryCode',  operator: '===',  value: null},
            {property: 'isHireable',   operator: '===',  value: null},
            {property: 'login',        operator: 'like', value: null},
            {property: 'name',         operator: 'like', value: null},
            {disabled: true, property: 'organization', value: null, filterBy: data => Contributors.filterByOrganization(data)},
            {disabled: true, property: 'topRepo',      value: null, filterBy: data => Contributors.filterByTopRepo(data)}
        ],
        /**
         * @member {String} keyProperty='login'
         */
        keyProperty: 'login',
        /**
         * @member {Neo.data.Model} model=ContributorModel
         */
        model: ContributorModel,
        /**
         * @member {Object} pipeline
         */
        pipeline: {
            connection: {
                manifestUrl: Neo.config.basePath + 'apps/devindex/resources/data/manifest.json',
                module     : IndexedDBCache,
                url        : Neo.config.basePath + 'apps/devindex/resources/data/users.jsonl'
            }
        },
        /**
         * @member {Object[]} sorters
         */
        sorters: [
            {property: 'totalContributions', direction: 'DESC'}
        ]
    }

    /**
     * Monotonic generation token of the latest admitted load or staged refresh.
     * @member {Number} activeLoadGeneration=0
     * @protected
     */
    activeLoadGeneration = 0
    /**
     * Promise for the latest background manifest validation and optional staged refresh.
     * @member {Promise<Object>|null} backgroundRefreshPromise=null
     * @protected
     */
    backgroundRefreshPromise = null
    /**
     * Currently bound `IndexedDBCache` connection forwarding cache lifecycle events.
     * @member {DevIndex.data.connection.IndexedDBCache|null} boundCacheConnection=null
     * @protected
     */
    boundCacheConnection = null
    /**
     * Promise for the latest IndexedDB snapshot write commit.
     * @member {Promise<Object>|null} cacheCommitPromise=null
     * @protected
     */
    cacheCommitPromise = null
    /**
     * Digest of the currently resident contributor dataset (`manifest.sha256` or HTTP validator fallback).
     * @member {String|null} cacheDigest=null
     * @protected
     */
    cacheDigest = null
    /**
     * HTTP `ETag` associated with the resident snapshot when validated via HTTP headers.
     * @member {String|null} cacheEtag=null
     * @protected
     */
    cacheEtag = null
    /**
     * HTTP `Last-Modified` header associated with the resident snapshot when validated via HTTP headers.
     * @member {String|null} cacheLastModified=null
     * @protected
     */
    cacheLastModified = null
    /**
     * Validator source for the resident snapshot (`'manifest'` or `'http-header'`).
     * @member {String|null} cacheValidatorSource=null
     * @protected
     */
    cacheValidatorSource = null
    /**
     * Measured duration (ms) of the latest worker IndexedDB warm hydration.
     * @member {Number|null} lastHydrationMs=null
     * @protected
     */
    lastHydrationMs = null
    /**
     * @member {Number} lastRankAssigned=0
     */
    lastRankAssigned = 0
    /**
     * @member {String} lastStructuralFilterState=''
     */
    lastStructuralFilterState = ''
    /**
     * Lazy case-insensitive login index (`lowerLogin -> canonicalLogin`) populated incrementally on raw-key miss.
     * @member {Map<String, String>|null} loginIndex=null
     * @protected
     */
    loginIndex = null
    /**
     * Count of source items already indexed into `loginIndex`.
     * @member {Number} loginIndexCount=0
     * @protected
     */
    loginIndexCount = 0
    /**
     * Outstanding `load()` invocations guarded by this Store's cache-aware loader.
     * @member {Number} pendingLoadCount=0
     * @protected
     */
    pendingLoadCount = 0

    /**
     * @summary Aborts the active network stream or background refresh request on both connection and parser.
     * @param {Object} [options={}] Optional abort controls forwarded to `IndexedDBCache#abortRefresh`.
     */
    abort(options={}) {
        this.pipeline?.connection?.abortRefresh?.(options);
        super.abort()
    }

    /**
     * @summary Adds contributor rows, assigns global stream rank, and pre-maps `totalContributions` on raw rows.
     * @param {Array|Object} item   Raw contributor object(s) or record(s) to add.
     * @param {Boolean}      [init] True to eagerly instantiate records.
     * @returns {Number|Object[]|Neo.data.Model[]}
     */
    add(item, init) {
        let me          = this,
            items       = Array.isArray(item) ? item : [item],
            i           = 0,
            len         = items.length,
            isEmpty     = me.count === 0,
            prevTc      = Infinity,
            sortedDesc  = isEmpty && len > 1,
            record, tc;

        // Assign initial global rank based on stream order and expose raw `tc` for fast Turbo-mode sorting
        for (; i < len; i++) {
            record = items[i];
            me.lastRankAssigned++;
            record.initialRank = me.lastRankAssigned;
            record.rank        = me.lastRankAssigned;

            if (record.totalContributions === undefined && record.tc !== undefined) {
                record.totalContributions = record.tc
            }

            if (sortedDesc) {
                tc = record.isRecord ? record.totalContributions : (record.tc ?? record.totalContributions);

                if (typeof tc !== 'number' || tc > prevTc) {
                    sortedDesc = false
                } else {
                    prevTc = tc
                }
            }
        }

        let skipSort = sortedDesc && me.autoSort && me.sorters?.length === 1 &&
                       me.sorters[0].property === 'totalContributions' &&
                       me.sorters[0].direction === 'DESC';

        if (skipSort) {
            me.autoSort = false;

            try {
                return super.add(items, init)
            } finally {
                me.autoSort = true
            }
        }

        return super.add(items, init)
    }

    /**
     * @summary Rebinds IndexedDB cache lifecycle listeners when the store's pipeline changes.
     * @param {Neo.data.Pipeline|null} value    Newly attached pipeline.
     * @param {Neo.data.Pipeline|null} oldValue Previously attached pipeline.
     * @protected
     */
    afterSetPipeline(value, oldValue) {
        super.afterSetPipeline(value, oldValue);
        this.syncCacheConnection(value?.connection instanceof IndexedDBCache ? value.connection : null)
    }

    /**
     * @summary Validates the resident cached snapshot against `manifest.json` (or HTTP headers fallback) in the
     * background and stages an off-Store replacement whenever the published digest changed.
     * @param {Object}      [options={}]                Validation options.
     * @param {String|null} [options.digest]            Resident snapshot digest to compare against.
     * @param {String|null} [options.etag]              Resident snapshot HTTP `ETag`.
     * @param {Number}      options.generation          Monotonic generation token for this check.
     * @param {Object|null} [options.headers]           Optional HTTP request headers.
     * @param {String|null} [options.lastModified]      Resident snapshot HTTP `Last-Modified`.
     * @param {AbortSignal} options.signal              AbortSignal bound to this refresh generation.
     * @param {String|null} [options.url]               Optional stream URL override.
     * @param {String|null} [options.validatorSource]   Validator provenance (`'manifest'` or `'http-header'`).
     * @returns {Promise<Object>}
     * @protected
     */
    async checkForUpdates(options={}) {
        let me         = this,
            connection = me.pipeline?.connection,
            generation = options.generation,
            signal     = options.signal;

        if (!(connection instanceof IndexedDBCache) || me.isDestroyed || generation !== me.activeLoadGeneration) {
            return {aborted: true, changed: false, skipped: true}
        }

        let manifest = await connection.readManifest({signal});

        if (me.isDestroyed || generation !== me.activeLoadGeneration) {
            return {aborted: true, changed: false, skipped: true}
        }

        if (manifest.aborted || signal?.aborted) {
            me.fire('refreshAborted', {generation, phase: 'manifest'});
            return {aborted: true, changed: false}
        }

        if (manifest.digest) {
            if (manifest.digest === options.digest) {
                let detail = {
                    changed    : false,
                    digest     : manifest.digest,
                    fromCache  : true,
                    generatedAt: manifest.generatedAt,
                    generation,
                    userCount  : manifest.userCount ?? (me.allItems?.count ?? me.count)
                };

                connection.fire('cacheValidated', detail);
                return {...detail, skipped: true}
            }

            return me.runStagedReplacement({
                generation,
                headers      : options.headers || null,
                manifest,
                rethrowErrors: false,
                signal,
                url          : options.url || null
            })
        }

        if (manifest.absent && options.validatorSource === 'http-header') {
            let headerResult = await connection.readStreamHeaders({signal, url: options.url || null});

            if (me.isDestroyed || generation !== me.activeLoadGeneration) {
                return {aborted: true, changed: false, skipped: true}
            }

            if (headerResult.aborted || signal?.aborted) {
                me.fire('refreshAborted', {generation, phase: 'manifest'});
                return {aborted: true, changed: false}
            }

            if (headerResult.error) {
                me.fire('refreshFailed', {error: headerResult.error, generation, phase: 'manifest'});
                return {changed: false, error: headerResult.error, failed: true}
            }

            if (headerResult.digest && headerResult.digest === options.digest) {
                let detail = {
                    changed    : false,
                    digest     : headerResult.digest,
                    fromCache  : true,
                    generatedAt: null,
                    generation,
                    userCount  : me.allItems?.count ?? me.count
                };

                connection.fire('cacheValidated', detail);
                return {...detail, skipped: true}
            }

            if (headerResult.digest && headerResult.digest !== options.digest) {
                return me.runStagedReplacement({
                    generation,
                    headers      : options.headers || null,
                    rethrowErrors: false,
                    signal,
                    url          : options.url || null
                })
            }
        }

        if (manifest.error) {
            me.fire('refreshFailed', {error: manifest.error, generation, phase: 'manifest'});
            return {changed: false, error: manifest.error, failed: true}
        }

        return {changed: false, skipped: true}
    }

    /**
     * @summary Clears the store and resets rank and case-insensitive login caches on full reset.
     * @param {Boolean} [reset=true] True to also clear `allItems` and reset derived rank/index state.
     */
    clear(reset=true) {
        if (reset) {
            this.resetDerivedState()
        }

        super.clear(reset)
    }

    /**
     * @summary Silently clears the store and resets rank and case-insensitive login caches on full reset.
     * @param {Boolean} [reset=true] True to also clear `allItems` and reset derived rank/index state.
     */
    clearSilent(reset=true) {
        if (reset) {
            this.resetDerivedState()
        }

        super.clearSilent(reset)
    }

    /**
     * @summary Creates the unfiltered mirror projection without cloning the store's IndexedDB pipeline.
     * @param {Object} config Mirror collection configuration.
     * @returns {Neo.collection.Base}
     * @protected
     */
    createAllItems(config) {
        config.pipeline = null;
        return super.createAllItems(config)
    }

    /**
     * @summary Aborts active refreshes and detaches cache connection listeners before destroying the store.
     * @param {...*} args Optional arguments forwarded to `super.destroy`.
     */
    destroy(...args) {
        this.abort();
        this.syncCacheConnection(null);
        super.destroy(...args)
    }

    /**
     * @summary Overrides `Store#filter()` to dynamically calculate contextual ranks over active structural filters.
     * The rank is calculated based on structural filters (country, hireable, commit ratio, organization, top repo)
     * and ignores search filters (login, name, bio).
     * @param {Boolean} [silent=false] True to suppress emitting the `filter` event.
     * @protected
     */
    filter(silent=false) {
        let me                     = this,
            searchProperties       = ['login', 'name', 'bio'],
            activeStructuralFilters = me.filters.filter(f =>
                !f.disabled && f.value !== null && f.value !== '' && !searchProperties.includes(f.property)
            ),
            currentStructuralState = activeStructuralFilters
                .map(f => `${f.property}:${f.value}`)
                .sort()
                .join(','),
            sourceItems            = me.allItems ? me.allItems._items : me._items,
            needsCalculation       = me.lastStructuralFilterState !== currentStructuralState ||
                                     (me.lastStructuralFilterState === '' && sourceItems.length > 0) ||
                                     (me._lastRankedCount !== sourceItems.length),
            newRanks               = new Map();

        if (needsCalculation) {
            me.lastStructuralFilterState = currentStructuralState;
            me._lastRankedCount          = sourceItems.length;

            let i = 0,
                len, item;

            if (activeStructuralFilters.length === 0) {
                // Reset to global rank
                len = sourceItems.length;

                for (; i < len; i++) {
                    item = sourceItems[i];
                    newRanks.set(item, item.initialRank)
                }
            } else {
                let rankedItems = [],
                    fLen        = activeStructuralFilters.length,
                    j, filter, isExcluded;

                len = sourceItems.length;

                for (; i < len; i++) {
                    item       = sourceItems[i];
                    isExcluded = false;

                    for (j = 0; j < fLen; j++) {
                        filter = activeStructuralFilters[j];

                        if (!filter.filterBy && !item.isRecord && !Object.hasOwn(item, filter.property)) {
                            item[filter.property] = me.resolveField(item, filter.property)
                        }

                        if (filter.isFiltered(item)) {
                            isExcluded = true;
                            break
                        }
                    }

                    if (!isExcluded) {
                        rankedItems.push(item)
                    }
                }

                // Guarantee contextual ranks reflect contributions rather than array position
                rankedItems.sort((a, b) => {
                    let valA = a.isRecord ? a.totalContributions : (a.tc ?? a.totalContributions ?? 0),
                        valB = b.isRecord ? b.totalContributions : (b.tc ?? b.totalContributions ?? 0);

                    return valB - valA
                });

                len = rankedItems.length;

                for (i = 0; i < len; i++) {
                    newRanks.set(rankedItems[i], i + 1)
                }
            }
        }

        // Run parent filter silently
        super.filter(true);

        if (needsCalculation) {
            for (const [item, newRank] of newRanks.entries()) {
                if (item.isRecord) {
                    if (me.map.has(item.login)) {
                        // Visible record: loud update triggers VDOM refresh
                        item.rank = newRank
                    } else {
                        // Hidden record: silent update avoids event storm
                        item.setSilent({rank: newRank})
                    }
                } else {
                    // Raw object: direct mutation is always silent
                    item.rank = newRank
                }
            }
        }

        if (!silent) {
            me.fire('filter', {
                isFiltered: me.isFiltered(),
                items     : me.items
            })
        }
    }

    /**
     * @summary Resolves case-insensitive GitHub login keys via a lazily populated incremental index
     * (`lowerLogin -> canonicalLogin`) before falling back to `Store#getCanonicalKey`.
     * @param {*}                    value         Key as received by `get()` or `getRow()`.
     * @param {Neo.data.Model|null}  [model]       Optional row model.
     * @param {String}               [keyProperty] Resolved key field name.
     * @returns {*|undefined}
     */
    getCanonicalKey(value, model, keyProperty) {
        if (typeof value === 'string') {
            let me          = this,
                sourceItems = me.allItems?._items || me._items,
                len         = sourceItems.length;

            if (!me.loginIndex) {
                me.loginIndex      = new Map();
                me.loginIndexCount = 0
            }

            if (me.loginIndexCount < len) {
                for (let i = me.loginIndexCount; i < len; i++) {
                    let item  = sourceItems[i],
                        login = item?.login ?? item?.l;

                    if (login) {
                        me.loginIndex.set(String(login).toLowerCase(), login)
                    }
                }

                me.loginIndexCount = len
            }

            let canonical = me.loginIndex.get(value.toLowerCase());

            if (canonical) {
                return canonical
            }
        }

        return super.getCanonicalKey(value, model, keyProperty)
    }

    /**
     * @summary Fast-paths raw Turbo-mode contributor key extraction (`item.l`) to avoid per-row model lookups during 50k hydration.
     * @param {Object|Neo.data.Record} item Raw contributor POJO or hydrated `Contributor` record.
     * @returns {String|Number}
     */
    getKey(item) {
        if (item && !item.isRecord && typeof item.l === 'string') {
            return item.l
        }

        return super.getKey(item)
    }

    /**
     * @summary Returns true when at least one non-disabled filter has an active constraint.
     * @returns {Boolean}
     * @protected
     */
    hasActiveFilters() {
        return Boolean(this.filters?.some(filter => filter.effective))
    }

    /**
     * @summary Loads contributors using worker IndexedDB cache-first hydration and staged off-Store refreshes
     * when backed by `DevIndex.data.connection.IndexedDBCache`, falling back to `Store#load` otherwise.
     * @param {Object} [opts={}] Load options.
     * @returns {Promise<Object[]|null>}
     */
    async load(opts={}) {
        let me = this;

        if (me.isDestroyed) {
            return null
        }

        let connection = me.pipeline?.connection;

        if (!(connection instanceof IndexedDBCache) || opts.append) {
            return super.load(opts)
        }

        me.syncCacheConnection(connection);
        me.pendingLoadCount++;
        me.isLoadPending = true;

        try {
            return await me.loadWithCache(opts)
        } finally {
            me.pendingLoadCount--;

            if (!me.isDestroyed) {
                me.isLoadPending = me.pendingLoadCount > 0
            }
        }
    }

    /**
     * @summary Coordinates warm IndexedDB hydration, cold progressive streaming, and staged replacement reloads
     * under a single monotonic generation fence.
     * @param {Object} [options={}] Load options.
     * @returns {Promise<Object[]|null>}
     * @protected
     */
    async loadWithCache(options={}) {
        let me                           = this,
            {pipeline}                   = me,
            connection                   = pipeline.connection,
            hasExisting                  = me.holdsRecords(),
            {generation, signal}         = connection.startRefreshGeneration(),
            loadStart                    = performance.now(),
            streamUrl                    = connection.resolveStreamUrl({url: options.url || null});

        me.activeLoadGeneration = generation;

        // Already hydrated: stage replacement off-Store so an aborted or failed refresh never wipes visible rows
        if (hasExisting) {
            let outcome = await me.runStagedReplacement({
                generation,
                headers      : options.headers || null,
                rethrowErrors: true,
                signal,
                url          : options.url || null
            });

            return outcome?.superseded ? null : me.items
        }

        me.isLoading = true;

        let snapshot = options.bypassCache ? null : await connection.readCacheSnapshot({generation, streamUrl});

        if (me.isDestroyed || generation !== me.activeLoadGeneration || signal.aborted) {
            if (!me.isDestroyed && generation === me.activeLoadGeneration) {
                me.set({isLoading: false, isStreaming: false})
            }

            return null
        }

        if (snapshot) {
            me.replaceItemsAtomically({
                fromCache: true,
                items    : snapshot.items
            });

            let hydrationMs = Number((performance.now() - loadStart).toFixed(2));

            me.set({
                cacheDigest         : snapshot.digest,
                cacheEtag           : snapshot.etag,
                cacheLastModified   : snapshot.lastModified,
                cacheValidatorSource: snapshot.validatorSource,
                lastHydrationMs     : hydrationMs
            });

            connection.notifyCacheHydrated({
                digest       : snapshot.digest,
                generatedAt  : snapshot.generatedAt,
                hydrationMs,
                schemaVersion: snapshot.schemaVersion,
                userCount    : snapshot.userCount
            });

            me.backgroundRefreshPromise = me.checkForUpdates({
                digest         : snapshot.digest,
                etag           : snapshot.etag,
                generation,
                headers        : options.headers || null,
                lastModified   : snapshot.lastModified,
                signal,
                url            : options.url || null,
                validatorSource: snapshot.validatorSource
            });

            return me.items
        }

        let receivedData = false;

        try {
            let result = await pipeline.read({
                bypassCache        : true,
                deferHydrationEvent: true,
                generation,
                headers            : options.headers || null,
                onChunk            : chunk => {
                    if (me.isDestroyed || generation !== me.activeLoadGeneration || signal.aborted) {
                        return
                    }

                    if (!Array.isArray(chunk) || chunk.length === 0) {
                        return
                    }

                    let isContinuation = receivedData;

                    receivedData   = true;
                    me.isStreaming = true;

                    if (!isContinuation) {
                        me.resetDerivedState()
                    }

                    if (isContinuation) {
                        me.asContinuation(() => me.add(chunk, false))
                    } else {
                        me.add(chunk, false)
                    }

                    if (me.isLoading) {
                        me.isLoading = false
                    }
                },
                onProgress         : progress => {
                    if (!me.isDestroyed && generation === me.activeLoadGeneration && !signal.aborted) {
                        me.fire('progress', progress)
                    }
                },
                progressive        : true,
                signal,
                skipCacheCommit    : true,
                url                : options.url || null
            });

            if (me.isDestroyed || generation !== me.activeLoadGeneration) {
                return null
            }

            if (!result || result.aborted || signal.aborted) {
                me.set({isLoading: false, isStreaming: false});
                return me.items
            }

            if (me.hasActiveFilters()) {
                me.filter(true)
            }

            me.set({
                cacheDigest         : result.digest ?? null,
                cacheEtag           : result.etag ?? null,
                cacheLastModified   : result.lastModified ?? null,
                cacheValidatorSource: result.validatorSource ?? null,
                isLoaded            : true,
                isLoading           : false,
                isStreaming         : false,
                totalCount          : result.userCount || me.count
            });

            me.fire('load', {
                fromCache    : false,
                isLoading    : false,
                items        : me.items,
                postChunkLoad: receivedData,
                total        : me.totalCount
            });

            if (result.digest && result.userCount > 0) {
                me.cacheCommitPromise = connection.writeCacheSnapshot({
                    digest         : result.digest,
                    etag           : result.etag,
                    generatedAt    : result.generatedAt,
                    generation,
                    items          : result.items,
                    lastModified   : result.lastModified,
                    rawChunks      : result.rawChunks,
                    schemaVersion  : result.schemaVersion,
                    streamUrl      : result.streamUrl,
                    userCount      : result.userCount,
                    validatorSource: result.validatorSource || 'manifest'
                });

                await me.cacheCommitPromise
            }

            return me.items
        } catch (error) {
            if (!me.isDestroyed && generation === me.activeLoadGeneration) {
                me.set({isLoading: false, isStreaming: false})
            }

            throw error
        }
    }

    /**
     * @summary Forwards `cacheCommitted` notifications from the active `IndexedDBCache` connection.
     * @param {Object} data Commit event payload.
     * @protected
     */
    onCacheCommitted(data) {
        let me = this;

        if (!me.isDestroyed) {
            me.cacheDigest = data?.digest ?? me.cacheDigest;
            me.fire('cacheCommitted', data)
        }
    }

    /**
     * @summary Forwards `cacheHydrated` notifications from the active `IndexedDBCache` connection.
     * @param {Object} data Hydration event payload.
     * @protected
     */
    onCacheHydrated(data) {
        let me = this;

        if (!me.isDestroyed) {
            me.cacheDigest = data?.digest ?? me.cacheDigest;
            me.fire('cacheHydrated', data)
        }
    }

    /**
     * @summary Forwards `cacheValidated` notifications from the active `IndexedDBCache` connection.
     * @param {Object} data Validation event payload.
     * @protected
     */
    onCacheValidated(data) {
        if (!this.isDestroyed) {
            this.fire('cacheValidated', data)
        }
    }

    /**
     * @summary Starts a manifest-checked staged background refresh under a new monotonic generation.
     * Skips downloading `users.jsonl` when the published digest matches the resident snapshot, and never clears
     * existing rows before a replacement stream completes cleanly.
     * @param {Object}  [options={}]               Refresh options.
     * @param {Boolean} [options.force=false]      True to bypass digest equality and stage a fresh stream directly.
     * @param {Object}  [options.headers]          Optional HTTP headers.
     * @param {Boolean} [options.rethrowErrors]    True to propagate network errors instead of returning `{failed: true}`.
     * @param {String}  [options.url]              Optional stream URL override.
     * @returns {Promise<Object|null>}
     */
    refresh(options={}) {
        let me = this;

        if (me.isDestroyed) {
            return Promise.resolve(null)
        }

        let connection = me.pipeline?.connection;

        if (!(connection instanceof IndexedDBCache)) {
            return Promise.resolve(null)
        }

        me.syncCacheConnection(connection);

        let {generation, signal} = connection.startRefreshGeneration(),
            digest               = options.digest ?? me.cacheDigest,
            pending;

        me.activeLoadGeneration = generation;

        if (options.force || !digest) {
            pending = me.runStagedReplacement({
                generation,
                headers      : options.headers || null,
                rethrowErrors: Boolean(options.rethrowErrors),
                signal,
                url          : options.url || null
            })
        } else {
            pending = me.checkForUpdates({
                digest,
                etag           : me.cacheEtag,
                generation,
                headers        : options.headers || null,
                lastModified   : me.cacheLastModified,
                signal,
                url            : options.url || null,
                validatorSource: me.cacheValidatorSource
            })
        }

        me.backgroundRefreshPromise = pending;
        return pending
    }

    /**
     * @summary Atomically replaces all contributor rows and resets rank and login-index caches so membership,
     * scores, `initialRank`, and contextual `rank` match a cold Store load identically.
     * @param {Object}   [options={}]             Replacement options.
     * @param {Boolean}  [options.fromCache=false] True when hydrating from worker IndexedDB.
     * @param {Object[]} options.items            Complete replacement rows in stream order.
     * @protected
     */
    replaceItemsAtomically({fromCache=false, items}={}) {
        let me            = this,
            prevSuspended = me.suspendEvents,
            rows          = Array.isArray(items) ? items : [],
            activeFilters = me.hasActiveFilters();

        me.suspendEvents = true;

        try {
            me.clearSilent(true);

            if (rows.length > 0) {
                if (activeFilters && !me.allItems) {
                    me.filter(true);
                    me.resetDerivedState()
                }

                me.add(rows, false);

                if (activeFilters) {
                    me.filter(true)
                }
            }
        } finally {
            me.suspendEvents = prevSuspended
        }

        me.set({
            isLoaded   : true,
            isLoading  : false,
            isStreaming: false,
            totalCount : rows.length
        });

        me.fire('load', {
            fromCache,
            isLoading    : false,
            items        : me.items,
            postChunkLoad: false,
            total        : me.totalCount
        })
    }

    /**
     * @summary Resets monotonic rank counters, structural rank caches, and the lazy login index.
     * @protected
     */
    resetDerivedState() {
        this.set({
            lastRankAssigned         : 0,
            lastStructuralFilterState: '',
            loginIndex               : null,
            loginIndexCount          : 0
        });
        this._lastRankedCount = null
    }

    /**
     * @summary Fast-paths soft hydration of direct-mapped raw contributor fields (`cc`, `h`, `b`, `n`, `l`, `tc`)
     * while preserving `ownValues` restoration semantics for subsequent lazy Record instantiation.
     * @param {Neo.data.Record|Object} item      Raw contributor POJO or hydrated `Contributor` record.
     * @param {String}                 fieldName Canonical model field name to resolve.
     * @returns {*}
     * @protected
     */
    resolveField(item, fieldName) {
        if (item && !item.isRecord && !Object.hasOwn(item, fieldName)) {
            let matched = true,
                value;

            if (fieldName === 'countryCode') {
                value = item.cc == null ? null : String(item.cc)
            } else if (fieldName === 'isHireable') {
                value = Boolean(item.h)
            } else if (fieldName === 'bio') {
                value = item.b == null ? null : String(item.b)
            } else if (fieldName === 'name') {
                value = item.n == null ? undefined : String(item.n)
            } else if (fieldName === 'login') {
                value = item.l == null ? undefined : String(item.l)
            } else if (fieldName === 'totalContributions') {
                value = item.tc == null ? undefined : parseInt(item.tc, 10)
            } else {
                matched = false
            }

            if (matched) {
                let map = item[ownValuesSymbol];

                item[ownValuesSymbol] = map
                    ? {...map, [fieldName]: [noValueSymbol, value]}
                    : {[fieldName]: [noValueSymbol, value]};
                item[fieldName] = value;

                return value
            }
        }

        return super.resolveField(item, fieldName)
    }

    /**
     * @summary Stages a full replacement stream off-Store and atomically swaps Store rows and IndexedDB state
     * only if the stream finishes cleanly under the active generation.
     * @param {Object}      [options={}]                 Staging options.
     * @param {Number}      options.generation           Monotonic generation token owned by this refresh.
     * @param {Object|null} [options.headers=null]       Optional HTTP request headers.
     * @param {Object|null} [options.manifest=null]      Optional pre-fetched manifest metadata.
     * @param {Boolean}     [options.rethrowErrors=false] True to rethrow stream failures after preserving Store state.
     * @param {AbortSignal} options.signal               AbortSignal cancelling the staged stream.
     * @param {String|null} [options.url=null]           Optional stream URL override.
     * @returns {Promise<Object>}
     * @protected
     */
    async runStagedReplacement(options={}) {
        let me         = this,
            {pipeline} = me,
            connection = pipeline?.connection,
            generation = options.generation,
            signal     = options.signal;

        if (!(connection instanceof IndexedDBCache) || me.isDestroyed || generation !== me.activeLoadGeneration) {
            return {aborted: true, changed: false, superseded: true}
        }

        try {
            let staged = await pipeline.execute('stageReplacement', {
                generation,
                headers   : options.headers || null,
                manifest  : options.manifest || null,
                onProgress: progress => {
                    if (!me.isDestroyed && generation === me.activeLoadGeneration && !signal?.aborted) {
                        me.fire('progress', progress)
                    }
                },
                signal,
                url       : options.url || null
            });

            if (me.isDestroyed || generation !== me.activeLoadGeneration) {
                return {aborted: true, changed: false, superseded: true}
            }

            if (!staged || staged.aborted || signal?.aborted) {
                me.fire('refreshAborted', {generation, phase: 'stream'});
                return {aborted: true, changed: false}
            }

            me.replaceItemsAtomically({
                fromCache: false,
                items    : staged.items
            });

            me.set({
                cacheDigest         : staged.digest ?? null,
                cacheEtag           : staged.etag ?? null,
                cacheLastModified   : staged.lastModified ?? null,
                cacheValidatorSource: staged.validatorSource ?? null
            });

            let commitResult = null;

            if (staged.digest && staged.userCount > 0) {
                me.cacheCommitPromise = connection.writeCacheSnapshot({
                    digest         : staged.digest,
                    etag           : staged.etag,
                    generatedAt    : staged.generatedAt,
                    generation,
                    items          : staged.items,
                    lastModified   : staged.lastModified,
                    rawChunks      : staged.rawChunks,
                    schemaVersion  : staged.schemaVersion,
                    streamUrl      : staged.streamUrl,
                    userCount      : staged.userCount,
                    validatorSource: staged.validatorSource || 'manifest'
                });

                commitResult = await me.cacheCommitPromise
            }

            return {
                aborted     : false,
                changed     : true,
                commitResult,
                digest      : staged.digest,
                generatedAt : staged.generatedAt,
                generation,
                userCount   : staged.userCount
            }
        } catch (error) {
            if (me.isDestroyed || generation !== me.activeLoadGeneration) {
                return {aborted: true, changed: false, superseded: true}
            }

            if (error?.name === 'AbortError' || signal?.aborted) {
                me.fire('refreshAborted', {generation, phase: 'stream'});
                return {aborted: true, changed: false}
            }

            me.fire('refreshFailed', {error, generation, phase: 'stream'});

            if (options.rethrowErrors) {
                throw error
            }

            return {changed: false, error, failed: true}
        }
    }

    /**
     * @summary Synchronizes cache lifecycle event listeners with the active `IndexedDBCache` connection.
     * @param {DevIndex.data.connection.IndexedDBCache|null} connection Target connection or `null` to detach.
     * @protected
     */
    syncCacheConnection(connection) {
        let me        = this,
            previous  = me.boundCacheConnection,
            listeners = {
                cacheCommitted: me.onCacheCommitted,
                cacheHydrated : me.onCacheHydrated,
                cacheValidated: me.onCacheValidated,
                scope         : me
            };

        if (previous === connection) {
            return
        }

        if (previous && !previous.isDestroyed) {
            previous.un(listeners)
        }

        me.boundCacheConnection = connection || null;

        if (connection && !connection.isDestroyed) {
            connection.on(listeners)
        }
    }

    /**
     * @summary Matches a raw contributor object or hydrated Record against an organization login filter.
     * @param {Object}      data       Filter callback payload.
     * @param {Object}      data.item  Raw contributor POJO or hydrated `Contributor` record.
     * @param {String|null} data.value Organization login to match (case-insensitive).
     * @returns {Boolean} True when the item should be excluded.
     * @static
     */
    static filterByOrganization({item, value}) {
        if (!value) {
            return false
        }

        let target = String(value).trim().toLowerCase();

        if (!target) {
            return false
        }

        let orgs = item.isRecord ? item.organizations : (Array.isArray(item.organizations) ? item.organizations : item.o);

        if (!Array.isArray(orgs) || orgs.length === 0) {
            return true
        }

        let i     = 0,
            len   = orgs.length,
            login;

        for (; i < len; i++) {
            login = Contributors.getOrganizationLogin(orgs[i]);

            if (login && login.toLowerCase() === target) {
                return false
            }
        }

        return true
    }

    /**
     * @summary Matches a raw contributor object or hydrated Record against a top-repository slug filter.
     * @param {Object}      data       Filter callback payload.
     * @param {Object}      data.item  Raw contributor POJO or hydrated `Contributor` record.
     * @param {String|null} data.value Repository slug (`owner/name`) to match (case-insensitive).
     * @returns {Boolean} True when the item should be excluded.
     * @static
     */
    static filterByTopRepo({item, value}) {
        if (!value) {
            return false
        }

        let target = String(value).trim().toLowerCase();

        if (!target) {
            return false
        }

        let slug = Contributors.getTopRepoSlug(item);

        return !(slug && slug.toLowerCase() === target)
    }

    /**
     * @summary Extracts the organization login string from a raw tuple, hydrated object, or plain string entry.
     * @param {Array|Object|String|null} entry Organization entry from `item.o` or `record.organizations`.
     * @returns {String|null} Normalized login string or null when absent.
     * @static
     */
    static getOrganizationLogin(entry) {
        let login = null;

        if (typeof entry === 'string') {
            login = entry
        } else if (Array.isArray(entry)) {
            login = typeof entry[0] === 'string' ? entry[0] : null
        } else if (entry && typeof entry === 'object' && typeof entry.login === 'string') {
            login = entry.login
        }

        login = login?.trim() || null;
        return login
    }

    /**
     * @summary Extracts the top-repository `owner/name` slug from a raw contributor POJO or hydrated Record.
     * @param {Object} item Raw contributor POJO or hydrated `Contributor` record.
     * @returns {String|null} Normalized repository slug or null when absent.
     * @static
     */
    static getTopRepoSlug(item) {
        let topRepo = item?.isRecord ? item.topRepo : (item?.tr ?? item?.topRepo),
            slug    = null;

        if (Array.isArray(topRepo)) {
            slug = typeof topRepo[0] === 'string' ? topRepo[0] : null
        } else if (typeof topRepo === 'string') {
            slug = topRepo
        }

        return slug?.trim() || null
    }
}

export default Neo.setupClass(Contributors);
