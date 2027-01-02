import Button          from '../../../../node_modules/neo.mjs/src/button/Base.mjs';
import CompareChipList from './CompareChipList.mjs';
import CompareService  from './CompareService.mjs';
import Container       from '../../../../node_modules/neo.mjs/src/container/Base.mjs';

/**
 * @summary Compact tray docked beneath the Contributors grid showing selected comparison chips
 * (capped at 5) via a store-backed {@link DevIndex.view.compare.CompareChipList}, quick-remove
 * actions that preserve keyboard focus, Clear, and a one-click button to open the Compare view.
 *
 * Hidden automatically when zero developers are selected so the default Home grid stays uncluttered.
 *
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
            module   : CompareChipList,
            flex     : 1,
            listeners: {
                chipRemove: 'up.onTrayChipRemove'
            },
            reference: 'compare-tray-chips'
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
     * Post-render focus payload waiting on `CompareChipList#createItems`.
     * @member {{count: Number, focusRequest: {index: Number, modality: String}}|null} deferredChipFocus=null
     * @protected
     */
    deferredChipFocus = null
    /**
     * Last synced login list key used to skip redundant store writes.
     * @member {String|null} lastSyncedKey=null
     * @protected
     */
    lastSyncedKey = null
    /**
     * Deferred focus target captured when removing a chip via `CompareChipList`.
     * @member {{index: Number, modality: String}|null} pendingChipFocus=null
     * @protected
     */
    pendingChipFocus = null

    /**
     * @summary Syncs the chip list store, counter label, and tray visibility whenever `compareLogins` changes.
     * @param {String[]} value    Updated comparison login list.
     * @param {String[]} oldValue Previous comparison login list.
     * @protected
     */
    afterSetCompareLogins(value, oldValue) {
        this.syncCompareTray()
    }

    /**
     * @summary Restores keyboard focus once `CompareChipList` finishes updating its rendered chips.
     * @protected
     */
    onChipsCreateItems() {
        let me      = this,
            pending = me.deferredChipFocus;

        me.deferredChipFocus = null;

        if (pending) {
            me.restoreTrayFocus(pending.focusRequest, pending.count)
        }
    }

    /**
     * @summary Syncs tray chips and visibility after child items construct so cold-boot selections render immediately.
     */
    onConstructed() {
        super.onConstructed();
        this.syncCompareTray()
    }

    /**
     * @summary Handles semantic chip removal from {@link DevIndex.view.compare.CompareChipList},
     * recording the removed slot index so focus restores to the adjacent chip or fallback control.
     * @param {Object} data          Chip removal payload.
     * @param {Number} data.index    Zero-based removed chip index.
     * @param {String} data.login    GitHub login removed.
     * @param {String} data.modality Activation modality (`'keyboard'` or `'pointer'`).
     * @protected
     */
    onTrayChipRemove({index, login, modality}) {
        let me = this;

        if (!login) {
            return
        }

        me.pendingChipFocus = {
            index   : index >= 0 ? index : 0,
            modality: modality || 'keyboard'
        };

        let viewportController = me.up?.('viewport')?.getController?.();

        if (viewportController?.removeCompareLogin) {
            viewportController.removeCompareLogin(login)
        } else {
            me.compareLogins = CompareService.removeLogin(me.compareLogins, login)
        }
    }

    /**
     * @summary Restores keyboard focus to the adjacent tray chip's close button (or fallback home control if empty).
     * @param {{index: Number, modality: String}} focusRequest Captured post-removal focus request.
     * @param {Number}                            count        Remaining chip count after removal.
     * @protected
     */
    restoreTrayFocus(focusRequest, count) {
        let me    = this,
            chips = me.getReference('compare-tray-chips');

        if (!focusRequest || me.isDestroyed) {
            return
        }

        if (count > 0 && chips) {
            chips.focusCloseButton(Math.min(focusRequest.index, count - 1), focusRequest.modality)
        } else {
            let mainContainer = me.up?.('devindex-home-maincontainer'),
                fallback      = mainContainer?.getReference?.('grid');

            fallback?.focus?.({modality: focusRequest.modality})
        }
    }

    /**
     * @summary Updates the `CompareChipList` store, counter label, and Compare button state incrementally.
     * @protected
     */
    syncCompareTray() {
        let me           = this,
            logins       = Array.isArray(me.compareLogins) ? me.compareLogins : [],
            label        = me.getReference('compare-tray-label'),
            chips        = me.getReference('compare-tray-chips'),
            open         = me.getReference('compare-tray-open'),
            focusRequest = me.pendingChipFocus,
            key          = logins.join(',');

        me.hidden = logins.length === 0;

        if (!label || !chips || !open) {
            return
        }

        label.text = `Compare (${logins.length} / ${CompareService.maxContributors})`;

        open.set({
            disabled: logins.length < 2,
            text    : logins.length >= 2 ? `Compare (${logins.length})` : 'Compare (add 1 more)'
        });

        if (key !== me.lastSyncedKey) {
            me.lastSyncedKey = key;

            let records = logins.map((login, index) => ({
                cls  : ['compare-tray-chip', `compare-series-${index + 1}`],
                label: `@${login}`,
                login
            }));

            if (focusRequest) {
                me.pendingChipFocus = null;

                if (chips.mounted) {
                    me.deferredChipFocus = {count: logins.length, focusRequest};
                    chips.on('createItems', me.onChipsCreateItems, me, {once: true})
                }
            }

            if (records.length === 0) {
                if (chips.store.count > 0) {
                    chips.store.clear()
                }
            } else {
                chips.store.data = records
            }

            if (focusRequest && !chips.mounted) {
                me.restoreTrayFocus(focusRequest, logins.length)
            }
        }
    }
}

export default Neo.setupClass(CompareTray);
