import CompareService   from './compare/CompareService.mjs';
import Controller       from '../../../node_modules/neo.mjs/src/controller/Component.mjs';
import {getStartTheme}  from '../../../node_modules/neo.mjs/src/util/Theme.mjs';
import PermalinkService from './home/PermalinkService.mjs';
import WindowManager    from '../../../node_modules/neo.mjs/src/manager/Window.mjs';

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
            '/home\\?{*query}'   : 'onHomeRoute',
            'home'               : 'onHomeRoute',
            'home\\?{*query}'    : 'onHomeRoute',
            '/learn'             : 'onLearnRoute',
            '/learn/{*itemId}'   : 'onLearnRoute'
        }
    }

    /**
     * Monotonic sequence counter invalidating stale `setControlsExpanded` timers after rapid toggle clicks.
     * @member {Number} controlsToggleSeq=0
     * @protected
     */
    controlsToggleSeq = 0
    /** @member {Object|null} ecosystemReturnTarget=null */
    ecosystemReturnTarget = null
    /** @member {Function|null} pendingFocusCancel=null */
    pendingFocusCancel = null
    /** @member {String|null} pendingHomeFocusPillRef=null */
    pendingHomeFocusPillRef = null
    /** @member {String|null} returnTriggerId=null */
    returnTriggerId = null

    /**
     * Last Home hash route observed from `HashHistory` so identical programmatic syncs skip no-op IPC calls.
     * @member {String|null} lastHomeRoute=null
     * @protected
     */
    lastHomeRoute = null
    /**
     * Deferred Home permalink payload parsed before the lazy `home/MainContainer` finishes constructing.
     * @member {Object|null} pendingHomePermalink=null
     * @protected
     */
    pendingHomePermalink = null
    /**
     * FIFO queue of Home routes recently sent via {@link #syncHomeRoute} so in-flight worker-to-main
     * hash echoes from earlier keystrokes or clicks never roll back newer live filter state.
     * @member {String[]} pendingSelfHomeRoutes=[]
     * @protected
     */
    pendingSelfHomeRoutes = []

    /**
     * @summary Adds a developer login to the shared head-to-head comparison selection (capped at 5) and syncs the URL when on `/compare`.
     * @param {String} login GitHub login to add.
     * @returns {{added: Boolean, atCapacity: Boolean, logins: String[]}}
     */
    addCompareLogin(login) {
        let me      = this,
            current = me.getState('compareLogins') || [],
            result  = CompareService.addLogin(current, login);

        if (result.added) {
            me.setState('compareLogins', result.logins);

            if (me.isCompareViewActive()) {
                me.syncCompareRoute(result.logins, true)
            }
        }

        return result
    }

    /** @summary Clears pending Home self-echo queue and cached Home route when leaving Home. @protected */
    clearHomeRouteEchoes() {
        let me = this;

        if (me.pendingSelfHomeRoutes) {
            me.pendingSelfHomeRoutes.length = 0
        }

        me.lastHomeRoute = null
    }

    /** @summary Cancels any pending focus wait and clears remembered keyboard filter handoff state. */
    clearKeyboardFilterReturn() {
        let me = this;

        me.pendingFocusCancel?.();
        me.pendingFocusCancel = me.ecosystemReturnTarget = me.pendingHomeFocusPillRef = me.returnTriggerId = null
    }

    /**
     * @summary Returns and clears any pending Home permalink payload queued before `home/MainContainer` mounted.
     * @returns {Object|null}
     */
    consumePendingHomePermalink() {
        let pending = this.pendingHomePermalink;

        this.pendingHomePermalink = null;
        return pending
    }

    /**
     * @summary Cancels pending focus waiters and detaches saved-views store listeners before destruction.
     * @param {...*} args Destroy arguments forwarded to `super.destroy`.
     */
    destroy(...args) {
        let me         = this,
            savedViews = me.getSavedViewsStore?.();

        me.clearKeyboardFilterReturn();
        savedViews?.un?.({
            watchlistChange: me.onWatchlistChange,
            scope          : me
        });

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

    /** @summary Restores keyboard focus onto the remembered Ecosystem Explorer row unless focus moved (`restoreFrom`). @protected */
    async focusEcosystemReturnTarget(target, restoreFrom=null) {
        let me      = this,
            ecoCard = me.getReference('main-content')?.items?.[me.getCardIndex('ecosystem-view', 3)],
            grid    = ecoCard instanceof Neo.component.Base ? ecoCard.getReference(target?.gridRef) : null;

        if (!grid || (!grid.mounted && !await me.waitFor(grid, 'mounted', () => grid.mounted))) {
            return false
        }

        return Boolean(await ecoCard.controller?.focusRecord?.({...target, restoreFrom}))
    }

    /** @summary Focuses the active `/home` filter pill once mounted unless focus already moved (`restoreFrom`). @protected */
    async focusHomeFilterPill(pillRef, restoreFrom=null) {
        let me          = this,
            mainContent = me.getReference('main-content'),
            homeIndex   = me.getCardIndex('home-view', 0),
            homeCard    = mainContent?.items?.[homeIndex];

        if (!(homeCard instanceof Neo.component.Base)) {
            homeCard = mainContent && await me.waitFor(mainContent, 'cardLoaded', () =>
                mainContent.items?.[homeIndex] instanceof Neo.component.Base ? mainContent.items[homeIndex] : null)
        }

        let toolbar = homeCard?.getReference('active-filter-toolbar'),
            pill    = toolbar?.getReference(pillRef);

        if (!pill || (!pill.mounted && !await me.waitFor(pill, 'mounted', () => pill.mounted)) || toolbar.hidden || pill.hidden) {
            return false
        }

        pill.focus({modality: 'keyboard', ...(restoreFrom ? {restoreFrom} : {})});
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
     * @param {String} reference    Card item reference name.
     * @param {Number} [fallback=-1] Fallback index when no matching reference exists.
     * @returns {Number}
     * @protected
     */
    getCardIndex(reference, fallback=-1) {
        let mainCard = this.getReference('main-content'),
            items    = mainCard?.items || [],
            target   = this.getReference(reference),
            index    = target ? items.indexOf(target) : -1;

        if (index < 0) {
            index = items.findIndex(item => item?.reference === reference)
        }

        return index >= 0 ? index : fallback
    }

    /**
     * @summary Resolves the Home view controller once the lazy `home/MainContainer` card has instantiated.
     * @returns {DevIndex.view.home.MainContainerController|null}
     * @protected
     */
    getHomeController() {
        let homeView = this.getReference('main-content')?.items?.[this.getCardIndex('home-view', 0)];

        return homeView?.controller || null
    }

    /**
     * @summary Resolves the shared `DevIndex.store.SavedViews` instance from the Viewport state provider.
     * @returns {DevIndex.store.SavedViews|null} Shared saved-views store or null when unavailable.
     * @protected
     */
    getSavedViewsStore() {
        let component = this.component;

        if (!component?.getStateProvider) {
            return null
        }

        return component.getStateProvider()?.getStore?.('savedViews') || null
    }

    /**
     * @summary Returns `true` while the lazy-loaded Compare card is the active viewport card.
     * @returns {Boolean}
     * @protected
     */
    isCompareViewActive() {
        let index = this.getCardIndex('compare-view');

        return index >= 0 && this.getReference('main-content')?.layout?.activeIndex === index
    }

    /**
     * @summary Returns `true` while the Home leaderboard card is the active viewport card.
     * @returns {Boolean}
     * @protected
     */
    isHomeViewActive() {
        return this.getReference('main-content')?.layout?.activeIndex === this.getCardIndex('home-view', 0)
    }

    /**
     * @summary Activates the lazy-loaded Country & Region Analytics view and disables the home search drawer toggle.
     * @param {Object} params   Route parameters.
     * @param {Object} value    Active hash route value.
     * @param {Object} oldValue Previous hash route value.
     */
    onAnalyticsRoute(params, value, oldValue) {
        let me = this;

        me.clearKeyboardFilterReturn();
        me.clearHomeRouteEchoes();
        me.ensureContributorsLoaded();
        me.getReference('controls-toggle-button').disabled = true;
        me.getReference('main-content').layout.activeIndex = 2;
        me.syncHeaderActiveButton('analytics-button')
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
            current      = me.getState('compareLogins') || [],
            toggleBtn    = me.getReference('controls-toggle-button'),
            mainCard     = me.getReference('main-content'),
            compareIndex = me.getCardIndex('compare-view');

        me.clearKeyboardFilterReturn();
        me.clearHomeRouteEchoes();

        if (hashString.includes('compare=')) {
            let routeLogins = CompareService.parseCompareParam(hashString);

            if (routeLogins.join(',').toLowerCase() !== current.join(',').toLowerCase()) {
                me.setState('compareLogins', routeLogins)
            }
        } else if (current.length > 0 && !hashString.includes('?')) {
            me.syncCompareRoute(current, true)
        }

        me.ensureContributorsLoaded();

        if (toggleBtn) {
            toggleBtn.disabled = true
        }

        if (mainCard?.layout && compareIndex >= 0) {
            mainCard.layout.activeIndex = compareIndex
        }

        me.syncHeaderActiveButton('compare-button')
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
            } else if (PermalinkService.isHomeHash(rawHash) && !rawHash.includes('?')) {
                let bootHome = PermalinkService.parse(ViewportController.getBootSearch(config));

                if (PermalinkService.hasActiveState(bootHome)) {
                    let route = PermalinkService.formatHomeRoute(bootHome);

                    me.pendingHomePermalink = bootHome;
                    me.syncHomeRoute(route, true)
                }
            }
        } else {
            let bootSearch   = ViewportController.getBootSearch(config),
                searchLogins = CompareService.parseCompareParam(bootSearch);

            if (searchLogins.length > 0) {
                me.setState('compareLogins', searchLogins);
                me.defaultHash = CompareService.formatCompareRoute(searchLogins);
                me.syncCompareRoute(searchLogins, true)
            } else {
                let bootHome = PermalinkService.parse(bootSearch);

                if (PermalinkService.hasActiveState(bootHome)) {
                    let route = PermalinkService.formatHomeRoute(bootHome);

                    me.pendingHomePermalink = bootHome;
                    me.defaultHash          = route;
                    me.syncHomeRoute(route, true)
                }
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
        });

        let savedViews = me.getSavedViewsStore?.();

        if (savedViews) {
            savedViews.windowId = me.windowId;
            savedViews.on({
                watchlistChange: me.onWatchlistChange,
                scope          : me
            });
            me.setState('watchlistLogins', savedViews.watchlist.slice());
            savedViews.loadFromStorage()
        }
    }

    /**
     * @summary Toggles the Home Search & Settings drawer when the header toggle button is clicked.
     * @param {Object} data Button click event payload.
     */
    async onControlsToggleButtonClick(data) {
        await this.setControlsExpanded(!data.component.expanded)
    }

    /** @summary Clears row return on pointer click or records keyboard trigger id for `restoreFrom`. */
    onEcosystemNavClick(data) {
        if (ViewportController.isKeyboardActivation(data)) {
            this.returnTriggerId = data.component?.id || null
        } else {
            this.ecosystemReturnTarget = this.returnTriggerId = null
        }
    }

    /**
     * @summary Activates the Ecosystem Explorer card and restores keyboard row focus on keyboard return.
     * @param {Object} params   Route parameters.
     * @param {Object} value    Active hash route value.
     * @param {Object} oldValue Previous hash route value.
     */
    onEcosystemRoute(params, value, oldValue) {
        let me           = this,
            mainContent  = me.getReference('main-content'),
            returnTarget = me.ecosystemReturnTarget,
            restoreFrom  = me.returnTriggerId;

        me.clearKeyboardFilterReturn();
        me.clearHomeRouteEchoes();

        if (returnTarget) {
            restoreFrom = restoreFrom || me.suppressCardDepartureFocus(mainContent)
        }

        me.ensureContributorsLoaded();
        me.getReference('controls-toggle-button').disabled = true;
        mainContent.layout.activeIndex = me.getCardIndex('ecosystem-view', 3);
        me.syncHeaderActiveButton('ecosystem-button');

        if (returnTarget) {
            me.focusEcosystemReturnTarget(returnTarget, restoreFrom)
        }
    }

    /**
     * @summary Activates the Home leaderboard card, focuses the active filter pill on keyboard filter jump,
     * and hydrates or syncs Home permalink query parameters cleanly.
     * @param {Object} params   Route parameters.
     * @param {Object} value    Active hash route value.
     * @param {Object} oldValue Previous hash route value.
     */
    onHomeRoute(params, value, oldValue) {
        let me             = this,
            hashString     = value?.hashString || '',
            selfQueue      = me.pendingSelfHomeRoutes,
            selfEchoIdx    = selfQueue && hashString ? selfQueue.indexOf(hashString) : -1,
            homeController = me.getHomeController();

        if (selfEchoIdx >= 0) {
            selfQueue.splice(0, selfEchoIdx + 1);
            me.lastHomeRoute = hashString || '/home';

            if (homeController) {
                return
            }
        }

        let hasQuery       = hashString.includes('?'),
            previousRoute  = oldValue?.hashString || me.lastHomeRoute || '',
            fromHomeQuery  = Boolean(previousRoute && PermalinkService.isHomeHash(previousRoute) && previousRoute.includes('?')),
            toggleBtn      = me.getReference('controls-toggle-button'),
            mainContent    = me.getReference('main-content'),
            pendingPillRef = me.pendingHomeFocusPillRef,
            restoreFrom    = null;

        me.pendingFocusCancel?.();
        me.pendingFocusCancel      = null;
        me.pendingHomeFocusPillRef = null;
        me.returnTriggerId         = null;

        if (pendingPillRef) {
            restoreFrom = me.suppressCardDepartureFocus(mainContent)
        }

        me.lastHomeRoute = hashString || '/home';

        me.ensureContributorsLoaded();

        if (toggleBtn) {
            toggleBtn.disabled = false
        }

        if (mainContent?.layout) {
            mainContent.layout.activeIndex = me.getCardIndex('home-view', 0)
        }

        me.syncHeaderActiveButton('home-button');

        if (pendingPillRef) {
            me.focusHomeFilterPill(pendingPillRef, restoreFrom)
        }

        if (hasQuery) {
            let parsed         = PermalinkService.parse(hashString),
                canonicalRoute = PermalinkService.formatHomeRoute(parsed);

            if (homeController) {
                let alreadyApplied = homeController.getCurrentPermalinkRoute() === canonicalRoute &&
                    (!parsed.user || homeController.selectedRecord?.login?.toLowerCase() === parsed.user.toLowerCase());

                if (!alreadyApplied) {
                    homeController.applyPermalinkState(parsed)
                }
            } else {
                me.pendingHomePermalink = parsed
            }

            if (hashString && !hashString.startsWith('/')) {
                me.syncHomeRoute(canonicalRoute, true)
            }
        } else {
            if (me.pendingHomePermalink) {
                if (homeController) {
                    homeController.applyPermalinkState(me.consumePendingHomePermalink())
                }

                return
            }

            if (hashString && !hashString.startsWith('/')) {
                me.syncHomeRoute('/home', true)
            }

            if (homeController) {
                if (fromHomeQuery) {
                    homeController.applyPermalinkState(PermalinkService.normalizeState())
                } else {
                    homeController.syncFromActiveStore()
                }
            }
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

        me.clearKeyboardFilterReturn();
        me.clearHomeRouteEchoes();
        me.getReference('controls-toggle-button').disabled = true;
        me.getReference('main-content').layout.activeIndex = 1;
        me.syncHeaderActiveButton('learn-button')
    }

    /**
     * @summary Navigates to the Head-to-Head Compare view with the currently selected logins encoded in the URL.
     */
    onOpenCompareView() {
        let me      = this,
            current = me.getState('compareLogins') || [];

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
     * @summary Mirrors `SavedViews` watchlist updates into `ViewportStateProvider` so inline and popped-out views react immediately.
     * @param {Object}   data           Watchlist change payload.
     * @param {String[]} data.watchlist Updated normalized watchlist logins.
     * @protected
     */
    onWatchlistChange(data) {
        let watchlist = Array.isArray(data?.watchlist) ? data.watchlist.slice() : [];

        this.setState('watchlistLogins', watchlist)
    }

    /** @summary Stores keyboard filter handoff and return-row metadata before navigating from `/ecosystem` to `/home`. */
    prepareKeyboardFilterReturn({dataField, gridRef, pillRef, recordKey}) {
        this.ecosystemReturnTarget   = {dataField, gridRef, recordKey};
        this.pendingHomeFocusPillRef = pillRef
    }

    /**
     * @summary Removes a developer login from the shared comparison selection and updates the URL if `/compare` is active.
     * @param {String} login GitHub login to remove.
     * @returns {String[]}
     */
    removeCompareLogin(login) {
        let me      = this,
            current = me.getState('compareLogins') || [],
            next    = CompareService.removeLogin(current, login);

        if (next.length !== current.length) {
            me.setState('compareLogins', next);

            if (me.isCompareViewActive()) {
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

        if (me.isCompareViewActive()) {
            me.syncCompareRoute(next, true)
        }

        return next
    }

    /**
     * @summary Expands or collapses the Home Search & Settings drawer while keeping header button ARIA state
     * and grid right-margin compensation synchronized.
     * @param {Boolean} expanded True to expand the drawer, false to collapse it.
     * @returns {Promise<void>}
     */
    async setControlsExpanded(expanded) {
        let me          = this,
            button      = me.getReference('controls-toggle-button'),
            controls    = me.getReference('controls'),
            gridWrapper = me.getReference('grid-wrapper'),
            next        = Boolean(expanded);

        if (!controls) {
            return
        }

        if (Boolean(button?.expanded) === next && Boolean(controls.cls?.includes('neo-expanded')) === next) {
            return
        }

        let seq = (me.controlsToggleSeq || 0) + 1;

        me.controlsToggleSeq = seq;

        if (button) {
            button.expanded = next;
            button.changeVdomRootKey('aria-expanded', String(next))
        }

        controls.toggleCls('neo-expanded', next);

        await me.timeout(next ? 250 : 0);

        if (
            !me.isDestroyed &&
            me.controlsToggleSeq === seq &&
            gridWrapper &&
            !gridWrapper.isDestroyed &&
            Boolean(controls.cls?.includes('neo-expanded')) === next &&
            (!button || Boolean(button.expanded) === next)
        ) {
            gridWrapper.toggleCls('neo-extend-margin-right', next)
        }
    }

    /**
     * @param {String}  theme                Target Neo theme name.
     * @param {Boolean} [updateStorage=true] Whether to persist the selection to LocalStorage.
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

    /** @summary Clears `focusEnterData` on the departing card subtree until Card layout exposes a departure-focus option. @protected */
    suppressCardDepartureFocus(mainContent) {
        let card = Neo.isNumber(mainContent?.layout?.activeIndex) ? mainContent.items?.[mainContent.layout.activeIndex] : null;

        if (!(card instanceof Neo.component.Base)) {
            return null
        }

        for (let stack = [card]; stack.length;) {
            let node = stack.pop();
            if (node?.focusEnterData) node.focusEnterData = null;
            if (Array.isArray(node?.items)) stack.push(...node.items)
        }

        return card.id || null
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
     * @summary Syncs the browser hash route to a canonical `/home` or `/home?...` permalink.
     * @param {String}  route          Canonical Home route returned by {@link PermalinkService.formatHomeRoute}.
     * @param {Boolean} [replace=true] When `true`, replaces the current history entry instead of pushing.
     */
    syncHomeRoute(route, replace=true) {
        let me    = this,
            value = route || '/home',
            last  = me.pendingSelfHomeRoutes?.at(-1) ?? me.lastHomeRoute;

        if (last === value) {
            return
        }

        me.pendingSelfHomeRoutes?.push(value);

        Neo.Main?.setRoute?.({
            replace,
            value,
            windowId: me.windowId
        })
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
            current = me.getState('compareLogins') || [];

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
     * @summary Toggles a contributor login in or out of the persistent local watchlist.
     * @param {String} login GitHub login to bookmark or unbookmark.
     * @returns {{bookmarked: Boolean, login: String, watchlist: String[]}|null} Updated watchlist toggle result or null when unavailable.
     */
    toggleWatchlistLogin(login) {
        let savedViews = this.getSavedViewsStore?.();

        if (!savedViews) {
            return null
        }

        return savedViews.toggleBookmark(login)
    }

    /** @summary Waits for `target`'s `eventName` until `resolveValue()` is truthy, or resolves `null` on cancellation. @protected */
    waitFor(target, eventName, resolveValue) {
        let me      = this,
            current = !me.isDestroyed && resolveValue();

        if (current) {
            return Promise.resolve(current)
        }

        return new Promise(resolve => {
            let finish  = value => {
                    target?.un?.(eventName, onEvent, me);
                    if (me.pendingFocusCancel === cancel) me.pendingFocusCancel = null;
                    resolve(value)
                },
                cancel  = () => finish(null),
                onEvent = () => {
                    let value = !me.isDestroyed && resolveValue();
                    if (value) finish(value)
                };

            me.pendingFocusCancel?.();
            me.pendingFocusCancel = cancel;
            target.on(eventName, onEvent, me)
        })
    }

    /** @summary Identifies keyboard button activations (`detail === 0`, no pointer device) versus mouse/touch clicks. @static */
    static isKeyboardActivation(eventData) {
        return Boolean(eventData && eventData.detail === 0 && !eventData.pointerType)
    }
}

export default Neo.setupClass(ViewportController);
