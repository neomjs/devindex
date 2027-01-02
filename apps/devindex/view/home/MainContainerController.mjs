import Button           from '../../../../node_modules/neo.mjs/src/button/Base.mjs';
import Controller       from '../../../../node_modules/neo.mjs/src/controller/Component.mjs';
import GridContainer    from './GridContainer.mjs';
import PermalinkService from './PermalinkService.mjs';
import SavedViews       from '../../store/SavedViews.mjs';

const
    controlSyncBindings = [
        ['login-field',              'login',         false],
        ['name-field',               'name',          false],
        ['bio-field',                'bio',           false],
        ['hireable-checkbox',        'isHireable',    true],
        ['sponsors-checkbox',        'hasSponsors',   true],
        ['hide-automation-checkbox', 'commitRatio',   true],
        ['watchlist-only-checkbox',  'watchlistOnly', true]
    ],
    dataModeRadioRefs   = {commits: 'data-mode-commits', private: 'data-mode-private', public: 'data-mode-public', total: 'data-mode-total'},
    disabledOnlyFilters = new Set(['hasSponsors']),
    ecosystemFilters    = new Set(['organization', 'topRepo']),
    filterProperties    = ['bio', 'commitRatio', 'countryCode', 'hasSponsors', 'isHireable', 'login', 'name', 'organization', 'topRepo', 'watchlist'],
    scalarFilterFields  = ['bio', 'commitRatio', 'countryCode', 'isHireable', 'login', 'name'];

/**
 * @summary Orchestrates home-view search filters, sorting, contribution data modes, saved filter presets,
 * watchlist filtering, developer profile selection, canonical permalink hydration/synchronization,
 * share-link copying, and settings controls.
 *
 * @class DevIndex.view.home.MainContainerController
 * @extends Neo.controller.Component
 */
class MainContainerController extends Controller {
    static config = {
        /**
         * @member {String} className='DevIndex.view.home.MainContainerController'
         * @protected
         */
        className: 'DevIndex.view.home.MainContainerController'
    }

    /**
     * @member {String|null} activePresetId=null
     * @protected
     */
    activePresetId = null
    /**
     * Canonical login of the currently selected or deep-linked contributor profile.
     * @member {String|null} activeUserLogin=null
     * @protected
     */
    activeUserLogin = null
    /**
     * Guards local control-initiated store filter writes so `onContributorsStoreFilter` does not overwrite active typing.
     * @member {Boolean} applyingControlFilter=false
     * @protected
     */
    applyingControlFilter = false
    /**
     * @member {Boolean} applyingPreset=false
     * @protected
     */
    applyingPreset = false
    /**
     * @member {Neo.data.Store|null} boundContributorsStore=null
     * @protected
     */
    boundContributorsStore = null
    /**
     * Monotonic token preventing overlapping feedback resets on repeated Copy View Link clicks.
     * @member {Number} copyViewFeedbackToken=0
     * @protected
     */
    copyViewFeedbackToken = 0
    /**
     * @member {Object|null} fieldFilterSequences=null
     * @protected
     */
    fieldFilterSequences = null
    /**
     * @member {Number} filterSequence=0
     * @protected
     */
    filterSequence = 0
    /**
     * @member {Boolean} firstFiltering=true
     */
    firstFiltering = true
    /**
     * Deep-linked record awaiting a final scroll once the streaming `Contributors` store settles its full height.
     * Cleared immediately if the user scrolls or interacts manually.
     * @member {Object|null} pendingStreamScrollRecord=null
     * @protected
     */
    pendingStreamScrollRecord = null
    /**
     * Deep-linked login awaiting hydration from the streaming `Contributors` store.
     * @member {{login: String}|null} pendingUserLookup=null
     * @protected
     */
    pendingUserLookup = null
    /**
     * @member {Number} presetSequence=0
     * @protected
     */
    presetSequence = 0
    /**
     * Timestamp (`Date.now()`) until which grid `isScrolling` signals belong to our own programmatic scroll.
     * @member {Number} programmaticScrollUntil=0
     * @protected
     */
    programmaticScrollUntil = 0
    /**
     * Monotonic counter invalidating superseded async scroll waits.
     * @member {Number} scrollRequestToken=0
     * @protected
     */
    scrollRequestToken = 0
    /**
     * Currently selected contributor record for the Profile panel.
     * @member {Object|null} selectedRecord=null
     */
    selectedRecord = null
    /**
     * Guards programmatic control updates so syncing fields/checkboxes/radios from store, preset, or route never feeds back.
     * @member {Boolean} syncingControls=false
     * @protected
     */
    syncingControls = false
    /**
     * Guards programmatic `country-field` synchronization so updating or clearing the ComboBox never writes back over
     * an externally applied `countryCode` filter.
     * @member {Boolean} syncingCountryField=false
     * @protected
     */
    syncingCountryField = false
    /**
     * Guards route-driven hydration so applying permalink state into the store never re-enters `syncHomeRoute`.
     * @member {Boolean} syncingFromRoute=false
     * @protected
     */
    syncingFromRoute = false

    /**
     * @summary Applies a parsed Home permalink state to the `Contributors` store filters, active sort, `dataMode` state,
     * `ControlsContainer` inputs, and deep-linked developer profile without feedback loops.
     * @param {Object} rawState Parsed permalink state from {@link PermalinkService.parse}.
     */
    applyPermalinkState(rawState) {
        let me      = this,
            state   = PermalinkService.normalizeState(rawState),
            seq     = (me.filterSequence || 0) + 1,
            grid    = me.getReference('grid'),
            store   = grid?.store,
            profile = me.getReference('profile-container');

        me.syncingFromRoute = true;

        try {
            me.filterSequence         = seq;
            me.presetSequence         = seq;
            me.fieldFilterSequences ||= {};
            filterProperties.forEach(prop => { me.fieldFilterSequences[prop] = seq });

            if (store) {
                me.applyStoreFilters(store, state)
            }

            if (me.getState('dataMode') !== state.mode) {
                me.setState('dataMode', state.mode)
            }

            if (grid && grid.dataMode !== state.mode) {
                grid.dataMode = state.mode
            }

            if (store) {
                me.applyStoreSort(grid, store, state)
            }

            me.syncControlsFromStore();

            if (state.user) {
                me.activeUserLogin           = state.user;
                me.pendingUserLookup         = {login: state.user};
                me.pendingStreamScrollRecord = null
            } else {
                me.activeUserLogin           = null;
                me.pendingUserLookup         = null;
                me.pendingStreamScrollRecord = null;
                me.selectedRecord            = null;
                grid?.view?.rowSelectionModel?.deselectAllRows();
                profile?.hideUnknownUserNotice();
                profile?.updateRecord(null)
            }
        } finally {
            me.syncingFromRoute = false
        }

        me.syncActivePresetState();

        if (state.user) {
            me.resolvePendingUserLookup({allowUnknown: me.isStoreSettled(store)})
        }
    }

