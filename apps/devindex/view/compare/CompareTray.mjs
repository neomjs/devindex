import Button         from '../../../../node_modules/neo.mjs/src/button/Base.mjs';
import CompareService from './CompareService.mjs';
import Container      from '../../../../node_modules/neo.mjs/src/container/Base.mjs';

/**
 * @summary Compact tray docked beneath the Contributors grid showing selected comparison chips
 * (capped at 5), quick-remove actions, Clear, and a one-click button to open the Compare view.
 * Hidden automatically when zero developers are selected so the default Home grid stays uncluttered.
 * @class DevIndex.view.compare.CompareTray
 * @extends Neo.container.Base
 */
class CompareTray extends Container {
    static config = {
        /**
         * @member {String} className='DevIndex.view.compare.CompareTray'
         * @protected
         */
        className: 'DevIndex.view.compare.CompareTray',
        /**
         * @member {String[]} baseCls=['devindex-compare-tray', 'neo-container']
         * @protected
         */
        baseCls: ['devindex-compare-tray', 'neo-container'],
        /**
         * @member {Object} bind
         * @reactive
         */
        bind: {
            compareLogins: data => data.compareLogins
        },
        /**
         * @member {String[]} compareLogins_=[]
         * @reactive
         */
        compareLogins_: [],
        /**
         * @member {Boolean} hidden=true
         * @reactive
         */
        hidden: true,
        /**
         * @member {Object[]} items
         * @reactive
         */
        items: [{
            ntype    : 'component',
            cls      : ['compare-tray-label'],
            flex     : 'none',
            reference: 'compare-tray-label',
            tag      : 'span',
            text     : 'Compare (0 / 5)'
        }, {
            ntype    : 'container',
            cls      : ['compare-tray-chips'],
            flex     : 1,
            layout   : {ntype: 'hbox', align: 'center', wrap: 'wrap'},
            reference: 'compare-tray-chips',
            items    : []
        }, {
            ntype    : 'container',
            cls      : ['compare-tray-actions'],
            flex     : 'none',
            layout   : {ntype: 'hbox', align: 'center'},
            items    : [{
                module   : Button,
                ariaLabel: 'Clear all compared developers',
                cls      : ['compare-tray-clear'],
                handler  : 'onClearCompare',
                reference: 'compare-tray-clear',
                text     : 'Clear',
                ui       : 'ghost'
            }, {
                module   : Button,
                ariaLabel: 'Open head-to-head comparison view',
                cls      : ['compare-tray-open'],
                handler  : 'onOpenCompareView',
                iconCls  : 'fa-solid fa-code-compare',
                reference: 'compare-tray-open',
                text     : 'Compare',
                ui       : 'primary'
            }]
        }],
        /**
         * @member {Object} layout={ntype:'hbox',align:'center',wrap:'wrap'}
         * @reactive
         */
        layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'}
    }

    /**
     * @summary Rebuilds tray chips, counter label, and tray visibility whenever `compareLogins` changes.
     * @param {String[]} value    Updated comparison login list.
     * @param {String[]} oldValue Previous comparison login list.
     * @protected
     */
    afterSetCompareLogins(value, oldValue) {
        this.syncCompareTray()
    }

    /**
     * @summary Syncs tray chips and visibility after child items construct so cold-boot `?compare=` selections render immediately.
     */
    onConstructed() {
        super.onConstructed();
        this.syncCompareTray()
    }

    /**
     * @summary Renders current `compareLogins` chips, capacity label, and open button state.
     * @protected
     */
    syncCompareTray() {
        let me     = this,
            logins = Array.isArray(me.compareLogins) ? me.compareLogins : [],
            label  = me.getReference('compare-tray-label'),
            chips  = me.getReference('compare-tray-chips'),
            open   = me.getReference('compare-tray-open');

        me.hidden = logins.length === 0;

        if (!label || !chips || !open) {
            return
        }

        label.text = `Compare (${logins.length} / ${CompareService.maxContributors})`;

        open.set({
            disabled: logins.length < 2,
            text    : logins.length >= 2 ? `Compare (${logins.length})` : 'Compare (add 1 more)'
        });

        chips.removeAll();

        if (logins.length) {
            chips.add(logins.map((login, index) => ({
                ntype : 'container',
                cls   : ['compare-tray-chip', `compare-series-${index + 1}`],
                flex  : 'none',
                layout: {ntype: 'hbox', align: 'center'},
                items : [{
                    ntype: 'component',
                    cls  : ['compare-tray-chip-dot'],
                    tag  : 'span'
                }, {
                    ntype: 'component',
                    cls  : ['compare-tray-chip-login'],
                    tag  : 'span',
                    text : `@${login}`
                }, {
                    module      : Button,
                    ariaLabel   : `Remove @${login} from comparison`,
                    cls         : ['compare-tray-chip-remove'],
                    compareLogin: login,
                    handler     : 'onRemoveCompareChip',
                    iconCls     : 'fa-solid fa-xmark',
                    ui          : 'ghost'
                }]
            })))
        }
    }
}

export default Neo.setupClass(CompareTray);
