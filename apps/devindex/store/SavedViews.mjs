import SavedView from '../model/SavedView.mjs';
import Store     from '../../../node_modules/neo.mjs/src/data/Store.mjs';

const
    allFilterKeys        = ['bio', 'commitRatio', 'countryCode', 'hasSponsors', 'isHireable', 'login', 'name', 'organization', 'topRepo', 'watchlistOnly'],
    currentSchemaVersion = 1,
    defaultSortByMode    = {commits: 'totalCommits', private: 'totalPrivateContributions', public: 'totalPublicContributions', total: 'totalContributions'},
    textFilterKeys       = ['bio', 'login', 'name', 'topRepo'],
    validDataModes       = new Set(['commits', 'private', 'public', 'total']),
    validSortDirections  = new Set(['ASC', 'DESC']);

/**
 * @summary Client-side persistence store managing bookmarked contributor watchlists and named filter presets.
 *
 * Persists normalized watchlist logins and named view snapshots (filters, sort column/direction, and `dataMode`)
 * to `Neo.main.addon.LocalStorage` by default, with an injectable `storageAdapter` seam for pure-Node unit tests
 * and validated atomic JSON export/import.
 *
 * @class DevIndex.store.SavedViews
 * @extends Neo.data.Store
 */
class SavedViews extends Store {
    static config = {
        /**
         * @member {String} className='DevIndex.store.SavedViews'
         * @protected
         */
        className: 'DevIndex.store.SavedViews',
        /** @member {Boolean} autoInitRecords=true */
        autoInitRecords: true,
        /** @member {Boolean} autoLoad=false */
        autoLoad: false,
        /** @member {String} keyProperty='id' */
        keyProperty: 'id',
        /**
         * @member {Neo.data.Model} model=SavedView
         * @reactive
         */
        model: SavedView,
        /** @member {Object|null} storageAdapter=null Optional `{read(key), write(key, value)}` adapter. */
        storageAdapter: null,
        /** @member {String} storageKey='devindexSavedViews' */
        storageKey: 'devindexSavedViews',
        /**
         * Normalized, deduplicated lowercase contributor logins currently in the watchlist.
         * @member {String[]} watchlist_=[]
         * @reactive
         */
        watchlist_: [],
        /** @member {Number|String|null} windowId=null */
        windowId: null
    }

    /** @member {Boolean} isHydrated=false */
    isHydrated = false
    /**
     * @member {Number} storageGeneration=0
     * @protected
     */
    storageGeneration = 0
    /**
     * @member {Set<String>} watchlistSet=new Set()
     * @protected
     */
    watchlistSet = new Set()

    /**
     * @summary Adds a contributor login to the watchlist if absent.
     * @param {String}  login          GitHub login to bookmark.
     * @param {Boolean} [persist=true] True to persist the updated snapshot.
     * @returns {Boolean} True when newly added.
     */
    addBookmark(login, persist=true) {
        let me         = this,
            normalized = SavedViews.normalizeLogin(login);
        if (!normalized || me.watchlistSet.has(normalized)) return false;
        me.setWatchlist([...me.watchlist, normalized], persist);
        return true
    }

    /**
     * @summary Refreshes {@link #watchlistSet} and emits `watchlistChange` after `watchlist` updates.
     * @param {String[]}      value    Updated normalized watchlist.
     * @param {String[]|void} oldValue Previous watchlist.
     * @protected
     */
    afterSetWatchlist(value, oldValue) {
        let me = this;

        me.watchlistSet = new Set(value);
        oldValue !== undefined && me.fire('watchlistChange', {scope: me, watchlist: value.slice()})
    }

    /**
     * @summary Normalizes and deduplicates incoming watchlist login arrays.
     * @param {String[]|null} value Incoming watchlist logins.
     * @returns {String[]} Deduplicated lowercase login list.
     * @protected
     */
    beforeSetWatchlist(value) {
        return SavedViews.normalizeWatchlist(value)
    }

