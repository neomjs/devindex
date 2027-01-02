import ContributorModel from '../model/Contributor.mjs';
import Filter           from '../../../node_modules/neo.mjs/src/collection/Filter.mjs';
import Store            from '../../../node_modules/neo.mjs/src/data/Store.mjs';
import StreamConnection from '../../../node_modules/neo.mjs/src/data/connection/Stream.mjs';
import StreamParser     from '../../../node_modules/neo.mjs/src/data/parser/Stream.mjs';

/**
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
         * @member {Neo.data.Model} model=ContributorModel
         * @reactive
         */
        model: ContributorModel,
        /**
         * @member {String} keyProperty='login'
         */
        keyProperty: 'login',
        /**
         * @member {Boolean} autoLoad=true
         */
        autoLoad: true,
        /**
         * @member {Boolean} autoInitRecords=false
         */
        autoInitRecords: false,
        /**
         * @member {Object[]} filters
         * @reactive
         */
        filters: [
            {property: 'bio',          operator: 'like', value: null},
            {property: 'commitRatio',  operator: '<=',   value: null},
            {property: 'countryCode',  operator: '===',  value: null},
            {disabled: true, fields: [], filterBy: data => Contributors.filterByHasSponsors(data), property: 'hasSponsors'},
            {property: 'isHireable',   operator: '===',  value: null},
            {property: 'login',        operator: 'like', value: null},
            {property: 'name',         operator: 'like', value: null},
            {disabled: true, property: 'organization', value: null, filterBy: data => Contributors.filterByOrganization(data)},
            {disabled: true, property: 'topRepo',      value: null, filterBy: data => Contributors.filterByTopRepo(data)}
        ],
        /**
         * @member {Object} pipeline
         * @reactive
         */
        pipeline: {
            connection: {
                module: StreamConnection,
                url   : Neo.config.basePath + 'apps/devindex/resources/data/users.jsonl'
            },
            parser: {
                module              : StreamParser,
                progressiveChunkSize: true
            }
        },
        /**
         * @member {Object[]} sorters
         * @reactive
         */
        sorters: [
            {property: 'totalContributions', direction: 'DESC'}
        ]
    }

    /**
     * @member {String} lastStructuralFilterState=''
     */
    lastStructuralFilterState = ''
    /**
     * @member {Number} lastRankAssigned=0
     */
    lastRankAssigned = 0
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
     * @summary Adds contributor rows and assigns global stream rank.
     * @param {Array|Object} item   Raw contributor object(s) or record(s) to add.
     * @param {Boolean}      [init] True to eagerly instantiate records.
     * @returns {Number|Object[]|Neo.data.Model[]}
     */
    add(item, init) {
        let me    = this,
            items = Array.isArray(item) ? item : [item],
            i     = 0,
            len   = items.length,
            record;

        // Assign initial global rank based on stream order
        for (; i < len; i++) {
            record = items[i];
            me.lastRankAssigned++;
            record.initialRank = me.lastRankAssigned;
            record.rank        = me.lastRankAssigned;
        }

        return super.add(items, init)
    }

    /**
     * @summary Clears the store and resets the lazy case-insensitive login index on full reset.
     * @param {Boolean} [reset=true] True to also clear `allItems` and reset `loginIndex`.
     */
    clear(reset=true) {
        if (reset) {
            this.loginIndex      = null;
            this.loginIndexCount = 0
        }

        super.clear(reset)
    }

    /**
     * @summary Silently clears the store and resets the lazy case-insensitive login index on full reset.
     * @param {Boolean} [reset=true] True to also clear `allItems` and reset `loginIndex`.
     */
    clearSilent(reset=true) {
        if (reset) {
            this.loginIndex      = null;
            this.loginIndexCount = 0
        }

        super.clearSilent(reset)
    }


    /**
     * Overrides Store:filter() to dynamically calculate contextual ranks.
     * The rank is calculated based on "structural" filters (country, hireable, etc.)
     * and ignores "search" filters (login, name, bio).
     * @param {Boolean} [silent=false]
     * @protected
     */
    filter(silent=false) {
        let me = this;

        const searchProperties = ['login', 'name', 'bio'];
        const activeStructuralFilters = me.filters.filter(f =>
            f.effective && !searchProperties.includes(f.property) &&
            (f.property === 'hasSponsors' || (f.value !== null && f.value !== ''))
        );

        // Create a string representation of the current structural filter state
        let currentStructuralState = activeStructuralFilters
            .map(f => `${f.property}:${f.value instanceof Set ? [...f.value].sort().join('|') : (f.value ?? 'active')}`)
            .sort()
            .join(',');

        const sourceItems = me.allItems ? me.allItems._items : me._items;

        // Recalculate if structural filters changed, or if we haven't calculated yet and data exists.
        // We also need to recalculate if data is streaming in (count changed) but structural state is the same.
        const needsCalculation = me.lastStructuralFilterState !== currentStructuralState ||
                               (me.lastStructuralFilterState === '' && sourceItems.length > 0) ||
                               (me._lastRankedCount !== sourceItems.length);

        let newRanks = new Map();

        if (needsCalculation) {
            me.lastStructuralFilterState = currentStructuralState;
            me._lastRankedCount = sourceItems.length;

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
                    item = sourceItems[i];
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

                // EXPLICIT SORT: Guarantee ranks are based on actual contributions, not array position
                rankedItems.sort((a, b) => {
                    let valA = a.isRecord ? a.totalContributions : (a.tc ?? a.totalContributions ?? 0),
                        valB = b.isRecord ? b.totalContributions : (b.tc ?? b.totalContributions ?? 0);
                    return valB - valA // DESC
                });

                len = rankedItems.length;

                for (i = 0; i < len; i++) {
                    newRanks.set(rankedItems[i], i + 1)
                }
            }
        }

        // Run parent filter SILENTLY
        super.filter(true);

        if (needsCalculation) {
            // Apply the calculated ranks smartly
            for (let [item, newRank] of newRanks.entries()) {
                if (item.isRecord) {
                    if (me.map.has(item.login)) {
                        // Visible Record: Loud update to trigger VDOM refresh
                        item.rank = newRank
                    } else {
                        // Hidden Record: Silent update to avoid event storm
                        item.setSilent({rank: newRank})
                    }
                } else {
                    // Raw Object: Direct mutation is always silent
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
     * @summary Matches a raw contributor object or hydrated Record with GitHub Sponsors enabled (`s != null`).
     * @param {Object}       data       Filter callback payload.
     * @param {Object}       data.item  Raw contributor POJO or hydrated `Contributor` record.
     * @param {Boolean|null} data.value When truthy, excludes contributors without a Sponsors profile.
     * @returns {Boolean} True when the item should be excluded.
     * @static
     */
    static filterByHasSponsors({item, value}) {
        if (!value) {
            return false
        }

        let sponsors = item.isRecord ? item.hasSponsors : (item.s ?? item.hasSponsors);

        return sponsors === null || sponsors === undefined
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
     * @summary Matches a raw contributor object or hydrated Record with GitHub Sponsors enabled (`hasSponsors != null`,
     * including maintainers with `0` current sponsors). Switched solely by `filter.disabled`.
     * @param {Object} data      Filter callback payload.
     * @param {Object} data.item Raw contributor POJO or hydrated `Contributor` record.
     * @returns {Boolean} True when the item should be excluded.
     * @static
     */
    static filterByHasSponsors({item}) {
        let sponsors = item?.isRecord ? item.hasSponsors : (item?.s ?? item?.hasSponsors);

        return sponsors == null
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
     * @summary Matches a raw contributor object or hydrated Record against an active watchlist login set.
     * @param {Object}                       data       Filter callback payload.
     * @param {Object}                       data.item  Raw contributor POJO or hydrated `Contributor` record.
     * @param {Set<String>|String[]|null}    data.value Normalized lowercase login collection when Watchlist Only is active.
     * @returns {Boolean} True when the item should be excluded.
     * @static
     */
    static filterByWatchlist({item, value}) {
        if (!value) {
            return true
        }

        let rawLogin = item?.isRecord ? item.login : (item?.l ?? item?.login),
            login    = typeof rawLogin === 'string' ? rawLogin.trim().toLowerCase() : '';

        if (!login) {
            return true
        }

        if (value instanceof Set) {
            return !value.has(login)
        }

        if (Array.isArray(value)) {
            return !value.includes(login)
        }

        return true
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

            let lower     = value.toLowerCase(),
                canonical = me.loginIndex.get(lower);

            if (!canonical && me.loginIndex.size < len) {
                for (let i = 0; i < len; i++) {
                    let item  = sourceItems[i],
                        login = item?.login ?? item?.l;

                    if (login) {
                        me.loginIndex.set(String(login).toLowerCase(), login)
                    }
                }

                canonical = me.loginIndex.get(lower)
            }

            if (canonical) {
                return canonical
            }
        }

        return super.getCanonicalKey(value, model, keyProperty)
    }

    /**
     * @summary Lazily activates, updates, or removes the `watchlist` filter so inactive sessions avoid per-row
     * filter scanning overhead across 50k contributors.
     * @param {Set<String>|String[]|null} logins               Normalized lowercase logins when active, or `null` to disable.
     * @param {Object}                    [options={}]         Update options.
     * @param {Boolean}                   [options.silent=false] True to update filters without immediately refiltering.
     */
    setWatchlistFilter(logins, options={}) {
        let me       = this,
            silent   = Boolean(options.silent),
            existing = me.getFilter('watchlist');

        if (logins === null || logins === undefined) {
            if (!existing) {
                return
            }

            if (silent) {
                me._filters = me._filters.filter(filter => filter !== existing);
                existing.un('change', me.onFilterChange, me);
                existing.destroy()
            } else {
                me.filters = me.filters.filter(filter => filter.property !== 'watchlist')
            }

            return
        }

        let loginSet = logins instanceof Set ? new Set(logins) : new Set(logins);

        if (existing) {
            if (silent) {
                existing.suspendEvents = true;

                try {
                    existing.set({
                        disabled: false,
                        value   : loginSet
                    })
                } finally {
                    existing.suspendEvents = false
                }
            } else {
                existing.isUpdating = true;

                try {
                    existing.set({
                        disabled: false,
                        value   : loginSet
                    })
                } finally {
                    existing.isUpdating = false
                }
            }

            return
        }

        let filterConfig = {
            disabled: false,
            filterBy: data => Contributors.filterByWatchlist(data),
            property: 'watchlist',
            value   : loginSet
        };

        if (silent) {
            let created = Neo.create(Filter, filterConfig);

            created.on('change', me.onFilterChange, me);
            created.listenerApplied = true;
            me._filters.push(created)
        } else {
            me.filters = [...me.filters, filterConfig]
        }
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
