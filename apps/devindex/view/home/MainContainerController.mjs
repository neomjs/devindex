import Controller from '../../../../node_modules/neo.mjs/src/controller/Component.mjs';

/**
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
     * @member {Boolean} firstFiltering=true
     */
    firstFiltering = true
    /**
     * Guards programmatic `country-field` synchronization so updating or clearing the ComboBox never writes back over
     * an externally applied `countryCode` filter (including non-ISO codes absent from the ComboBox store).
     * @member {Boolean} syncingCountryField=false
     * @protected
     */
    syncingCountryField = false

    /**
     * @param {Object} data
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
     * @param {Object} data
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
     * @summary Updates the shared `dataMode` state so both the grid and status toolbar stay in sync.
     * @param {Object} data Radio change payload containing the newly selected mode.
     */
    onDataModeChange(data) {
        if (data.value) { // Radio group: only react to the newly checked item
            this.setState('dataMode', data.component.dataMode)
        }
    }

    /**
     * @summary Wires grid view selection, controls tab listeners, and any pre-existing country filter state once the component hierarchy is constructed.
     */
    onComponentConstructed() {
        let me         = this,
            grid       = me.getReference('grid'),
            activeCode = grid?.store?.getFilter('countryCode')?.value;

        grid.view.on('select', me.onGridSelect, me);

        me.getReference('controls-tab-container').on('activeIndexChange', me.onControlsTabChange, me);

        if (activeCode) {
            me.syncCountryField(activeCode);
            return
        }

        Neo.Main.getByPath({
            path    : 'location.search',
            windowId: me.windowId
        }).then(data => {
            if (me.isDestroyed) {
                return
            }

            let store      = me.getReference('grid')?.store,
                orgFilter  = store?.getFilter('organization'),
                repoFilter = store?.getFilter('topRepo');

            if (
                store?.getFilter('countryCode')?.value ||
                (orgFilter  && !orgFilter.disabled  && orgFilter.value) ||
                (repoFilter && !repoFilter.disabled && repoFilter.value)
            ) {
                return
            }

            if (data) {
                let params  = new URLSearchParams(data),
                    country = params.get('country'),
                    field;

                if (country) {
                    field = me.getReference('country-field');

                    if (field) {
                        field.value = country
                    }
                }
            }
        })
    }

    /**
     * @param {Object} data
     */
    onControlsTabChange(data) {
        let me = this;

        if (data.value === 1 && me.selectedRecord) { // 1 = Profile Tab
            me.getReference('profile-container')?.updateRecord(me.selectedRecord)
        }
    }

    /**
     * @param {Object} data
     */
    async onFilterChange(data) {
        let me = this;

        if (data.component.name === 'countryCode' && me.syncingCountryField) {
            return
        }

        let grid  = me.getReference('grid'),
            value = data.component.getSubmitValue();

        if (data.component.name === 'countryCode' && value) {
            value = value.toUpperCase()
        }

        if (me.firstFiltering) {
            me.firstFiltering = false;
            grid.isLoading = 'Is Loading';
            await me.timeout(5)
        }

        grid.store.getFilter(data.component.name).value = value;
        grid.isLoading = false
    }

    /**
     * @summary Synchronizes the `country-field` ComboBox to match an externally applied `countryCode` filter
     * without feeding a conflicting `onFilterChange` write back into `Contributors`.
     * Clears the field when the active code is absent from the Country store so a stale country name is never displayed.
     * @param {String|null} countryCode Uppercase country or region code filtering `Contributors`, or `null`.
     */
    syncCountryField(countryCode) {
        let me           = this,
            countryField = me.getReference('country-field');

        if (!countryField) {
            return
        }

        const lowerCode = countryCode ? String(countryCode).trim().toLowerCase() : null,
              nextValue = lowerCode && countryField.store?.get(lowerCode) ? lowerCode : null;

        me.syncingCountryField = true;

        try {
            countryField.value = nextValue
        } finally {
            me.syncingCountryField = false
        }
    }

    /**
     * @param {Object} data
     */
    onGridIsScrollingChange(data) {
        this.setState('isScrolling', data.value)
    }

    /**
     * @summary Syncs the selected contributor record into the Profile panel whenever the Profile tab is active
     * or the panel is popped out in a secondary browser window.
     * @param {Object} data
     */
    onGridSelect(data) {
        let me           = this,
            record       = data.record,
            profile      = me.getReference('profile-container'),
            tabContainer = me.getReference('controls-tab-container');

        me.selectedRecord = record;

        if (record && profile && (tabContainer?.activeIndex === 1 || profile.isPoppedOut)) {
            profile.updateRecord(record)
        }
    }

    /**
     * @param {Object} data
     */
    async onHideAutomationChange(data) {
        let me   = this,
            grid = me.getReference('grid');

        if (me.firstFiltering) {
            me.firstFiltering = false;
            grid.isLoading = 'Is Loading';
            await me.timeout(5)
        }

        grid.store.getFilter('commitRatio').value = data.value ? 90 : null;
        grid.isLoading = false
    }

    /**
     * @param {Object} data
     */
    async onHireableChange(data) {
        let me   = this,
            grid = me.getReference('grid');

        if (me.firstFiltering) {
            me.firstFiltering = false;
            grid.isLoading = 'Is Loading';
            await me.timeout(5)
        }

        grid.store.getFilter('isHireable').value = data.value ? true : null;
        grid.isLoading = false
    }

    /**
     * @summary Updates the v14 `Neo.grid.View#selectionModel` when the user switches selection modes.
     * @param {Object} data
     */
    onSelectionModelChange(data) {
        this.getReference('grid').view.selectionModel = data.component.selectionModel
    }

    /**
     * @param {Object} data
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
     * @param {Object} data
     */
    onSlowHeaderVisualsChange(data) {
        this.setState('slowHeaderVisuals', data.value);

        Neo.main.addon.LocalStorage.updateLocalStorageItem({
            key     : 'devindexSlowHeaderVisuals',
            value   : String(data.value),
            windowId: this.windowId
        })
    }
}

export default Neo.setupClass(MainContainerController);
