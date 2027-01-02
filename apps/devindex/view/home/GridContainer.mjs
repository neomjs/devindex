import BaseGridContainer from '../../../../node_modules/neo.mjs/src/grid/Container.mjs';
import Heuristics        from './component/Heuristics.mjs';

const
    dataModePrefixes = {
        commits: 'c',
        private: 'p',
        public : 'pu',
        total  : ''
    },
    dataModeTotalFields = {
        commits: 'totalCommits',
        private: 'totalPrivateContributions',
        public : 'totalPublicContributions',
        total  : 'totalContributions'
    },
    totalContributionFields = new Set(Object.values(dataModeTotalFields)),
    regexYearColumn         = /^(c|p|pu)?y\d{4}$/;

/**
 * @summary Main leaderboard grid supporting dynamic contribution data modes, yearly heatmap columns, and live sparklines.
 *
 * @class DevIndex.view.home.GridContainer
 * @extends Neo.grid.Container
 */
class GridContainer extends BaseGridContainer {
    static config = {
        /**
         * @member {String} className='DevIndex.view.home.GridContainer'
         * @protected
         */
        className: 'DevIndex.view.home.GridContainer',
        /**
         * @member {Boolean} animateVisuals_=true
         * @reactive
         */
        animateVisuals_: true,
        /**
         * @member {String[]} cls=['devindex-grid-container']
         */
        cls: ['devindex-grid-container'],
        /**
         * @member {String} dataMode_='total'
         * @reactive
         */
        dataMode_: 'total',
        /**
         * @member {Object} body
         * @reactive
         */
        body: {
            bufferColumnRange: 1,
            listeners        : {
                isScrollingChange: 'onGridIsScrollingChange'
            }
        },
        /**
         * Default configs for each column
         * @member {Object} columnDefaults
         */
        columnDefaults: {
            cellAlign           : 'left',
            defaultSortDirection: 'DESC',
            width               : 150
        },
        /**
         * @member {Number} rowHeight=50
         */
        rowHeight: 50,
        /**
         * @member {Object} view
         * @reactive
         */
        view: {
            bufferRowRange: 1
        }
    }

    /**
     * @param {Object} config
     */
    construct(config) {
        super.construct(config);
        this.buildDynamicColumns()
    }

    /**
     * @summary Remaps dynamic column fields and active sort property for the selected contribution mode and repaints mounted cells.
     * @param {String} value    Selected contribution mode.
     * @param {String} oldValue Previous contribution mode.
     */
    afterSetDataMode(value, oldValue) {
        if (oldValue === undefined) return;

        let me           = this,
            {store}      = me,
            activeSorter = store?.sorters?.[0],
            prefix       = dataModePrefixes[value] ?? '',
            totalField   = dataModeTotalFields[value] ?? dataModeTotalFields.total;

        // 1. Update Column DataFields & Components
        me.columns.items.forEach(column => {
            let {dataField} = column,
                newDataField;

            if (regexYearColumn.test(dataField)) {
                // Switch between 'y2020', 'cy2020', 'py2020', 'puy2020'
                newDataField = prefix + 'y' + dataField.slice(-4)
            } else if (totalContributionFields.has(dataField)) {
                newDataField = totalField
            } else if (dataField === 'activity') {
                // Update Sparkline Component to read from correct prefix while keeping usePulse binding
                column.component = me.createActivitySparklineComponent(value)
            }

            if (newDataField && newDataField !== dataField) {
                // Update Column
                column.dataField = newDataField
            }
        });

        // 2. Update Active Sorter if needed
        if (activeSorter) {
            let mapped = GridContainer.mapSortPropertyForDataMode(activeSorter.property, value);

            if (mapped && mapped !== activeSorter.property) {
                activeSorter.property = mapped
            }
        }

        // 3. Refresh Grid View
        me.repaintCells()
    }

