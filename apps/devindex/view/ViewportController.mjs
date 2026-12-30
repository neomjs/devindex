import Controller      from '../../../node_modules/neo.mjs/src/controller/Component.mjs';
import {getStartTheme} from '../../../node_modules/neo.mjs/src/util/Theme.mjs';
import WindowManager   from '../../../node_modules/neo.mjs/src/manager/Window.mjs';

/**
 * @summary Manages DevIndex viewport routing, persisted preferences, and theme transitions.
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
            '/analytics'      : 'onAnalyticsRoute',
            '/home'           : 'onHomeRoute',
            '/learn'          : 'onLearnRoute',
            '/learn/{*itemId}': 'onLearnRoute'
        }
    }

    /**
     * @summary Syncs the viewport and theme toggle with the App worker's resolved start theme without writing back to
     * storage, then restores the saved visual preferences.
     */
    onComponentConstructed() {
        super.onComponentConstructed();

        let me         = this,
            config     = Neo.windowConfigs?.[me.windowId] || Neo.config,
            startTheme = me.component.getTheme?.() || getStartTheme(config);

        if (startTheme) {
            me.setTheme(startTheme, false)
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
     * @summary Activates the lazy-loaded Country & Region Analytics view and disables the home search drawer toggle.
     * @param {Object} params
     * @param {Object} value
     * @param {Object} oldValue
     */
    onAnalyticsRoute(params, value, oldValue) {
        this.ensureContributorsLoaded();
        this.getReference('controls-toggle-button').disabled = true;
        this.getReference('main-content').layout.activeIndex = 2
    }

    /**
     * @param {Object} data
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
     * @param {Object} params
     * @param {Object} value
     * @param {Object} oldValue
     */
    onHomeRoute(params, value, oldValue) {
        this.ensureContributorsLoaded();
        this.getReference('controls-toggle-button').disabled = false;
        this.getReference('main-content').layout.activeIndex = 0
    }

    /**
     * @param {Object} params
     * @param {Object} value
     * @param {Object} oldValue
     */
    onLearnRoute(params, value, oldValue) {
        this.getReference('controls-toggle-button').disabled = true;
        this.getReference('main-content').layout.activeIndex = 1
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
     * @param {String} theme
     * @param {Boolean} [updateStorage=true]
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
}

export default Neo.setupClass(ViewportController);
