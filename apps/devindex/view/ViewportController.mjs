import CompareService  from './compare/CompareService.mjs';
import Controller      from '../../../node_modules/neo.mjs/src/controller/Component.mjs';
import {getStartTheme} from '../../../node_modules/neo.mjs/src/util/Theme.mjs';
import WindowManager   from '../../../node_modules/neo.mjs/src/manager/Window.mjs';

/**
 * @summary Manages DevIndex viewport routing, head-to-head comparison selection state, persisted preferences, and theme transitions.
 * @class DevIndex.view.ViewportController
 * @extends Neo.controller.Component
 */
class ViewportController extends Controller {
    static config = {
        /**
         * @member {String} className='DevIndex.view.ViewportController'
         * @protected
         */
        className: 'DevIndex.view.ViewportController',
        /**
         * @member {String} defaultHash='/home'
         */
        defaultHash: '/home',
        /**
         * @member {Object} routes
         */
        routes: {
            '/analytics'         : 'onAnalyticsRoute',
            '/compare'           : 'onCompareRoute',
            '/compare\\?{*query}': 'onCompareRoute',
            '/ecosystem'         : 'onEcosystemRoute',
            '/home'              : 'onHomeRoute',
            '/learn'             : 'onLearnRoute',
            '/learn/{*itemId}'   : 'onLearnRoute'
        }
    }

    /**
     * Remembered Ecosystem Explorer row target to refocus on keyboard return to `/ecosystem`.
     * @member {Object|null} ecosystemReturnTarget=null
     * @protected
     */
    ecosystemReturnTarget = null
    /**
     * Monotonic token invalidating earlier async card-load / mount focus waiters when routes change.
     * @member {Number} focusNavigationToken=0
     * @protected
     */
    focusNavigationToken = 0
    /**
     * Active cleanup callback detaching any pending `cardLoaded` or `mounted` listener.
     * @member {Function|null} pendingFocusCleanup=null
     * @protected
     */
    pendingFocusCleanup = null
    /**
     * ActiveFilterToolbar pill reference awaiting keyboard focus when `/home` mounts.
     * @member {String|null} pendingHomeFocusPillRef=null
     * @protected
     */
    pendingHomeFocusPillRef = null

    /**
     * @summary Adds a developer login to the shared head-to-head comparison selection (capped at 5) and syncs the URL when on `/compare`.
     * @param {String} login GitHub login to add.
     * @returns {{added: Boolean, atCapacity: Boolean, logins: String[]}}
     */
    addCompareLogin(login) {
        let me      = this,
            current = me.getState?.('compareLogins') || [],
            result  = CompareService.addLogin(current, login);

        if (result.added) {
            me.setState('compareLogins', result.logins);

            if (me.isCompareViewActive?.()) {
                me.syncCompareRoute(result.logins, true)
            }
        }

        return result
    }

    /**
     * @summary Detaches any pending card-load or mount listener registered for an earlier keyboard focus transition.
     * @protected
     */
    cancelPendingFocusWait() {
        let me = this;

        me.pendingFocusCleanup?.();
        me.pendingFocusCleanup = null
    }

    /**
     * @summary Clears remembered keyboard filter handoff and Ecosystem Explorer return focus state.
     */
    clearKeyboardFilterReturn() {
        let me = this;

        me.ecosystemReturnTarget   = null;
        me.pendingHomeFocusPillRef = null
    }

    /**
     * @summary Cleans up pending focus waiters before controller destruction.
     * @param {...*} args Destroy arguments forwarded to `super.destroy`.
     */
    destroy(...args) {
        this.cancelPendingFocusWait();
        super.destroy(...args)
    }

    /**
     * @summary Lazily triggers loading the shared `contributors` store the first time a data-consuming route activates.
     * @protected
     */
    ensureContributorsLoaded() {
        let store = this.getStateProvider?.()?.getStore?.('contributors');

        if (store && !store.isLoaded && !store.isLoading && !store.isStreaming && store.count === 0) {
            store.load()
        }
    }

