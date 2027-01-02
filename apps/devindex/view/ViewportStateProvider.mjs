import Contributors  from '../store/Contributors.mjs';
import SavedViews    from '../store/SavedViews.mjs';
import StateProvider from '../../../node_modules/neo.mjs/src/state/Provider.mjs';

/**
 * @summary Shared viewport-level state provider holding visual preferences, responsive size, and the shared
 * `contributors` store consumed by the main leaderboard, Country & Region Analytics, and Ecosystem Explorer.
 *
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
             * Ordered GitHub logins currently selected for head-to-head career comparison (max 5).
             * @member {String[]} data.compareLogins=[]
             */
            compareLogins: [],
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
            size: null,
            /**
             * Normalized lowercase GitHub logins currently bookmarked in the local watchlist.
             * @member {String[]} data.watchlistLogins=[]
             */
            watchlistLogins: []
        },
        /**
         * @member {Object} stores
         * @reactive
         */
        stores: {
            contributors: {
                autoLoad: false,
                module  : Contributors
            },
            savedViews: {
                module: SavedViews
            }
        }
    }
}

export default Neo.setupClass(ViewportStateProvider);
