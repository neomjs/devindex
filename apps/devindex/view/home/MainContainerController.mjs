import Button           from '../../../../node_modules/neo.mjs/src/button/Base.mjs';
import Controller       from '../../../../node_modules/neo.mjs/src/controller/Component.mjs';
import GridContainer    from './GridContainer.mjs';
import PermalinkService from './PermalinkService.mjs';
import SavedViews       from '../../store/SavedViews.mjs';

const
    controlSyncBindings = [
        ['login-field', 'login', false], ['name-field', 'name', false], ['bio-field', 'bio', false],
        ['hireable-checkbox', 'isHireable', true], ['hide-automation-checkbox', 'commitRatio', true],
        ['watchlist-only-checkbox', 'watchlistOnly', true], ['sponsors-checkbox', 'hasSponsors', true]
    ],
    dataModeRadioRefs   = {commits: 'data-mode-commits', private: 'data-mode-private', public: 'data-mode-public', total: 'data-mode-total'},
    disabledOnlyFilters = new Set(['hasSponsors']),
    ecosystemFilters    = new Set(['organization', 'topRepo']),
    filterProperties    = ['bio', 'commitRatio', 'countryCode', 'hasSponsors', 'isHireable', 'login', 'name', 'organization', 'topRepo', 'watchlist'],
    scalarFilterFields  = ['bio', 'commitRatio', 'countryCode', 'isHireable', 'login', 'name'],
    verticalNavKeys     = new Set([' ', 'ArrowDown', 'ArrowUp', 'End', 'Home', 'PageDown', 'PageUp']);