    /**
     * @summary Waits until the Ecosystem Explorer card and target grid are mounted, then restores keyboard focus onto
     * the previously chosen organization or repository button.
     * @param {Object} data           Focus restoration descriptor.
     * @param {Number} data.requestId Monotonic focus-navigation token guarding against stale transitions.
     * @param {Object} data.target    Remembered `{dataField, gridRef, recordKey}` return target.
     * @returns {Promise<Boolean>} True when focus was handed to the remembered grid row trigger.
     * @protected
     */
    async focusEcosystemReturnTarget({requestId, target}) {
        let me          = this,
            mainContent = me.getReference('main-content'),
            ecoCard     = mainContent?.items?.[3];

        if (!mainContent || !target || me.isDestroyed || me.focusNavigationToken !== requestId) {
            return false
        }

        if (!(ecoCard instanceof Neo.component.Base)) {
            ecoCard = await me.waitForCardLoaded({container: mainContent, index: 3, requestId});

            if (!ecoCard || me.isDestroyed || me.focusNavigationToken !== requestId) {
                return false
            }
        }

        let grid = ecoCard.getReference(target.gridRef);

        if (!grid) {
            return false
        }

        if (!grid.mounted) {
            let mounted = await me.waitForComponentMounted({component: grid, requestId});

            if (!mounted || me.isDestroyed || me.focusNavigationToken !== requestId) {
                return false
            }
        }

        return Boolean(await ecoCard.controller?.focusRecord?.(target))
    }

    /**
     * @summary Waits until `/home` and the active filter pill are mounted and visible, then focuses the pill with
     * keyboard modality so a second Enter/Space clears the filter instead of activating an unrelated header link.
     * @param {Object} data           Focus handoff descriptor.
     * @param {String} data.pillRef   Reference of the active pill (`'organization-filter-pill'` or `'top-repo-filter-pill'`).
     * @param {Number} data.requestId Monotonic focus-navigation token guarding against stale transitions.
     * @returns {Promise<Boolean>} True when keyboard focus landed on the active filter pill.
     * @protected
     */
    async focusHomeFilterPill({pillRef, requestId}) {
        let me          = this,
            mainContent = me.getReference('main-content'),
            homeCard    = mainContent?.items?.[0];

        if (!mainContent || !pillRef || me.isDestroyed || me.focusNavigationToken !== requestId) {
            return false
        }

        if (!(homeCard instanceof Neo.component.Base)) {
            homeCard = await me.waitForCardLoaded({container: mainContent, index: 0, requestId});

            if (!homeCard || me.isDestroyed || me.focusNavigationToken !== requestId) {
                return false
            }
        }

        let toolbar = homeCard.getReference('active-filter-toolbar'),
            pill    = toolbar?.getReference(pillRef);

        if (!toolbar || !pill) {
            return false
        }

        if (!pill.mounted) {
            let mounted = await me.waitForComponentMounted({component: pill, requestId});

            if (!mounted || me.isDestroyed || me.focusNavigationToken !== requestId) {
                return false
            }
        }

        if (toolbar.hidden || pill.hidden || !pill.mounted) {
            return false
        }

        pill.focus({modality: 'keyboard'});
        return true
    }

    /**
     * @summary Extracts the initial route hash from `config.hash` or `config.url.href` (`Manager` never populates `url.hash`).
     * @param {Object} config Resolved window or global `Neo.config`.
     * @returns {String} Normalized hash string starting with `#`, or `''` when no hash is present.
     * @protected
     * @static
     */
    static getBootHash(config) {
        let hashString = config?.hash?.hashString;

        if (hashString) {
            return hashString.startsWith('#') ? hashString : `#${hashString}`
        }

        let href = config?.url?.href;

        if (href) {
            try {
                return new URL(href, config.url.base || undefined).hash || ''
            } catch {
                let hashIdx = href.indexOf('#');

                return hashIdx >= 0 && hashIdx < href.length - 1 ? href.slice(hashIdx) : ''
            }
        }

        return ''
    }

    /**
     * @summary Extracts the boot query string from `config.url.search` or `config.url.href`.
     * @param {Object} config Resolved window or global `Neo.config`.
     * @returns {String}
     * @protected
     * @static
     */
    static getBootSearch(config) {
        if (config?.url?.search) {
            return config.url.search
        }

        let href = config?.url?.href;

        if (href) {
            try {
                return new URL(href, config.url.base || undefined).search || ''
            } catch {
                return ''
            }
        }

        return ''
    }

