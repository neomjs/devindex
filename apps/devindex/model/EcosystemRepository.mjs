import Model from '../../../node_modules/neo.mjs/src/data/Model.mjs';

/**
 * @summary Represents an aggregated top GitHub repository computed from the loaded Contributors store.
 *
 * @class DevIndex.model.EcosystemRepository
 * @extends Neo.data.Model
 */
class EcosystemRepository extends Model {
    static config = {
        /**
         * @member {String} className='DevIndex.model.EcosystemRepository'
         * @protected
         */
        className: 'DevIndex.model.EcosystemRepository',
        /**
         * @member {Object[]} fields
         */
        fields: [{
            defaultValue: 0,
            name        : 'contributorCount',
            type        : 'Integer'
        }, {
            defaultValue: null,
            name        : 'githubUrl',
            type        : 'String'
        }, {
            name: 'id',
            type: 'String'
        }, {
            defaultValue: '',
            name        : 'name',
            type        : 'String'
        }, {
            defaultValue: '',
            name        : 'owner',
            type        : 'String'
        }, {
            name: 'slug',
            type: 'String'
        }, {
            defaultValue: 0,
            name        : 'topContributorContributions',
            type        : 'Integer'
        }, {
            defaultValue: '',
            name        : 'topContributorLogin',
            type        : 'String'
        }, {
            defaultValue: '',
            name        : 'topContributorName',
            type        : 'String'
        }, {
            defaultValue: 0,
            name        : 'totalContributions',
            type        : 'Integer'
        }]
    }
}

export default Neo.setupClass(EcosystemRepository);
