import Controller   from '../../../../node_modules/neo.mjs/src/controller/Component.mjs';
import CountryStats from '../../store/CountryStats.mjs';

/**
 * @summary Coordinates zero-network country density aggregation and click-to-filter navigation back to `/home`.
 * @class DevIndex.view.analytics.CountryAnalyticsController
 * @extends Neo.controller.Component
 */
class CountryAnalyticsController extends Controller {
    static config = {
        /**
         * @member {String} className='DevIndex.view.analytics.CountryAnalyticsController'
         * @protected
         */
        className: 'DevIndex.view.analytics.CountryAnalyticsController'
    }

    /**
     * @member {Neo.data.Store|null} boundContributorsStore=null
     * @protected
     */
    boundContributorsStore = null
    /**
     * @member {Boolean} hasStreamingPreview=false
     * @protected
     */
    hasStreamingPreview = false
    /**
     * @member {Intl.NumberFormat} numberFormatter=new Intl.NumberFormat()
     * @protected
     */
    numberFormatter = new Intl.NumberFormat()

    /**
     * @summary Attaches to the shared `Contributors` store once the view hierarchy is constructed and hydrates immediately if data is already loaded.
     */
    onComponentConstructed() {
        super.onComponentConstructed();

        let me    = this,
            store = me.component.contributorsStore || me.getStateProvider()?.getStore('contributors') || null;

        me.syncContributorsStore(store);

        // `bind: {contributorsStore}` resolves during `initConfig()` before child items exist;
        // populate the grid now that `country-grid` and KPI labels are constructed.
        if (store && ((store.allItems?.count ?? store.count ?? 0) > 0 || store.isLoaded)) {
            me.refreshAggregation()
        }
    }

    /**
     * @summary Detaches listeners from the shared `Contributors` store before destroying the controller.
     * @param {...*} args
     */
    destroy(...args) {
        this.unbindContributorsStore();
        super.destroy(...args)
    }

    /**
     * @summary Applies the selected `countryCode` filter to `DevIndex.store.Contributors`, syncs `country-field` if mounted, and navigates to `/home`.
     * @param {String} countryCode Uppercase ISO country code.
     * @returns {Boolean} True when a valid filter was applied and navigation requested.
     */
    filterByCountry(countryCode) {
        let me = this;

        if (!countryCode || typeof countryCode !== 'string') {
            return false
        }

        const normalized = countryCode.trim().toUpperCase();

        if (!normalized || normalized === CountryStats.UNSPECIFIED_CODE) {
            return false
        }

        const contributorsStore = me.getContributorsStore(),
              countryFilter     = contributorsStore?.getFilter('countryCode');

        if (countryFilter) {
            countryFilter.value = normalized
        }

        const homeController = me.getHomeController();

        if (homeController?.syncCountryField) {
            homeController.syncCountryField(normalized)
        } else {
            const countryField = me.getCountryField(),
                  lowerCode    = normalized.toLowerCase();

            if (countryField) {
                countryField.value = countryField.store?.get(lowerCode) ? lowerCode : null
            }
        }

        Neo.Main?.setRoute?.({
            value   : '/home',
            windowId: me.windowId
        });

        return true
    }

    /**
     * @summary Returns the active `DevIndex.store.Contributors` instance bound to this analytics view.
     * @returns {Neo.data.Store|null}
     */
    getContributorsStore() {
        let me = this;

        return me.boundContributorsStore || me.component?.contributorsStore || me.getStateProvider()?.getStore('contributors') || null
    }

    /**
     * @summary Resolves the Home view's `country-field` selector if `home/MainContainer` is currently mounted.
     * @returns {Neo.form.field.Country|null}
     * @protected
     */
    getCountryField() {
        let viewport = this.component?.up?.('viewport');

        return viewport?.getReference?.('country-field') || null
    }

    /**
     * @summary Resolves the Home view's controller if `home/MainContainer` has been instantiated.
     * @returns {DevIndex.view.home.MainContainerController|null}
     * @protected
     */
    getHomeController() {
        let viewport    = this.component?.up?.('viewport'),
            mainContent = viewport?.getReference?.('main-content'),
            homeView    = mainContent?.items?.[0];

        return homeView?.controller || null
    }