    /**
     * @summary Resolves a `main-content` card's index by component reference (both before and after lazy load).
     * @param {String} reference Card item reference name.
     * @returns {Number}
     * @protected
     */
    getCardIndex(reference) {
        let mainCard = this.getReference?.('main-content'),
            items    = mainCard?.items || [],
            target   = this.getReference?.(reference),
            index    = target ? items.indexOf(target) : -1;

        return index >= 0 ? index : items.findIndex(item => item?.reference === reference)
    }

    /**
     * @summary Returns `true` while the lazy-loaded Compare card is the active viewport card.
     * @returns {Boolean}
     * @protected
     */
    isCompareViewActive() {
        let index = this.getCardIndex('compare-view');

        return index >= 0 && this.getReference?.('main-content')?.layout?.activeIndex === index
    }

    /**
     * @summary Activates the lazy-loaded Country & Region Analytics view and disables the home search drawer toggle.
     * @param {Object} params   Route parameters.
     * @param {Object} value    Active hash route value.
     * @param {Object} oldValue Previous hash route value.
     */
    onAnalyticsRoute(params, value, oldValue) {
        let me = this;

        me.clearKeyboardFilterReturn?.();
        me.cancelPendingFocusWait?.();
        me.focusNavigationToken = (me.focusNavigationToken || 0) + 1;

        me.ensureContributorsLoaded();
        me.getReference('controls-toggle-button').disabled = true;
        me.getReference('main-content').layout.activeIndex = 2;
        me.syncHeaderActiveButton?.('analytics-button')
    }

    /**
     * @summary Clears all selected comparison logins and strips the `?compare=` query if the Compare view is active.
     */
    onClearCompare() {
        this.setCompareLogins([])
    }

    /**
     * @summary Activates the lazy-loaded Head-to-Head Compare view, hydrates any `?compare=` logins from the
     * hash route, and ensures the shared `contributors` store is loaded.
     * @param {Object} params   Parsed route parameters.
     * @param {Object} value    Active hash history entry.
     * @param {Object} oldValue Previous hash history entry.
     */
    onCompareRoute(params, value, oldValue) {
        let me           = this,
            hashString   = value?.hashString || '',
            current      = me.getState?.('compareLogins') || [],
            toggleBtn    = me.getReference('controls-toggle-button'),
            mainCard     = me.getReference('main-content'),
            compareIndex = me.getCardIndex('compare-view');

        me.clearKeyboardFilterReturn?.();
        me.cancelPendingFocusWait?.();
        me.focusNavigationToken = (me.focusNavigationToken || 0) + 1;

        if (hashString.includes('compare=')) {
            let routeLogins = CompareService.parseCompareParam(hashString);

            if (routeLogins.join(',').toLowerCase() !== current.join(',').toLowerCase()) {
                me.setState?.('compareLogins', routeLogins)
            }
        } else if (current.length > 0 && !hashString.includes('?')) {
            me.syncCompareRoute?.(current, true)
        }

        me.ensureContributorsLoaded();

        if (toggleBtn) {
            toggleBtn.disabled = true
        }

        if (mainCard?.layout && compareIndex >= 0) {
            mainCard.layout.activeIndex = compareIndex
        }

        me.syncHeaderActiveButton?.('compare-button')
    }

