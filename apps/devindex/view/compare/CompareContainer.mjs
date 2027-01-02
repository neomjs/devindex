import {isDescriptor, mergeFrom} from '../../../../node_modules/neo.mjs/src/core/ConfigSymbols.mjs';
import Button                    from '../../../../node_modules/neo.mjs/src/button/Base.mjs';
import CompareController         from './CompareController.mjs';
import CompareService            from './CompareService.mjs';
import Container                 from '../../../../node_modules/neo.mjs/src/container/Base.mjs';
import TextField                 from '../../../../node_modules/neo.mjs/src/form/field/Text.mjs';

/**
 * @summary Head-to-head multi-developer career comparison view for 2 to 5 DevIndex contributors.
 *
 * Binds to the shared `contributors` store and `compareLogins` state on `ViewportStateProvider`,
 * rendering an aligned shared-calendar-year SVG contribution timeline (`y` total, `puy` public,
 * `cy` commits, `py` private) alongside side-by-side developer cards with global rank, lifetime
 * contributions, peak year, active span, commit/private ratios, followers, top repo, and
 * {@link DevIndex.view.home.component.Heuristics} scores.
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
            store        : 'stores.contributors'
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
                        handler  : 'onClearCompare',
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
        store_: null
    }

    /**
     * @summary Tracks whether the bound `Contributors` store has completed loading `users.jsonl`.
     * @member {Boolean} isStoreLoaded=false
     * @protected
     */
    isStoreLoaded = false
    /**
     * @summary Cached key of the last rendered comparison state to skip redundant card rebuilds during streaming chunks.
     * @member {String|null} lastRenderSignature=null
     * @protected
     */
    lastRenderSignature = null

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
     * @summary Builds the pure-VDOM SVG chart and interactive legend for the aligned timeline.
     * @param {Object[]} summaries Normalized developer summaries.
     * @returns {Object[]}
     * @protected
     */
    buildChartChildren(summaries) {
        let me       = this,
            metric   = me.metricMode || 'total',
            timeline = CompareService.buildAlignedTimeline(summaries, metric),
            {chartHeight, chartWidth, padBottom, padLeft, padRight, padTop, plotHeight, series, xTicks, yTicks, years} = timeline,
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
                tag            : 'text',
                cls            : ['compare-axis-label', 'compare-y-label'],
                'text-anchor'  : 'end',
                'dominant-baseline': 'middle',
                text           : tick.label,
                x              : padLeft - 8,
                y              : tick.y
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
                y            : chartHeight - 10
            })
        });

        // Series paths + markers
        series.forEach((s, idx) => {
            if (s.pathD && s.points.length > 1) {
                svgChildren.push({
                    tag  : 'path',
                    cls  : ['compare-series-line', `compare-series-${idx + 1}`],
                    d    : s.pathD,
                    fill : 'none'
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
            tag    : 'svg',
            cls    : ['compare-chart-svg'],
            ns     : 'http://www.w3.org/2000/svg',
            role   : 'img',
            viewBox: `0 0 ${chartWidth} ${chartHeight}`,
            'aria-label': `Aligned yearly ${metricLabel.toLowerCase()} contributions from ${years[0]} to ${years[years.length - 1]}`,
            cn     : svgChildren
        }]
    }

    /**
     * @summary Builds one side-by-side developer card config for `CompareContainer#cards-grid`.
     * @param {Object} data         Developer card rendering parameters.
     * @param {Number} data.index   Zero-based series index (0..4) selecting the color token.
     * @param {Object} data.leaders Best metric values across the active comparison set.
     * @param {Object} data.summary Normalized developer summary from {@link CompareService#extractContributorSummary}.
     * @returns {Object}
     * @protected
     */
    buildDeveloperCard({index, leaders, summary}) {
        let fmt       = n => Number(n || 0).toLocaleString('en-US'),
            isLeader  = (key, val) => leaders[key] !== undefined && leaders[key] !== null && val === leaders[key] && val > 0,
            h         = summary.heuristics,
            hReadout  = h ? `v:${Math.round(h.v || 0)} · a:${Number(h.a || 0).toFixed(1)}× · c:${Math.round(h.c || 0)}y` : '—',
            badgeVdom = summary.heuristicBadges.length
                ? summary.heuristicBadges.map(badge => ({
                    tag  : 'span',
                    cls  : ['compare-heuristic-pill', badge.cls],
                    text : `${badge.icon} ${badge.label}`,
                    title: badge.title
                }))
                : [{tag: 'span', cls: ['compare-metric-muted'], text: 'No heuristic flags'}];

        let rows = [
            {
                label : 'Global Rank',
                leader: isLeader('rank', summary.rank),
                value : summary.rank ? `#${fmt(summary.rank)}` : '—'
            },
            {
                label : 'Lifetime Total',
                leader: isLeader('totalContributions', summary.totalContributions),
                value : fmt(summary.totalContributions)
            },
            {
                label : 'Peak Year',
                leader: isLeader('peakContributions', summary.peakContributions),
                value : summary.peakYear ? `${summary.peakYear} (${fmt(summary.peakContributions)})` : '—'
            },
            {
                label : 'Active Span',
                leader: isLeader('activeYears', summary.activeYears),
                value : `${summary.activeSpan} (${summary.activeYears}y)`
            },
            {
                label : 'Commit Ratio',
                leader: isLeader('commitRatio', summary.commitRatio),
                value : `${summary.commitRatio.toFixed(1)}%`
            },
            {
                label : 'Private Share',
                leader: false,
                value : `${summary.privateRatio.toFixed(1)}%`
            },
            {
                label : 'Followers',
                leader: isLeader('followers', summary.followers),
                value : fmt(summary.followers)
            },
            {
                label : 'Top Repo',
                leader: false,
                value : summary.topRepoName ? `${summary.topRepoName} (${fmt(summary.topRepoCount)})` : '—'
            }
        ];

        return {
            ntype : 'container',
            cls   : ['compare-dev-card', `compare-series-${index + 1}`],
            layout: {ntype: 'vbox', align: 'stretch'},
            items : [{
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
                            alt: summary.login,
                            cls: ['compare-dev-avatar'],
                            src: CompareService.formatAvatarUrl(summary.avatarUrl, 96)
                        }, {
                            tag: 'div',
                            cls: ['compare-dev-names'],
                            cn : [{
                                tag : 'div',
                                cls : ['compare-dev-name'],
                                text: summary.name || summary.login
                            }, {
                                tag   : 'a',
                                cls   : ['compare-dev-login'],
                                href  : `https://github.com/${encodeURIComponent(summary.login)}`,
                                rel   : 'noopener noreferrer',
                                target: '_blank',
                                text  : `@${summary.login}${summary.countryCode ? ` · ${summary.countryCode}` : ''}`
                            }]
                        }]
                    }
                }, {
                    module      : Button,
                    ariaLabel   : `Remove @${summary.login} from comparison`,
                    cls         : ['compare-dev-remove'],
                    compareLogin: summary.login,
                    flex        : 'none',
                    handler     : 'onRemoveCompareChip',
                    iconCls     : 'fa-solid fa-xmark',
                    ui          : 'ghost'
                }]
            }, {
                ntype: 'component',
                cls  : ['compare-dev-metrics'],
                flex : 'none',
                vdom : {
                    tag: 'dl',
                    cn : rows.map(row => ({
                        tag: 'div',
                        cls: row.leader ? ['compare-metric-row', 'is-leader'] : ['compare-metric-row'],
                        cn : [
                            {tag: 'dt', cls: ['compare-metric-label'], text: row.label},
                            {tag: 'dd', cls: ['compare-metric-value'], text: row.value}
                        ]
                    }))
                }
            }, {
                ntype: 'component',
                cls  : ['compare-dev-heuristics'],
                flex : 'none',
                vdom : {
                    cn: [{
                        tag : 'div',
                        cls : ['compare-heuristics-label'],
                        text: `Heuristics (${hReadout})`
                    }, {
                        tag: 'div',
                        cls: ['compare-heuristics-pills'],
                        cn : badgeVdom
                    }]
                }
            }]
        }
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
     * @summary Re-renders once initial hierarchy construction completes.
     */
    onConstructed() {
        super.onConstructed();
        this.renderComparison()
    }

    /**
     * @summary Hydrates progressively during `users.jsonl` streaming and marks the load settled once
     * streaming completes so omitted logins are reported only after the full index is loaded.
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
     * @summary Resolves current `compareLogins` against the bound store and updates chart, cards,
     * subtitle, capacity controls, and empty/omitted states.
     */
    renderComparison() {
        let me           = this,
            logins       = Array.isArray(me.compareLogins) ? me.compareLogins : [],
            subtitle     = me.getReference('compare-subtitle'),
            addBtn       = me.getReference('compare-add-button'),
            addField     = me.getReference('compare-add-field'),
            clearBtn     = me.getReference('compare-clear-button'),
            notice       = me.getReference('compare-missing-notice'),
            emptyState   = me.getReference('compare-empty-state'),
            emptyTitle   = me.getReference('compare-empty-title'),
            emptyText    = me.getReference('compare-empty-text'),
            chartCard    = me.getReference('compare-chart-card'),
            cardsGrid    = me.getReference('compare-cards-grid');

        if (!subtitle || !chartCard || !cardsGrid) {
            return
        }

        let {missing, resolved} = CompareService.resolveContributors(me.store, logins),
            summaries           = resolved.map(item => CompareService.extractContributorSummary(item)),
            metric              = me.metricMode || 'total',
            signature           = [
                me.isStoreLoaded ? '1' : '0',
                metric,
                logins.join(','),
                summaries.map(s => `${s.login}:${s.rank ?? ''}:${s.totalContributions}`).join('|'),
                missing.join(',')
            ].join('::');

        if (signature === me.lastRenderSignature) {
            return
        }

        me.lastRenderSignature = signature;

        let leaders = CompareService.getMetricLeaders(summaries),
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
            if (me.isStoreLoaded && missing.length > 0) {
                let noun = missing.length === 1 ? 'login was' : 'logins were';

                notice.set({
                    hidden: false,
                    text  : `${missing.length} requested ${noun} not present in the top 50,000 index and ${missing.length === 1 ? 'was' : 'were'} omitted.`
                })
            } else {
                notice.hidden = true
            }
        }

        if (summaries.length === 0) {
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
            return
        }

        let timeline = CompareService.buildAlignedTimeline(summaries, metric),
            spanText = timeline.years.length
                ? ` · aligned ${timeline.years[0]}–${timeline.years[timeline.years.length - 1]}`
                : '';

        subtitle.text = `${summaries.length} of ${CompareService.maxContributors} developers${spanText}`;

        if (summaries.length === 1) {
            if (emptyTitle) {
                emptyTitle.text = `Comparing @${summaries[0].login} — add at least 1 more developer`
            }

            if (emptyText) {
                emptyText.text = 'Add up to 4 more developers using the search box above or from the Grid profile panel.'
            }

            emptyState.hidden = false
        } else {
            emptyState.hidden = true
        }

        chartCard.vdom.cn = me.buildChartChildren(summaries);
        chartCard.hidden  = false;
        chartCard.update();

        cardsGrid.removeAll();
        cardsGrid.add(summaries.map((summary, index) => me.buildDeveloperCard({index, leaders, summary})));
        cardsGrid.hidden = false
    }
}

export default Neo.setupClass(CompareContainer);
