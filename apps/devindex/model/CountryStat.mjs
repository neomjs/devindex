import Model from '../../../node_modules/neo.mjs/src/data/Model.mjs';

/**
 * @summary Data model representing aggregated open-source developer density metrics for a single country or region.
 * @class DevIndex.model.CountryStat
 * @extends Neo.data.Model
 */
class CountryStat extends Model {
    static config = {
        /**
         * @member {String} className='DevIndex.model.CountryStat'
         * @protected
         */
        className: 'DevIndex.model.CountryStat',
        /**
         * @member {Object[]} fields
         * @reactive
         */
        fields: [
            {name: 'countryCode',                 type: 'String'},
            {name: 'flagCode',                    type: 'String',  defaultValue: null},
            {name: 'countryName',                 type: 'String'},
            {name: 'developerCount',              type: 'Integer', defaultValue: 0},
            {name: 'sharePercent',                type: 'Float',   defaultValue: 0},
            {name: 'relativeSharePercent',        type: 'Float',   defaultValue: 0},
            {name: 'totalContributions',          type: 'Integer', defaultValue: 0},
            {name: 'medianContributions',         type: 'Float',   defaultValue: 0},
            {name: 'sponsorableCount',            type: 'Integer', defaultValue: 0},
            {name: 'hireableCount',               type: 'Integer', defaultValue: 0},
            {name: 'topContributorLogin',         type: 'String',  defaultValue: ''},
            {name: 'topContributorContributions', type: 'Integer', defaultValue: 0},
            {name: 'isFilterable',                type: 'Boolean', defaultValue: true}
        ]
    }
}

export default Neo.setupClass(CountryStat);
