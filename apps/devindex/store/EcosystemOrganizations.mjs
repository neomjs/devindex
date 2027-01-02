import EcosystemOrganization from '../model/EcosystemOrganization.mjs';
import Store                 from '../../../node_modules/neo.mjs/src/data/Store.mjs';

/**
 * @summary Client-side worker store holding aggregated organization metrics derived from `DevIndex.store.Contributors`.
 *
 * @class DevIndex.store.EcosystemOrganizations
 * @extends Neo.data.Store
 */
class EcosystemOrganizations extends Store {
    static config = {
        /**
         * @member {String} className='DevIndex.store.EcosystemOrganizations'
         * @protected
         */
        className: 'DevIndex.store.EcosystemOrganizations',
        /**
         * @member {Boolean} autoInitRecords=false
         */
        autoInitRecords: false,
        /**
         * @member {Object[]} filters
         */
        filters: [
            {operator: 'like', property: 'login', value: null}
        ],
        /**
         * @member {String} keyProperty='id'
         */
        keyProperty: 'id',
        /**
         * @member {Neo.data.Model} model=EcosystemOrganization
         */
        model: EcosystemOrganization,
        /**
         * @member {Object[]} sorters
         */
        sorters: [
            {direction: 'DESC', property: 'contributorCount'},
            {direction: 'DESC', property: 'totalContributions'}
        ]
    }
}

export default Neo.setupClass(EcosystemOrganizations);
