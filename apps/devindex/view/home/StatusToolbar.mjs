import Progress from '../../../../node_modules/neo.mjs/src/component/Progress.mjs';
import Toolbar  from '../../../../node_modules/neo.mjs/src/grid/footer/Toolbar.mjs';

/**
 * @class DevIndex.view.home.StatusToolbar
 * @extends Neo.grid.footer.Toolbar
 *
 * @summary A status toolbar for the DevIndex grid, displaying streaming progress and row counts.
 *
 * This component demonstrates the usage of `Neo.grid.footer.Toolbar` by implementing the
 * store event hooks (`onStoreLoad`, `onStoreProgress`, `onStoreFilter`).
 *
 * Key features:
 * - **Progressive Loading Indicator:** Uses a `Neo.component.Progress` to visualize data arrival from the
 *   `Neo.data.proxy.Stream`. The progress bar updates in real-time via `onStoreProgress`.
 * - **Visible Row Count:** Updates a label with the current number of records in the store
 *   whenever the store loads or filters change.
 * - **Auto-Hiding:** The progress bar automatically hides itself shortly after the load completes.
 */
class StatusToolbar extends Toolbar {
    static config = {
        /**
         * @member {String} className='DevIndex.view.home.StatusToolbar'
         * @protected
         */
        className: 'DevIndex.view.home.StatusToolbar',
        /**
         * @member {String} ntype='devindex-status-toolbar'
         * @protected
         */
        ntype: 'devindex-status-toolbar',
        /**
         * @member {String[]} cls=['devindex-status-toolbar']
         */
        cls: ['devindex-status-toolbar'],
        /**
         * @member {String} dataMode_='total'
         * @reactive
         */
        dataMode_: 'total',
        /**
         * @member {Object} layout
         */
        layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
        /**
         * @member {Object[]} items
         */
        items: [{
            ntype    : 'label',
            reference: 'progress-label',
            text     : 'Streaming Users:'
        }, {
            module   : Progress,
            flex     : 'none',
            max      : 100,
            reference: 'progress',
            value    : 0,
            width    : 100
        }, {
            ntype    : 'button',
            cls      : ['devindex-stop-stream-button'],
            flex     : 'none',
            handler  : 'up.onStopButtonClick',
            height   : 22,
            iconCls  : 'fa fa-ban',
            reference: 'stop-button',
            text     : 'Stop',
            ui       : 'secondary'
        }, {
            ntype    : 'container',
            cls      : ['devindex-data-update-notice'],
            flex     : 'none',
            layout   : {ntype: 'hbox', align: 'center'},
            reference: 'data-update-notice',
            role     : 'status',
            vdom     : {
                'aria-live': 'polite',
                cn         : []
            },
            items    : [{
                ntype    : 'button',
                cls      : ['devindex-data-update-button'],
                flex     : 'none',
                handler  : 'up.onDataUpdateClick',
                height   : 22,
                hidden   : true,
                iconCls  : 'fa-solid fa-arrows-rotate',
                reference: 'data-update-button',
                text     : 'Newer index ready — Reload',
                ui       : 'secondary'
            }]
        }, {
            ntype : 'container',
            cls   : ['devindex-stats-container'],
            layout: {ntype: 'hbox', align: 'center'},
            items : [{
                ntype    : 'label',
                reference: 'total-contributions-label',
                text     : 'Total Contributions: 0'
            }, {
                ntype: 'label',
                text : '•'
            }, {
                ntype    : 'label',
                reference: 'count-rows-label',
                text     : 'Visible Rows: 0'
            }]
        }]
    }
    /**
     * @member {Intl.NumberFormat} numberFormatter=new Intl.NumberFormat()
     */
    numberFormatter = new Intl.NumberFormat()

    /**
     * @param {String} value
     * @param {String} oldValue
     */
    afterSetDataMode(value, oldValue) {
        if (oldValue !== undefined) {
            this.updateLabels()
        }
    }

    /**
     * @summary Syncs labels and streaming chrome when a store binds after construction.
     * @param {Neo.data.Store|null} value
     * @param {Neo.data.Store|null} oldValue
     * @protected
     */
    afterSetStore(value, oldValue) {
        if (this.isConstructed && value) {
            this.syncFromStore()
        }
    }

    /**
     * @summary Syncs the newer-dataset reload notice when this toolbar attaches to a window.
     * @param {Number|String|null} value
     * @param {Number|String|null} oldValue
     * @protected
     */
    afterSetWindowId(value, oldValue) {
        super.afterSetWindowId(value, oldValue);
        value && this.isConstructed && this.syncDataUpdateNotice()
    }

    /**
     * @summary Detaches the worker config listener before destruction.
     * @param {...*} args
     */
    destroy(...args) {
        Neo.currentWorker?.un?.('neoConfigChange', this.onNeoConfigChange, this);
        super.destroy(...args)
    }

