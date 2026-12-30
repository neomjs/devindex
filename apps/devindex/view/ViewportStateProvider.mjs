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
                module  : Contributors,
                autoLoad: false
            }
        }
    }
}

export default Neo.setupClass(ViewportStateProvider);