    /**
     * @summary Syncs the viewport and theme toggle with the App worker's resolved start theme without writing back to
     * storage, imports `?compare=` into the hash route once on boot only when no hash is present, and restores saved
     * visual preferences.
     */
    onComponentConstructed() {
        super.onComponentConstructed();

        let me         = this,
            config     = Neo.windowConfigs?.[me.windowId] || Neo.config,
            startTheme = me.component.getTheme?.() || getStartTheme(config),
            rawHash    = ViewportController.getBootHash(config);

        if (startTheme) {
            me.setTheme(startTheme, false)
        }

        if (rawHash) {
            if (/^#?\/compare\b/i.test(rawHash) && rawHash.includes('compare=')) {
                let hashLogins = CompareService.parseCompareParam(rawHash);

                if (hashLogins.length > 0) {
                    me.setState('compareLogins', hashLogins)
                }
            }
        } else {
            let searchLogins = CompareService.parseCompareParam(ViewportController.getBootSearch(config));

            if (searchLogins.length > 0) {
                me.setState('compareLogins', searchLogins);
                me.defaultHash = CompareService.formatCompareRoute(searchLogins);
                me.syncCompareRoute?.(searchLogins, true)
            }
        }

        Neo.main.addon.LocalStorage.readLocalStorageItem({
            key     : ['devindexSlowHeaderVisuals', 'devindexAnimateGridVisuals'],
            windowId: me.windowId
        }).then(({value}) => {
            if (value.devindexSlowHeaderVisuals !== null) {
                me.setState('slowHeaderVisuals', value.devindexSlowHeaderVisuals === 'true')
            }

            if (value.devindexAnimateGridVisuals !== null) {
                me.setState('animateGridVisuals', value.devindexAnimateGridVisuals === 'true')
            }
        })
    }

    /**
     * @summary Toggles the Search & Settings drawer on the Home view and updates its ARIA expanded state.
     * @param {Object} data Click event payload carrying the toggle button component.
     */
    async onControlsToggleButtonClick(data) {
        let me          = this,
            button      = data.component,
            controls    = me.getReference('controls'),
            gridWrapper = me.getReference('grid-wrapper');

        button.expanded = !button.expanded;
        button.changeVdomRootKey('aria-expanded', String(Boolean(button.expanded)));

        controls.toggleCls('neo-expanded');

        await me.timeout(button.expanded ? 250 : 0);

        gridWrapper.toggleCls('neo-extend-margin-right');
    }

    /**
     * @summary Suppresses remembered keyboard row focus restoration when the user navigates to `/ecosystem` via a
     * pointer click rather than keyboard activation.
     * @param {Object} data Button click event payload from `HeaderToolbar` or `ActiveFilterToolbar`.
     */
    onEcosystemNavClick(data) {
        if (!ViewportController.isKeyboardActivation(data)) {
            this.ecosystemReturnTarget = null
        }
    }

    /**
     * @summary Activates the Ecosystem Explorer card, ensures the shared Contributors store is loaded, and restores
     * keyboard focus to the previously selected row when returning from a keyboard filter jump.
     * @param {Object} params   Route parameters.
     * @param {Object} value    Active hash route value.
     * @param {Object} oldValue Previous hash route value.
     */
    onEcosystemRoute(params, value, oldValue) {
        let me           = this,
            mainContent  = me.getReference('main-content'),
            returnTarget = me.ecosystemReturnTarget,
            requestId;

        me.pendingHomeFocusPillRef = null;
        me.ecosystemReturnTarget   = null;
        me.cancelPendingFocusWait?.();
        requestId = me.focusNavigationToken = (me.focusNavigationToken || 0) + 1;

        if (returnTarget) {
            me.suppressCardDepartureFocus?.(mainContent)
        }

        me.ensureContributorsLoaded();
        me.getReference('controls-toggle-button').disabled = true;
        mainContent.layout.activeIndex = 3;
        me.syncHeaderActiveButton?.('ecosystem-button');

        if (returnTarget) {
            me.focusEcosystemReturnTarget?.({requestId, target: returnTarget})
        }
    }

    /**
     * @summary Activates the Home leaderboard card, ensures the shared Contributors store is loaded, and moves
     * keyboard focus to the active filter pill when arriving from a keyboard filter jump.
     * @param {Object} params   Route parameters.
     * @param {Object} value    Active hash route value.
     * @param {Object} oldValue Previous hash route value.
     */
    onHomeRoute(params, value, oldValue) {
        let me             = this,
            mainContent    = me.getReference('main-content'),
            pendingPillRef = me.pendingHomeFocusPillRef,
            requestId;

        me.pendingHomeFocusPillRef = null;
        me.cancelPendingFocusWait?.();
        requestId = me.focusNavigationToken = (me.focusNavigationToken || 0) + 1;

        if (pendingPillRef) {
            me.suppressCardDepartureFocus?.(mainContent)
        }

        me.ensureContributorsLoaded();
        me.getReference('controls-toggle-button').disabled = false;
        mainContent.layout.activeIndex = 0;
        me.syncHeaderActiveButton?.('home-button');

        if (pendingPillRef) {
            me.focusHomeFilterPill?.({pillRef: pendingPillRef, requestId})
        }
    }