    /**
     * @summary Atomically applies a saved preset while invalidating any earlier pending async filter writes or URL reads.
     * @param {Object|String} preset Preset object, `SavedView` record, or preset identifier.
     * @returns {{dataMode: String, filters: Object, sortDirection: String, sortProperty: String}|null} Applied snapshot or null.
     */
    applyPreset(preset) {
        let me         = this,
            savedViews = me.getSavedViewsStore(),
            target     = typeof preset === 'string' ? savedViews?.getPreset(preset) : preset;

        if (!target) {
            return null
        }

        let seq                                = (me.filterSequence || 0) + 1,
            grid                               = me.getReference('grid'),
            store                              = grid?.store,
            normalized                         = SavedViews.normalizePreset(target),
            {dataMode, filters, sortDirection} = normalized,
            sortProperty                       = GridContainer.mapSortPropertyForDataMode(normalized.sortProperty, dataMode);

        me.bindContributorsStore(store || me.getContributorsStore());
        me.applyingPreset = true;

        try {
            me.filterSequence            = seq;
            me.presetSequence            = seq;
            me.pendingStreamScrollRecord = null;
            me.fieldFilterSequences    ||= {};
            filterProperties.forEach(prop => { me.fieldFilterSequences[prop] = seq });

            if (me.component?.getStateProvider || !me.component) {
                me.setState('dataMode', dataMode)
            }

            if (grid && grid.dataMode !== dataMode) {
                grid.dataMode = dataMode
            }

            if (store) {
                let touched = [];

                for (const prop of filterProperties) {
                    if (prop === 'watchlist') {
                        continue
                    }

                    let filter = store.getFilter(prop);

                    if (!filter) {
                        continue
                    }

                    filter.suspendEvents = true;
                    touched.push(filter);
                    if (disabledOnlyFilters.has(prop)) {
                        filter.disabled = !filters[prop]
                    } else if (ecosystemFilters.has(prop)) {
                        filter.set({disabled: !filters[prop], value: filters[prop]})
                    } else {
                        filter.value = filters[prop]
                    }
                }

                store.setWatchlistFilter?.(filters.watchlistOnly ? new Set(savedViews?.watchlist || []) : null, {silent: true});
                touched.forEach(filter => { filter.suspendEvents = false });
                store.filter();

                let activeSorter = store.sorters?.[0];

                if (!activeSorter || activeSorter.property !== sortProperty || activeSorter.direction !== sortDirection) {
                    store.sort({direction: sortDirection, property: sortProperty})
                }
            }

            if (grid) {
                grid.syncHeaderSortState?.(sortProperty, sortDirection);
                grid.repaintCells?.();
                grid.isLoading = false
            }

            me.syncControlsFromState({dataMode, filters});
            me.activePresetId = target.id || null;
            me.syncSavedPresetsList()
        } finally {
            me.applyingPreset = false
        }

        me.syncHomeRoute();

        return {dataMode, filters, sortDirection, sortProperty}
    }

    /**
     * @summary Updates every Home filter on `Contributors` in a single batched `store.filter()` pass.
     * @param {Neo.data.Store} store Target `DevIndex.store.Contributors` instance.
     * @param {Object}         state Normalized permalink state.
     * @protected
     */
    applyStoreFilters(store, state) {
        let specs = [
                {disabled: false,           property: 'bio',          value: state.bio      || null},
                {disabled: false,           property: 'commitRatio',  value: state.noauto   ? 90 : null},
                {disabled: false,           property: 'countryCode',  value: state.country  || null},
                {disabled: !state.sponsors, property: 'hasSponsors'},
                {disabled: false,           property: 'isHireable',   value: state.hireable ? true : null},
                {disabled: false,           property: 'login',        value: state.login    || null},
                {disabled: false,           property: 'name',         value: state.name     || null},
                {disabled: !state.org,      property: 'organization', value: state.org      || null},
                {disabled: !state.repo,     property: 'topRepo',      value: state.repo     || null}
            ],
            changed = false;

        for (let spec of specs) {
            let filter = store.getFilter(spec.property);

            if (!filter) {
                continue
            }

            if (disabledOnlyFilters.has(spec.property)) {
                if (filter.disabled !== spec.disabled) {
                    changed              = true;
                    filter.suspendEvents = true;

                    try {
                        filter.disabled = spec.disabled
                    } finally {
                        filter.suspendEvents = false
                    }
                }
            } else if (filter.disabled !== spec.disabled || filter.value !== spec.value) {
                changed              = true;
                filter.suspendEvents = true;

                try {
                    filter.set({
                        disabled: spec.disabled,
                        value   : spec.value
                    })
                } finally {
                    filter.suspendEvents = false
                }
            }
        }

        if (store.getFilter('watchlist')) {
            changed = true;
            store.setWatchlistFilter?.(null, {silent: true})
        }

        if (changed) {
            store.filter()
        }
    }

    /**
     * @summary Applies the requested (or mode-default) primary sorter to `Contributors` and keeps grid column header
     * sort indicators aligned without triggering duplicate sorts.
     * @param {DevIndex.view.home.GridContainer|null} grid  Home grid container.
     * @param {Neo.data.Store}                        store Target `DevIndex.store.Contributors` instance.
     * @param {Object}                                state Normalized permalink state.
     * @protected
     */
    applyStoreSort(grid, store, state) {
        let target        = state.sort || {direction: 'DESC', property: PermalinkService.getDefaultSortField(state.mode)},
            currentSorter = store.sorters?.[0],
            sameSorter    = currentSorter &&
                currentSorter.property === target.property &&
                String(currentSorter.direction || 'ASC').toUpperCase() === target.direction;

        if (!sameSorter) {
            if (typeof store.sort === 'function') {
                store.sort({
                    direction: target.direction,
                    property : target.property
                })
            } else {
                store.sorters = [{
                    direction: target.direction,
                    property : target.property
                }]
            }
        }

        grid?.syncHeaderSortState?.(target.property, target.direction)
    }

