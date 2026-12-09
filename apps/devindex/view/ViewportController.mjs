import Controller from '../../../node_modules/neo.mjs/src/controller/Component.mjs';

/**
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
            '/home'           : 'onHomeRoute',
            '/learn'          : 'onLearnRoute',
            '/learn/{*itemId}': 'onLearnRoute'
        }
    }

    /**
     * @summary Applies a launch theme for this visit while restoring the saved visual preferences.
     */
    onComponentConstructed() {
        const me          = this,
              config      = Neo.windowConfigs?.[me.windowId] || Neo.config,
              requested   = new URLSearchParams(config.url?.search).get('theme'),
              launchTheme = config.themes?.includes(requested) ? requested : null;

        if (launchTheme) {
            me.setTheme(launchTheme, false)
        }

        Neo.main.addon.LocalStorage.readLocalStorageItem({
            key     : ['devindexTheme', 'devindexSlowHeaderVisuals', 'devindexAnimateGridVisuals'],
            windowId: me.windowId
        }).then(({value}) => {
            const restoredTheme = value.devindexTheme || (config.prefersDarkTheme && 'neo-theme-neo-dark');

            if (!launchTheme && restoredTheme) {
                me.setTheme(restoredTheme, false)
            }

            if (value.devindexSlowHeaderVisuals !== null) {
                me.setState('slowHeaderVisuals', value.devindexSlowHeaderVisuals === 'true')
            }

            if (value.devindexAnimateGridVisuals !== null) {
                me.setState('animateGridVisuals', value.devindexAnimateGridVisuals === 'true')
            }
        })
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
     * @param {Object} data
     */
    async onSwitchTheme(data) {
        let me       = this,
            viewport = me.component,
            oldTheme = viewport.theme || 'neo-theme-neo-light',
            newTheme = oldTheme === 'neo-theme-neo-light' ? 'neo-theme-neo-dark' : 'neo-theme-neo-light',
            radius, x, y;

        if (data.clientX) {
            x      = data.clientX;
            y      = data.clientY;
            radius = Math.hypot(Math.max(x, 3000 - x), Math.max(y, 3000 - y)) // simplified max calculation
        }

        await Neo.main.DomAccess.startViewTransition({
            animate: {
                keyframes: [
                    {clipPath: `circle(0px at ${x}px ${y}px)`},
                    {clipPath: `circle(${radius}px at ${x}px ${y}px)`}
                ],
                options: {
                    duration     : 500,
                    easing       : 'ease-in',
                    pseudoElement: '::view-transition-new(root)'
                }
            },
            delay   : 100,
            windowId: me.windowId
        });

        me.setTheme(newTheme)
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
