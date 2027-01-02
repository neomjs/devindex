import Toolbar from '../../../node_modules/neo.mjs/src/app/header/Toolbar.mjs';

/**
 * @class DevIndex.view.HeaderToolbar
 * @extends Neo.app.header.Toolbar
 */
class HeaderToolbar extends Toolbar {
    static config = {
        /**
         * @member {String} className='DevIndex.view.HeaderToolbar'
         * @protected
         */
        className: 'DevIndex.view.HeaderToolbar',
        /**
         * @member {Boolean} animateVisuals_=true
         * @reactive
         */
        animateVisuals_: true,
        /**
         * @member {Object} bind
         */
        bind: {
            animateVisuals: data => !data.slowHeaderVisuals,
            isScrolling   : data => data.isScrolling
        },
        /**
         * @member {String[]} cls=['devindex-header-toolbar']
         * @reactive
         */
        cls: ['devindex-header-toolbar'],
        /**
         * @member {Boolean} isScrolling_=false
         * @reactive
         */
        isScrolling_: false,
        /**
         * @member {Object[]} items
         */
        items: [{
            ariaLabel: 'DevIndex',
            cls      : ['logo'],
            iconCls  : 'neo-logo-blue',
            reference: 'home-button',
            route    : '/home',
            text     : 'DevIndex'
        }, '->', {
            reference: 'compare-button',
            route    : '/compare',
            text     : 'Compare'
        }, {
            reference: 'analytics-button',
            route    : '/analytics',
            text     : 'Analytics'
        }, {
            handler  : 'onEcosystemNavClick',
            reference: 'ecosystem-button',
            route    : '/ecosystem',
            text     : 'Ecosystem'
        }, {
            reference: 'learn-button',
            route    : '/learn',
            text     : 'Learn'
        }, {
            ntype    : 'container',
            cls      : ['devindex-header-social-icons'],
            layout   : 'hbox',
            reference: 'header-social-icons',

            itemDefaults: {
                ntype: 'button',
                ui   : 'ghost'
            },

            items: [{
                ariaLabel: 'Switch to light theme',
                handler  : 'onSwitchTheme',
                iconCls  : 'fa-solid fa-sun',
                reference: 'theme-switch-button',
                tooltip: {
                    text     : 'Switch Theme',
                    showDelay: 0,
                    hideDelay: 0
                }
            }, {
                ariaLabel: 'GitHub repository',
                iconCls  : 'fa-brands fa-github',
                url      : 'https://github.com/neomjs/neo',
                tooltip: {
                    text     : 'GitHub',
                    showDelay: 0,
                    hideDelay: 0
                }
            }, {
                ariaLabel: 'Join Discord',
                iconCls  : 'fa-brands fa-discord',
                url      : 'https://discord.gg/6p8paPq',
                tooltip: {
                    text     : 'Join Discord',
                    showDelay: 0,
                    hideDelay: 0
                }
            }, {
                ariaLabel: 'Toggle Search & Settings panel',
                handler  : 'onControlsToggleButtonClick',
                iconCls  : 'fas fa-magnifying-glass',
                reference: 'controls-toggle-button',
                // The Search & Settings drawer starts collapsed
                vdom     : {'aria-expanded': 'false'},
                tooltip  : {
                    text     : 'Search & Settings',
                    showDelay: 0,
                    hideDelay: 0
                }
            }]
        }]
    }
    /**
     * @param {Boolean} value
     * @param {Boolean} oldValue
     */
    afterSetAnimateVisuals(value, oldValue) {
        let canvas = this.getReference('header-canvas');

        if (value !== undefined && canvas?.isCanvasReady) {
            canvas.renderer.updateConfig({usePulse: value})
        }
    }

    /**
     * @param {Boolean} value
     * @param {Boolean} oldValue
     */
    afterSetIsScrolling(value, oldValue) {
        let canvas = this.getReference('header-canvas');

        if (value !== undefined && canvas?.isCanvasReady) {
            canvas.renderer.updateTimeScale({value: value ? 2 : 1})
        }
    }

    /**
     * Gets triggered when the remote canvas worker is fully registered.
     */
    onCanvasReady() {
        let me     = this,
            canvas = me.getReference('header-canvas');
            
        if (me.animateVisuals !== undefined) {
            canvas.renderer.updateConfig({usePulse: me.animateVisuals})
        }

        if (me.isScrolling !== undefined) {
            canvas.renderer.updateTimeScale({value: me.isScrolling ? 2 : 1})
        }
    }
}

export default Neo.setupClass(HeaderToolbar);