    /**
     * @summary Deletes a saved preset by identifier and persists the change.
     * @param {String}  id             Preset record identifier.
     * @param {Boolean} [persist=true] True to persist the updated snapshot.
     * @returns {Boolean} True when removed.
     */
    deletePreset(id, persist=true) {
        let me     = this,
            record = id ? me.get(id) : null;
        if (!record) return false;
        me.storageGeneration++;
        me.remove(record);
        persist && me.saveToStorage();
        return true
    }

    /**
     * @summary Serializes the current watchlist and saved presets into formatted JSON.
     * @returns {String} Pretty-printed JSON payload.
     */
    exportJSON() {
        return JSON.stringify(this.toSnapshot(), null, 2)
    }

    /**
     * @summary Returns a saved preset record by identifier, or `null` when absent.
     * @param {String} id Preset identifier.
     * @returns {DevIndex.model.SavedView|null} Matching record or null.
     */
    getPreset(id) {
        return (id && this.get(id)) || null
    }

    /**
     * @summary Parses, validates, and atomically imports a JSON snapshot without corrupting existing data on failure.
     * @param {String} jsonText     Raw JSON string to validate and import.
     * @param {Object} [options={}] Import options (`persist`, `replace`).
     * @returns {{error: String|null, importedPresets: Number, importedWatchlist: Number, ok: Boolean}} Import result summary.
     */
    importJSON(jsonText, options={}) {
        let me      = this,
            persist = options.persist !== false,
            replace = Boolean(options.replace),
            parsed;
        if (typeof jsonText !== 'string' || !jsonText.trim()) {
            return {error: 'Paste a JSON payload to import.', importedPresets: 0, importedWatchlist: 0, ok: false}
        }
        try {
            parsed = JSON.parse(jsonText)
        } catch {
            return {error: 'Invalid JSON syntax.', importedPresets: 0, importedWatchlist: 0, ok: false}
        }
        let validation = SavedViews.validatePayload(parsed);
        if (!validation.ok) return {error: validation.error, importedPresets: 0, importedWatchlist: 0, ok: false};
        me.storageGeneration++;
        let importedWatchlist = validation.hasWatchlist ? validation.watchlist.length : 0,
            importedPresets   = 0;
        if (validation.hasWatchlist) {
            me.watchlist = replace ? validation.watchlist : SavedViews.normalizeWatchlist([...me.watchlist, ...validation.watchlist])
        }
        if (validation.hasPresets) {
            replace && me.count > 0 && me.clear();
            validation.presets.forEach(preset => { me.savePreset(preset, false); importedPresets++ })
        }
        persist && me.saveToStorage();
        return {error: null, importedPresets, importedWatchlist, ok: true}
    }

    /**
     * @summary Reports whether a GitHub login is currently bookmarked (case-insensitive).
     * @param {String} login GitHub login to check.
     * @returns {Boolean} True when bookmarked.
     */
    isBookmarked(login) {
        let normalized = SavedViews.normalizeLogin(login);
        return Boolean(normalized && this.watchlistSet.has(normalized))
    }

    /**
     * @summary Hydrates presets and watchlist from local persistence without clobbering newer local edits.
     * @returns {Promise<Boolean>} True when a valid persisted snapshot was loaded.
     */
    async loadFromStorage() {
        let me         = this,
            generation = me.storageGeneration,
            loaded     = false,
            raw        = null;
        try {
            raw = me.storageAdapter?.read
                ? await me.storageAdapter.read(me.storageKey)
                : (await Neo.main?.addon?.LocalStorage?.readLocalStorageItem?.({key: me.storageKey, windowId: me.windowId}))?.value
        } catch {
            me.isHydrated = true;
            return false
        }
        if (me.isDestroyed || me.storageGeneration !== generation) {
            me.isHydrated = true;
            return false
        }
        if (typeof raw === 'string' && raw.trim()) {
            loaded = me.importJSON(raw, {persist: false, replace: true}).ok
        }
        me.isHydrated = true;
        me.fire('hydrated', {loaded, scope: me});
        return loaded
    }

    /**
     * @summary Removes a contributor login from the watchlist.
     * @param {String}  login          GitHub login to remove.
     * @param {Boolean} [persist=true] True to persist the updated snapshot.
     * @returns {Boolean} True when removed.
     */
    removeBookmark(login, persist=true) {
        let me         = this,
            normalized = SavedViews.normalizeLogin(login);
        if (!normalized || !me.watchlistSet.has(normalized)) return false;
        me.setWatchlist(me.watchlist.filter(item => item !== normalized), persist);
        return true
    }