    /**
     *
     */
    buildDynamicColumns() {
        const
            currentYear      = new Date().getFullYear(),
            endYear          = currentYear,
            activityDuration = endYear - 2010 + 1,
            columns          = [{
                type     : 'index',
                dataField: 'id',
                text     : '#',
                width    : 60,
                cellAlign: 'right'
            }, {
                dataField           : 'rank',
                text                : 'Rank',
                width               : 60,
                cellAlign           : 'right',
                defaultSortDirection: 'ASC'
            }, {
                type     : 'githubUser',
                dataField: 'login',
                text     : 'User',
                width    : 250
            }, {
                dataField           : 'totalContributions',
                text                : 'Total',
                width               : 100,
                cellAlign           : 'right',
                defaultSortDirection: 'DESC',
                renderer            : ({value}) => new Intl.NumberFormat().format(value)
            }, {
                dataField           : 'commitRatio',
                text                : 'Commits %',
                width               : 90,
                cellAlign           : 'right',
                defaultSortDirection: 'DESC',
                renderer            : ({value}) => (value || 0).toFixed(2)
            }, {
                dataField           : 'privateContributionsRatio',
                text                : 'Private %',
                width               : 90,
                cellAlign           : 'right',
                defaultSortDirection: 'DESC',
                renderer            : ({value}) => value ? value.toFixed(2) : ''
            }, {
                type     : 'component',
                dataField: 'heuristics',
                text     : 'Impact',
                width    : 100,
                component: ({record}) => ({
                    module     : Heuristics,
                    heuristics : record.heuristics || record.hm
                })
            }, {
                dataField  : 'activity',
                text       : `Activity (${activityDuration}y)`,
                width      : 160,
                type       : 'sparkline',
                useBindings: true,
                component  : this.createActivitySparklineComponent()
            }, {
                type          : 'iconLink',
                dataField     : 'topRepo',
                cellIconCls   : 'fa-brands fa-github',
                labelFormatter: val => val?.[1] ? new Intl.NumberFormat().format(val[1]) : null,
                text          : 'Top Repo',
                urlFormatter  : val => val ? `https://github.com/${val[0]}` : null,
                width         : 100
            }, {
                dataField: 'company',
                text     : 'Company',
                width    : 200,
                renderer : ({value}) => value ? value.replace(/^@/, '') : ''
            }, {
                type     : 'countryFlag',
                dataField: 'countryCode',
                sortable : false,
                text     : 'Location',
                width    : 200
            }, {
                type       : 'iconLink',
                cellAlign  : 'center',
                dataField  : 'website',
                cellCls    : 'devindex-column-website',
                cellIconCls: 'fa fa-home',
                text       : 'Website',
                width      : 65
            }, {
                type     : 'linkedin',
                cellAlign: 'center',
                dataField: 'linkedinUrl',
                cellCls  : 'devindex-column-linkedin',
                text     : 'LI',
                width    : 40
            }, {
                type       : 'icon',
                cellAlign  : 'center',
                dataField  : 'isHireable',
                cellCls    : 'devindex-column-hireable',
                cellIconCls: 'fas fa-circle-check',
                text       : 'Hireable',
                width      : 65
            }, {
                type       : 'iconLink',
                cellAlign  : 'center',
                dataField  : 'twitter',
                cellCls    : 'devindex-column-twitter',
                cellIconCls: 'fa-brands fa-x-twitter',
                text       : 'X',
                urlFormatter: val => val ? (String(val).startsWith('http') ? val : `https://x.com/${val}`) : null,
                width      : 40
            }, {
                type     : 'githubOrgs',
                dataField: 'organizations',
                text     : 'Orgs',
                width    : 150
            }, {
                dataField: 'followers',
                text     : 'Followers',
                width    : 100,
                cellAlign: 'right',
                renderer : ({value}) => value ? new Intl.NumberFormat().format(value) : '-'
            }, {
                type          : 'iconLink',
                cellAlign     : 'center',
                cellCls       : 'devindex-column-sponsors',
                dataField     : 'hasSponsors',
                cellIconCls   : 'fa-regular fa-heart',
                labelFormatter: val => val != null ? String(val) : null,
                text          : 'Sponsors',
                urlFormatter  : (val, record) => val != null ? `https://github.com/sponsors/${record.login}` : null,
                width         : 80
            }, {
                dataField: 'firstYear',
                text     : 'Since', width: 80,
                cellAlign: 'center'
            }];

        // Add Year Columns
        for (let year = endYear; year >= 2010; year--) {
            columns.push({
                dataField: `y${year}`,
                text     : String(year),
                width    : 80,
                cellAlign: 'center',
                renderer : ({value}) => value || '',
                cellCls  : ({value}) => {
                    let cls = ['neo-heatmap'];

                    if (!value) {
                        cls.push('heatmap-cell-0')
                    } else if (value < 100) {
                        cls.push('heatmap-cell-1')
                    } else if (value < 1000) {
                        cls.push('heatmap-cell-2')
                    } else {
                        cls.push('heatmap-cell-3')
                    }

                    return cls
                }
            });
        }

        columns.push({
            dataField: 'lastUpdated',
            text     : 'Updated',
            width    : 120,
            cellAlign: 'right',
            renderer : ({value}) => new Date(value).toISOString().split('T')[0]
        });

        this.columns = columns
    }