    /**
     * @summary Subscribes to `contributors` store filter, load, and sort events so permalinks and active preset
     * state stay synchronized.
     * @param {Neo.data.Store|null} store Contributors store instance to observe.
     * @protected
     */
    bindContributorsStore(store) {
        let me = this;

        if (me.boundContributorsStore === store) {
            return
        }

        if (me.boundContributorsStore && !me.boundContributorsStore.isDestroyed) {
            me.boundContributorsStore.un({
                filter: me.onContributorsStoreFilter,
                load  : me.onContributorsStoreLoad,
                sort  : me.onContributorsStoreSort,
                scope : me
            })
        }

        me.boundContributorsStore = store || null;

        store?.on({
            filter: me.onContributorsStoreFilter,
            load  : me.onContributorsStoreLoad,
            sort  : me.onContributorsStoreSort,
            scope : me
        })
    }

    /**
     * @summary Captures live view state for active-preset comparison, returning `null` when no string sorter is active.
     * @returns {{dataMode: String, filters: Object, sortDirection: String, sortProperty: String}|null} Comparable view snapshot or null.
     * @protected
     */
    captureComparableViewState() {
        let me           = this,
            store        = me.getContributorsStore(),
            activeSorter = store?.sorters?.[0];

        if (store && (!activeSorter || typeof activeSorter.property !== 'string' || !activeSorter.property.trim())) {
            return null
        }

        return me.captureCurrentViewState()
    }

    /**
     * @summary Captures live grid filters, active sort column/direction, and `dataMode` into a normalized snapshot.
     * @returns {{dataMode: String, filters: Object, sortDirection: String, sortProperty: String}} Snapshot of current view state.
     */
    captureCurrentViewState() {
        let me             = this,
            grid           = me.getReference('grid'),
            store          = grid?.store,
            stateMode      = me.component?.getStateProvider ? me.getState('dataMode') : (me.component ? null : me.getState('dataMode')),
            activeSorter   = store?.sorters?.[0],
            orgFilter      = store?.getFilter('organization'),
            repoFilter     = store?.getFilter('topRepo'),
            sponsorsFilter = store?.getFilter('hasSponsors'),
            watchFilter    = store?.getFilter('watchlist'),
            rawFilters     = {
                hasSponsors  : Boolean(sponsorsFilter && !sponsorsFilter.disabled),
                organization : orgFilter  && !orgFilter.disabled  ? (orgFilter.value  || null) : null,
                topRepo      : repoFilter && !repoFilter.disabled ? (repoFilter.value || null) : null,
                watchlistOnly: Boolean(watchFilter && !watchFilter.disabled)
            };

        scalarFilterFields.forEach(prop => { rawFilters[prop] = store?.getFilter(prop)?.value ?? null });

        let normalized = SavedViews.normalizePreset({
            dataMode     : stateMode || grid?.dataMode || 'total',
            filters      : rawFilters,
            sortDirection: activeSorter?.direction,
            sortProperty : activeSorter?.property
        });

        normalized.sortProperty = GridContainer.mapSortPropertyForDataMode(normalized.sortProperty, normalized.dataMode);
        return normalized
    }

    /**
     * @summary Releases contributors, saved-views, grid view, and tab listeners before controller destruction.
     * @param {...*} args Arguments forwarded to `super.destroy`.
     */
    destroy(...args) {
        let me        = this,
            grid      = me.getReference('grid'),
            gridStore = grid?.store;

        me.bindContributorsStore(null);

        if (gridStore && !gridStore.isDestroyed) {
            gridStore.un({
                filter: me.onContributorsStoreFilter,
                load  : me.onContributorsStoreLoad,
                sort  : me.onContributorsStoreSort,
                scope : me
            })
        }

        me.getSavedViewsStore()?.un({
            hydrated       : me.onSavedViewsHydrated,
            mutate         : me.onSavedViewsMutate,
            recordChange   : me.onSavedViewsMutate,
            scope          : me,
            watchlistChange: me.syncActiveWatchlistFilter
        });

        if (grid?.view && !grid.view.isDestroyed) {
            grid.view.un({
                deselect: me.onGridDeselect,
                select  : me.onGridSelect,
                scope   : me
            })
        }

        me.getReference('controls-tab-container')?.un?.('activeIndexChange', me.onControlsTabChange, me);

        super.destroy(...args)
    }

    /**
     * @summary Resolves the active `DevIndex.store.Contributors` instance from the grid or StateProvider hierarchy.
     * @returns {DevIndex.store.Contributors|null} Contributors store or null when unavailable.
     * @protected
     */
    getContributorsStore() {
        let me        = this,
            gridStore = me.getReference('grid')?.store;

        if (gridStore) {
            return gridStore
        }

        let component = me.component;

        return component?.getStateProvider ? (component.getStateProvider()?.getStore?.('contributors') || null) : null
    }

    /**
     * @summary Serializes the live Home view state (active filters, mode, sort, and active user) into its canonical route.
     * @returns {String}
     */
    getCurrentPermalinkRoute() {
        let me    = this,
            store = me.getReference('grid')?.store || null,
            mode  = me.getState('dataMode') || 'total';

        return PermalinkService.formatHomeRoute(PermalinkService.extractFromStore({
            dataMode: mode,
            store,
            user    : me.activeUserLogin
        }))
    }

    /**
     * @summary Resolves the shared `DevIndex.store.SavedViews` store from the StateProvider hierarchy.
     * @returns {DevIndex.store.SavedViews|null} SavedViews store or null when unavailable.
     * @protected
     */
    getSavedViewsStore() {
        let component = this.component;

        return component?.getStateProvider ? (component.getStateProvider()?.getStore?.('savedViews') || null) : null
    }

    /**
     * @summary Resolves the enclosing `ViewportController`, if mounted inside a viewport.
     * @returns {DevIndex.view.ViewportController|null}
     * @protected
     */
    getViewportController() {
        return this.component?.up?.('viewport')?.getController?.() || null
    }

    /**
     * @summary Reports whether the `Contributors` store has finished loading/streaming its dataset.
     * @param {Neo.data.Store|null} store Target store instance.
     * @returns {Boolean}
     * @protected
     */
    isStoreSettled(store) {
        if (!store || store.isLoading || store.isStreaming) {
            return false
        }

        return Boolean(store.isLoaded || (store.allItems?.count ?? store.count ?? 0) > 0)
    }