    /**
     * @summary Activates the Learn documentation card.
     * @param {Object} params   Route parameters.
     * @param {Object} value    Active hash route value.
     * @param {Object} oldValue Previous hash route value.
     */
    onLearnRoute(params, value, oldValue) {
        let me = this;

        me.clearKeyboardFilterReturn?.();
        me.cancelPendingFocusWait?.();
        me.focusNavigationToken = (me.focusNavigationToken || 0) + 1;

        me.getReference('controls-toggle-button').disabled = true;
        me.getReference('main-content').layout.activeIndex = 1;
        me.syncHeaderActiveButton?.('learn-button')
    }

    /**
     * @summary Navigates to the Head-to-Head Compare view with the currently selected logins encoded in the URL.
     */
    onOpenCompareView() {
        let me      = this,
            current = me.getState?.('compareLogins') || [];

        me.syncCompareRoute(current, false)
    }

    /**
     * @summary Removes the contributor associated with a Compare tray chip or Compare card remove button.
     * @param {Object} data Button click event payload carrying `component.compareLogin`.
     */
    onRemoveCompareChip(data) {
        let login = data?.component?.compareLogin;

        if (login) {
            this.removeCompareLogin(login)
        }
    }

    /**
     * @summary Loads the opposite theme on demand and switches to it via `WindowManager.startReveal()`.
     * @param {Object} [data] Click event payload providing optional `detail`, `clientX`, and `clientY` reveal coordinates.
     */
    async onSwitchTheme(data) {
        let me         = this,
            viewport   = me.component,
            config     = Neo.windowConfigs?.[me.windowId] || Neo.config,
            oldTheme   = viewport.getTheme?.() || viewport.theme || getStartTheme(config) || 'neo-theme-neo-dark',
            newTheme   = oldTheme === 'neo-theme-neo-light' ? 'neo-theme-neo-dark' : 'neo-theme-neo-light',
            hasPointer = Boolean(data && data.detail !== 0 && data.clientX != null && data.clientY != null),
            loaded     = true,
            request;

        if (config.themes?.length && !config.themes.includes(newTheme)) {
            return
        }

        request = me.themeRequest = (me.themeRequest || 0) + 1;

        if (viewport.loadTheme) {
            try {
                loaded = await viewport.loadTheme(newTheme)
            } catch {
                return
            }
        }

        if (!loaded || me.isDestroyed || me.themeRequest !== request) {
            return
        }

        try {
            await WindowManager.startReveal({
                delay   : 100,
                windowId: me.windowId,
                ...(hasPointer ? {x: data.clientX, y: data.clientY} : {})
            })
        } catch {}

        if (!me.isDestroyed && me.themeRequest === request) {
            me.setTheme(newTheme)
        }
    }

    /**
     * @summary Records keyboard filter handoff state before navigating from `/ecosystem` to `/home` so focus moves to
     * the active filter pill and returns to the chosen grid record when navigating back.
     * @param {Object} data           Keyboard return metadata.
     * @param {String} data.dataField Grid column `dataField` holding the trigger button (`'login'` or `'slug'`).
     * @param {String} data.gridRef   Grid reference (`'organizations-grid'` or `'repositories-grid'`).
     * @param {String} data.pillRef   Target `ActiveFilterToolbar` pill reference on `/home`.
     * @param {String} data.recordKey Stable record key in the ecosystem store.
     */
    prepareKeyboardFilterReturn({dataField, gridRef, pillRef, recordKey}) {
        let me = this;

        me.ecosystemReturnTarget   = {dataField, gridRef, recordKey};
        me.pendingHomeFocusPillRef = pillRef
    }