    /**
     * @summary Builds the Sparkline column's `component` factory for a contribution mode while preserving `usePulse` binding.
     * @param {String} [dataMode=this.dataMode] Contribution mode (`'total'`, `'public'`, `'private'`, or `'commits'`).
     * @returns {Function} Cell component config factory returning `{bind, values}`.
     */
    createActivitySparklineComponent(dataMode=this.dataMode) {
        let prefix = dataModePrefixes[dataMode] ?? '';

        return ({record}) => {
            let data    = [],
                endYear = new Date().getFullYear(),
                i       = 2010;

            for (; i <= endYear; i++) {
                data.push(record[`${prefix}y${i}`] || 0)
            }

            return {
                bind  : {usePulse: data => data.animateGridVisuals},
                values: data
            }
        }
    }

    /**
     * @summary Maps a total-contribution, year, or topRepo sort property to the matching field for `dataMode`.
     * @param {String} property Candidate sort property name.
     * @param {String} dataMode Contribution metric mode (`'total'`, `'public'`, `'private'`, or `'commits'`).
     * @returns {String} Resolved store sort property for the target data mode.
     * @static
     */
    static mapSortPropertyForDataMode(property, dataMode) {
        if (!property || typeof property !== 'string') {
            return dataModeTotalFields[dataMode] ?? dataModeTotalFields.total
        }

        if (property === 'topRepo') {
            return 'topRepoCount'
        }

        if (regexYearColumn.test(property)) {
            let prefix = dataModePrefixes[dataMode] ?? '';

            return prefix + 'y' + property.slice(-4)
        }

        if (totalContributionFields.has(property)) {
            return dataModeTotalFields[dataMode] ?? dataModeTotalFields.total
        }

        return property
    }

    /**
     * @summary Applies column header sort requests after remapping mode-specific total and year fields.
     * @param {Object} opts Sort request payload containing `property` and `direction`.
     */
    onSortColumn(opts) {
        let me         = this,
            {dataMode} = me,
            sortOpts   = {...opts};

        sortOpts.property = GridContainer.mapSortPropertyForDataMode(sortOpts.property, dataMode);

        me.store.sort(sortOpts);
        me.removeSortingCss(opts.property)
    }

    /**
     * @summary Synchronizes column header sort visuals and `aria-sort` state after a programmatic store sort
     * without triggering redundant header `sort` events.
     * @param {String|null} property  Active store sort property.
     * @param {String|null} direction Active sort direction (`'ASC'` or `'DESC'`), or null to clear.
     */
    syncHeaderSortState(property, direction) {
        let me          = this,
            headerField = property === 'topRepoCount' ? 'topRepo' : property;

        me.removeSortingCss(headerField);

        if (!headerField || !direction) {
            return
        }

        me.headerWrapper?.getToolbars().forEach(toolbar => {
            toolbar.items.forEach(button => {
                if (button.dataField === headerField) {
                    button._isSorted         = direction;
                    button.vdom['aria-sort'] = direction === 'ASC' ? 'ascending' : 'descending';
                    button.removeAddCls(
                        direction === 'ASC' ? ['neo-sort-desc', 'neo-sort-hidden'] : ['neo-sort-asc', 'neo-sort-hidden'],
                        direction === 'ASC' ? 'neo-sort-asc' : 'neo-sort-desc'
                    )
                }
            })
        })
    }
}

export default Neo.setupClass(GridContainer);
