import {isDescriptor, mergeFrom} from '../../../../node_modules/neo.mjs/src/core/ConfigSymbols.mjs';
import Container                 from '../../../../node_modules/neo.mjs/src/container/Base.mjs';
import CountryAnalyticsController from './CountryAnalyticsController.mjs';
import CountryFlagComponent      from '../../../../node_modules/neo.mjs/src/grid/column/component/CountryFlag.mjs';
import CountryStats              from '../../store/CountryStats.mjs';
import GridContainer             from '../../../../node_modules/neo.mjs/src/grid/Container.mjs';

const numberFormatter = new Intl.NumberFormat();

/**
 * @summary Country & Region Open-Source Density analytics view displaying sortable per-country metrics derived from the live Contributors store.
 * @class DevIndex.view.analytics.CountryAnalyticsContainer
 * @extends Neo.container.Base
 */
class CountryAnalyticsContainer extends Container {
    static config = {
        /**
         * @member {String} className='DevIndex.view.analytics.CountryAnalyticsContainer'
         * @protected
         */
        className: 'DevIndex.view.analytics.CountryAnalyticsContainer',
        /**
         * @member {String[]} baseCls=['devindex-country-analytics','neo-container']
         * @protected
         */
        baseCls: ['devindex-country-analytics', 'neo-container'],
        /**
         * @member {Object} bind
         * @reactive
         */
        bind: {
            contributorsStore: 'stores.contributors'
        },
        /**
         * @member {Neo.controller.Component} controller=CountryAnalyticsController
         * @reactive
         */
        controller: CountryAnalyticsController,
        /**
         * Shared live `DevIndex.store.Contributors` instance bound from `ViewportStateProvider`.
         * @member {Neo.data.Store|null} contributorsStore_=null
         * @reactive
         */
        contributorsStore_: null,
        /**
         * Customization hook merged into the Country Analytics `Neo.grid.Container` child.
         * @member {Object} gridConfig_
         * @reactive
         */
        gridConfig_: {
            [isDescriptor]: true,
            merge         : 'deep',
            value         : {
                module   : GridContainer,
                cls      : ['devindex-country-grid'],
                flex     : 1,
                listeners: {
                    rowClick: 'onCountryRowClick'
                },
                rowHeight     : 44,
                store         : {
                    module: CountryStats
                },
                columnDefaults: {
                    cellAlign           : 'right',
                    defaultSortDirection: 'DESC'
                },
                columns: [{
                    type     : 'index',
                    dataField: 'countryCode',
                    sortable : false,
                    text     : '#',
                    width    : 56
                }, {
                    type                : 'component',
                    cellAlign           : 'left',
                    cellCls             : ({record}) => record.isFilterable ? ['devindex-country-cell'] : ['devindex-country-cell', 'devindex-country-unspecified'],
                    dataField           : 'countryName',
                    defaultSortDirection: 'ASC',
                    text                : 'Country',
                    width               : 230,
                    component           : ({record}) => ({
                        module     : CountryFlagComponent,
                        countryCode: record.flagCode,
                        location   : record.countryName
                    })
                }, {
                    cellCls  : ['devindex-developers-cell'],
                    dataField: 'developerCount',
                    text     : 'Developers',
                    width    : 200,
                    renderer : ({record, value}) => {
                        const barWidth = value > 0
                            ? Math.min(100, Math.max(2, record.relativeSharePercent || 0))
                            : 0;

                        return {
                            cls: ['devindex-share-cell'],
                            cn : [{
                                cls: ['devindex-share-track'],
                                cn : [{
                                    cls  : ['devindex-share-fill'],
                                    style: {width: `${barWidth.toFixed(1)}%`}
                                }]
                            }, {
                                cls : ['devindex-share-value'],
                                tag : 'span',
                                text: numberFormatter.format(value || 0)
                            }]
                        }
                    }
                }, {
                    dataField: 'sharePercent',
                    text     : '% of Index',
                    width    : 115,
                    renderer : ({value}) => `${(value || 0).toFixed(2)}%`
                }, {
                    dataField: 'totalContributions',
                    text     : 'Total Contributions',
                    width    : 165,
                    renderer : ({value}) => numberFormatter.format(value || 0)
                }, {
                    dataField: 'medianContributions',
                    text     : 'Median Contributions',
                    width    : 170,
                    renderer : ({value}) => numberFormatter.format(Math.round(value || 0))
                }, {
                    dataField: 'sponsorableCount',
                    text     : 'Sponsorable',
                    width    : 130,
                    renderer : ({value}) => numberFormatter.format(value || 0)
                }, {
                    dataField: 'hireableCount',
                    text     : 'Hireable',
                    width    : 120,
                    renderer : ({value}) => numberFormatter.format(value || 0)
                }, {
                    cellAlign           : 'left',
                    cellCls             : ['devindex-top-contributor-cell'],
                    dataField           : 'topContributorLogin',
                    defaultSortDirection: 'ASC',
                    text                : 'Top Contributor',
                    width               : 240,
                    renderer            : ({record, value}) => {
                        if (!value) {
                            return '—'
                        }

                        return {
                            cls: ['devindex-top-contributor'],
                            cn : [{
                                cls : ['devindex-top-contributor-login'],
                                tag : 'span',
                                text: `@${value}`
                            }, {
                                cls : ['devindex-top-contributor-total'],
                                tag : 'span',
                                text: numberFormatter.format(record.topContributorContributions || 0)
                            }]
                        }
                    }
                }]
            }
        },
        /**
         * Customization hook merged into the analytics summary header child.
         * @member {Object} headerConfig_
         * @reactive
         */
        headerConfig_: {
            [isDescriptor]: true,
            merge         : 'deep',
            value         : {
                module: Container,
                cls   : ['devindex-analytics-header'],
                flex  : 'none',
                layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
                items : [{
                    module: Container,
                    cls   : ['devindex-analytics-heading'],
                    layout: {ntype: 'vbox', align: 'start'},
                    items : [{
                        ntype: 'component',
                        cls  : ['devindex-analytics-title'],
                        tag  : 'h1',
                        text : 'Country & Region Open-Source Density'
                    }, {
                        ntype: 'component',
                        cls  : ['devindex-analytics-subtitle'],
                        tag  : 'p',
                        text : 'Aggregated client-side from the live DevIndex dataset. Click any country row to filter the main directory.'
                    }]
                }, {
                    module: Container,
                    cls   : ['devindex-analytics-kpis'],
                    layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
                    items : [{
                        ntype    : 'label',
                        cls      : ['devindex-analytics-kpi'],
                        reference: 'countries-count-label',
                        text     : 'Countries: 0'
                    }, {
                        ntype    : 'label',
                        cls      : ['devindex-analytics-kpi'],
                        reference: 'developers-count-label',
                        text     : 'Indexed Developers: 0'
                    }, {
                        ntype    : 'label',
                        cls      : ['devindex-analytics-kpi'],
                        reference: 'top-country-label',
                        text     : 'Top Country: —'
                    }]
                }]
            }
        },
        /**
         * @member {Object} items
         * @reactive
         */
        items: {
            [isDescriptor]: true,
            clone         : 'deep',
            merge         : 'deep',
            value         : {
                'analytics-card': {
                    module   : Container,
                    cls      : ['devindex-analytics-card'],
                    flex     : 1,
                    layout   : {ntype: 'vbox', align: 'stretch'},
                    reference: 'analytics-card',
                    items    : {
                        'summary-header': {
                            [mergeFrom]: 'headerConfig',
                            reference  : 'summary-header'
                        },
                        'country-grid': {
                            [mergeFrom]: 'gridConfig',
                            reference  : 'country-grid'
                        }
                    }
                }
            }
        },
        /**
         * @member {Object} layout={ntype:'vbox',align:'stretch'}
         * @reactive
         */
        layout: {ntype: 'vbox', align: 'stretch'}
    }

    /**
     * @summary Notifies the controller whenever the bound shared `Contributors` store updates.
     * @param {Neo.data.Store|null} value
     * @param {Neo.data.Store|null} oldValue
     * @protected
     */
    afterSetContributorsStore(value, oldValue) {
        if (value !== oldValue) {
            this.controller?.onContributorsStoreChange(value, oldValue)
        }
    }
}

export default Neo.setupClass(CountryAnalyticsContainer);
