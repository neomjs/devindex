import * as selection from '../../../../node_modules/neo.mjs/src/selection/grid/_export.mjs';
import Button         from '../../../../node_modules/neo.mjs/src/button/Base.mjs';
import CheckBox       from '../../../../node_modules/neo.mjs/src/form/field/CheckBox.mjs';
import ComboBox       from '../../../../node_modules/neo.mjs/src/form/field/ComboBox.mjs';
import Container      from '../../../../node_modules/neo.mjs/src/container/Base.mjs';
import Country        from '../../../../node_modules/neo.mjs/src/form/field/Country.mjs';
import Profile        from './ProfileContainer.mjs';
import Radio          from '../../../../node_modules/neo.mjs/src/form/field/Radio.mjs';
import TabContainer   from '../../../../node_modules/neo.mjs/src/tab/Container.mjs';
import TextArea       from '../../../../node_modules/neo.mjs/src/form/field/TextArea.mjs';

/**
 * @summary Collapsible right-hand drawer providing search filters, data-mode selectors, watchlist and saved-view
 * preset controls, contributor profile inspection, and grid performance settings.
 *
 * @class DevIndex.view.home.ControlsContainer
 * @extends Neo.container.Base
 */
class ControlsContainer extends Container {
    static config = {
        /**
         * @member {String} className='DevIndex.view.home.ControlsContainer'
         * @protected
         */
        className: 'DevIndex.view.home.ControlsContainer',
        /**
         * @member {String[]} cls=['devindex-controls-container']
         * @reactive
         */
        cls: ['devindex-controls-container'],
        /**
         * @member {Object[]} items
         * @reactive
         */
        items: [{
            module        : TabContainer,
            cls           : ['devindex-controls-container-content'],
            dragResortable: true,
            reference     : 'controls-tab-container',

            headerToolbar: {
                cls           : ['devindex-tab-header-toolbar'],
                sortZoneConfig: {
                    adjustItemRectsToParent: true
                }
            },

            items: [{
                module: Container,
                header: {text: 'Search'},
                layout: 'vbox',

                items: [{
                    ntype: 'label',
                    cls  : ['devindex-spotlight-label'],
                    text : 'Spotlight Quick-Filters'
                }, {
                    module: Container,
                    cls   : ['devindex-spotlight-filters'],
                    layout: {ntype: 'hbox', wrap: 'wrap'},
                    width : 200,
                    items : [{
                        module         : Button,
                        cls            : ['devindex-spotlight-pill', 'devindex-spotlight-sponsorable'],
                        handler        : 'onSpotlightToggle',
                        iconCls        : 'fa-regular fa-heart',
                        pressed        : false,
                        reference      : 'spotlight-sponsorable',
                        spotlightFilter: 'hasSponsors',
                        text           : 'Sponsorable Maintainers'
                    }, {
                        module         : Button,
                        cls            : ['devindex-spotlight-pill', 'devindex-spotlight-hireable'],
                        handler        : 'onSpotlightToggle',
                        iconCls        : 'fa-solid fa-briefcase',
                        pressed        : false,
                        reference      : 'spotlight-hireable',
                        spotlightFilter: 'isHireable',
                        text           : 'Hireable Contributors'
                    }, {
                        module         : Button,
                        ariaLabel      : 'High-Consistency Organic — exclude accounts with commit ratio above 90%',
                        cls            : ['devindex-spotlight-pill', 'devindex-spotlight-organic'],
                        handler        : 'onSpotlightToggle',
                        iconCls        : 'fa-solid fa-seedling',
                        pressed        : false,
                        reference      : 'spotlight-organic',
                        spotlightFilter: 'commitRatio',
                        text           : 'High-Consistency Organic'
                    }]
                }, {
                    module        : Country,
                    clearable     : true,
                    forceSelection: true,
                    labelPosition : 'inline',
                    labelText     : 'Country',
                    listeners     : {change: 'onFilterChange'},
                    name          : 'countryCode',
                    reference     : 'country-field',
                    showFlags     : true,
                    style         : {marginTop: '.3em'},
                    valueField    : 'code',
                    width         : 200
                }, {
                    ntype        : 'textfield',
                    clearable    : true,
                    editable     : true,
                    labelPosition: 'inline',
                    labelText    : 'Username',
                    listeners    : {change: 'onFilterChange'},
                    name         : 'login',
                    reference    : 'login-field',
                    style        : {marginTop: '.3em'},
                    width        : 200
                }, {
                    ntype        : 'textfield',
                    clearable    : true,
                    editable     : true,
                    labelPosition: 'inline',
                    labelText    : 'Fullname',
                    listeners    : {change: 'onFilterChange'},
                    name         : 'name',
                    reference    : 'name-field',
                    style        : {marginTop: '.3em'},
                    width        : 200
                }, {
                    ntype        : 'textfield',
                    clearable    : true,
                    editable     : true,
                    labelPosition: 'inline',
                    labelText    : 'Bio Search',
                    listeners    : {change: 'onFilterChange'},
                    name         : 'bio',
                    reference    : 'bio-field',
                    style        : {marginTop: '.3em'},
                    width        : 200
                }, {
                    ntype: 'label',
                    style: {marginTop: '1em'},
                    text : 'Data Mode'
                }, {
                    module        : Radio,
                    checked       : true,
                    dataMode      : 'total',
                    hideLabel     : true,
                    hideValueLabel: false,
                    labelText     : '',
                    listeners     : {change: 'onDataModeChange'},
                    name          : 'dataMode',
                    reference     : 'data-mode-total',
                    valueLabel    : 'Total Contributions',
                    width         : 200
                }, {
                    module        : Radio,
                    dataMode      : 'public',
                    hideLabel     : true,
                    hideValueLabel: false,
                    labelText     : '',
                    listeners     : {change: 'onDataModeChange'},
                    name          : 'dataMode',
                    reference     : 'data-mode-public',
                    style         : {marginTop: '.3em'},
                    valueLabel    : 'Public Contributions',
                    width         : 200
                }, {
                    module        : Radio,
                    dataMode      : 'private',
                    hideLabel     : true,
                    hideValueLabel: false,
                    labelText     : '',
                    listeners     : {change: 'onDataModeChange'},
                    name          : 'dataMode',
                    reference     : 'data-mode-private',
                    style         : {marginTop: '.3em'},
                    valueLabel    : 'Private Contributions',
                    width         : 200
                }, {
                    module        : Radio,
                    dataMode      : 'commits',
                    hideLabel     : true,
                    hideValueLabel: false,
                    labelText     : '',
                    listeners     : {change: 'onDataModeChange'},
                    name          : 'dataMode',
                    reference     : 'data-mode-commits',
                    style         : {marginTop: '.3em'},
                    valueLabel    : 'Total Commits',
                    width         : 200
                }, {
                    ntype: 'label',
                    style: {marginTop: '1em'},
                    text : 'Filters'
                }, {
                    module    : CheckBox,
                    checked   : false,
                    hideLabel : true,
                    listeners : {change: 'onHireableChange'},
                    reference : 'hireable-checkbox',
                    valueLabel: 'Hireable Only',
                    width     : 200
                }, {
                    module    : CheckBox,
                    checked   : false,
                    hideLabel : true,
                    listeners : {change: 'onHideAutomationChange'},
                    reference : 'hide-automation-checkbox',
                    style     : {marginTop: '.3em'},
                    valueLabel: 'Hide Commit Ratio > 90%',
                    width     : 200
                }, {
                    module    : CheckBox,
                    bind      : {
                        valueLabel: data => data.watchlistLogins?.length
                            ? `Watchlist Only (${data.watchlistLogins.length})`
                            : 'Watchlist Only'
                    },
                    checked   : false,
                    cls       : ['devindex-watchlist-filter'],
                    hideLabel : true,
                    listeners : {change: 'onWatchlistOnlyChange'},
                    name      : 'watchlistOnly',
                    reference : 'watchlist-only-checkbox',
                    valueLabel: 'Watchlist Only',
                    width     : 200
                }, {
                    ntype : 'container',
                    cls   : ['devindex-saved-views-section'],
                    layout: {ntype: 'vbox', align: 'stretch'},
                    items : [{
                        ntype: 'label',
                        cls  : ['devindex-saved-views-heading'],
                        text : 'Saved Views'
                    }, {
                        ntype        : 'textfield',
                        clearable    : true,
                        cls          : ['devindex-preset-name-field'],
                        domListeners : [{keydown: 'onPresetNameKeyDown'}],
                        editable     : true,
                        labelPosition: 'inline',
                        labelText    : 'Preset Name',
                        reference    : 'preset-name-field'
                    }, {
                        module   : Button,
                        cls      : ['devindex-save-view-button'],
                        handler  : 'onSavePresetClick',
                        iconCls  : 'fa-solid fa-bookmark',
                        reference: 'save-view-button',
                        text     : 'Save View',
                        ui       : 'secondary'
                    }, {
                        ntype    : 'container',
                        cls      : ['devindex-saved-presets-list'],
                        layout   : {ntype: 'vbox', align: 'stretch'},
                        reference: 'saved-presets-list',
                        items    : [{
                            ntype: 'component',
                            cls  : ['devindex-saved-presets-empty'],
                            text : 'No saved views yet'
                        }]
                    }, {
                        ntype : 'container',
                        cls   : ['devindex-saved-views-io-actions'],
                        layout: {ntype: 'hbox', align: 'center'},
                        items : [{
                            module   : Button,
                            ariaLabel: 'Export saved views and watchlist as JSON',
                            cls      : ['devindex-views-io-button'],
                            flex     : 1,
                            handler  : 'onExportViewsClick',
                            iconCls  : 'fa-solid fa-copy',
                            reference: 'export-views-button',
                            text     : 'Export',
                            ui       : 'secondary'
                        }, {
                            module   : Button,
                            ariaLabel: 'Import saved views and watchlist from JSON',
                            cls      : ['devindex-views-io-button'],
                            flex     : 1,
                            handler  : 'onToggleImportViewsClick',
                            iconCls  : 'fa-solid fa-file-import',
                            reference: 'toggle-import-views-button',
                            text     : 'Import',
                            ui       : 'secondary'
                        }]
                    }, {
                        ntype    : 'container',
                        cls      : ['devindex-views-json-panel'],
                        hidden   : true,
                        layout   : {ntype: 'vbox', align: 'stretch'},
                        reference: 'views-json-panel',
                        items    : [{
                            module         : TextArea,
                            cls            : ['devindex-views-json-field'],
                            hideLabel      : true,
                            placeholderText: 'Paste saved views JSON...',
                            reference      : 'views-json-field',
                            rows           : 4
                        }, {
                            ntype : 'container',
                            cls   : ['devindex-views-json-buttons'],
                            layout: {ntype: 'hbox', align: 'center'},
                            items : [{
                                module   : Button,
                                cls      : ['devindex-views-json-apply'],
                                flex     : 1,
                                handler  : 'onImportViewsClick',
                                reference: 'apply-import-views-button',
                                text     : 'Import JSON',
                                ui       : 'primary'
                            }, {
                                module   : Button,
                                ariaLabel: 'Close JSON panel',
                                cls      : ['devindex-views-json-close'],
                                flex     : 'none',
                                handler  : 'onToggleImportViewsClick',
                                iconCls  : 'fa-solid fa-xmark',
                                reference: 'close-json-panel-button',
                                ui       : 'ghost'
                            }]
                        }]
                    }, {
                        ntype    : 'component',
                        cls      : ['devindex-saved-views-status'],
                        hidden   : true,
                        reference: 'saved-views-status',
                        vdom     : {'aria-live': 'polite', role: 'status'}
                    }]
                }]
            }, {
                module   : Profile,
                header   : {text: 'Profile'},
                reference: 'profile-container'
            }, {
                module: Container,
                header: {text: 'Settings'},
                layout: 'vbox',

                itemDefaults: {
                    module        : Radio,
                    hideLabel     : true,
                    hideValueLabel: false,
                    labelText     : '',
                    listeners     : {change: 'onSelectionModelChange'},
                    name          : 'selectionModel',
                    style         : {marginTop: '.3em'},
                    width         : 200
                },

                items: [{
                    module       : CheckBox,
                    bind         : {checked: data => data.slowHeaderVisuals},
                    checked      : false,
                    hideLabel    : true,
                    listeners    : {change: 'onSlowHeaderVisualsChange'},
                    name         : 'slowHeaderVisuals',
                    style        : {marginTop: 0},
                    valueLabel   : 'Slow Header Canvas',
                    width        : 200
                }, {
                    module       : CheckBox,
                    bind         : {checked: data => data.animateGridVisuals},
                    checked      : true,
                    hideLabel    : true,
                    listeners    : {change: 'onAnimateGridVisualsChange'},
                    name         : 'animateGridVisuals',
                    style        : {marginTop: '.3em'},
                    valueLabel   : 'Animate Grid Sparklines',
                    width        : 200
                }, {
                    module        : ComboBox,
                    clearable     : false,
                    editable      : false,
                    forceSelection: true,
                    hideLabel     : false,
                    labelText     : 'Buffer Row Range',
                    labelPosition : 'inline',
                    labelWidth    : 135,
                    listeners     : {change: 'onBufferRowRangeChange'},
                    store         : ['1', '2', '3', '5', '15', '25'],
                    style         : {marginTop: '1em'},
                    value         : '1',
                    width         : 200
                }, {
                    module        : ComboBox,
                    clearable     : false,
                    editable      : false,
                    forceSelection: true,
                    hideLabel     : false,
                    labelText     : 'Buffer Column Range',
                    labelPosition : 'inline',
                    labelWidth    : 135,
                    listeners     : {change: 'onBufferColumnRangeChange'},
                    store         : ['1', '2', '3', '5', '10', '15'],
                    style         : {marginTop: '.3em'},
                    value         : '1',
                    width         : 200
                }, {
                    ntype: 'label',
                    style: {marginTop: '1em'},
                    text : 'Pick the Selection Model'
                }, {
                    style         : {marginTop: '.3em'},
                    selectionModel: selection.CellModel,
                    valueLabel    : 'Cell'
                }, {
                    selectionModel: selection.ColumnModel,
                    valueLabel    : 'Column'
                }, {
                    checked       : true,
                    selectionModel: selection.RowModel,
                    valueLabel    : 'Row'
                }, {
                    selectionModel: selection.CellColumnModel,
                    valueLabel    : 'Cell & Column'
                }, {
                    selectionModel: selection.CellRowModel,
                    valueLabel    : 'Cell & Row'
                }, {
                    selectionModel: selection.CellColumnRowModel,
                    valueLabel    : 'Cell & Column & Row'
                }]
            }]
        }],
        /**
         * @member {Object} layout={ntype:'vbox'}
         * @reactive
         */
        layout: {ntype: 'fit'},
        /**
         * @member {String} tag='aside'
         * @reactive
         */
        tag: 'aside'
    }
}

export default Neo.setupClass(ControlsContainer);