    /**
     * @summary Creates or updates a named filter preset record and persists the store.
     *
     * Matches existing presets by normalized distinct `name` so same-name updates and repeat imports remain
     * idempotent, while distinct names whose candidate slug `id` collides with an existing preset receive a
     * deterministic unique suffix (`<slug>-2`, `<slug>-3`, ...) without overwriting the existing entry.
     *
     * @param {Object}  presetData     Preset attributes (`name`, `dataMode`, `filters`, `sortDirection`, `sortProperty`).
     * @param {Boolean} [persist=true] True to persist the updated snapshot.
     * @returns {DevIndex.model.SavedView|null} Saved preset record, or null when the name is empty.
     */
    savePreset(presetData, persist=true) {
        let me      = this,
            rawName = typeof presetData?.name === 'string' ? presetData.name.trim() : '';
        if (!rawName) return null;
        let now        = new Date().toISOString(),
            lowerName  = rawName.toLowerCase(),
            existing   = me.items.find(item => item.name?.trim().toLowerCase() === lowerName) || null,
            normalized = SavedViews.normalizePreset(presetData);
        me.storageGeneration++;
        if (existing) {
            existing.set({...normalized, name: rawName, updatedAt: now});
            persist && me.saveToStorage();
            return existing
        }
        let requestedId = typeof presetData.id === 'string' ? presetData.id.trim() : '',
            base        = SavedViews.slugifyPresetName(rawName),
            id          = requestedId && !me.get(requestedId) ? requestedId : base,
            suffix      = 2;
        while (me.get(id)) id = `${base}-${suffix++}`;
        let added = me.add({
            createdAt: typeof presetData.createdAt === 'string' && presetData.createdAt ? presetData.createdAt : now,
            ...normalized, id, name: rawName,
            updatedAt: typeof presetData.updatedAt === 'string' && presetData.updatedAt ? presetData.updatedAt : now
        });
        persist && me.saveToStorage();
        return added?.[0] || me.get(id)
    }

    /**
     * @summary Writes the current watchlist and saved presets snapshot to local persistence.
     * @returns {Promise<Boolean>} True when persisted without error.
     */
    async saveToStorage() {
        let me      = this,
            payload = me.exportJSON();
        try {
            if (me.storageAdapter?.write) {
                await me.storageAdapter.write(me.storageKey, payload)
            } else if (Neo.main?.addon?.LocalStorage?.updateLocalStorageItem) {
                await Neo.main.addon.LocalStorage.updateLocalStorageItem({key: me.storageKey, value: payload, windowId: me.windowId})
            }
            return true
        } catch {
            return false
        }
    }

    /**
     * @summary Replaces the entire watchlist with normalized deduplicated logins.
     * @param {String[]} logins         Contributor logins to store.
     * @param {Boolean}  [persist=true] True to persist the updated snapshot.
     * @returns {String[]} Resulting normalized watchlist.
     */
    setWatchlist(logins, persist=true) {
        let me = this;
        me.storageGeneration++;
        me.watchlist = logins;
        persist && me.saveToStorage();
        return me.watchlist.slice()
    }

    /**
     * @summary Builds a plain JSON-serializable snapshot of the watchlist and saved presets.
     * @returns {{presets: Object[], version: Number, watchlist: String[]}} Plain snapshot object.
     */
    toSnapshot() {
        let me = this;
        return {
            presets  : me.items.map(r => ({createdAt: r.createdAt || null, ...SavedViews.normalizePreset(r), id: r.id, name: r.name, updatedAt: r.updatedAt || null})),
            version  : currentSchemaVersion,
            watchlist: me.watchlist.slice()
        }
    }

