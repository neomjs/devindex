import Button   from '../../../../node_modules/neo.mjs/src/button/Base.mjs';
import Dialog   from '../../../../node_modules/neo.mjs/src/dialog/Base.mjs';

/**
 * @summary Live Data-Factory health and transparency panel with opt-in and opt-out entry points.
 *
 * Metrics come from the published `manifest.json` and `threshold.json` beside `users.jsonl`. When
 * either is unavailable, the live contributor store supplies the indexed count, 50,000th-place
 * contribution count, and newest `lastUpdated` timestamp.
 * @class DevIndex.view.home.ObservatoryDialog
 * @extends Neo.dialog.Base
 */
class ObservatoryDialog extends Dialog {
    /**
     * @member {Number} MAX_USERS=50000
     * @protected
     * @static
     */
    static MAX_USERS = 50000

    static config = {
        /**
         * @member {String} className='DevIndex.view.home.ObservatoryDialog'
         * @protected
         */
        className: 'DevIndex.view.home.ObservatoryDialog',
        /**
         * @member {String[]} cls=['devindex-observatory-dialog']
         */
        cls: ['devindex-observatory-dialog'],
        /**
         * @member {Boolean} draggable=false
         */
        draggable: false,
        /**
         * @member {Object} headerConfig
         */
        headerConfig: {
            actions: ['close']
        },
        /**
         * @member {String|null} openerId=null
         */
        openerId: null,
        /**
         * @member {Boolean} modal=true
         */
        modal: true,
        /**
         * @member {Boolean} resizable=false
         */
        resizable: false,
        /**
         * @member {Neo.data.Store|null} store=null
         */
        store: null,
        /**
         * @member {String} title='Index Health & Transparency'
         */
        title: 'Index Health & Transparency',
        /**
         * @member {Boolean} trapFocus=true
         */
        trapFocus: true,
        /**
         * @member {Object} wrapperStyle
         */
        wrapperStyle: {
            left     : '50%',
            maxHeight: 'min(80vh, 720px)',
            top      : '50%',
            transform: 'translate(-50%, -50%)',
            width    : 'min(560px, calc(100vw - 2rem))'
        },
        /**
         * @member {Object[]} items
         */
        items: [{
            ntype : 'container',
            cls   : ['devindex-observatory-body'],
            layout: {ntype: 'vbox', align: 'stretch'},
            items : [{
                ntype : 'container',
                cls   : ['devindex-observatory-metrics'],
                layout: {ntype: 'vbox', align: 'stretch'},
                items : [{
                    ntype : 'container',
                    cls   : ['devindex-observatory-metric'],
                    layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
                    items : [{
                        ntype: 'label',
                        cls  : ['devindex-observatory-metric-label'],
                        text : 'Total indexed developers'
                    }, {
                        ntype    : 'label',
                        cls      : ['devindex-observatory-metric-value'],
                        reference: 'indexed-count-label',
                        text     : 'Loading...'
                    }]
                }, {
                    ntype : 'container',
                    cls   : ['devindex-observatory-metric'],
                    layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
                    items : [{
                        ntype: 'label',
                        cls  : ['devindex-observatory-metric-label'],
                        text : '50,000th-place entry bar'
                    }, {
                        ntype    : 'label',
                        cls      : ['devindex-observatory-metric-value'],
                        reference: 'entry-bar-label',
                        text     : 'Loading...'
                    }]
                }, {
                    ntype : 'container',
                    cls   : ['devindex-observatory-metric'],
                    layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
                    items : [{
                        ntype: 'label',
                        cls  : ['devindex-observatory-metric-label'],
                        text : 'Last Data-Factory update'
                    }, {
                        ntype    : 'label',
                        cls      : ['devindex-observatory-metric-value'],
                        reference: 'updated-label',
                        text     : 'Loading...'
                    }]
                }, {
                    ntype : 'container',
                    cls   : ['devindex-observatory-metric'],
                    layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
                    items : [{
                        ntype: 'label',
                        cls  : ['devindex-observatory-metric-label'],
                        text : 'Dataset digest'
                    }, {
                        ntype    : 'label',
                        cls      : ['devindex-observatory-metric-value'],
                        reference: 'digest-label',
                        text     : 'Loading...'
                    }]
                }, {
                    ntype    : 'label',
                    cls      : ['devindex-observatory-source'],
                    reference: 'source-label',
                    text     : ''
                }]
            }, {
                ntype : 'container',
                cls   : ['devindex-observatory-section'],
                layout: {ntype: 'vbox', align: 'stretch'},
                items : [{
                    ntype: 'component',
                    tag  : 'h2',
                    cls  : ['devindex-observatory-heading'],
                    text : 'How the index is built'
                }, {
                    ntype: 'component',
                    tag  : 'p',
                    cls  : ['devindex-observatory-copy'],
                    text : 'The Spider discovers contributors across GitHub through weighted graph walks, temporal slicing, and repository exploration.'
                }, {
                    ntype: 'component',
                    tag  : 'p',
                    cls  : ['devindex-observatory-copy'],
                    text : 'Heuristics score each profile for velocity, acceleration, and consistency, surfacing contribution patterns as impact badges without censoring the raw data.'
                }, {
                    ntype: 'component',
                    tag  : 'p',
                    cls  : ['devindex-observatory-copy'],
                    text : 'The Meritocracy Filter caps the index at the top 50,000 developers by lifetime contributions and raises the entry threshold as stronger profiles enter.'
                }, {
                    ntype : 'container',
                    cls   : ['devindex-observatory-links'],
                    layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
                    items : [{
                        module   : Button,
                        cls      : ['devindex-observatory-link-button'],
                        reference: 'methodology-button',
                        route    : '/learn/Methodology',
                        text     : 'Methodology',
                        ui       : 'ghost'
                    }, {
                        module   : Button,
                        cls      : ['devindex-observatory-link-button'],
                        reference: 'manifesto-button',
                        route    : '/learn/EthicalManifesto',
                        text     : 'Ethical Manifesto',
                        ui       : 'ghost'
                    }]
                }]
            }, {
                ntype : 'container',
                cls   : ['devindex-observatory-actions'],
                layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
                items : [{
                    module   : Button,
                    cls      : ['devindex-observatory-action-button'],
                    reference: 'opt-in-button',
                    text     : 'Nominate / Opt-In',
                    ui       : 'primary',
                    url      : 'https://github.com/neomjs/devindex-opt-in'
                }, {
                    module   : Button,
                    cls      : ['devindex-observatory-action-button'],
                    reference: 'opt-out-button',
                    text     : 'Permanent Opt-Out',
                    ui       : 'secondary',
                    url      : 'https://github.com/neomjs/devindex-opt-out'
                }]
            }]
        }]
    }