    /**
     * @summary Removes a developer login from the shared comparison selection and updates the URL if `/compare` is active.
     * @param {String} login GitHub login to remove.
     * @returns {String[]}
     */
    removeCompareLogin(login) {
        let me      = this,
            current = me.getState?.('compareLogins') || [],
            next    = CompareService.removeLogin(current, login);

        if (next.length !== current.length) {
            me.setState('compareLogins', next);

            if (me.isCompareViewActive?.()) {
                me.syncCompareRoute(next, true)
            }
        }

        return next
    }

    /**
     * @summary Replaces the active comparison login list and syncs the URL hash when `/compare` is active.
     * @param {String[]} logins Normalized list of compared GitHub logins.
     * @returns {String[]}
     */
    setCompareLogins(logins) {
        let me   = this,
            next = CompareService.parseCompareParam(Array.isArray(logins) ? logins.join(',') : '');

        me.setState('compareLogins', next);

        if (me.isCompareViewActive?.()) {
            me.syncCompareRoute(next, true)
        }

        return next
    }

    /**
     * @summary Applies the active viewport theme, updates the theme toggle button, and optionally persists the choice.
     * @param {String}  theme               Target Neo theme class name.
     * @param {Boolean} [updateStorage=true] True to persist the selection in local storage.
     */
    setTheme(theme, updateStorage=true) {
        let me      = this,
            btn     = me.getReference('theme-switch-button'),
            iconCls = theme === 'neo-theme-neo-dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';

        me.component.theme = theme;

        if (btn) {
            btn.set({
                ariaLabel: theme === 'neo-theme-neo-dark' ? 'Switch to light theme' : 'Switch to dark theme',
                iconCls
            })
        }

        if (updateStorage) {
            Neo.main.addon.LocalStorage.updateLocalStorageItem({
                key     : 'devindexTheme',
                value   : theme,
                windowId: me.windowId
            })
        }
    }

    /**
     * @summary Clears stale `focusEnterData` on the currently active card before an intentional keyboard route switch
     * so unmounting the card does not bounce focus back to a previously tabbed header link.
     * @param {Neo.container.Base|null} mainContent Card layout container switching views.
     * @protected
     */
    suppressCardDepartureFocus(mainContent) {
        let activeIndex = mainContent?.layout?.activeIndex,
            currentCard = Neo.isNumber(activeIndex) ? mainContent.items?.[activeIndex] : null;

        if (currentCard instanceof Neo.component.Base) {
            if ('suppressDepartureFocusReturn' in currentCard) {
                currentCard.suppressDepartureFocusReturn = true
            }

            ViewportController.clearSubtreeFocusEnterData(currentCard)
        }
    }

    /**
     * @summary Syncs the browser hash route to `/compare?compare=...` for the provided login list.
     * @param {String[]} logins         Ordered list of compared logins.
     * @param {Boolean}  [replace=true] When `true`, replaces the current history entry instead of pushing.
     */
    syncCompareRoute(logins, replace=true) {
        Neo.Main?.setRoute?.({
            replace,
            value   : CompareService.formatCompareRoute(logins),
            windowId: this.windowId
        })
    }

    /**
     * @summary Highlights the header navigation link corresponding to the active top-level route.
     * @param {String} reference Reference name of the active header navigation button.
     * @protected
     */
    syncHeaderActiveButton(reference) {
        let me     = this,
            header = me.getReference('header-toolbar'),
            button = me.getReference(reference);

        if (header) {
            header.activeId = button?.id || null
        }
    }

    /**
     * @summary Toggles `login` in or out of the shared comparison selection.
     * @param {String} login GitHub login to toggle.
     * @returns {{added: Boolean, atCapacity: Boolean, logins: String[], removed: Boolean}}
     */
    toggleCompareLogin(login) {
        let me      = this,
            cleaned = CompareService.normalizeLogin(login),
            lower   = cleaned.toLowerCase(),
            current = me.getState?.('compareLogins') || [];

        if (!lower) {
            return {added: false, atCapacity: false, logins: current, removed: false}
        }

        if (current.some(item => item.toLowerCase() === lower)) {
            return {
                added     : false,
                atCapacity: false,
                logins    : me.removeCompareLogin(cleaned),
                removed   : true
            }
        }

        return {
            ...me.addCompareLogin(cleaned),
            removed: false
        }
    }