    /**
     * @summary Toggles a contributor login in or out of the watchlist.
     * @param {String}  login          GitHub login to toggle.
     * @param {Boolean} [persist=true] True to persist the updated snapshot.
     * @returns {{bookmarked: Boolean, login: String, watchlist: String[]}} Updated bookmark state.
     */
    toggleBookmark(login, persist=true) {
        let me         = this,
            normalized = SavedViews.normalizeLogin(login);
        if (!normalized) return {bookmarked: false, login: '', watchlist: me.watchlist.slice()};
        let bookmarked = !me.watchlistSet.has(normalized);
        bookmarked ? me.addBookmark(normalized, persist) : me.removeBookmark(normalized, persist);
        return {bookmarked, login: normalized, watchlist: me.watchlist.slice()}
    }

    /**
     * @summary Compares two normalized view snapshots for exact data-mode, sort, and filter equality.
     * @param {Object|null} stateA First normalized view state snapshot.
     * @param {Object|null} stateB Second normalized view state snapshot.
     * @returns {Boolean} True when both snapshots represent identical view state.
     * @static
     */
    static areViewStatesEqual(stateA, stateB) {
        if (!stateA || !stateB) return false;
        if (stateA.dataMode !== stateB.dataMode || stateA.sortDirection !== stateB.sortDirection || stateA.sortProperty !== stateB.sortProperty) {
            return false
        }
        let filtersA = stateA.filters || {},
            filtersB = stateB.filters || {};
        for (const key of allFilterKeys) {
            if (filtersA[key] !== filtersB[key]) return false
        }
        return true
    }

    /**
     * @summary Normalizes a preset filter snapshot into canonical DevIndex filter fields.
     * @param {Object|null} rawFilters Raw filter object.
     * @returns {Object} Normalized filter snapshot.
     * @static
     */
    static normalizeFilters(rawFilters) {
        let src = rawFilters && typeof rawFilters === 'object' ? rawFilters : {},
            org = src.organization ?? src.organizations,
            out = {
                commitRatio  : typeof src.commitRatio === 'number' && Number.isFinite(src.commitRatio) && src.commitRatio > 0 ? src.commitRatio : null,
                countryCode  : typeof src.countryCode === 'string' && src.countryCode.trim() ? src.countryCode.trim().toUpperCase() : null,
                hasSponsors  : Boolean(src.hasSponsors),
                isHireable   : src.isHireable === true ? true : null,
                organization : typeof org === 'string' && org.trim() ? org.trim() : null,
                watchlistOnly: Boolean(src.watchlistOnly)
            };
        for (const key of textFilterKeys) out[key] = typeof src[key] === 'string' && src[key].trim() ? src[key].trim() : null;
        return out
    }

    /**
     * @summary Normalizes a GitHub login to a trimmed, `@`-free lowercase string.
     * @param {*} login Raw login value.
     * @returns {String} Normalized login or empty string.
     * @static
     */
    static normalizeLogin(login) {
        return typeof login === 'string' ? login.trim().replace(/^@+/, '').toLowerCase() : ''
    }

    /**
     * @summary Normalizes a preset's `dataMode`, `filters`, `sortDirection`, and `sortProperty` together.
     * @param {Object|null} preset Raw preset or record object.
     * @returns {{dataMode: String, filters: Object, sortDirection: String, sortProperty: String}} Normalized preset state.
     * @static
     */
    static normalizePreset(preset) {
        let src      = preset && typeof preset === 'object' ? preset : {},
            modeRaw  = typeof src.dataMode      === 'string' ? src.dataMode.trim().toLowerCase()      : '',
            dirRaw   = typeof src.sortDirection === 'string' ? src.sortDirection.trim().toUpperCase() : '',
            dataMode = validDataModes.has(modeRaw) ? modeRaw : 'total';
        return {
            dataMode,
            filters      : SavedViews.normalizeFilters(src.filters),
            sortDirection: validSortDirections.has(dirRaw) ? dirRaw : 'DESC',
            sortProperty : (typeof src.sortProperty === 'string' && src.sortProperty.trim()) || defaultSortByMode[dataMode] || 'totalContributions'
        }
    }

    /**
     * @summary Deduplicates and normalizes an array of GitHub logins while preserving order.
     * @param {String[]|null} logins Raw login collection.
     * @returns {String[]} Unique lowercase logins.
     * @static
     */
    static normalizeWatchlist(logins) {
        if (!Array.isArray(logins)) return [];
        let seen   = new Set(),
            result = [];
        for (const raw of logins) {
            let cleaned = SavedViews.normalizeLogin(raw);
            if (cleaned && !seen.has(cleaned)) { seen.add(cleaned); result.push(cleaned) }
        }
        return result
    }