    /**
     * @summary Rebinds listeners when the component's `contributorsStore` config changes.
     * @param {Neo.data.Store|null} value
     * @param {Neo.data.Store|null} oldValue
     */
    onContributorsStoreChange(value, oldValue) {
        this.syncContributorsStore(value)
    }

    /**
     * @summary Updates the aggregated country grid when the shared `Contributors` store loads or finishes streaming.
     *
     * Ignores sort-only `load` notifications and avoids thrashing on every streaming chunk by rendering
     * an initial preview once data arrives, then computing the exact full aggregate when streaming finishes.
     *
     * @param {Object} [data] Store `load` event payload.
     */
    onContributorsStoreLoad(data) {
        let me = this;

        if (data?.isSort) {
            return
        }

        if (data?.isLoading) {
            if (!me.hasStreamingPreview) {
                me.hasStreamingPreview = true;
                me.refreshAggregation()
            }

            return
        }

        me.hasStreamingPreview = false;
        me.refreshAggregation()
    }

    /**
     * @summary Handles a click on a country analytics row by filtering the main directory to that country.
     * @param {Object} data Grid `rowClick` payload containing `{body, data, record}`.
     */
    onCountryRowClick(data) {
        let record = data?.record;

        if (!record || !record.isFilterable || !record.countryCode) {
            return
        }

        this.filterByCountry(record.countryCode)
    }

    /**
     * @summary Recomputes country density rows from the live `Contributors` store and updates header summary labels.
     * @returns {{developerCount: Number, specifiedCountryCount: Number, topCountry: Object|null, totalRowCount: Number}|null}
     */
    refreshAggregation() {
        let me                = this,
            contributorsStore = me.getContributorsStore(),
            grid              = me.getReference('country-grid'),
            statsStore        = grid?.store;

        if (!contributorsStore || !statsStore?.loadFromContributors) {
            return null
        }

        const summary = statsStore.loadFromContributors(contributorsStore);

        me.updateSummaryLabels(summary);

        return summary
    }

    /**
     * @summary Attaches `load` listeners to the shared `Contributors` store and runs an immediate pass if data is already present.
     * @param {Neo.data.Store|null} store
     * @protected
     */
    syncContributorsStore(store) {
        let me = this;

        if (me.boundContributorsStore === store) {
            return
        }

        me.unbindContributorsStore();
        me.boundContributorsStore = store || null;
        me.hasStreamingPreview    = false;

        if (store) {
            store.on('load', me.onContributorsStoreLoad, me);

            const existingCount = store.allItems?.count ?? store.count ?? 0;

            if (me.getReference('country-grid') && (existingCount > 0 || store.isLoaded)) {
                me.refreshAggregation()
            }
        }
    }

    /**
     * @summary Detaches `load` listeners from the previously bound `Contributors` store.
     * @protected
     */
    unbindContributorsStore() {
        let me    = this,
            store = me.boundContributorsStore;

        if (store && !store.isDestroyed) {
            store.un('load', me.onContributorsStoreLoad, me)
        }

        me.boundContributorsStore = null
    }

    /**
     * @summary Projects aggregated counts and leading country metrics into the summary header labels.
     * @param {Object} summary Aggregate counts returned by `CountryStats#loadFromContributors`.
     * @protected
     */
    updateSummaryLabels(summary) {
        let me             = this,
            fmt            = me.numberFormatter,
            countriesLabel = me.getReference('countries-count-label'),
            devsLabel      = me.getReference('developers-count-label'),
            topLabel       = me.getReference('top-country-label');

        if (countriesLabel) {
            countriesLabel.text = `Countries: ${fmt.format(summary.specifiedCountryCount)}`
        }

        if (devsLabel) {
            devsLabel.text = `Indexed Developers: ${fmt.format(summary.developerCount)}`
        }

        if (topLabel) {
            if (summary.topCountry) {
                topLabel.text = `Top Country: ${summary.topCountry.countryName} (${summary.topCountry.sharePercent.toFixed(1)}%)`
            } else {
                topLabel.text = 'Top Country: —'
            }
        }
    }
}

export default Neo.setupClass(CountryAnalyticsController);
