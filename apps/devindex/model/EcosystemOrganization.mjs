import Model from '../../../node_modules/neo.mjs/src/data/Model.mjs';

/**
 * @summary Represents an aggregated GitHub organization computed from the loaded Contributors store.
 *
 * @class DevIndex.model.EcosystemOrganization
 * @extends Neo.data.Model
 */
class EcosystemOrganization extends Model {
    static config = {
        /**
         * @member {String} className='DevIndex.model.EcosystemOrganization'
         * @protected
         */
        className: 'DevIndex.model.EcosystemOrganization',
        /**
         * @member {Object[]} fields
         */
        fields: [{
            defaultValue: null,
            name        : 'avatarUrl',
            type        : 'String'
        }, {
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
            name: 'login',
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

export default Neo.setupClass(EcosystemOrganization);
