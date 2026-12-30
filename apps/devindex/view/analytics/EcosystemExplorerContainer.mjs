import ComboBox     from '../../../../node_modules/neo.mjs/src/form/field/ComboBox.mjs';
import Container    from '../../../../node_modules/neo.mjs/src/container/Base.mjs';
import Controller   from './EcosystemExplorerController.mjs';
import Grid         from '../../../../node_modules/neo.mjs/src/grid/Container.mjs';
import StateProvider from './EcosystemExplorerStateProvider.mjs';
import TextField    from '../../../../node_modules/neo.mjs/src/form/field/Text.mjs';

const createSortOptions = () => [
    {id: 'contributorCount',   name: 'By Contributors'},
    {id: 'totalContributions', name: 'By Contributions'},
    {id: 'name',               name: 'By Name (A–Z)'}
];

const numberFormatter = new Intl.NumberFormat();

/**
 * @summary Ecosystem Explorer view surfacing worker-side aggregations of Top Organizations and Top Repositories
 * across indexed GitHub contributors, with instant search, sorting, safe GitHub links, and click-to-filter navigation.
 *
 * @class DevIndex.view.analytics.EcosystemExplorerContainer
 * @extends Neo.container.Base
 */
class EcosystemExplorerContainer extends Container {
    static config = {
        /**
         * @member {String} className='DevIndex.view.analytics.EcosystemExplorerContainer'
         * @protected
         */
        className: 'DevIndex.view.analytics.EcosystemExplorerContainer',
        /**
         * @member {String[]} baseCls=['devindex-ecosystem-explorer','neo-container']
         * @protected
         */
        baseCls: ['devindex-ecosystem-explorer', 'neo-container'],
        /**
         * @member {Neo.controller.Component} controller=Controller
         * @reactive
         */
        controller: Controller,
        /**
         * @member {Object[]} items
         */
        items: [{
            module   : Container,
            cls      : ['devindex-ecosystem-header'],
            flex     : 'none',
            layout   : {align: 'center', ntype: 'hbox', wrap: 'wrap'},
            reference: 'ecosystem-header',
            items    : [{
                module: Container,
                cls   : ['devindex-ecosystem-title-group'],
                flex  : 1,
                layout: {align: 'stretch', ntype: 'vbox'},
                items : [{
                    ntype: 'component',
                    cls  : ['devindex-ecosystem-title'],
                    tag  : 'h1',
                    text : 'Ecosystem Explorer'
                }, {
                    ntype: 'component',
                    cls  : ['devindex-ecosystem-subtitle'],
                    tag  : 'p',
                    text : 'Live worker-side organization & top-repository rankings across indexed contributors. Click any row to filter the leaderboard.'
                }]
            }, {
                module: Container,
                cls   : ['devindex-ecosystem-stats'],
                flex  : 'none',
                layout: {align: 'center', ntype: 'hbox', wrap: 'wrap'},
                items : [{
                    module: Container,
                    cls   : ['devindex-eco-stat'],
                    layout: {align: 'start', ntype: 'vbox'},
                    items : [{
                        ntype    : 'component',
                        bind     : {text: data => numberFormatter.format(data.contributorCount || 0)},
                        cls      : ['devindex-eco-stat-value'],
                        reference: 'stat-contributors',
                        tag      : 'span',
                        text     : '0'
                    }, {
                        ntype: 'component',
                        cls  : ['devindex-eco-stat-label'],
                        tag  : 'span',
                        text : 'Contributors'
                    }]
                }, {
                    module: Container,
                    cls   : ['devindex-eco-stat'],
                    layout: {align: 'start', ntype: 'vbox'},
                    items : [{
                        ntype    : 'component',
                        bind     : {text: data => numberFormatter.format(data.organizationCount || 0)},
                        cls      : ['devindex-eco-stat-value'],
                        reference: 'stat-organizations',
                        tag      : 'span',
                        text     : '0'
                    }, {
                        ntype: 'component',
                        cls  : ['devindex-eco-stat-label'],
                        tag  : 'span',
                        text : 'Organizations'
                    }]
                }, {
                    module: Container,
                    cls   : ['devindex-eco-stat'],
                    layout: {align: 'start', ntype: 'vbox'},
                    items : [{
                        ntype    : 'component',
                        bind     : {text: data => numberFormatter.format(data.repositoryCount || 0)},
                        cls      : ['devindex-eco-stat-value'],
                        reference: 'stat-repositories',
                        tag      : 'span',
                        text     : '0'
                    }, {
                        ntype: 'component',
                        cls  : ['devindex-eco-stat-label'],
                        tag  : 'span',
                        text : 'Top Repositories'
                    }]
                }]
            }]
        }, {
            module   : Container,
            cls      : ['devindex-ecosystem-panels'],
            flex     : 1,
            layout   : {ntype: 'base'},
            reference: 'ecosystem-panels',
            items    : [{
                module   : Container,
                cls      : ['devindex-ecosystem-panel'],
                layout   : {align: 'stretch', ntype: 'vbox'},
                reference: 'organizations-panel',
                items    : [{
                    module: Container,
                    cls   : ['devindex-eco-panel-header'],
                    flex  : 'none',
                    layout: {align: 'stretch', ntype: 'vbox'},
                    items : [{
                        module: Container,
                        cls   : ['devindex-eco-panel-title-row'],
                        layout: {align: 'center', ntype: 'hbox'},
                        items : [{
                            ntype: 'component',
                            cls  : ['devindex-eco-panel-icon', 'fa-solid', 'fa-building'],
                            tag  : 'span'
                        }, {
                            ntype: 'component',
                            cls  : ['devindex-eco-panel-title'],
                            tag  : 'h2',
                            text : 'Top Organizations'
                        }, {
                            ntype    : 'component',
                            bind     : {
                                text: data => data.filteredOrganizationCount !== data.organizationCount
                                    ? `${numberFormatter.format(data.filteredOrganizationCount || 0)} / ${numberFormatter.format(data.organizationCount || 0)}`
                                    : numberFormatter.format(data.organizationCount || 0)
                            },
                            cls      : ['devindex-eco-panel-count'],
                            reference: 'organizations-count-badge',
                            tag      : 'span',
                            text     : '0'
                        }]
                    }, {
                        module: Container,
                        cls   : ['devindex-eco-panel-controls'],
                        layout: {align: 'center', ntype: 'hbox'},
                        items : [{
                            module         : TextField,
                            clearable      : true,
                            cls            : ['devindex-eco-search-field'],
                            flex           : 1,
                            hideLabel      : true,
                            listeners      : {change: 'onOrganizationsSearchChange'},
                            placeholderText: 'Search organizations…',
                            reference      : 'organizations-search-field'
                        }, {
                            module        : ComboBox,
                            clearable     : false,
                            cls           : ['devindex-eco-sort-field'],
                            editable      : false,
                            flex          : 'none',
                            forceSelection: true,
                            hideLabel     : true,
                            listeners     : {change: 'onOrganizationsSortChange'},
                            reference     : 'organizations-sort-field',
                            store         : {data: createSortOptions()},
                            value         : 'contributorCount',
                            width         : 160
                        }]
                    }]
                }, {
                    module        : Grid,
                    bind          : {store: 'stores.organizations'},
                    body          : {bufferColumnRange: 2},
                    cls           : ['devindex-eco-grid'],
                    columnDefaults: {
                        cellAlign           : 'left',
                        defaultSortDirection: 'DESC'
                    },
                    columns       : [{
                        cellAlign: 'right',
                        dataField: 'id',
                        sortable : false,
                        text     : '#',
                        type     : 'index',
                        width    : 46
                    }, {
                        dataField           : 'login',
                        defaultSortDirection: 'ASC',
                        renderer            : 'renderOrganizationCell',
                        text                : 'Organization',
                        width               : 170
                    }, {
                        cellAlign: 'right',
                        dataField: 'contributorCount',
                        renderer : 'renderNumberCell',
                        text     : 'Devs',
                        width    : 82
                    }, {
                        cellAlign: 'right',
                        dataField: 'totalContributions',
                        renderer : 'renderNumberCell',
                        text     : 'Contributions',
                        width    : 120
                    }, {
                        dataField           : 'topContributorLogin',
                        defaultSortDirection: 'ASC',
                        renderer            : 'renderTopContributorCell',
                        text                : 'Top Contributor',
                        width               : 202
                    }, {
                        cellAlign  : 'center',
                        cellCls    : 'devindex-eco-github-cell',
                        cellIconCls: 'fa-brands fa-github',
                        dataField  : 'githubUrl',
                        sortable   : false,
                        text       : 'GH',
                        type       : 'iconLink',
                        width      : 64
                    }],
                    flex          : 1,
                    listeners     : {cellClick: 'onOrganizationCellClick'},
                    reference     : 'organizations-grid',
                    rowHeight     : 46,
                    view          : {bufferRowRange: 4}
                }]
            }, {
                module   : Container,
                cls      : ['devindex-ecosystem-panel'],
                layout   : {align: 'stretch', ntype: 'vbox'},
                reference: 'repositories-panel',
                items    : [{
                    module: Container,
                    cls   : ['devindex-eco-panel-header'],
                    flex  : 'none',
                    layout: {align: 'stretch', ntype: 'vbox'},
                    items : [{
                        module: Container,
                        cls   : ['devindex-eco-panel-title-row'],
                        layout: {align: 'center', ntype: 'hbox'},
                        items : [{
                            ntype: 'component',
                            cls  : ['devindex-eco-panel-icon', 'fa-solid', 'fa-code-branch'],
                            tag  : 'span'
                        }, {
                            ntype: 'component',
                            cls  : ['devindex-eco-panel-title'],
                            tag  : 'h2',
                            text : 'Top Repositories'
                        }, {
                            ntype    : 'component',
                            bind     : {
                                text: data => data.filteredRepositoryCount !== data.repositoryCount
                                    ? `${numberFormatter.format(data.filteredRepositoryCount || 0)} / ${numberFormatter.format(data.repositoryCount || 0)}`
                                    : numberFormatter.format(data.repositoryCount || 0)
                            },
                            cls      : ['devindex-eco-panel-count'],
                            reference: 'repositories-count-badge',
                            tag      : 'span',
                            text     : '0'
                        }]
                    }, {
                        module: Container,
                        cls   : ['devindex-eco-panel-controls'],
                        layout: {align: 'center', ntype: 'hbox'},
                        items : [{
                            module         : TextField,
                            clearable      : true,
                            cls            : ['devindex-eco-search-field'],
                            flex           : 1,
                            hideLabel      : true,
                            listeners      : {change: 'onRepositoriesSearchChange'},
                            placeholderText: 'Search repositories…',
                            reference      : 'repositories-search-field'
                        }, {
                            module        : ComboBox,
                            clearable     : false,
                            cls           : ['devindex-eco-sort-field'],
                            editable      : false,
                            flex          : 'none',
                            forceSelection: true,
                            hideLabel     : true,
                            listeners     : {change: 'onRepositoriesSortChange'},
                            reference     : 'repositories-sort-field',
                            store         : {data: createSortOptions()},
                            value         : 'contributorCount',
                            width         : 160
                        }]
                    }]
                }, {
                    module        : Grid,
                    bind          : {store: 'stores.repositories'},
                    body          : {bufferColumnRange: 2},
                    cls           : ['devindex-eco-grid'],
                    columnDefaults: {
                        cellAlign           : 'left',
                        defaultSortDirection: 'DESC'
                    },
                    columns       : [{
                        cellAlign: 'right',
                        dataField: 'id',
                        sortable : false,
                        text     : '#',
                        type     : 'index',
                        width    : 46
                    }, {
                        dataField           : 'slug',
                        defaultSortDirection: 'ASC',
                        renderer            : 'renderRepositoryCell',
                        text                : 'Repository',
                        width               : 294
                    }, {
                        cellAlign: 'right',
                        dataField: 'contributorCount',
                        renderer : 'renderNumberCell',
                        text     : 'Top-Repo Devs',
                        width    : 148
                    }, {
                        cellAlign: 'right',
                        dataField: 'totalContributions',
                        renderer : 'renderNumberCell',
                        text     : 'Contributions',
                        width    : 132
                    }, {
                        cellAlign  : 'center',
                        cellCls    : 'devindex-eco-github-cell',
                        cellIconCls: 'fa-brands fa-github',
                        dataField  : 'githubUrl',
                        sortable   : false,
                        text       : 'GH',
                        type       : 'iconLink',
                        width      : 64
                    }],
                    flex          : 1,
                    listeners     : {cellClick: 'onRepositoryCellClick'},
                    reference     : 'repositories-grid',
                    rowHeight     : 46,
                    view          : {bufferRowRange: 4}
                }]
            }]
        }],
        /**
         * @member {Object} layout={align:'stretch',ntype:'vbox'}
         * @reactive
         */
        layout: {align: 'stretch', ntype: 'vbox'},
        /**
         * @member {Neo.state.Provider} stateProvider=StateProvider
         * @reactive
         */
        stateProvider: StateProvider
    }
}

export default Neo.setupClass(EcosystemExplorerContainer);
