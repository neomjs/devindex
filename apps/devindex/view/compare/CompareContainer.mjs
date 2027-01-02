import {isDescriptor, mergeFrom} from '../../../../node_modules/neo.mjs/src/core/ConfigSymbols.mjs';
import Button                    from '../../../../node_modules/neo.mjs/src/button/Base.mjs';
import CompareController         from './CompareController.mjs';
import CompareService            from './CompareService.mjs';
import Container                 from '../../../../node_modules/neo.mjs/src/container/Base.mjs';
import Heuristics                from '../home/component/Heuristics.mjs';
import NeoArray                  from '../../../../node_modules/neo.mjs/src/util/Array.mjs';
import TextField                 from '../../../../node_modules/neo.mjs/src/form/field/Text.mjs';

/**
 * @summary Head-to-head multi-developer career comparison view for 2 to 5 DevIndex contributors.
 *
 * Binds to the shared `contributors` store, `compareLogins`, and responsive `size` state on
 * `ViewportStateProvider`. Resolves contributors in O(1) via `store.get(login)`, renders a
 * breakpoint-responsive aligned SVG contribution timeline (`y` total, `puy` public, `cy` commits,
 * `py` private), prunes unknown logins from selection and URL hash once streaming settles, and
 * reconciles side-by-side developer cards incrementally to preserve keyboard focus.
 *
 * @class DevIndex.view.compare.CompareContainer
 * @extends Neo.container.Base
 */
class CompareContainer extends Container {
    /**
     * Supported metric modes for the aligned career timeline chart.
     * @member {Object[]} metricOptions
     * @static
     */
    static metricOptions = [
        {label: 'Total',   value: 'total'},
        {label: 'Public',  value: 'public'},
        {label: 'Commits', value: 'commits'},
        {label: 'Private', value: 'private'}
    ]

