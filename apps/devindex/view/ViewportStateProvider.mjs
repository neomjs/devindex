import Contributors  from '../store/Contributors.mjs';
import StateProvider from '../../../node_modules/neo.mjs/src/state/Provider.mjs';

/**
 * @summary Root state provider for DevIndex managing shared viewport preferences and the singleton `contributors` store.
 * @class DevIndex.view.ViewportStateProvider
 * @extends Neo.state.Provider
 */
class ViewportStateProvider extends StateProvider {
    static config = {
        /**
         * @member {String} className='DevIndex.view.ViewportStateProvider'
         * @protected
         */
        className: 'DevIndex.view.ViewportStateProvider',
        /**
         * @member {Object} data
         */
        data: {
            /**
             * @member {Boolean} data.animateGridVisuals=true
             */
            animateGridVisuals: true,
            /**
             * @member {Boolean} data.slowHeaderVisuals=false
             */
            slowHeaderVisuals: false,
            /**
             * @member {Boolean} data.isScrolling=false
             */
            isScrolling: false,
            /**
             * Values are: large, medium, small, x-small, null
             * @member {String|null} data.size
             */
            size: null
        },
        /**
         * @member {Object} stores
         * @reactive
         */
        stores: {
            contributors: {
                module: Contributors
            }
        }
    }

    /**
     * @summary Suppresses automatic network streaming for the shared `contributors` store under `unitTestMode` unless explicitly overridden.
     * @param {String} key
     * @param {Class|Object|Neo.core.Base} storeValue
     * @param {Object} storeIds
     * @returns {Class|Object|Neo.core.Base}
     * @protected
     */
    normalizeProviderStoreConfig(key, storeValue, storeIds) {
        let config = super.normalizeProviderStoreConfig(key, storeValue, storeIds);

        if (key === 'contributors' && Neo.config.unitTestMode && Neo.isObject(config) && config.autoLoad === undefined) {
            config.autoLoad = false
        }

        return config
    }
}

export default Neo.setupClass(ViewportStateProvider);
