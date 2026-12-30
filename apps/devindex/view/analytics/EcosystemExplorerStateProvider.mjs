import EcosystemOrganizations from '../../store/EcosystemOrganizations.mjs';
import EcosystemRepositories  from '../../store/EcosystemRepositories.mjs';
import StateProvider          from '../../../../node_modules/neo.mjs/src/state/Provider.mjs';

/**
 * @summary State provider for the Ecosystem Explorer view, owning the aggregated Organizations and
 * Top Repositories stores plus summary counters and active filter badges.
 *
 * @class DevIndex.view.analytics.EcosystemExplorerStateProvider
 * @extends Neo.state.Provider
 */
class EcosystemExplorerStateProvider extends StateProvider {
    static config = {
        /**
         * @member {String} className='DevIndex.view.analytics.EcosystemExplorerStateProvider'
         * @protected
         */
        className: 'DevIndex.view.analytics.EcosystemExplorerStateProvider',
        /**
         * @member {Object} data
         */
        data: {
            /**
             * Currently active `organization` filter value on the main Contributors store.
             * @member {String|null} data.activeOrganizationFilter=null
             */
            activeOrganizationFilter: null,
            /**
             * Currently active `topRepo` filter value on the main Contributors store.
             * @member {String|null} data.activeTopRepoFilter=null
             */
            activeTopRepoFilter: null,
            /**
             * Total number of contributors currently indexed in the shared Contributors store.
             * @member {Number} data.contributorCount=0
             */
            contributorCount: 0,
            /**
             * Number of organizations matching the current instant search query.
             * @member {Number} data.filteredOrganizationCount=0
             */
            filteredOrganizationCount: 0,
            /**
             * Number of repositories matching the current instant search query.
             * @member {Number} data.filteredRepositoryCount=0
             */
            filteredRepositoryCount: 0,
            /**
             * Total unique organizations aggregated from the Contributors store.
             * @member {Number} data.organizationCount=0
             */
            organizationCount: 0,
            /**
             * Total unique top repositories aggregated from the Contributors store.
             * @member {Number} data.repositoryCount=0
             */
            repositoryCount: 0
        },
        /**
         * @member {Object} stores
         */
        stores: {
            organizations: {
                module: EcosystemOrganizations
            },
            repositories: {
                module: EcosystemRepositories
            }
        }
    }
}

export default Neo.setupClass(EcosystemExplorerStateProvider);