    /**
     * @summary Updates grid sparkline animation preference and persists it to LocalStorage.
     * @param {Object} data CheckBox change payload.
     */
    onAnimateGridVisualsChange(data) {
        this.setState('animateGridVisuals', data.value);

        Neo.main.addon.LocalStorage.updateLocalStorageItem({
            key     : 'devindexAnimateGridVisuals',
            value   : String(data.value),
            windowId: this.windowId
        })
    }

    /**
     * @summary Applies the clicked saved preset button and updates the drawer status line.
     * @param {Object} data Button click payload carrying `component.presetId`.
     */
    onApplyPresetClick(data) {
        let me     = this,
            preset = me.getSavedViewsStore()?.getPreset(data?.component?.presetId);

        preset && (me.applyPreset(preset), me.setSavedViewsStatus(`Applied "${preset.name}".`))
    }

    /**
     * @summary Updates the horizontal column buffer range from the Settings selector.
     * @param {Object} data ComboBox change payload.
     */
    onBufferColumnRangeChange(data) {
        if (data.oldValue) {
            let value = data.value;

            if (Neo.isRecord(value)) {
                value = value.id
            }

            this.getReference('grid').body.bufferColumnRange = parseInt(value)
        }
    }

    /**
     * @summary Updates the View-owned vertical buffer row range when the Settings selector changes.
     * @param {Object} data ComboBox change payload.
     */
    onBufferRowRangeChange(data) {
        if (data.oldValue) {
            let value = data.value;

            if (Neo.isRecord(value)) {
                value = value.id
            }

            this.getReference('grid').view.bufferRowRange = parseInt(value)
        }
    }

    /**
     * @summary Wires grid view selection, controls tab listeners, store and saved-views subscriptions, and initial
     * permalink or pre-existing filter synchronization once the component hierarchy is constructed.
     */
    onComponentConstructed() {
        let me           = this,
            grid         = me.getReference('grid'),
            store        = me.getContributorsStore() || grid?.store,
            savedViews   = me.getSavedViewsStore(),
            viewportCtrl = me.getViewportController(),
            pendingState = viewportCtrl?.consumePendingHomePermalink();

        grid?.view?.on?.('select',   me.onGridSelect,   me);
        grid?.view?.on?.('deselect', me.onGridDeselect, me);

        me.bindContributorsStore(store);
        me.getReference('controls-tab-container')?.on?.('activeIndexChange', me.onControlsTabChange, me);

        if (savedViews) {
            savedViews.on({
                hydrated       : me.onSavedViewsHydrated,
                mutate         : me.onSavedViewsMutate,
                recordChange   : me.onSavedViewsMutate,
                scope          : me,
                watchlistChange: me.syncActiveWatchlistFilter
            });
            me.syncSavedPresetsList()
        }

        if (pendingState) {
            me.applyPermalinkState(pendingState);
            return
        }

        let activeCode = store?.getFilter('countryCode')?.value;

        if (activeCode) {
            me.syncCountryField(activeCode);
            me.syncFromActiveStore();
            return
        }

        me.syncFromActiveStore();

        if (!viewportCtrl && Neo.Main?.getByPath) {
            let startupGeneration = me.filterSequence || 0;

            Neo.Main.getByPath({path: 'location.search', windowId: me.windowId}).then(data => {
                if (me.isDestroyed || (me.filterSequence || 0) !== startupGeneration) {
                    return
                }

                let liveStore  = me.getReference('grid')?.store,
                    orgFilter  = liveStore?.getFilter('organization'),
                    repoFilter = liveStore?.getFilter('topRepo');

                if (
                    liveStore?.getFilter('countryCode')?.value ||
                    (orgFilter  && !orgFilter.disabled  && orgFilter.value) ||
                    (repoFilter && !repoFilter.disabled && repoFilter.value)
                ) {
                    return
                }

                let country = data ? new URLSearchParams(data).get('country') : null,
                    field   = country ? me.getReference('country-field') : null;

                field && (field.value = country)
            })
        }
    }

    /**
     * @summary Keeps the Home permalink URL and active preset state in sync when `Contributors` store filters change
     * (e.g. clearing an organization or repository pill in `ActiveFilterToolbar`).
     * @protected
     */
    onContributorsStoreFilter() {
        let me = this;

        if (!me.applyingPreset) {
            me.syncActivePresetState()
        }

        if (!me.syncingFromRoute && !me.applyingPreset) {
            me.pendingStreamScrollRecord = null;

            if (!me.applyingControlFilter) {
                me.syncControlsFromStore()
            }

            me.syncHomeRoute()
        }
    }

    /**
     * @summary Progressively resolves any pending `?user=<login>` lookup as `users.jsonl` chunks stream in,
     * re-scrolling once after the final chunk settles unless the user scrolled manually, and declaring an
     * unknown developer only after streaming completes.
     * @param {Object} [data] Store `load` event payload.
     * @protected
     */
    onContributorsStoreLoad(data) {
        let me = this;

        if (data?.isSort) {
            if (!me.applyingPreset) {
                me.syncActivePresetState()
            }

            if (!me.syncingFromRoute && !me.applyingPreset) {
                me.pendingStreamScrollRecord = null;
                me.syncHomeRoute()
            }

            return
        }

        let grid    = me.getReference('grid'),
            store   = grid?.store,
            settled = Boolean(!data?.isLoading && !store?.isLoading && !store?.isStreaming);

        if (me.pendingUserLookup) {
            me.resolvePendingUserLookup({allowUnknown: settled});
            return
        }

        if (settled && me.pendingStreamScrollRecord && store) {
            let target = me.pendingStreamScrollRecord;

            me.pendingStreamScrollRecord = null;

            if (store.indexOf(target) >= 0) {
                let recordId = grid.view?.getRecordId(target);

                if (recordId != null) {
                    grid.view.rowSelectionModel?.selectRow(recordId)
                }

                me.scrollToRecord(target)
            }
        }
    }

    /**
     * @summary Keeps the Home permalink URL and active preset state in sync whenever the active `Contributors` sorter changes.
     * @protected
     */
    onContributorsStoreSort() {
        let me = this;

        if (!me.applyingPreset) {
            me.syncActivePresetState()
        }

        if (!me.syncingFromRoute && !me.applyingPreset) {
            me.pendingStreamScrollRecord = null;
            me.syncHomeRoute()
        }
    }

    /**
     * @summary Populates `ProfileContainer` when the user switches to the Profile tab with an active selection.
     * @param {Object} data Tab container `activeIndexChange` payload.
     */
    onControlsTabChange(data) {
        let me = this;

        if (data.value === 1 && me.selectedRecord) { // 1 = Profile Tab
            me.getReference('profile-container')?.updateRecord(me.selectedRecord)
        }
    }

