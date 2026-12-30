import EcosystemRepository from '../model/EcosystemRepository.mjs';
import Store               from '../../../node_modules/neo.mjs/src/data/Store.mjs';

/**
 * @summary Client-side worker store holding aggregated top-repository metrics derived from `DevIndex.store.Contributors`.
 *
 * @class DevIndex.store.EcosystemRepositories
 * @extends Neo.data.Store
 */
class EcosystemRepositories extends Store {
    static config = {
        /**
         * @member {String} className='DevIndex.store.EcosystemRepositories'
         * @protected
         */
        className: 'DevIndex.store.EcosystemRepositories',
        /**
         * @member {Boolean} autoInitRecords=false
         */
        autoInitRecords: false,
        /**
         * @member {Object[]} filters
         */
        filters: [
            {operator: 'like', property: 'slug', value: null}
        ],
        /**
         * @member {String} keyProperty='id'
         */
        keyProperty: 'id',
        /**
         * @member {Neo.data.Model} model=EcosystemRepository
         */
        model: EcosystemRepository,
        /**
         * @member {Object[]} sorters
         */
        sorters: [
            {direction: 'DESC', property: 'contributorCount'},
            {direction: 'DESC', property: 'totalContributions'}
        ]
    }
}

export default Neo.setupClass(EcosystemRepositories);
