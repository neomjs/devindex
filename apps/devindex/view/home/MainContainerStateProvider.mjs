import StateProvider from '../../../../node_modules/neo.mjs/src/state/Provider.mjs';

/**
 * @summary Home-view state provider holding contribution mode state while inheriting the shared `contributors` store from `ViewportStateProvider`.
 * @class DevIndex.view.home.MainContainerStateProvider
 * @extends Neo.state.Provider
 */
class MainContainerStateProvider extends StateProvider {
    static config = {
        /**
         * @member {String} className='DevIndex.view.home.MainContainerStateProvider'
         * @protected
         */
        className: 'DevIndex.view.home.MainContainerStateProvider',
        /**
         * @member {Object} data
         */
        data: {
            /**
             * Active contribution metric mode (`'total'`, `'public'`, `'private'`, or `'commits'`).
             * @member {String} data.dataMode='total'
             */
            dataMode: 'total'
        }
    }
}

export default Neo.setupClass(MainContainerStateProvider);