    /**
     * @summary Copies the canonical shareable URL for the active filtered/sorted leaderboard view via the main-thread
     * Clipboard API bridge and announces accessible `"Copied!"` confirmation feedback.
     * @returns {Promise<Boolean>}
     */
    async onCopyViewLinkClick() {
        let me     = this,
            store  = me.getReference('grid')?.store || null,
            mode   = me.getState('dataMode') || 'total',
            btn    = me.getReference('copy-view-link-button'),
            status = me.getReference('controls-copy-status'),
            state  = PermalinkService.extractFromStore({dataMode: mode, store}),
            url    = PermalinkService.buildShareUrl({baseUrl: PermalinkService.getShareBaseUrl(me.windowId), state}),
            token  = ++me.copyViewFeedbackToken,
            copied = false;

        try {
            copied = Boolean(await Neo.main.DomAccess?.writeClipboardText?.({
                text    : url,
                windowId: me.windowId
            }))
        } catch {
            copied = false
        }

        if (me.isDestroyed || me.copyViewFeedbackToken !== token) {
            return copied
        }

        if (copied) {
            btn?.set({
                iconCls: 'fa-solid fa-check',
                text   : 'Copied!'
            });

            if (status) {
                status.text = 'Copied! View link copied to clipboard.'
            }
        } else if (status) {
            status.text = 'Could not copy view link.'
        }

        await me.timeout(2000);

        if (!me.isDestroyed && me.copyViewFeedbackToken === token) {
            btn?.set({
                iconCls: 'fa-solid fa-link',
                text   : 'Copy View Link'
            });

            if (status) {
                status.text = ''
            }
        }

        return copied
    }

    /**
     * @summary Updates the shared `dataMode` state, active preset state, and Home permalink route when the mode radio changes.
     * @param {Object} data Radio change payload containing the newly selected mode.
     */
    onDataModeChange(data) {
        let me = this;

        if (me.syncingControls || me.syncingFromRoute || !data.value) {
            return
        }

        me.pendingStreamScrollRecord = null;
        me.setState('dataMode', data.component.dataMode);
        me.syncActivePresetState();
        me.syncHomeRoute()
    }

    /**
     * @summary Deletes the saved preset associated with a clicked delete button.
     * @param {Object} data Button click payload carrying `component.presetId`.
     */
    onDeletePresetClick(data) {
        let me         = this,
            presetId   = data?.component?.presetId,
            savedViews = me.getSavedViewsStore(),
            preset     = savedViews?.getPreset(presetId);

        if (!preset || !savedViews.deletePreset(presetId)) {
            return
        }

        me.activePresetId === presetId && (me.activePresetId = null);
        me.syncSavedPresetsList();
        me.setSavedViewsStatus(`Deleted "${preset.name}".`)
    }

    /**
     * @summary Exports saved views and watchlist as JSON into the drawer panel and attempts clipboard copy.
     * @returns {Promise<void>}
     */
    async onExportViewsClick() {
        let me         = this,
            savedViews = me.getSavedViewsStore(),
            panel      = me.getReference('views-json-panel'),
            field      = me.getReference('views-json-field');

        if (!savedViews) {
            return
        }

        let json   = savedViews.exportJSON(),
            copied = false;

        field && (field.value = json);
        panel && (panel.hidden = false);

        try {
            copied = Boolean(await Neo.main?.DomAccess?.writeClipboardText?.({text: json, windowId: me.windowId}))
        } catch {}

        !me.isDestroyed && me.setSavedViewsStatus(copied ? 'Copied JSON to clipboard.' : 'Exported JSON ready below.')
    }

    /**
     * @summary Applies text and Country field filter changes through the shared sequence-guarded runner.
     * @param {Object} data Field change payload.
     * @returns {Promise<void>}
     */
    async onFilterChange(data) {
        let me       = this,
            property = data.component.name;

        if (me.syncingControls || me.syncingFromRoute || (property === 'countryCode' && me.syncingCountryField)) {
            return
        }

        let value = data.component.getSubmitValue();

        property === 'countryCode' && value && (value = value.toUpperCase());
        await MainContainerController.applyFilterChange({controller: me, property, value})
    }

    /**
     * @summary Clears active user selection state when the currently selected row is toggled off.
     * @param {Object} data Grid view `deselect` payload.
     */
    onGridDeselect(data) {
        let me = this;

        if (data?.record && me.selectedRecord?.login === data.record.login) {
            me.activeUserLogin           = null;
            me.selectedRecord            = null;
            me.pendingStreamScrollRecord = null;
            me.syncHomeRoute()
        }
    }

    /**
     * @summary Mirrors grid scrolling state into viewport state and yields any pending deep-link post-stream
     * re-scroll when the user scrolls manually.
     * @param {Object} data Scroll state change payload.
     */
    onGridIsScrollingChange(data) {
        let me = this;

        me.setState('isScrolling', data.value);

        if (data.value && me.pendingStreamScrollRecord && Date.now() > me.programmaticScrollUntil) {
            me.pendingStreamScrollRecord = null
        }
    }

    /**
     * @summary Syncs the selected contributor record into the Profile panel and updates the canonical `user=` permalink.
     * @param {Object} data Grid view `select` payload.
     */
    onGridSelect(data) {
        let me           = this,
            record       = data.record,
            profile      = me.getReference('profile-container'),
            tabContainer = me.getReference('controls-tab-container');

        me.selectedRecord            = record;
        me.activeUserLogin           = record?.login || null;
        me.pendingUserLookup         = null;
        me.pendingStreamScrollRecord = null;

        if (record && profile && (tabContainer?.activeIndex === 1 || profile.isPoppedOut)) {
            profile.updateRecord(record)
        }

        if (!me.syncingFromRoute) {
            me.syncHomeRoute()
        }
    }

    /**
     * @summary Toggles the `commitRatio <= 90` automation filter through the shared sequence-guarded runner.
     * @param {Object} data CheckBox change payload.
     * @returns {Promise<void>}
     */
    async onHideAutomationChange(data) {
        let me = this;

        if (me.syncingControls || me.syncingFromRoute) {
            return
        }

        await MainContainerController.applyFilterChange({controller: me, property: 'commitRatio', value: data.value ? 90 : null})
    }