    /**
     * @summary Hydrates counts, streaming visibility, and any pending data-update notice once child items exist.
     */
    onConstructed() {
        super.onConstructed();

        let me = this;

        Neo.currentWorker?.on?.('neoConfigChange', me.onNeoConfigChange, me);
        me.store && me.syncFromStore();
        me.syncDataUpdateNotice()
    }

    /**
     * @summary Reloads the window so the newly cached contributor snapshot takes effect.
     */
    onDataUpdateClick() {
        Neo.Main.reloadWindow({windowId: this.windowId})
    }

    /**
     * @summary Reveals the reload notice when the service worker stores a newer dataset for this window.
     * @param {Object} config
     * @protected
     */
    onNeoConfigChange(config) {
        config?.dataUpdateWindows && this.syncDataUpdateNotice()
    }

    /**
     * @summary Toggles the newer-dataset reload button based on this window's update flag in `Neo.config`.
     * @protected
     */
    syncDataUpdateNotice() {
        let button = this.getReference('data-update-button');

        if (button) {
            button.hidden = !Boolean(this.windowId && Neo.config.dataUpdateWindows?.[this.windowId])
        }
    }

    /**
     *
     */
    onStopButtonClick() {
        this.store.abort()
    }

    /**
     * @param {Object} data
     */
    onStoreFilter(data) {
        this.updateLabels()
    }

    /**
     * @param {Object} data
     */
    onStoreLoad(data) {
        let me = this;

        me.updateLabels();

        if (!data.isLoading) {
            me.timeout(500).then(() => {
                if (!me.isDestroyed && !me.store?.isLoading && !me.store?.isStreaming) {
                    me.setStreamingControlsHidden(true)
                }
            })
        }
    }

    /**
     * @param {Object} data {loaded, total}
     */
    onStoreProgress(data) {
        let me = this;

        me.getReference('progress')?.set({
            hidden: false,
            max   : data.total || 100,
            value : data.total ? data.loaded : null // Indeterminate state if total is unknown
        });

        let progressLabel = me.getReference('progress-label'),
            stopButton    = me.getReference('stop-button');

        progressLabel && (progressLabel.hidden = false);
        stopButton    && (stopButton   .hidden = false)
    }

    /**
     * @summary Toggles visibility of the progressive-streaming label, progress bar, and Stop button together.
     * @param {Boolean} hidden
     * @protected
     */
    setStreamingControlsHidden(hidden) {
        let me            = this,
            progress      = me.getReference('progress'),
            progressLabel = me.getReference('progress-label'),
            stopButton    = me.getReference('stop-button');

        progress      && (progress     .hidden = hidden);
        progressLabel && (progressLabel.hidden = hidden);
        stopButton    && (stopButton   .hidden = hidden)
    }

    /**
     * @summary Reconciles row counts, contribution totals, and streaming chrome with the bound store's live state.
     * Handles lazy mounts where `load` and `progress` events already settled before this toolbar existed.
     */
    syncFromStore() {
        let me      = this,
            {store} = me;

        if (!store) {
            return
        }

        const isStreaming = Boolean(store.isLoading || store.isStreaming),
              hasSettled  = Boolean(!isStreaming && (store.isLoaded || store.count > 0 || (store.allItems?.count ?? 0) > 0));

        if (hasSettled) {
            me.updateLabels();
            me.setStreamingControlsHidden(true)
        } else if (isStreaming) {
            me.updateLabels();
            me.setStreamingControlsHidden(false)
        }
    }

    /**
     * @summary Recomputes the visible row count and mode-specific contribution total labels from the bound store.
     */
    updateLabels() {
        let me                = this,
            {dataMode, store} = me,
            countLabel        = me.getReference('count-rows-label'),
            totalLabel        = me.getReference('total-contributions-label');

        if (!store || !countLabel || !totalLabel) {
            return
        }

        let {count, items} = store,
            total          = 0,
            i              = 0,
            item, labelText;

        switch (dataMode) {
            case 'commits':
                labelText = 'Total Commits';
                break;
            case 'private':
                labelText = 'Private Contributions';
                break;
            case 'public':
                labelText = 'Public Contributions';
                break;
            default: // total
                labelText = 'Total Contributions';
                break
        }

        for (; i < count; i++) {
            item = items[i];

            if (dataMode === 'commits') {
                total += (item.totalCommits ?? store.resolveField(item, 'totalCommits') ?? 0)
            } else if (dataMode === 'private') {
                total += (item.totalPrivateContributions ?? store.resolveField(item, 'totalPrivateContributions') ?? 0)
            } else if (dataMode === 'public') {
                total += (item.totalPublicContributions ?? store.resolveField(item, 'totalPublicContributions') ?? 0)
            } else { // total
                total += (item.tc ?? item.totalContributions ?? 0)
            }
        }

        countLabel.text = 'Visible Rows: ' + me.numberFormatter.format(count);
        totalLabel.text = `${labelText}: ${me.numberFormatter.format(total)}`
    }
}

export default Neo.setupClass(StatusToolbar);