    /**
     * @summary Converts a human-readable preset name into a lowercase hyphenated slug identifier.
     * @param {String} name Trimmed preset name.
     * @returns {String} Alphanumeric-hyphen slug or `'saved-view'` fallback.
     * @static
     */
    static slugifyPresetName(name) {
        return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'saved-view'
    }

    /**
     * @summary Validates a parsed JSON object against the saved-views schema without side effects.
     * @param {*} parsed Parsed JSON value to inspect.
     * @returns {{error: String|null, hasPresets: Boolean, hasWatchlist: Boolean, ok: Boolean, presets: Object[], watchlist: String[]}} Validation result.
     * @static
     */
    static validatePayload(parsed) {
        let fail = {error: null, hasPresets: false, hasWatchlist: false, ok: false, presets: [], watchlist: []};
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {...fail, error: 'Payload must be a JSON object.'};
        if ('version' in parsed && parsed.version !== currentSchemaVersion) return {...fail, error: `Unsupported schema version: ${parsed.version}.`};
        let hasPresets   = Object.hasOwn(parsed, 'presets'),
            hasWatchlist = Object.hasOwn(parsed, 'watchlist'),
            watchlist    = [],
            presets      = [];
        if (!hasPresets && !hasWatchlist) return {...fail, error: 'Payload must include a "presets" or "watchlist" array.'};
        if (hasWatchlist) {
            if (!Array.isArray(parsed.watchlist)) return {...fail, error: '"watchlist" must be an array of GitHub logins.'};
            for (let i = 0; i < parsed.watchlist.length; i++) {
                if (typeof parsed.watchlist[i] !== 'string' || !SavedViews.normalizeLogin(parsed.watchlist[i])) {
                    return {...fail, error: `Invalid watchlist login at index ${i}.`}
                }
            }
            watchlist = SavedViews.normalizeWatchlist(parsed.watchlist)
        }
        if (hasPresets) {
            if (!Array.isArray(parsed.presets)) return {...fail, error: '"presets" must be an array of view objects.'};
            for (let i = 0; i < parsed.presets.length; i++) {
                let item = parsed.presets[i],
                    name = typeof item?.name === 'string' ? item.name.trim() : '';
                if (!item || typeof item !== 'object' || Array.isArray(item)) return {...fail, error: `Invalid preset entry at index ${i}.`};
                if (!name) return {...fail, error: `Preset at index ${i} must have a non-empty string "name".`};
                if ('dataMode' in item && item.dataMode !== null && (typeof item.dataMode !== 'string' || !validDataModes.has(item.dataMode.trim().toLowerCase()))) {
                    return {...fail, error: `Preset "${name}" has invalid dataMode "${item.dataMode}".`}
                }
                if ('sortDirection' in item && item.sortDirection !== null && (typeof item.sortDirection !== 'string' || !validSortDirections.has(item.sortDirection.trim().toUpperCase()))) {
                    return {...fail, error: `Preset "${name}" has invalid sortDirection "${item.sortDirection}".`}
                }
                if ('sortProperty' in item && item.sortProperty !== null && (typeof item.sortProperty !== 'string' || !item.sortProperty.trim())) {
                    return {...fail, error: `Preset "${name}" has invalid sortProperty.`}
                }
                if ('filters' in item && item.filters !== null && (typeof item.filters !== 'object' || Array.isArray(item.filters))) {
                    return {...fail, error: `Preset "${name}" has invalid "filters" object.`}
                }
                let slug = SavedViews.slugifyPresetName(name);
                presets.push({
                    createdAt: typeof item.createdAt === 'string' ? item.createdAt : null,
                    ...SavedViews.normalizePreset(item),
                    id       : typeof item.id === 'string' && item.id.trim() ? item.id.trim() : slug,
                    name,
                    updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : null
                })
            }
        }
        return {error: null, hasPresets, hasWatchlist, ok: true, presets, watchlist}
    }
}

export default Neo.setupClass(SavedViews);
