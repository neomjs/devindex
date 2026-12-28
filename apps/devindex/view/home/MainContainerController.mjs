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
     * @member {Boolean} resettingFilters=false
     */
    resettingFilters = false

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
     * @summary Wires grid view selection and controls tab listeners once the component hierarchy is constructed.
     */
    onComponentConstructed() {
        let me = this;

        me.getReference('grid').view.on('select', me.onGridSelect, me);

        me.getReference('controls-tab-container').on('activeIndexChange', me.onControlsTabChange, me);

        Neo.Main.getByPath({
            path    : 'location.search',
            windowId: me.windowId
        }).then(data => {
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
        let me    = this,
            grid  = me.getReference('grid'),
            value = data.component.getSubmitValue();

        if (me.resettingFilters) {
            return
        }

        if (data.component.name === 'countryCode' && value) {
            value = value.toUpperCase()
        }

        if (me.firstFiltering) {
            me.firstFiltering = false;
            grid.isLoading = 'Is Loading';
            await me.timeout(5)
        }

        grid.store.getFilter(data.component.name).value = value;
        grid.isLoading = false;
        me.syncResetFiltersButton()
    }

    /**
     * @param {Object} data
     */
    onGridIsScrollingChange(data) {
        this.setState('isScrolling', data.value)
    }

    /**
     * @param {Object} data
     */
    onGridSelect(data) {
        let me           = this,
            record       = data.record,
            profile      = me.getReference('profile-container'),
            tabContainer = me.getReference('controls-tab-container');

        me.selectedRecord = record;

        if (record && profile && tabContainer?.activeIndex === 1) {
            profile.updateRecord(record)
        }
    }

    /**
     * @param {Object} data
     */
    async onHideAutomationChange(data) {
        let me   = this,
            grid = me.getReference('grid');

        if (me.resettingFilters) {
            return
        }

        if (me.firstFiltering) {
            me.firstFiltering = false;
            grid.isLoading = 'Is Loading';
            await me.timeout(5)
        }

        grid.store.getFilter('commitRatio').value = data.value ? 90 : null;
        grid.isLoading = false;
        me.syncResetFiltersButton()
    }

    /**
     * @param {Object} data
     */
    async onHireableChange(data) {
        let me   = this,
            grid = me.getReference('grid');

        if (me.resettingFilters) {
            return
        }

        if (me.firstFiltering) {
            me.firstFiltering = false;
            grid.isLoading = 'Is Loading';
            await me.timeout(5)
        }

        grid.store.getFilter('isHireable').value = data.value ? true : null;
        grid.isLoading = false;
        me.syncResetFiltersButton()
    }

    /**
     * @summary Clears the six Search filters in one Store filter pass and returns focus to Country.
     */
    onResetFiltersClick() {
        let me        = this,
            grid      = me.getReference('grid'),
            fieldRefs = ['country-field', 'login-field', 'name-field', 'bio-field'],
            checkRefs = ['hireable-checkbox', 'hide-automation-checkbox'];

        me.resettingFilters = true;

        try {
            fieldRefs.forEach(reference => {
                let field = me.getReference(reference);

                if (field) {
                    field.value = null
                }
            });

            checkRefs.forEach(reference => {
                let checkbox = me.getReference(reference);

                if (checkbox) {
                    checkbox.checked = false
                }
            })
        } finally {
            me.resettingFilters = false
        }

        // Replacing the six filter configs invokes the Store's filter pipeline once, after all
        // values are cleared.
        grid.store.filters = grid.store.filters.map(filter => ({
            property: filter.property,
            operator: filter.operator,
            value   : null
        }));

        me.syncResetFiltersButton();
        me.getReference('country-field')?.focus()
    }

    /**
     * @summary Updates the v14 `Neo.grid.View#selectionModel` when the user switches selection modes.
     * @param {Object} data
     */
    onSelectionModelChange(data) {
        this.getReference('grid').view.selectionModel = data.component.selectionModel
    }

    /**
     * @summary Enables the reset action only while at least one Search filter is active.
     */
    syncResetFiltersButton() {
        let me        = this,
            resetButton = me.getReference('reset-filters-button'),
            hasValue    = reference => {
                let field = me.getReference(reference);

                return Boolean(field?.getSubmitValue())
            },
            hasActiveFilter = hasValue('country-field') || hasValue('login-field') || hasValue('name-field') ||
                hasValue('bio-field') || me.getReference('hireable-checkbox')?.checked ||
                me.getReference('hide-automation-checkbox')?.checked;

        if (resetButton) {
            resetButton.disabled = !hasActiveFilter
        }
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