    /**
     * @summary Toggles the `isHireable` filter through the shared sequence-guarded runner.
     * @param {Object} data CheckBox change payload.
     * @returns {Promise<void>}
     */
    async onHireableChange(data) {
        let me = this;

        if (me.syncingControls || me.syncingFromRoute) {
            return
        }

        await MainContainerController.applyFilterChange({controller: me, property: 'isHireable', value: data.value ? true : null})
    }

    /**
     * @summary Validates and imports JSON from the drawer JSON textarea without corrupting existing data on failure.
     */
    onImportViewsClick() {
        let me     = this,
            panel  = me.getReference('views-json-panel'),
            field  = me.getReference('views-json-field'),
            result = me.getSavedViewsStore()?.importJSON(field?.value ?? '');

        if (!result) {
            return
        }

        if (!result.ok) {
            me.setSavedViewsStatus(result.error, true);
            return
        }

        field && (field.value = '');
        panel && (panel.hidden = true);
        me.syncActivePresetState(false, false);
        me.syncSavedPresetsList();
        me.syncActiveWatchlistFilter();
        me.setSavedViewsStatus(`Imported ${result.importedPresets} view(s) and ${result.importedWatchlist} bookmark(s).`)
    }

    /**
     * @summary Saves the current view when Enter is pressed inside the Preset Name input.
     * @param {Object} data Keydown DOM event payload.
     */
    onPresetNameKeyDown(data) {
        data?.key === 'Enter' && this.onSavePresetClick()
    }

    /**
     * @summary Saves active filters, sort order, and `dataMode` under the name entered in `preset-name-field`.
     */
    onSavePresetClick() {
        let me        = this,
            nameField = me.getReference('preset-name-field'),
            name      = typeof nameField?.value === 'string' ? nameField.value.trim() : '';

        if (!name) {
            me.setSavedViewsStatus('Enter a name to save the current view.', true);
            return
        }

        me.bindContributorsStore(me.getContributorsStore());

        let record = me.saveCurrentView(name);

        if (!record) {
            me.setSavedViewsStatus('Unable to save preset.', true);
            return
        }

        nameField && (nameField.value = '');
        me.activePresetId = record.id;
        me.syncSavedPresetsList();
        me.setSavedViewsStatus(`Saved "${record.name}".`)
    }

    /**
     * @summary Refreshes the preset list and any active watchlist filter once persisted storage finishes hydrating.
     * @protected
     */
    onSavedViewsHydrated() {
        this.syncSavedPresetsList();
        this.syncActiveWatchlistFilter()
    }

    /**
     * @summary Revalidates any highlighted preset when `SavedViews` records change and refreshes the drawer list.
     * @protected
     */
    onSavedViewsMutate() {
        let me = this;

        me.syncActivePresetState(false, false);
        me.syncSavedPresetsList()
    }

    /**
     * @summary Updates the v14 `Neo.grid.View#selectionModel` when the user switches selection modes.
     * @param {Object} data Radio change payload.
     */
    onSelectionModelChange(data) {
        this.getReference('grid').view.selectionModel = data.component.selectionModel
    }

    /**
     * @summary Updates the slow header canvas visual preference and persists it to LocalStorage.
     * @param {Object} data CheckBox change payload.
     */
    onSlowHeaderVisualsChange(data) {
        this.setState('slowHeaderVisuals', data.value);

        Neo.main.addon.LocalStorage.updateLocalStorageItem({
            key     : 'devindexSlowHeaderVisuals',
            value   : String(data.value),
            windowId: this.windowId
        })
    }

    /**
     * @summary Toggles the `hasSponsors` filter through the shared sequence-guarded runner.
     * @param {Object} data CheckBox change payload.
     * @returns {Promise<void>}
     */
    async onSponsorsChange(data) {
        let me = this;

        if (me.syncingControls || me.syncingFromRoute) {
            return
        }

        await MainContainerController.applyFilterChange({controller: me, property: 'hasSponsors', value: Boolean(data.value)})
    }

    /**
     * @summary Opens or closes the JSON import/export panel and clears stale status feedback.
     */
    onToggleImportViewsClick() {
        let me    = this,
            panel = me.getReference('views-json-panel'),
            field = me.getReference('views-json-field');

        if (!panel) {
            return
        }

        let nextHidden = !panel.hidden;

        !nextHidden && field && (field.value = '');
        panel.hidden = nextHidden;
        me.setSavedViewsStatus('');
        !nextHidden && field?.focus?.()
    }

    /**
     * @summary Clears stale unknown `user` permalink state after the user dismisses the unknown-developer notice.
     */
    onUnknownUserNoticeDismissed() {
        let me = this;

        me.pendingUserLookup         = null;
        me.pendingStreamScrollRecord = null;

        if (!me.selectedRecord) {
            me.activeUserLogin = null;
            me.syncHomeRoute()
        }
    }

    /**
     * @summary Toggles filtering `Contributors` to bookmarked watchlist contributors via the shared guarded runner.
     * @param {Object} data CheckBox change payload.
     * @returns {Promise<void>}
     */
    async onWatchlistOnlyChange(data) {
        let me = this;

        if (me.syncingControls || me.syncingFromRoute) {
            return
        }

        await MainContainerController.applyFilterChange({controller: me, property: 'watchlist', value: Boolean(data.value)})
    }

    /**
     * @summary Attempts to resolve `pendingUserLookup` against `Contributors` (case-insensitively), selecting,
     * scrolling to, and presenting the developer profile on match, or showing the neutral notice once settled.
     * @param {Object}  [options={}]                 Resolution options.
     * @param {Boolean} [options.allowUnknown=false] True once `Contributors` streaming/loading has completed.
     * @returns {Boolean} True when a resolution (match or confirmed unknown) completed.
     */
    resolvePendingUserLookup({allowUnknown=false}={}) {
        let me      = this,
            pending = me.pendingUserLookup;

        if (!pending?.login) {
            return false
        }

        let grid          = me.getReference('grid'),
            store         = grid?.store,
            profile       = me.getReference('profile-container'),
            tabContainer  = me.getReference('controls-tab-container'),
            viewportCtrl  = me.getViewportController(),
            visibleRecord = store?.get(pending.login) || null,
            record        = visibleRecord || store?.allItems?.get(pending.login) || null;

        if (record) {
            let previousLogin = me.activeUserLogin;

            me.pendingUserLookup = null;
            me.selectedRecord    = record;
            me.activeUserLogin   = record.login;

            if (visibleRecord && grid?.view) {
                let recordId = grid.view.getRecordId(visibleRecord);

                if (recordId != null) {
                    grid.view.rowSelectionModel?.selectRow(recordId)
                }

                me.pendingStreamScrollRecord = allowUnknown ? null : visibleRecord;
                me.scrollToRecord(visibleRecord)
            }

            if (tabContainer) {
                tabContainer.activeIndex = 1
            }

            profile?.updateRecord(record);
            viewportCtrl?.setControlsExpanded(true);

            if (previousLogin !== record.login) {
                me.syncHomeRoute()
            }

            return true
        }

        if (allowUnknown) {
            let requestedLogin = pending.login;

            me.pendingUserLookup         = null;
            me.pendingStreamScrollRecord = null;
            me.selectedRecord            = null;
            grid?.view?.rowSelectionModel?.deselectAllRows();

            if (tabContainer) {
                tabContainer.activeIndex = 1
            }

            profile?.updateRecord(null);
            profile?.showUnknownUserNotice(requestedLogin);
            viewportCtrl?.setControlsExpanded(true);
            return true
        }

        return false
    }

