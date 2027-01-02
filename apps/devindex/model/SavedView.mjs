import Model from '../../../node_modules/neo.mjs/src/data/Model.mjs';

/**
 * @summary Data model representing a locally persisted DevIndex filter, sort, and data-mode preset.
 *
 * @class DevIndex.model.SavedView
 * @extends Neo.data.Model
 */
class SavedView extends Model {
    static config = {
        /**
         * @member {String} className='DevIndex.model.SavedView'
         * @protected
         */
        className: 'DevIndex.model.SavedView',
        /**
         * @member {Object[]} fields
         * @reactive
         */
        fields: [{
            defaultValue: null,
            name        : 'createdAt',
            type        : 'String'
        }, {
            defaultValue: 'total',
            name        : 'dataMode',
            type        : 'String'
        }, {
            defaultValue: null,
            name        : 'filters',
            type        : 'Object'
        }, {
            name: 'id',
            type: 'String'
        }, {
            name: 'name',
            type: 'String'
        }, {
            defaultValue: 'DESC',
            name        : 'sortDirection',
            type        : 'String'
        }, {
            defaultValue: 'totalContributions',
            name        : 'sortProperty',
            type        : 'String'
        }, {
            defaultValue: null,
            name        : 'updatedAt',
            type        : 'String'
        }]
    }
}

export default Neo.setupClass(SavedView);