    /**
     * @summary Resolves once the lazy card at `index` inside `container` finishes loading, or `null` if superseded.
     * @param {Object}             data           Wait descriptor.
     * @param {Neo.container.Base} data.container Card container whose item is loading.
     * @param {Number}             data.index     Target card index.
     * @param {Number}             data.requestId Monotonic focus-navigation token guarding against stale transitions.
     * @returns {Promise<Neo.component.Base|null>} Instantiated card component or null when cancelled.
     * @protected
     */
    waitForCardLoaded({container, index, requestId}) {
        let me   = this,
            item = container?.items?.[index];

        if (item instanceof Neo.component.Base) {
            return Promise.resolve(item)
        }

        return new Promise(resolve => {
            let cleanup, onCardLoaded;

            cleanup = () => {
                container?.un?.('cardLoaded', onCardLoaded, me);

                if (me.pendingFocusCleanup === cleanup) {
                    me.pendingFocusCleanup = null
                }

                resolve(null)
            };

            onCardLoaded = () => {
                let loaded = container?.items?.[index];

                if (loaded instanceof Neo.component.Base) {
                    container.un('cardLoaded', onCardLoaded, me);

                    if (me.pendingFocusCleanup === cleanup) {
                        me.pendingFocusCleanup = null
                    }

                    resolve(me.focusNavigationToken === requestId ? loaded : null)
                }
            };

            me.cancelPendingFocusWait();
            me.pendingFocusCleanup = cleanup;
            container.on('cardLoaded', onCardLoaded, me)
        })
    }

    /**
     * @summary Resolves once `component` fires `mounted` (or immediately if already mounted), returning `false` if superseded.
     * @param {Object}             data           Wait descriptor.
     * @param {Neo.component.Base} data.component Target component awaiting DOM mount.
     * @param {Number}             data.requestId Monotonic focus-navigation token guarding against stale transitions.
     * @returns {Promise<Boolean>} True when the component is mounted and this request is still active.
     * @protected
     */
    waitForComponentMounted({component, requestId}) {
        let me = this;

        if (!component) {
            return Promise.resolve(false)
        }

        if (component.mounted) {
            return Promise.resolve(me.focusNavigationToken === requestId)
        }

        return new Promise(resolve => {
            let cleanup, onMounted;

            cleanup = () => {
                component.un?.('mounted', onMounted, me);

                if (me.pendingFocusCleanup === cleanup) {
                    me.pendingFocusCleanup = null
                }

                resolve(false)
            };

            onMounted = () => {
                component.un?.('mounted', onMounted, me);

                if (me.pendingFocusCleanup === cleanup) {
                    me.pendingFocusCleanup = null
                }

                resolve(!me.isDestroyed && me.focusNavigationToken === requestId && Boolean(component.mounted))
            };

            me.cancelPendingFocusWait();
            me.pendingFocusCleanup = cleanup;
            component.on('mounted', onMounted, me)
        })
    }

    /**
     * @summary Clears `focusEnterData` across `component` and its descendant items to avoid stale departure focus return.
     * @param {Neo.component.Base|Object|null} component Root component whose subtree metadata should be cleared.
     * @static
     */
    static clearSubtreeFocusEnterData(component) {
        if (!component || typeof component !== 'object') {
            return
        }

        if (component.focusEnterData) {
            component.focusEnterData = null
        }

        let {items} = component,
            i       = 0,
            len     = Array.isArray(items) ? items.length : 0;

        for (; i < len; i++) {
            ViewportController.clearSubtreeFocusEnterData(items[i])
        }
    }

    /**
     * @summary Identifies keyboard-initiated button activations (`detail === 0` with no pointer device) versus mouse/touch clicks.
     * @param {Object|null} eventData Serialized DOM click event payload.
     * @returns {Boolean} True when the click originated from keyboard activation.
     * @static
     */
    static isKeyboardActivation(eventData) {
        return Boolean(eventData && eventData.detail === 0 && !eventData.pointerType)
    }
}

export default Neo.setupClass(ViewportController);