    /**
     * @summary Captures the current view state and persists it as a named preset in `SavedViews`.
     * @param {String} name Human-readable preset name.
     * @returns {DevIndex.model.SavedView|null} Created or updated preset record, or null on failure.
     */
    saveCurrentView(name) {
        let savedViews = this.getSavedViewsStore();

        return savedViews ? savedViews.savePreset({...this.captureCurrentViewState(), name}) : null
    }

    /**
     * @summary Scrolls the virtualized `GridContainer` view so `record` enters the viewport cleanly,
     * waiting for initial mount, viewport measurement, and pending VDOM row-height updates.
     * @param {Object} record Hydrated contributor record present in `grid.store`.
     * @returns {Promise<Boolean>}
     */
    async scrollToRecord(record) {
        let me    = this,
            grid  = me.getReference('grid'),
            view  = grid?.view,
            store = grid?.store;

        if (!record || !grid || !view || !store) {
            return false
        }

        let token = ++me.scrollRequestToken;

        for (let attempt = 0; attempt < 40; attempt++) {
            if (me.isDestroyed || me.scrollRequestToken !== token) {
                return false
            }

            if (view.mounted && view.availableHeight > 0 && !view.isVdomUpdating) {
                break
            }

            if (view.isVdomUpdating && typeof view.promiseUpdate === 'function') {
                await view.promiseUpdate()
            } else {
                await me.timeout(25)
            }
        }

        if (me.isDestroyed || me.scrollRequestToken !== token) {
            return false
        }

        let index = store.indexOf(record);

        if (index < 0) {
            return false
        }

        let rowHeight       = grid.rowHeight || 50,
            availableHeight = view.availableHeight || 0,
            targetTop       = Math.max(0, index * rowHeight - Math.floor(Math.max(0, availableHeight - rowHeight) / 2));

        if (typeof view.scrollToOffset === 'function') {
            me.programmaticScrollUntil = Date.now() + 500;
            view.scrollToOffset(targetTop);
            return true
        }

        return false
    }

    /**
     * @summary Displays or clears a concise status or validation error message inside the Saved Views section.
     * @param {String}  message         Message text to show (empty string hides the line).
     * @param {Boolean} [isError=false] True to apply error styling.
     * @protected
     */
    setSavedViewsStatus(message, isError=false) {
        let status = this.getReference('saved-views-status');

        status && (status.toggleCls?.('is-error', Boolean(isError)), status.set({hidden: !message, text: message || ''}))
    }

    /**
     * @summary Reconciles `activePresetId` and preset button `aria-pressed` state against the live view snapshot.
     * @param {Boolean} [allowRematch=true] True to re-highlight a saved preset when manual changes restore its exact snapshot.
     * @param {Boolean} [refreshList=true]  True to refresh the drawer preset buttons when the active id changes.
     * @protected
     */
    syncActivePresetState(allowRematch=true, refreshList=true) {
        let me         = this,
            savedViews = me.getSavedViewsStore();

        if (me.applyingPreset || !savedViews) {
            return
        }

        let current    = me.captureComparableViewState(),
            active     = me.activePresetId ? savedViews.getPreset(me.activePresetId) : null,
            nextActive = null;

        if (current) {
            if (active && MainContainerController.matchesPresetState(active, current)) {
                nextActive = active.id
            } else if (allowRematch) {
                let matched = savedViews.items.find(item => MainContainerController.matchesPresetState(item, current));

                nextActive = matched?.id || null
            }
        }

        if (nextActive !== me.activePresetId) {
            me.activePresetId = nextActive;
            refreshList && me.syncSavedPresetsList()
        }
    }

    /**
     * @summary Refreshes the `Contributors` watchlist filter set when `Watchlist Only` is currently active.
     * @protected
     */
    syncActiveWatchlistFilter() {
        let me         = this,
            store      = me.getReference('grid')?.store,
            filter     = store?.getFilter('watchlist'),
            savedViews = me.getSavedViewsStore();

        filter && !filter.disabled && savedViews && store.setWatchlistFilter?.(new Set(savedViews.watchlist))
    }

    /**
     * @summary Synchronizes drawer search, data-mode, and filter controls to match a snapshot without firing change handlers.
     * @param {Object} data          Target view state to project onto the drawer controls.
     * @param {String} data.dataMode Active contribution metric mode.
     * @param {Object} data.filters  Normalized filter snapshot.
     * @protected
     */
    syncControlsFromState({dataMode, filters}) {
        let me = this;

        me.syncingControls = true;

        try {
            me.syncCountryField(filters.countryCode);

            for (const [ref, prop, isToggle] of controlSyncBindings) {
                let cmp = me.getReference(ref);

                if (!cmp) {
                    continue
                }

                if (isToggle) {
                    let next = Boolean(filters[prop]);

                    if (Boolean(cmp.checked) !== next) {
                        cmp.checked = next
                    }
                } else {
                    let next = filters[prop] || null,
                        curr = typeof cmp.getSubmitValue === 'function'
                            ? PermalinkService.normalizeText(cmp.getSubmitValue())
                            : PermalinkService.normalizeText(cmp.value);

                    if (curr !== next) {
                        cmp.value = next
                    }
                }
            }

            let modeRadio = me.getReference(dataModeRadioRefs[dataMode] || dataModeRadioRefs.total);

            if (modeRadio && !modeRadio.checked) {
                modeRadio.checked = true
            }
        } finally {
            me.syncingControls = false
        }
    }