    static config = {
        /**
         * @member {String} className='DevIndex.view.compare.CompareContainer'
         * @protected
         */
        className: 'DevIndex.view.compare.CompareContainer',
        /**
         * @member {String[]} baseCls=['devindex-compare-container', 'neo-container']
         * @protected
         */
        baseCls: ['devindex-compare-container', 'neo-container'],
        /**
         * @member {Object} bind
         * @reactive
         */
        bind: {
            compareLogins: data => data.compareLogins,
            store        : 'stores.contributors',
            viewportSize : data => data.size
        },
        /**
         * Customization hook merged into the side-by-side developer cards container.
         * @member {Object} cardsGridConfig_
         * @reactive
         */
        cardsGridConfig_: {
            [isDescriptor]: true,
            merge         : 'deep',
            value         : {
                ntype : 'container',
                cls   : ['compare-cards-grid'],
                flex  : 'none',
                hidden: true,
                layout: 'base',
                items : []
            }
        },
        /**
         * Customization hook merged into the aligned SVG contribution timeline card.
         * @member {Object} chartCardConfig_
         * @reactive
         */
        chartCardConfig_: {
            [isDescriptor]: true,
            merge         : 'deep',
            value         : {
                ntype : 'component',
                cls   : ['compare-chart-card'],
                flex  : 'none',
                hidden: true,
                vdom  : {tag: 'section', 'aria-label': 'Aligned multi-year contribution timeline', cn: []}
            }
        },
        /**
         * @member {String[]} compareLogins_=[]
         * @reactive
         */
        compareLogins_: [],
        /**
         * @member {Neo.controller.Component} controller=CompareController
         * @reactive
         */
        controller: CompareController,
        /**
         * Customization hook merged into the header toolbar containing title, quick-add input, and metric toggles.
         * @member {Object} headerConfig_
         * @reactive
         */
        headerConfig_: {
            [isDescriptor]: true,
            merge         : 'deep',
            value         : {
                ntype : 'container',
                cls   : ['compare-header'],
                flex  : 'none',
                layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
                items : [{
                    ntype : 'container',
                    cls   : ['compare-title-group'],
                    flex  : 1,
                    layout: {ntype: 'vbox', align: 'stretch'},
                    items : [{
                        ntype: 'component',
                        cls  : ['compare-title'],
                        tag  : 'h1',
                        text : 'Head-to-Head Career Comparison'
                    }, {
                        ntype    : 'component',
                        cls      : ['compare-subtitle'],
                        reference: 'compare-subtitle',
                        tag      : 'div',
                        text     : 'Select 2 to 5 developers to compare multi-year contribution trajectories and heuristics.'
                    }]
                }, {
                    ntype : 'container',
                    cls   : ['compare-controls'],
                    flex  : 'none',
                    layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
                    items : [{
                        ntype : 'container',
                        cls   : ['compare-add-group'],
                        layout: {ntype: 'hbox', align: 'center'},
                        items : [{
                            module         : TextField,
                            cls            : ['compare-add-field'],
                            clearable      : true,
                            domListeners   : [{keydown: 'onAddLoginKeyDown'}],
                            hideLabel      : true,
                            placeholderText: 'Add @login…',
                            reference      : 'compare-add-field',
                            width          : 170
                        }, {
                            module   : Button,
                            ariaLabel: 'Add developer to comparison',
                            cls      : ['compare-add-button'],
                            handler  : 'onAddLoginClick',
                            iconCls  : 'fa-solid fa-plus',
                            reference: 'compare-add-button',
                            text     : 'Add',
                            ui       : 'secondary'
                        }]
                    }, {
                        ntype    : 'container',
                        cls      : ['compare-metric-group'],
                        layout   : {ntype: 'hbox', align: 'center'},
                        reference: 'compare-metric-group',
                        items    : CompareContainer.metricOptions.map(opt => ({
                            module    : Button,
                            cls       : ['compare-metric-button'],
                            handler   : 'onMetricButtonClick',
                            metricMode: opt.value,
                            pressed   : opt.value === 'total',
                            text      : opt.label,
                            ui        : 'ghost'
                        }))
                    }, {
                        module   : Button,
                        ariaLabel: 'Clear comparison',
                        cls      : ['compare-clear-button'],
                        handler  : 'onClearCompareClick',
                        reference: 'compare-clear-button',
                        text     : 'Clear',
                        ui       : 'ghost'
                    }, {
                        module   : Button,
                        ariaLabel: 'Back to Contributors grid',
                        cls      : ['compare-back-button'],
                        iconCls  : 'fa-solid fa-arrow-left',
                        route    : '/home',
                        text     : 'Grid',
                        ui       : 'secondary'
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
                'compare-header': {
                    [mergeFrom]: 'headerConfig',
                    reference  : 'compare-header'
                },
                'compare-missing-notice': {
                    ntype    : 'component',
                    cls      : ['compare-missing-notice'],
                    flex     : 'none',
                    hidden   : true,
                    reference: 'compare-missing-notice',
                    tag      : 'div',
                    vdom     : {'aria-live': 'polite', role: 'status'}
                },
                'compare-empty-state': {
                    ntype    : 'container',
                    cls      : ['compare-empty-state'],
                    flex     : 'none',
                    hidden   : true,
                    layout   : {ntype: 'vbox', align: 'center', pack: 'center'},
                    reference: 'compare-empty-state',
                    items    : [{
                        ntype    : 'component',
                        cls      : ['compare-empty-title'],
                        reference: 'compare-empty-title',
                        tag      : 'h2',
                        text     : 'Pick 2 to 5 developers to compare'
                    }, {
                        ntype    : 'component',
                        cls      : ['compare-empty-text'],
                        reference: 'compare-empty-text',
                        tag      : 'p',
                        text     : 'Open any developer profile in the Grid and click "Add to Compare", or enter a GitHub login above.'
                    }, {
                        module : Button,
                        iconCls: 'fa-solid fa-table-list',
                        route  : '/home',
                        text   : 'Browse Contributors',
                        ui     : 'primary'
                    }]
                },
                'compare-chart-card': {
                    [mergeFrom]: 'chartCardConfig',
                    reference  : 'compare-chart-card'
                },
                'compare-cards-grid': {
                    [mergeFrom]: 'cardsGridConfig',
                    reference  : 'compare-cards-grid'
                }
            }
        },
        /**
         * @member {Object} layout={ntype:'vbox',align:'stretch'}
         * @reactive
         */
        layout: {ntype: 'vbox', align: 'stretch'},
        /**
         * Active timeline metric (`'total'`, `'public'`, `'commits'`, or `'private'`).
         * @member {String} metricMode_='total'
         * @reactive
         */
        metricMode_: 'total',
        /**
         * Shared contributors store bound from `ViewportStateProvider`.
         * @member {Neo.data.Store|null} store_=null
         * @reactive
         */
        store_: null,
        /**
         * Responsive viewport size token (`'x-small'`, `'small'`, `'medium'`, or `'large'`) bound from `ViewportStateProvider`.
         * @member {String|null} viewportSize_=null
         * @reactive
         */
        viewportSize_: null
    }

    /**
     * Unknown logins pruned from the active selection once streaming finished, retained for notice display.
     * @member {String[]} droppedLogins=[]
     * @protected
     */
    droppedLogins = []
    /**
     * Tracks whether the bound `Contributors` store has completed loading `users.jsonl`.
     * @member {Boolean} isStoreLoaded=false
     * @protected
     */
    isStoreLoaded = false
    /**
     * Cached key of the last rendered comparison state to skip redundant updates during streaming chunks.
     * @member {String|null} lastRenderSignature=null
     * @protected
     */
    lastRenderSignature = null
    /**
     * Deferred focus target captured when removing a card so keyboard focus moves to an adjacent control.
     * @member {{index: Number, modality: String}|null} pendingFocusAfterRemove=null
     * @protected
     */
    pendingFocusAfterRemove = null

    /**
     * @summary Re-renders the comparison whenever the compared login list changes.
     * @param {String[]} value    Updated list of GitHub logins.
     * @param {String[]} oldValue Previous list of GitHub logins.
     * @protected
     */
    afterSetCompareLogins(value, oldValue) {
        if (oldValue !== undefined) {
            this.renderComparison()
        }
    }

    /**
     * @summary Updates metric toggle button pressed states and redraws the aligned chart.
     * @param {String} value    Selected contribution metric mode.
     * @param {String} oldValue Previous contribution metric mode.
     * @protected
     */
    afterSetMetricMode(value, oldValue) {
        let me    = this,
            group = me.getReference('compare-metric-group');

        if (group?.items) {
            group.items.forEach(btn => {
                btn.pressed = btn.metricMode === value
            })
        }

        if (oldValue !== undefined) {
            me.renderComparison()
        }
    }

    /**
     * @summary Subscribes to the shared `contributors` store so streaming chunks and completed loads
     * hydrate URL-restored `?compare=` logins as soon as they arrive.
     * @param {Neo.data.Store|null} value    Newly bound `Contributors` store.
     * @param {Neo.data.Store|null} oldValue Previously bound `Contributors` store.
     * @protected
     */
    afterSetStore(value, oldValue) {
        let me = this;

        if (oldValue && !oldValue.isDestroyed) {
            oldValue.un('load', me.onStoreLoad, me)
        }

        me.lastRenderSignature = null;

        if (value) {
            let itemCount = value.allItems?.count ?? value.count ?? 0;

            me.isStoreLoaded = Boolean(value.isLoaded && !value.isLoading && !value.isStreaming && itemCount > 0);

            value.on('load', me.onStoreLoad, me);

            me.renderComparison()
        } else {
            me.isStoreLoaded = false
        }
    }

    /**
     * @summary Redraws the responsive SVG timeline when the viewport size breakpoint changes.
     * @param {String|null} value    Updated viewport size token.
     * @param {String|null} oldValue Previous viewport size token.
     * @protected
     */
    afterSetViewportSize(value, oldValue) {
        if (oldValue !== undefined && value !== oldValue) {
            this.renderComparison()
        }
    }

    /**
     * @summary Builds the pure-VDOM SVG chart and legend from a precomputed responsive `timeline`.
     * @param {Object} timeline Aligned timeline geometry from {@link CompareService#buildAlignedTimeline}.
     * @returns {Object[]}
     * @protected
     */
    buildChartChildren(timeline) {
        let me          = this,
            metric      = me.metricMode || 'total',
            {chartHeight, chartWidth, padLeft, padRight, series, xTicks, yTicks, years} = timeline,
            metricLabel = CompareContainer.metricOptions.find(opt => opt.value === metric)?.label || 'Total',
            svgChildren = [];

        // Horizontal gridlines & Y-axis labels
        yTicks.forEach(tick => {
            svgChildren.push({
                tag: 'line',
                cls: ['compare-grid-line'],
                x1 : padLeft,
                x2 : chartWidth - padRight,
                y1 : tick.y,
                y2 : tick.y
            });
            svgChildren.push({
                tag                : 'text',
                cls                : ['compare-axis-label', 'compare-y-label'],
                'dominant-baseline': 'middle',
                'text-anchor'      : 'end',
                text               : tick.label,
                x                  : padLeft - 8,
                y                  : tick.y
            })
        });

        // X-axis year ticks
        xTicks.forEach(tick => {
            svgChildren.push({
                tag          : 'text',
                cls          : ['compare-axis-label', 'compare-x-label'],
                'text-anchor': 'middle',
                text         : String(tick.year),
                x            : tick.x,
                y            : chartHeight - 8
            })
        });

        // Series paths + markers
        series.forEach((s, idx) => {
            if (s.pathD && s.points.length > 1) {
                svgChildren.push({
                    tag : 'path',
                    cls : ['compare-series-line', `compare-series-${idx + 1}`],
                    d   : s.pathD,
                    fill: 'none'
                })
            }

            s.points.forEach(pt => {
                svgChildren.push({
                    tag: 'circle',
                    cls: ['compare-series-point', `compare-series-${idx + 1}`],
                    cx : pt.x,
                    cy : pt.y,
                    r  : 3.5,
                    cn : [{
                        tag : 'title',
                        text: `@${s.login} · ${pt.year}: ${pt.value.toLocaleString('en-US')} ${metricLabel.toLowerCase()}`
                    }]
                })
            })
        });

        let legendItems = series.map((s, idx) => ({
            tag: 'div',
            cls: ['compare-legend-item', `compare-series-${idx + 1}`],
            cn : [
                {tag: 'span', cls: ['compare-legend-swatch']},
                {tag: 'span', cls: ['compare-legend-name'], text: `@${s.login}`}
            ]
        }));

        return [{
            tag: 'div',
            cls: ['compare-chart-header'],
            cn : [{
                tag : 'div',
                cls : ['compare-chart-heading'],
                text: `Aligned Yearly Trajectory — ${metricLabel} Contributions (${years[0]}–${years[years.length - 1]})`
            }, {
                tag: 'div',
                cls: ['compare-chart-legend'],
                cn : legendItems
            }]
        }, {
            tag         : 'svg',
            cls         : ['compare-chart-svg'],
            ns          : 'http://www.w3.org/2000/svg',
            role        : 'img',
            viewBox     : `0 0 ${chartWidth} ${chartHeight}`,
            'aria-label': `Aligned yearly ${metricLabel.toLowerCase()} contributions from ${years[0]} to ${years[years.length - 1]}`,
            cn          : svgChildren
        }]
    }

    /**
     * @summary Builds one side-by-side developer card config for `CompareContainer#cards-grid` directly
     * from a hydrated `DevIndex.model.Contributor` record.
     * @param {Object}                     data         Developer card rendering parameters.
     * @param {Number}                     data.index   Zero-based series index (0..4) selecting the color token.
     * @param {Object}                     data.leaders Best metric values across the active comparison set.
     * @param {DevIndex.model.Contributor} data.record  Hydrated contributor record from `store.get(login)`.
     * @returns {Object}
     * @protected
     */
    buildDeveloperCard({index, leaders, record}) {
        let me = this;

        return {
            ntype       : 'container',
            cls         : ['compare-dev-card', `compare-series-${index + 1}`],
            compareLogin: record.login,
            layout      : {ntype: 'vbox', align: 'stretch'},
            items       : [{
                ntype : 'container',
                cls   : ['compare-dev-card-head'],
                flex  : 'none',
                layout: {ntype: 'hbox', align: 'center'},
                items : [{
                    ntype: 'component',
                    cls  : ['compare-dev-identity'],
                    flex : 1,
                    vdom : {
                        cn: [{
                            tag: 'img',
                            alt: record.login,
                            cls: ['compare-dev-avatar'],
                            src: CompareService.formatAvatarUrl(record.avatarUrl, 96)
                        }, {
                            tag: 'div',
                            cls: ['compare-dev-names'],
                            cn : [{
                                tag : 'div',
                                cls : ['compare-dev-name'],
                                text: record.name || record.login
                            }, {
                                tag   : 'a',
                                cls   : ['compare-dev-login'],
                                href  : `https://github.com/${encodeURIComponent(record.login)}`,
                                rel   : 'noopener noreferrer',
                                target: '_blank',
                                text  : `@${record.login}${record.countryCode ? ` · ${record.countryCode}` : ''}`
                            }]
                        }]
                    }
                }, {
                    module               : Button,
                    ariaLabel            : `Remove @${record.login} from comparison`,
                    cls                  : ['compare-dev-remove'],
                    compareLogin         : record.login,
                    flex                 : 'none',
                    handler              : 'onRemoveCompareCard',
                    iconCls              : 'fa-solid fa-xmark',
                    isCompareRemoveButton: true,
                    ui                   : 'ghost'
                }]
            }, {
                ntype: 'component',
                cls  : ['compare-dev-metrics'],
                flex : 'none',
                vdom : {
                    tag: 'dl',
                    cn : me.buildMetricsVdom(record, leaders)
                }
            }, {
                ntype: 'component',
                cls  : ['compare-dev-heuristics'],
                flex : 'none',
                vdom : {
                    cn: me.buildHeuristicsVdom(record)
                }
            }]
        }
    }

    /**
     * @summary Builds the heuristics readout and badge VDOM nodes from {@link DevIndex.view.home.component.Heuristics.getBadges}.
     * @param {DevIndex.model.Contributor} record Hydrated contributor record.
     * @returns {Object[]}
     * @protected
     */
    buildHeuristicsVdom(record) {
        let h        = record.heuristics,
            badges   = Heuristics.getBadges(h),
            hReadout = h ? `v:${Math.round(h.v || 0)} · a:${Number(h.a || 0).toFixed(1)}× · c:${Math.round(h.c || 0)}y` : '—',
            pills    = badges.length
                ? badges.map(badge => ({
                    tag  : 'span',
                    cls  : ['compare-heuristic-pill', badge.cls],
                    text : `${badge.icon} ${badge.label}`,
                    title: badge.title
                }))
                : [{tag: 'span', cls: ['compare-metric-muted'], text: 'No heuristic flags'}];

        return [{
            tag : 'div',
            cls : ['compare-heuristics-label'],
            text: `Heuristics (${hReadout})`
        }, {
            tag: 'div',
            cls: ['compare-heuristics-pills'],
            cn : pills
        }]
    }

    /**
     * @summary Builds the `<dl>` metric rows VDOM directly from a hydrated `Contributor` record and leader values.
     * @param {DevIndex.model.Contributor} record  Hydrated contributor record.
     * @param {Object}                     leaders Best values per metric across the comparison set.
     * @returns {Object[]}
     * @protected
     */
    buildMetricsVdom(record, leaders) {
        let stats       = CompareService.getCareerStats(record),
            rank        = record.initialRank ?? record.rank ?? null,
            commitRatio = Number((record.commitRatio || 0).toFixed(1)),
            privRatio   = Number((record.privateContributionsRatio || 0).toFixed(1)),
            total       = Number(record.totalContributions) || 0,
            followers   = Number(record.followers) || 0,
            topRepoName = Array.isArray(record.topRepo) ? record.topRepo[0] : null,
            topRepoCnt  = record.topRepoCount || 0,
            fmt         = n => Number(n || 0).toLocaleString('en-US'),
            isLeader    = (key, val) => leaders[key] !== undefined && leaders[key] !== null && val === leaders[key] && val > 0;

        let rows = [
            {
                label : 'Global Rank',
                leader: isLeader('rank', rank),
                value : rank ? `#${fmt(rank)}` : '—'
            },
            {
                label : 'Lifetime Total',
                leader: isLeader('totalContributions', total),
                value : fmt(total)
            },
            {
                label : 'Peak Year',
                leader: isLeader('peakContributions', stats.peakContributions),
                value : stats.peakYear ? `${stats.peakYear} (${fmt(stats.peakContributions)})` : '—'
            },
            {
                label : 'Active Span',
                leader: isLeader('activeYears', stats.activeYears),
                value : `${stats.activeSpan} (${stats.activeYears}y)`
            },
            {
                label : 'Commit Ratio',
                leader: isLeader('commitRatio', commitRatio),
                value : `${commitRatio.toFixed(1)}%`
            },
            {
                label : 'Private Share',
                leader: false,
                value : `${privRatio.toFixed(1)}%`
            },
            {
                label : 'Followers',
                leader: isLeader('followers', followers),
                value : fmt(followers)
            },
            {
                label : 'Top Repo',
                leader: false,
                value : topRepoName ? `${topRepoName} (${fmt(topRepoCnt)})` : '—'
            }
        ];

        return rows.map(row => ({
            tag: 'div',
            cls: row.leader ? ['compare-metric-row', 'is-leader'] : ['compare-metric-row'],
            cn : [
                {tag: 'dt', cls: ['compare-metric-label'], text: row.label},
                {tag: 'dd', cls: ['compare-metric-value'], text: row.value}
            ]
        }))
    }

    /**
     * @summary Unregisters store listeners before destruction.
     * @param {...*} args Optional arguments forwarded to {@link Neo.container.Base#destroy}.
     */
    destroy(...args) {
        let me = this;

        if (me.store && !me.store.isDestroyed) {
            me.store.un('load', me.onStoreLoad, me)
        }

        super.destroy(...args)
    }

    /**
     * @summary Resolves the active responsive chart breakpoint from `viewportSize` or boot `viewportWidth`.
     * @returns {String}
     * @protected
     */
    getChartSize() {
        let me = this;

        if (me.viewportSize && CompareService.chartPresets[me.viewportSize]) {
            return me.viewportSize
        }

        let width = Neo.windowConfigs?.[me.windowId]?.viewportWidth || Neo.config.viewportWidth || 1280;

        if (width <= 640) {
            return 'x-small'
        }

        if (width <= 1024) {
            return 'small'
        }

        if (width <= 1296) {
            return 'medium'
        }

        return 'large'
    }

    /**
     * @summary Re-renders once initial hierarchy construction completes.
     */
    onConstructed() {
        super.onConstructed();
        this.renderComparison()
    }

    /**
     * @summary Hydrates progressively during `users.jsonl` streaming and marks the load settled once
     * streaming completes so unknown logins are pruned and reported only after the full index finishes loading.
     * @param {Object} [data] Store `load` event payload.
     * @protected
     */
    onStoreLoad(data) {
        let me = this;

        if (data?.isSort) {
            return
        }

        if (data?.isLoading || me.store?.isStreaming) {
            if (me.compareLogins?.length) {
                me.renderComparison()
            }
            return
        }

        me.isStoreLoaded = true;
        me.renderComparison()
    }

    /**
     * @summary Drops unknown logins from both shared state and the URL hash once the stream has completed.
     * @param {String[]} validLogins Canonical valid logins resolved from the store.
     * @protected
     */
    pruneCompareLogins(validLogins) {
        let me                 = this,
            viewportController = me.up?.('viewport')?.getController?.();

        if (viewportController?.setCompareLogins) {
            viewportController.setCompareLogins(validLogins)
        }

        if ((me.compareLogins?.length || 0) !== validLogins.length) {
            me.compareLogins = validLogins
        }
    }

    /**
     * @summary Resolves current `compareLogins` via O(1) `store.get(login)`, prunes unknown logins once
     * streaming settles, and updates the responsive chart, cards (incrementally), subtitle, and controls.
     */
    renderComparison() {
        let me         = this,
            logins     = Array.isArray(me.compareLogins) ? me.compareLogins : [],
            subtitle   = me.getReference('compare-subtitle'),
            addBtn     = me.getReference('compare-add-button'),
            addField   = me.getReference('compare-add-field'),
            clearBtn   = me.getReference('compare-clear-button'),
            notice     = me.getReference('compare-missing-notice'),
            emptyState = me.getReference('compare-empty-state'),
            emptyTitle = me.getReference('compare-empty-title'),
            emptyText  = me.getReference('compare-empty-text'),
            chartCard  = me.getReference('compare-chart-card'),
            cardsGrid  = me.getReference('compare-cards-grid');

        if (!subtitle || !chartCard || !cardsGrid) {
            return
        }

        let source  = me.store?.allItems || me.store,
            records = [],
            missing = [];

        if (source) {
            for (let rawLogin of logins) {
                let record = source.get(rawLogin);

                if (record) {
                    records.push(record)
                } else if (rawLogin) {
                    missing.push(rawLogin)
                }
            }
        }

        if (me.isStoreLoaded && missing.length > 0) {
            me.droppedLogins = missing;
            me.pruneCompareLogins(records.map(record => record.login));
            return
        }

        let metric       = me.metricMode || 'total',
            chartSize    = me.getChartSize(),
            focusRequest = me.pendingFocusAfterRemove,
            signature    = [
                me.isStoreLoaded ? '1' : '0',
                metric,
                chartSize,
                logins.join(','),
                records.map(r => `${r.login}:${r.initialRank ?? r.rank ?? ''}:${r.totalContributions}`).join('|'),
                me.droppedLogins.join(','),
                focusRequest ? `${focusRequest.index}:${focusRequest.modality}` : ''
            ].join('::');

        if (signature === me.lastRenderSignature) {
            return
        }

        me.lastRenderSignature     = signature;
        me.pendingFocusAfterRemove = null;

        let leaders = CompareService.getMetricLeaders(records),
            atCap   = logins.length >= CompareService.maxContributors;

        if (addBtn) {
            addBtn.disabled = atCap
        }

        if (addField) {
            addField.disabled = atCap
        }

        if (clearBtn) {
            clearBtn.disabled = logins.length === 0
        }

        if (notice) {
            if (me.isStoreLoaded && me.droppedLogins.length > 0) {
                let names = me.droppedLogins.map(login => `@${login}`).join(', ');

                notice.set({
                    hidden: false,
                    text  : `Not found in the DevIndex index and removed from comparison: ${names}.`
                })
            } else {
                notice.hidden = true
            }
        }

        if (records.length === 0) {
            subtitle.text = 'Select 2 to 5 developers to compare multi-year contribution trajectories and heuristics.';

            if (emptyTitle) {
                emptyTitle.text = logins.length && !me.isStoreLoaded
                    ? 'Loading contributors…'
                    : 'Pick 2 to 5 developers to compare'
            }

            if (emptyText) {
                emptyText.text = logins.length && !me.isStoreLoaded
                    ? 'Resolving requested developers from the DevIndex dataset.'
                    : 'Open any developer profile in the Grid and click "Add to Compare", or enter a GitHub login above.'
            }

            emptyState.hidden = false;
            chartCard.hidden  = true;
            cardsGrid.hidden  = true;
            cardsGrid.removeAll();
            me.scheduleFocusRestore(focusRequest, me.mounted ? me.promiseUpdate() : null);
            return
        }

        let timeline = CompareService.buildAlignedTimeline({metric, records, size: chartSize}),
            spanText = timeline.years.length
                ? ` · aligned ${timeline.years[0]}–${timeline.years[timeline.years.length - 1]}`
                : '';

        subtitle.text = `${records.length} of ${CompareService.maxContributors} developers${spanText}`;

        if (records.length === 1) {
            if (emptyTitle) {
                emptyTitle.text = `Comparing @${records[0].login} — add at least 1 more developer`
            }

            if (emptyText) {
                emptyText.text = 'Add up to 4 more developers using the search box above or from the Grid profile panel.'
            }

            emptyState.hidden = false
        } else {
            emptyState.hidden = true
        }

        chartCard.vdom.cn = me.buildChartChildren(timeline);
        chartCard.hidden  = false;
        chartCard.update();

        me.scheduleFocusRestore(focusRequest, me.syncDeveloperCards(records, leaders))
    }

    /**
     * @summary Moves keyboard focus to the adjacent card's remove button, or to the quick-add input when no cards remain.
     * @param {{index: Number, modality: String}|null} focusRequest Captured post-removal focus request.
     * @protected
     */
    restoreFocusAfterRemove(focusRequest) {
        let me = this;

        if (!focusRequest || me.isDestroyed) {
            return
        }

        let cardsGrid = me.getReference('compare-cards-grid'),
            cards     = cardsGrid?.items || [],
            target;

        if (cards.length > 0) {
            let targetCard = cards[Math.min(focusRequest.index, cards.length - 1)];

            target = targetCard?.down?.({isCompareRemoveButton: true}) || null
        } else {
            target = me.getReference('compare-add-field')
        }

        target?.focus?.({modality: focusRequest.modality})
    }

    /**
     * @summary Defers focus restoration until `updatePromise` settles when mounted, or runs immediately in headless tests.
     * @param {{index: Number, modality: String}|null} focusRequest  Captured post-removal focus request.
     * @param {Promise<*>|null}                        updatePromise Optional pending VDOM update promise.
     * @protected
     */
    scheduleFocusRestore(focusRequest, updatePromise) {
        let me = this;

        if (!focusRequest) {
            return
        }

        if (updatePromise) {
            updatePromise.then(() => {
                me.restoreFocusAfterRemove(focusRequest)
            }, () => {})
        } else {
            me.restoreFocusAfterRemove(focusRequest)
        }
    }

    /**
     * @summary Incrementally reconciles developer cards in `cardsGrid`, removing only departed cards and
     * updating surviving cards in place so their DOM nodes and keyboard focus survive edits.
     * @param {DevIndex.model.Contributor[]} records Hydrated contributor records in display order.
     * @param {Object}                       leaders Best values per metric across the comparison set.
     * @returns {Promise<*>|null}
     * @protected
     */
    syncDeveloperCards(records, leaders) {
        let me        = this,
            cardsGrid = me.getReference('compare-cards-grid'),
            desired   = new Set(records.map(r => r.login.toLowerCase())),
            existing  = new Map(),
            wasHidden = cardsGrid.hidden;

        // 1. Remove only departed cards, leaving surviving card instances and DOM nodes untouched
        for (let i = cardsGrid.items.length - 1; i >= 0; i--) {
            let card = cardsGrid.items[i],
                key  = card?.compareLogin?.toLowerCase();

            if (!key || !desired.has(key)) {
                cardsGrid.removeAt(i, true, true)
            } else {
                existing.set(key, card)
            }
        }

        // 2. Update surviving cards in place and insert only newly added cards
        records.forEach((record, index) => {
            let key  = record.login.toLowerCase(),
                card = existing.get(key);

            if (card) {
                let currentIndex = cardsGrid.items.indexOf(card);

                if (currentIndex !== index) {
                    cardsGrid.moveTo(currentIndex, index)
                }

                let nextCls = card.cls.filter(name => !name.startsWith('compare-series-'));

                NeoArray.add(nextCls, `compare-series-${index + 1}`);
                card.setSilent({cls: nextCls});

                let metricsComp    = card.items?.[1],
                    heuristicsComp = card.items?.[2];

                if (metricsComp?.vdom) {
                    metricsComp.vdom.cn = me.buildMetricsVdom(record, leaders)
                }

                if (heuristicsComp?.vdom) {
                    heuristicsComp.vdom.cn = me.buildHeuristicsVdom(record)
                }
            } else {
                cardsGrid.insert(index, me.buildDeveloperCard({index, leaders, record}), true)
            }
        });

        cardsGrid.updateDepth = -1;

        if (wasHidden) {
            cardsGrid.hidden = false;
            return me.mounted ? me.promiseUpdate() : null
        }

        if (cardsGrid.mounted) {
            return cardsGrid.promiseUpdate()
        }

        cardsGrid.update();
        return null
    }
}

export default Neo.setupClass(CompareContainer);