/**
 * @summary Orchestrates home-view search filters, contribution data modes, saved filter presets,
 * watchlist filtering, grid selection, and settings controls.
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
     * @member {Boolean} applyingPreset=false
     * @protected
     */
    applyingPreset = false
    /**
     * @member {Boolean} awaitingViewHeight=false
     * @protected
     */
    awaitingViewHeight = false
    /**
     * @member {Neo.data.Store|null} boundContributorsStore=null
     * @protected
     */
    boundContributorsStore = null
    /**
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
    /** @member {Boolean} firstFiltering=true */
    firstFiltering = true
    /**
     * @member {{login: String, record: Object|null, scroll: Boolean}|null} pendingPermalinkUser=null
     * @protected
     */
    pendingPermalinkUser = null
    /**
     * @member {Number} presetSequence=0
     * @protected
     */
    presetSequence = 0
    /** @member {Object|null} selectedRecord=null */
    selectedRecord = null
    /**
     * @member {Boolean} syncingControls=false
     * @protected
     */
    syncingControls = false
    /**
     * @member {Boolean} syncingCountryField=false
     * @protected
     */
    syncingCountryField = false
    /**
     * @member {Function[]|null} viewConfigDisposers=null
     * @protected
     */
    viewConfigDisposers = null

    /**
     * @summary Applies a parsed Home permalink via {@link #applyPreset} and arms single-scroll profile resolution.
     * @param {Object} parsed Parsed permalink state from {@link PermalinkService.parse}.
     */
    applyPermalink(parsed) {
        let me      = this,
            grid    = me.getReference('grid'),
            profile = me.getReference('profile-container');
        me.applyPreset(parsed);
        me.syncActivePresetState();
        if (parsed?.user) {
            me.pendingPermalinkUser = {login: parsed.user, record: null, scroll: true};
            me.tryResolvePermalinkUser({settled: me.isStoreSettled(grid?.store)})
        } else {
            me.pendingPermalinkUser = me.selectedRecord = null;
            grid?.view?.rowSelectionModel?.deselectAllRows();
            profile?.hideUnknownUserNotice();
            profile?.updateRecord(null)
        }
    }

    /**
     * @summary Atomically applies a saved preset while invalidating any earlier pending async filter writes or URL reads.
     * @param {Object|String} preset Preset object, `SavedView` record, or preset identifier.
     * @returns {{dataMode: String, filters: Object, sortDirection: String, sortProperty: String}|null} Applied snapshot or null.
     */
    applyPreset(preset) {
        let me         = this,
            savedViews = me.getSavedViewsStore?.(),
            target     = typeof preset === 'string' ? savedViews?.getPreset?.(preset) : preset;
        if (!target) return null;
        let seq                                = (me.filterSequence || 0) + 1,
            grid                               = me.getReference?.('grid'),
            store                              = grid?.store,
            normalized                         = SavedViews.normalizePreset(target),
            {dataMode, filters, sortDirection} = normalized,
            sortProperty                       = GridContainer.mapSortPropertyForDataMode(normalized.sortProperty, dataMode);
        me.bindContributorsStore?.(store || me.getContributorsStore?.());
        me.applyingPreset = true;
        try {
            me.filterSequence         = seq;
            me.presetSequence         = seq;
            me.cancelPendingPermalinkScroll();
            me.fieldFilterSequences ||= {};
            filterProperties.forEach(prop => { me.fieldFilterSequences[prop] = seq });
            (me.component?.getStateProvider || (!me.component && me.setState)) && me.setState('dataMode', dataMode);
            grid && grid.dataMode !== dataMode && (grid.dataMode = dataMode);
            if (store) {
                let touched = [];
                for (const prop of filterProperties) {
                    if (prop === 'watchlist') continue;
                    let filter = store.getFilter?.(prop);
                    if (!filter) continue;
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
                store.filter?.();
                let activeSorter = store.sorters?.[0];
                if (!activeSorter || activeSorter.property !== sortProperty || activeSorter.direction !== sortDirection) {
                    store.sort?.({direction: sortDirection, property: sortProperty})
                }
            }
            grid && (grid.syncHeaderSortState?.(sortProperty, sortDirection), grid.repaintCells?.(), grid.isLoading = false);
            me.syncControlsFromState({dataMode, filters});
            me.activePresetId = target.id || null;
            me.syncSavedPresetsList?.()
        } finally {
            me.applyingPreset = false
        }
        return {dataMode, filters, sortDirection, sortProperty}
    }

    /**
     * @summary Subscribes to `contributors` store load, sort, and filter events so active presets and
     * deep-linked profile lookups stay synchronized.
     * @param {Neo.data.Store|null} store Contributors store instance to observe.
     * @protected
     */
    bindContributorsStore(store) {
        let me = this;
        if (me.boundContributorsStore === store) return;
        me.boundContributorsStore?.un?.({
            filter: me.onStoreViewStateChange,
            load  : me.onContributorsStoreLoad,
            scope : me,
            sort  : me.onStoreViewStateChange
        });
        me.boundContributorsStore = store || null;
        store?.on?.({
            filter: me.onStoreViewStateChange,
            load  : me.onContributorsStoreLoad,
            scope : me,
            sort  : me.onStoreViewStateChange
        })
    }

    /**
     * @summary Ends any pending deep-link auto-scroll wish while keeping profile lookup intact.
     * @protected
     */
    cancelPendingPermalinkScroll() {
        let pending = this.pendingPermalinkUser;
        if (!pending) return;
        pending.scroll = false;
        pending.record && (this.pendingPermalinkUser = null)
    }

    /**
     * @summary Captures live view state for active-preset comparison, returning `null` when no string sorter is active.
     * @returns {{dataMode: String, filters: Object, sortDirection: String, sortProperty: String}|null} Comparable view snapshot or null.
     * @protected
     */
    captureComparableViewState() {
        let me           = this,
            store        = me.getContributorsStore?.(),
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
        let me           = this,
            grid         = me.getReference?.('grid'),
            store        = grid?.store,
            stateMode    = me.component?.getStateProvider ? me.getState('dataMode') : (me.component ? null : me.getState?.('dataMode')),
            activeSorter = store?.sorters?.[0],
            orgFilter      = store?.getFilter?.('organization'),
            repoFilter     = store?.getFilter?.('topRepo'),
            sponsorsFilter = store?.getFilter?.('hasSponsors'),
            watchFilter    = store?.getFilter?.('watchlist'),
            rawFilters     = {
                hasSponsors  : Boolean(sponsorsFilter && !sponsorsFilter.disabled),
                organization : orgFilter  && !orgFilter.disabled  ? (orgFilter.value  || null) : null,
                topRepo      : repoFilter && !repoFilter.disabled ? (repoFilter.value || null) : null,
                watchlistOnly: Boolean(watchFilter && !watchFilter.disabled)
            };
        scalarFilterFields.forEach(prop => { rawFilters[prop] = store?.getFilter?.(prop)?.value ?? null });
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
     * @summary Detaches contributors, saved-views, and grid-view observers before destruction.
     * @param {...*} args Destroy arguments forwarded to `super.destroy`.
     */
    destroy(...args) {
        let me = this;
        me.bindContributorsStore(null);
        me.viewConfigDisposers?.forEach(dispose => dispose());
        me.viewConfigDisposers = null;
        me.getSavedViewsStore()?.un?.({
            hydrated       : me.onSavedViewsHydrated,
            mutate         : me.onSavedViewsMutate,
            recordChange   : me.onSavedViewsMutate,
            scope          : me,
            watchlistChange: me.syncActiveWatchlistFilter
        });
        super.destroy(...args)
    }

    /**
     * @summary Resolves the active `DevIndex.store.Contributors` instance from the grid or StateProvider hierarchy.
     * @returns {DevIndex.store.Contributors|null} Contributors store or null when unavailable.
     * @protected
     */
    getContributorsStore() {
        let me        = this,
            gridStore = me.getReference?.('grid')?.store;
        if (gridStore) return gridStore;
        let component = me.component;
        return component?.getStateProvider ? (component.getStateProvider()?.getStore?.('contributors') || null) : null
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
        return Boolean(store && !store.isLoading && !store.isStreaming && (store.isLoaded || (store.allItems?.count ?? store.count ?? 0) > 0))
    }

    /**
     * @summary Persists the Grid sparkline animation preference and updates shared state.
     * @param {Object} data CheckBox change event payload.
     */
    onAnimateGridVisualsChange(data) {
        this.setState('animateGridVisuals', data.value);
        Neo.main.addon.LocalStorage.updateLocalStorageItem({key: 'devindexAnimateGridVisuals', value: String(data.value), windowId: this.windowId})
    }

    /**
     * @summary Applies the clicked saved preset button and updates the drawer status line.
     * @param {Object} data Button click payload carrying `component.presetId`.
     */
    onApplyPresetClick(data) {
        let me     = this,
            preset = me.getSavedViewsStore?.()?.getPreset?.(data?.component?.presetId);
        preset && (me.applyPreset(preset), me.setSavedViewsStatus(`Applied "${preset.name}".`))
    }

    /**
     * @summary Updates the grid body horizontal buffer column range when the Settings selector changes.
     * @param {Object} data ComboBox change payload.
     */
    onBufferColumnRangeChange(data) {
        data.oldValue && (this.getReference('grid').body.bufferColumnRange = parseInt(Neo.isRecord(data.value) ? data.value.id : data.value))
    }

    /**
     * @summary Updates the View-owned vertical buffer row range when the Settings selector changes.
     * @param {Object} data ComboBox change payload.
     */
    onBufferRowRangeChange(data) {
        data.oldValue && (this.getReference('grid').view.bufferRowRange = parseInt(Neo.isRecord(data.value) ? data.value.id : data.value))
    }

    /**
     * @summary Wires grid selection, vertical-scroll/interaction observers, controls tab listeners, saved-view
     * subscriptions, and initial permalink or guarded URL country hydration.
     */
    onComponentConstructed() {
        let me           = this,
            grid         = me.getReference('grid'),
            store        = me.getContributorsStore?.() || grid?.store,
            activeCode   = store?.getFilter('countryCode')?.value,
            savedViews   = me.getSavedViewsStore?.(),
            viewportCtrl = me.getViewportController?.(),
            pendingLink  = viewportCtrl?.consumePendingHomePermalink?.(),
            view         = grid?.view;

        view?.on('select', me.onGridSelect, me);
        if (view?.getConfig?.('scrollTop')) {
            me.viewConfigDisposers = [
                me.observeConfig(view, 'availableHeight', me.onContributorsStoreLoad.bind(me)),
                me.observeConfig(view, 'mounted',         me.onContributorsStoreLoad.bind(me)),
                me.observeConfig(view, 'scrollTop',       me.onGridViewScrollTopChange.bind(me))
            ]
        }
        view?.addDomListeners?.({keydown: me.onGridUserInteract, mousedown: me.onGridUserInteract, scope: me, touchstart: me.onGridUserInteract});
        grid?.verticalScrollbar?.addDomListeners?.({mousedown: me.onGridUserInteract, scope: me, touchstart: me.onGridUserInteract});
        me.bindContributorsStore?.(store);
        me.getReference('controls-tab-container')?.on('activeIndexChange', me.onControlsTabChange, me);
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
        if (pendingLink) { me.applyPermalink(pendingLink); return }
        if (activeCode) { me.syncCountryField(activeCode); return }
        if (viewportCtrl || !Neo.Main?.getByPath) return;
        let startupGeneration = me.filterSequence || 0;
        Neo.Main.getByPath({path: 'location.search', windowId: me.windowId}).then(data => {
            if (me.isDestroyed || (me.filterSequence || 0) !== startupGeneration) return;
            let store      = me.getReference('grid')?.store,
                orgFilter  = store?.getFilter('organization'),
                repoFilter = store?.getFilter('topRepo');
            if (store?.getFilter('countryCode')?.value || (orgFilter && !orgFilter.disabled && orgFilter.value) || (repoFilter && !repoFilter.disabled && repoFilter.value)) return;
            let country = data ? new URLSearchParams(data).get('country') : null,
                field   = country ? me.getReference('country-field') : null;
            field && (field.value = country)
        })
    }

    /**
     * @summary Advances pending `?user=<login>` resolution on store loads and grid layout readiness.
     * @param {Object} [data] Store `load` event payload.
     * @protected
     */
    onContributorsStoreLoad(data) {
        let me    = this,
            store = me.getReference('grid')?.store;
        if (data?.isSort || !me.pendingPermalinkUser) return;
        me.tryResolvePermalinkUser({settled: data?.isLoading ? false : me.isStoreSettled(store)})
    }

    /**
     * @summary Populates the Profile tab with the latest selected contributor record when activated.
     * @param {Object} data Tab activeIndex change payload.
     */
    onControlsTabChange(data) {
        let me = this;
        data.value === 1 && me.selectedRecord && me.getReference('profile-container')?.updateRecord(me.selectedRecord)
    }

    /**
     * @summary Copies the canonical shareable URL for the live view snapshot with `"Copied!"` feedback.
     * @returns {Promise<Boolean>}
     */
    onCopyViewLinkClick() {
        let me     = this,
            button = me.getReference('copy-view-link-button'),
            status = me.getReference('controls-copy-status');

        return PermalinkService.copyWithFeedback({
            button,
            failText   : 'Could not copy view link.',
            onReset    : () => {
                button?.set({iconCls: 'fa-solid fa-link', text: 'Copy View Link'});
                status && (status.text = '')
            },
            owner      : me,
            status,
            successText: 'Copied! View link copied to clipboard.',
            tokenKey   : 'copyViewFeedbackToken',
            url        : PermalinkService.buildShareUrl({state: me.captureCurrentViewState(), windowId: me.windowId}),
            windowId   : me.windowId
        })
    }

    /**
     * @summary Updates the shared `dataMode` state so both the grid and status toolbar stay in sync.
     * @param {Object} data Radio change payload containing the newly selected mode.
     */
    onDataModeChange(data) {
        let me = this;
        if (me.syncingControls || !data.value) return;
        me.cancelPendingPermalinkScroll();
        me.setState('dataMode', data.component.dataMode);
        me.syncActivePresetState()
    }

    /**
     * @summary Deletes the saved preset associated with a clicked delete button.
     * @param {Object} data Button click payload carrying `component.presetId`.
     */
    onDeletePresetClick(data) {
        let me         = this,
            presetId   = data?.component?.presetId,
            savedViews = me.getSavedViewsStore?.(),
            preset     = savedViews?.getPreset?.(presetId);
        if (!preset || !savedViews.deletePreset(presetId)) return;
        me.activePresetId === presetId && (me.activePresetId = null);
        me.syncSavedPresetsList?.();
        me.setSavedViewsStatus(`Deleted "${preset.name}".`)
    }

    /**
     * @summary Exports saved views and watchlist as JSON into the drawer panel and attempts clipboard copy.
     * @returns {Promise<void>}
     */
    async onExportViewsClick() {
        let me         = this,
            savedViews = me.getSavedViewsStore?.(),
            panel      = me.getReference?.('views-json-panel'),
            field      = me.getReference?.('views-json-field');
        if (!savedViews) return;
        let json   = savedViews.exportJSON(),
            copied = false;
        field && (field.value = json);
        panel && (panel.hidden = false);
        try { copied = Boolean(await Neo.main?.DomAccess?.writeClipboardText?.({text: json, windowId: me.windowId})) } catch {}
        !me.isDestroyed && me.setSavedViewsStatus(copied ? 'Copied JSON to clipboard.' : 'Exported JSON ready below.')
    }

    /**
     * @summary Applies text or country filter changes through the shared sequence-guarded runner.
     * @param {Object} data Form field change payload.
     * @returns {Promise<void>}
     */
    async onFilterChange(data) {
        let me       = this,
            property = data.component.name;
        if (me.syncingControls || (property === 'countryCode' && me.syncingCountryField)) return;
        let value = data.component.getSubmitValue();
        property === 'countryCode' && value && (value = value.toUpperCase());
        await MainContainerController.applyFilterChange({controller: me, property, value})
    }

    /**
     * @summary Mirrors grid scrolling state into shared state so header canvas visuals can adapt.
     * @param {Object} data Grid scrolling change payload.
     */
    onGridIsScrollingChange(data) {
        this.setState('isScrolling', data.value)
    }

    /**
     * @summary Syncs the selected contributor record into the Profile panel when active or popped out.
     * @param {Object} data Grid selection event payload.
     */
    onGridSelect(data) {
        let me           = this,
            record       = data.record,
            profile      = me.getReference('profile-container'),
            tabContainer = me.getReference('controls-tab-container');
        me.pendingPermalinkUser = null;
        me.selectedRecord       = record;
        record && profile && (tabContainer?.activeIndex === 1 || profile.isPoppedOut) && profile.updateRecord(record)
    }

    /**
     * @summary Ends pending deep-link auto-scroll on click, touch, or vertical key navigation (ignoring horizontal keys).
     * @param {Object} data DOM event payload.
     * @protected
     */
    onGridUserInteract(data) {
        this.pendingPermalinkUser?.scroll && (data?.type !== 'keydown' || verticalNavKeys.has(data.key)) && this.cancelPendingPermalinkScroll()
    }

    /**
     * @summary Cancels pending deep-link scroll when the user scrolls vertically; sideways scroll never alters `scrollTop`.
     * @param {Number} value    Updated logical vertical scroll offset.
     * @param {Number} oldValue Previous logical vertical scroll offset.
     * @protected
     */
    onGridViewScrollTopChange(value, oldValue) {
        oldValue !== undefined && value > 0 && value !== oldValue && this.pendingPermalinkUser?.scroll && this.cancelPendingPermalinkScroll()
    }

    /**
     * @summary Toggles the `commitRatio <= 90` automation filter through the shared sequence-guarded runner.
     * @param {Object} data CheckBox change payload.
     * @returns {Promise<void>}
     */
    async onHideAutomationChange(data) {
        !this.syncingControls && await MainContainerController.applyFilterChange({controller: this, property: 'commitRatio', value: data.value ? 90 : null})
    }

    /**
     * @summary Toggles the `isHireable` filter through the shared sequence-guarded runner.
     * @param {Object} data CheckBox change payload.
     * @returns {Promise<void>}
     */
    async onHireableChange(data) {
        !this.syncingControls && await MainContainerController.applyFilterChange({controller: this, property: 'isHireable', value: data.value ? true : null})
    }

    /**
     * @summary Validates and imports JSON from the drawer JSON textarea without corrupting existing data on failure.
     */
    onImportViewsClick() {
        let me     = this,
            panel  = me.getReference?.('views-json-panel'),
            field  = me.getReference?.('views-json-field'),
            result = me.getSavedViewsStore?.()?.importJSON(field?.value ?? '');
        if (!result) return;
        if (!result.ok) { me.setSavedViewsStatus(result.error, true); return }
        field && (field.value = '');
        panel && (panel.hidden = true);
        me.syncActivePresetState?.(false, false);
        me.syncSavedPresetsList?.();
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
            nameField = me.getReference?.('preset-name-field'),
            name      = typeof nameField?.value === 'string' ? nameField.value.trim() : '';
        if (!name) { me.setSavedViewsStatus('Enter a name to save the current view.', true); return }
        me.bindContributorsStore?.(me.getContributorsStore?.());
        let record = me.saveCurrentView(name);
        if (!record) { me.setSavedViewsStatus('Unable to save preset.', true); return }
        nameField && (nameField.value = '');
        me.activePresetId = record.id;
        me.syncSavedPresetsList?.();
        me.setSavedViewsStatus(`Saved "${record.name}".`)
    }

    /**
     * @summary Refreshes the preset list and any active watchlist filter once persisted storage finishes hydrating.
     * @protected
     */
    onSavedViewsHydrated() {
        this.syncSavedPresetsList?.();
        this.syncActiveWatchlistFilter()
    }

    /**
     * @summary Revalidates any highlighted preset when `SavedViews` records change and refreshes the drawer list.
     * @protected
     */
    onSavedViewsMutate() {
        let me = this;
        me.syncActivePresetState?.(false, false);
        me.syncSavedPresetsList?.()
    }

    /**
     * @summary Updates the v14 `Neo.grid.View#selectionModel` when the user switches selection modes.
     * @param {Object} data Radio change payload containing `component.selectionModel`.
     */
    onSelectionModelChange(data) {
        this.getReference('grid').view.selectionModel = data.component.selectionModel
    }

    /**
     * @summary Persists the slow header canvas preference and updates shared state.
     * @param {Object} data CheckBox change payload.
     */
    onSlowHeaderVisualsChange(data) {
        this.setState('slowHeaderVisuals', data.value);
        Neo.main.addon.LocalStorage.updateLocalStorageItem({key: 'devindexSlowHeaderVisuals', value: String(data.value), windowId: this.windowId})
    }

    /**
     * @summary Toggles the `hasSponsors` filter through the shared sequence-guarded runner.
     * @param {Object} data CheckBox change payload.
     * @returns {Promise<void>}
     */
    async onSponsorsChange(data) {
        !this.syncingControls && await MainContainerController.applyFilterChange({controller: this, property: 'hasSponsors', value: Boolean(data.value)})
    }

    /**
     * @summary Reconciles the highlighted preset whenever the contributors store sort or filter state changes.
     * @protected
     */
    onStoreViewStateChange() {
        if (!this.applyingPreset) {
            this.cancelPendingPermalinkScroll();
            this.syncActivePresetState()
        }
    }

    /**
     * @summary Opens or closes the JSON import/export panel and clears stale status feedback.
     */
    onToggleImportViewsClick() {
        let me    = this,
            panel = me.getReference?.('views-json-panel'),
            field = me.getReference?.('views-json-field');
        if (!panel) return;
        let nextHidden = !panel.hidden;
        !nextHidden && field && (field.value = '');
        panel.hidden = nextHidden;
        me.setSavedViewsStatus('');
        !nextHidden && field?.focus?.()
    }

    /**
     * @summary Clears pending deep-link lookup state after the user dismisses the unknown-developer notice.
     */
    onUnknownUserNoticeDismissed() {
        this.pendingPermalinkUser = null
    }

    /**
     * @summary Toggles filtering `Contributors` to bookmarked watchlist contributors via the shared guarded runner.
     * @param {Object} data CheckBox change payload.
     * @returns {Promise<void>}
     */
    async onWatchlistOnlyChange(data) {
        !this.syncingControls && await MainContainerController.applyFilterChange({controller: this, property: 'watchlist', value: Boolean(data.value)})
    }

    /**
     * @summary Captures the current view state and persists it as a named preset in `SavedViews`.
     * @param {String} name Human-readable preset name.
     * @returns {DevIndex.model.SavedView|null} Created or updated preset record, or null on failure.
     */
    saveCurrentView(name) {
        let savedViews = this.getSavedViewsStore?.();
        return savedViews ? savedViews.savePreset({...this.captureCurrentViewState(), name}) : null
    }

    /**
     * @summary Displays or clears a concise status or validation error message inside the Saved Views section.
     * @param {String}  message         Message text to show (empty string hides the line).
     * @param {Boolean} [isError=false] True to apply error styling.
     * @protected
     */
    setSavedViewsStatus(message, isError=false) {
        let status = this.getReference?.('saved-views-status');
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
            savedViews = me.getSavedViewsStore?.();
        if (me.applyingPreset || !savedViews) return;
        let current    = me.captureComparableViewState(),
            active     = me.activePresetId ? savedViews.getPreset?.(me.activePresetId) : null,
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
            refreshList && me.syncSavedPresetsList?.()
        }
    }

    /**
     * @summary Refreshes the `Contributors` watchlist filter set when `Watchlist Only` is currently active.
     * @protected
     */
    syncActiveWatchlistFilter() {
        let me         = this,
            store      = me.getReference?.('grid')?.store,
            filter     = store?.getFilter?.('watchlist'),
            savedViews = me.getSavedViewsStore?.();
        filter && !filter.disabled && savedViews && store.setWatchlistFilter?.(new Set(savedViews.watchlist))
    }

    /**
     * @summary Synchronizes drawer search, data-mode, and filter controls to match a preset without firing change handlers.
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
                let cmp = me.getReference?.(ref);
                cmp && (isToggle ? (cmp.checked = Boolean(filters[prop])) : (cmp.value = filters[prop] || null))
            }
            let modeRadio = me.getReference?.(dataModeRadioRefs[dataMode] || dataModeRadioRefs.total);
            modeRadio && (modeRadio.checked = true)
        } finally {
            me.syncingControls = false
        }
    }

    /**
     * @summary Synchronizes `country-field` to match an externally applied `countryCode` filter without feeding back.
     * @param {String|null} countryCode Uppercase country or region code filtering `Contributors`, or `null`.
     */
    syncCountryField(countryCode) {
        let me           = this,
            countryField = me.getReference('country-field');
        if (!countryField) return;
        let lowerCode = countryCode ? String(countryCode).trim().toLowerCase() : null,
            nextValue = countryField.store
                ? (lowerCode && countryField.store.get(lowerCode) ? lowerCode : null)
                : (countryCode ? String(countryCode).trim().toUpperCase() : null);
        me.syncingCountryField = true;
        try { countryField.value = nextValue } finally { me.syncingCountryField = false }
    }

    /**
     * @summary Projects saved presets from `SavedViews` into compact apply/delete rows in `ControlsContainer`.
     * @protected
     */
    syncSavedPresetsList() {
        let me         = this,
            list       = me.getReference?.('saved-presets-list'),
            savedViews = me.getSavedViewsStore?.();
        if (!list || !savedViews) return;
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
     * @summary Resolves a deep-linked contributor profile once present, executing a single scroll once the grid's
     * committed DOM height can reach the row, or showing the neutral unknown notice once the stream settles.
     * @param {Object}  [options={}]            Resolution options.
     * @param {Boolean} [options.settled=false] True once `Contributors` streaming/loading has finished.
     * @returns {Boolean} True when lookup or scroll resolution completed.
     */
    tryResolvePermalinkUser({settled=false}={}) {
        let me      = this,
            pending = me.pendingPermalinkUser;
        if (!pending?.login) return false;
        let grid          = me.getReference('grid'),
            store         = grid?.store,
            view          = grid?.view,
            profile       = me.getReference('profile-container'),
            tabContainer  = me.getReference('controls-tab-container'),
            viewportCtrl  = me.getViewportController(),
            visibleRecord = pending.record ? (store?.indexOf(pending.record) >= 0 ? pending.record : null) : (store?.get(pending.login) || null),
            record        = pending.record || visibleRecord || store?.allItems?.get(pending.login) || null;
        if (!record) {
            if (!settled) return false;
            let requestedLogin = pending.login;
            me.pendingPermalinkUser = me.selectedRecord = null;
            view?.rowSelectionModel?.deselectAllRows();
            tabContainer && (tabContainer.activeIndex = 1);
            profile?.updateRecord(null);
            profile?.showUnknownUserNotice(requestedLogin);
            viewportCtrl?.setControlsExpanded(true);
            return true
        }
        if (!pending.record) {
            pending.record = me.selectedRecord = record;
            let recordId = visibleRecord && view ? view.getRecordId(visibleRecord) : null;
            recordId != null && view.rowSelectionModel?.selectRow(recordId);
            tabContainer && (tabContainer.activeIndex = 1);
            profile?.updateRecord(record);
            viewportCtrl?.setControlsExpanded(true)
        }
        if (!pending.scroll || !visibleRecord || !view || !store) { me.pendingPermalinkUser = null; return true }
        let activeSorter = store.sorters?.[0],
            isStreaming  = Boolean(store.isLoading || store.isStreaming),
            defaultOrder = !activeSorter || (activeSorter.property === 'totalContributions' && String(activeSorter.direction || 'DESC').toUpperCase() === 'DESC');
        if (isStreaming && !defaultOrder) return false;
        let index = store.indexOf(visibleRecord);
        if (index < 0) { me.pendingPermalinkUser = null; return true }
        if (!view.mounted || !(view.availableHeight > 0)) return false;
        let rowHeight       = grid.rowHeight || 50,
            availableHeight = view.availableHeight,
            extent          = typeof view.getScrollExtent === 'function' ? view.getScrollExtent() : (store.count + 1) * rowHeight,
            centeredTop     = Math.max(0, index * rowHeight - Math.floor(Math.max(0, availableHeight - rowHeight) / 2)),
            targetTop       = Math.min(centeredTop, Math.floor(Math.max(0, extent - availableHeight))),
            bodyVnode       = view.body?.vnode,
            committedHeight = bodyVnode ? (parseFloat(bodyVnode.style?.height) || 0) : extent;
        if (!view.paged && targetTop > Math.floor(Math.max(0, committedHeight - availableHeight))) {
            if (!me.awaitingViewHeight && typeof view.promiseUpdate === 'function') {
                me.awaitingViewHeight = true;
                view.promiseUpdate().then(() => {
                    me.awaitingViewHeight = false;
                    !me.isDestroyed && me.tryResolvePermalinkUser({settled: me.isStoreSettled(me.getReference('grid')?.store)})
                }).catch(() => { me.awaitingViewHeight = false })
            }
            return false
        }
        let recordId = view.getRecordId(visibleRecord);
        me.pendingPermalinkUser = null;
        recordId != null && view.rowSelectionModel?.selectRow(recordId);
        view.scrollToOffset?.(targetTop);
        return true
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
        controller.cancelPendingPermalinkScroll?.();
        controller.activePresetId != null && (controller.activePresetId = null, controller.syncSavedPresetsList?.());
        if (controller.firstFiltering) {
            controller.firstFiltering = false;
            grid.isLoading            = 'Is Loading';
            await controller.timeout(5)
        }
        if (controller.isDestroyed || (controller.presetSequence || 0) > seq || controller.fieldFilterSequences?.[property] !== seq) return;
        if (property === 'watchlist') {
            grid.store.setWatchlistFilter?.(value ? new Set(controller.getSavedViewsStore?.()?.watchlist || []) : null)
        } else if (disabledOnlyFilters.has(property)) {
            grid.store.getFilter(property).disabled = !value
        } else {
            grid.store.getFilter(property).value = value
        }
        grid.isLoading = false
    }

    /**
     * @summary Checks whether a saved preset matches a normalized live view snapshot after mode-aware sort mapping.
     * @param {Object|null} preset    SavedView record or preset object.
     * @param {Object|null} viewState Normalized live view snapshot.
     * @returns {Boolean} True when data mode, sort property/direction, and all filters match identically.
     * @static
     */
    static matchesPresetState(preset, viewState) {
        if (!preset || !viewState) return false;
        let normalized = SavedViews.normalizePreset(preset);
        normalized.sortProperty = GridContainer.mapSortPropertyForDataMode(normalized.sortProperty, normalized.dataMode);
        return SavedViews.areViewStatesEqual(normalized, viewState)
    }
}

export default Neo.setupClass(MainContainerController);