    /**
     * @summary Synchronizes all `ControlsContainer` search fields, filter checkboxes, and `dataMode` radios
     * to match the live `Contributors` store and `dataMode` state without firing change feedback loops.
     */
    syncControlsFromStore() {
        let me    = this,
            store = me.getContributorsStore();

        if (!store) {
            return
        }

        me.syncControlsFromState(me.captureCurrentViewState())
    }

    /**
     * @summary Synchronizes `country-field` to match an externally applied `countryCode` filter without feeding back.
     * Clears the field when the active code is absent from the Country store so a stale country name is never displayed.
     * @param {String|null} countryCode Uppercase country or region code filtering `Contributors`, or `null`.
     */
    syncCountryField(countryCode) {
        let me           = this,
            countryField = me.getReference('country-field');

        if (!countryField) {
            return
        }

        let lowerCode = countryCode ? String(countryCode).trim().toLowerCase() : null,
            nextValue = countryField.store
                ? (lowerCode && countryField.store.get(lowerCode) ? lowerCode : null)
                : (countryCode ? String(countryCode).trim().toUpperCase() : null);

        me.syncingCountryField = true;

        try {
            countryField.value = nextValue
        } finally {
            me.syncingCountryField = false
        }
    }

    /**
     * @summary Reconciles `ControlsContainer` inputs and the browser hash with pre-existing `Contributors` filters
     * (e.g. after drilling down into `/home` from Country Analytics or Ecosystem Explorer).
     */
    syncFromActiveStore() {
        let me = this;

        me.syncControlsFromStore();

        if (me.getCurrentPermalinkRoute() !== '/home') {
            me.syncHomeRoute()
        }
    }

    /**
     * @summary Updates the browser hash route (`replaceState`) to reflect active Home filters, mode, sort, and user
     * whenever the Home view is currently active.
     */
    syncHomeRoute() {
        let me           = this,
            viewportCtrl = me.getViewportController();

        if (me.syncingFromRoute || me.applyingPreset || !viewportCtrl || (viewportCtrl.isHomeViewActive && !viewportCtrl.isHomeViewActive())) {
            return
        }

        viewportCtrl.syncHomeRoute(me.getCurrentPermalinkRoute(), true)
    }

    /**
     * @summary Projects saved presets from `SavedViews` into compact apply/delete rows in `ControlsContainer`.
     * @protected
     */
    syncSavedPresetsList() {
        let me         = this,
            list       = me.getReference('saved-presets-list'),
            savedViews = me.getSavedViewsStore();

        if (!list || !savedViews) {
            return
        }

        let records = savedViews.items,
            rows    = list.items || [];

        if (records.length > 0 && rows.length === records.length && rows.every((row, i) => {
            let applyBtn = row?.items?.[0];
            return applyBtn?.presetId === records[i].id && applyBtn?.text === records[i].name
        })) {
            rows.forEach((row, i) => {
                let isActive = me.activePresetId === records[i].id,
                    applyBtn = row.items[0];

                row.toggleCls?.('is-active', isActive);
                applyBtn && (applyBtn.pressed = isActive)
            });
            return
        }

        let items = savedViews.count === 0
            ? [{ntype: 'component', cls: ['devindex-saved-presets-empty'], text: 'No saved views yet'}]
            : records.map(r => {
                let isActive = me.activePresetId === r.id;

                return {
                    ntype : 'container',
                    cls   : isActive ? ['devindex-saved-preset-item', 'is-active'] : ['devindex-saved-preset-item'],
                    layout: {ntype: 'hbox', align: 'center'},
                    items : [
                        {module: Button, ariaLabel: `Apply saved view ${r.name}`,  cls: ['devindex-preset-apply-button'],  flex: 1,      handler: 'onApplyPresetClick',  presetId: r.id, pressed: isActive, text: r.name, ui: 'ghost'},
                        {module: Button, ariaLabel: `Delete saved view ${r.name}`, cls: ['devindex-preset-delete-button'], flex: 'none', handler: 'onDeletePresetClick', iconCls: 'fa-solid fa-trash', presetId: r.id, ui: 'ghost'}
                    ]
                }
            });

        list.removeAll();
        list.add(items)
    }

    /**
     * @summary Shared sequence-guarded runner for interactive filter changes, discarding stale post-await writes.
     * @param {Object} data            Filter execution payload.
     * @param {Object} data.controller Controller or prototype-call stand-in instance.
     * @param {String} data.property   Store filter property name.
     * @param {*}      data.value      Filter value to apply (`Boolean` for `'watchlist'` and disabled-only filters).
     * @returns {Promise<void>}
     * @static
     */
    static async applyFilterChange({controller, property, value}) {
        let grid = controller.getReference('grid'),
            seq  = (controller.filterSequence || 0) + 1;

        controller.filterSequence                 = seq;
        controller.fieldFilterSequences         ||= {};
        controller.fieldFilterSequences[property] = seq;
        controller.pendingStreamScrollRecord      = null;
        controller.activePresetId != null && (controller.activePresetId = null, controller.syncSavedPresetsList?.());

        if (controller.firstFiltering) {
            controller.firstFiltering = false;
            grid.isLoading            = 'Is Loading';
            await controller.timeout(5)
        }
        if (controller.isDestroyed || (controller.presetSequence || 0) > seq || controller.fieldFilterSequences?.[property] !== seq) {
            return
        }

        controller.applyingControlFilter = true;

        try {
            if (property === 'watchlist') {
                grid.store.setWatchlistFilter?.(value ? new Set(controller.getSavedViewsStore?.()?.watchlist || []) : null)
            } else if (disabledOnlyFilters.has(property)) {
                grid.store.getFilter(property).disabled = !value
            } else {
                grid.store.getFilter(property).value = value
            }
        } finally {
            controller.applyingControlFilter = false
        }

        grid.isLoading = false;
        controller.syncHomeRoute?.()
    }

    /**
     * @summary Checks whether a saved preset matches a normalized live view snapshot after mode-aware sort mapping.
     * @param {Object|null} preset    SavedView record or preset object.
     * @param {Object|null} viewState Normalized live view snapshot.
     * @returns {Boolean} True when data mode, sort property/direction, and all filters match identically.
     * @static
     */
    static matchesPresetState(preset, viewState) {
        if (!preset || !viewState) {
            return false
        }

        let normalized = SavedViews.normalizePreset(preset);

        normalized.sortProperty = GridContainer.mapSortPropertyForDataMode(normalized.sortProperty, normalized.dataMode);
        return SavedViews.areViewStatesEqual(normalized, viewState)
    }
}

export default Neo.setupClass(MainContainerController);