    /**
     * @summary Formats a count or threshold for display.
     * @param {Number} value
     * @returns {String}
     */
    static formatNumber(value) {
        return new Intl.NumberFormat().format(value)
    }

    /**
     * @summary Formats an update timestamp as readable UTC text.
     * @param {String|Date|null} value
     * @returns {String}
     */
    static formatTimestamp(value) {
        if (!value) {
            return 'Unavailable'
        }

        let date = value instanceof Date ? value : new Date(value);

        return Number.isNaN(date.getTime())
            ? String(value)
            : `${date.toISOString().slice(0, 19).replace('T', ' ')} UTC`
    }

    /**
     * @summary Resolves a published data file against the document base, not the worker path.
     * @param {String} file
     * @param {Object} [config=Neo.config]
     * @returns {String}
     */
    static resolveDataUrl(file, config=Neo.config) {
        let basePath = config?.basePath || '../../';

        return config?.url?.base
            ? new URL(`${basePath}apps/devindex/resources/data/${file}`, config.url.base).href
            : `${basePath}apps/devindex/resources/data/${file}`
    }

    /**
     * @param {String} file
     * @returns {Promise<Object|null>}
     */
    async fetchJson(file) {
        try {
            let response = await fetch(this.constructor.resolveDataUrl(file));

            return response.ok ? await response.json() : null
        } catch {
            return null
        }
    }

    /**
     * @summary Reads the live index snapshot from the bound contributor store as a manifest fallback.
     * @returns {{count: Number, lastUpdated: (String|Date|null), lastTc: (Number|null)}}
     */
    getLiveSnapshot() {
        let collection = this.store?.allItems || this.store,
            count      = collection?.count ?? 0,
            last       = count > 0 && collection?.getAt ? collection.getAt(count - 1) : null;

        return {
            count,
            lastUpdated: last?.lastUpdated ?? last?.lu ?? null,
            lastTc     : last?.totalContributions ?? last?.tc ?? null
        }
    }

    /**
     * @summary Returns the opener button when the dialog did not capture focus from another component.
     * @returns {Neo.component.Base|null}
     */
    getFocusReturnTarget() {
        return super.getFocusReturnTarget() || (this.openerId && Neo.getComponent(this.openerId)) || null
    }

    /**
     * @summary Loads manifest and threshold data, falling back to the bound live contributor store.
     * @returns {Promise<void>}
     */
    async loadMetrics() {
        let me                   = this,
            [manifest, threshold] = await Promise.all([
                me.fetchJson('manifest.json'),
                me.fetchJson('threshold.json')
            ]);

        if (me.isDestroyed) {
            return
        }

        let {count, lastUpdated, lastTc} = me.getLiveSnapshot(),
            fromManifest                 = Boolean(manifest && manifest.userCount != null);

        me.renderMetrics({
            count,
            entryBar    : manifest?.rankCutoffTc ?? threshold?.tc ?? lastTc,
            fromManifest,
            generatedAt : manifest?.generatedAt ?? lastUpdated,
            indexedCount: manifest?.userCount ?? count,
            digest      : manifest?.sha256 ?? null
        })
    }

    /**
     * Overrides Dialog: loads the live metrics once the dialog's item references exist.
     */
    onConstructed() {
        super.onConstructed();
        this.loadMetrics()
    }

    /**
     * @param {Object} metrics
     * @param {Number} metrics.count
     * @param {Number|null} metrics.entryBar
     * @param {Boolean} metrics.fromManifest
     * @param {String|Date|null} metrics.generatedAt
     * @param {Number} metrics.indexedCount
     * @param {String|null} metrics.digest
     */
    renderMetrics({count, entryBar, fromManifest, generatedAt, indexedCount, digest}) {
        let me  = this,
            Ctor = me.constructor;

        me.getReference('indexed-count-label')?.set({text: `${Ctor.formatNumber(indexedCount)} / ${Ctor.formatNumber(Ctor.MAX_USERS)}`});
        me.getReference('entry-bar-label')    ?.set({text: entryBar != null ? Ctor.formatNumber(entryBar) : 'Unavailable'});
        me.getReference('updated-label')      ?.set({text: Ctor.formatTimestamp(generatedAt)});
        me.getReference('digest-label')       ?.set({text: digest ? `${digest.slice(0, 12)}...` : 'Unavailable'});
        me.getReference('source-label')       ?.set({
            text: fromManifest
                ? 'Source: published manifest.json'
                : 'Source: live contributor store (manifest.json unavailable)'
        })
    }
}

export default Neo.setupClass(ObservatoryDialog);
