import Toolbar from '../../../../node_modules/neo.mjs/src/toolbar/Base.mjs';

/**
 * @summary Displays visible, clearable filter pills above the main Contributors grid when an Organization or
 * Top-Repository ecosystem filter is active on `DevIndex.store.Contributors`.
 *
 * @class DevIndex.view.home.ActiveFilterToolbar
 * @extends Neo.toolbar.Base
 */
class ActiveFilterToolbar extends Toolbar {
    static config = {
        /**
         * @member {String} className='DevIndex.view.home.ActiveFilterToolbar'
         * @protected
         */
        className: 'DevIndex.view.home.ActiveFilterToolbar',
        /**
         * @member {String} ntype='devindex-active-filter-toolbar'
         * @protected
         */
        ntype: 'devindex-active-filter-toolbar',
        /**
         * @member {String[]} cls=['devindex-active-filter-toolbar']
         * @reactive
         */
        cls: ['devindex-active-filter-toolbar'],
        /**
         * @member {Boolean} hidden=true
         * @reactive
         */
        hidden: true,
        /**
         * @member {Object[]} items
         */
        items: [{
            ntype: 'component',
            cls  : ['devindex-active-filter-label'],
            tag  : 'span',
            text : 'Active Filter:'
        }, {
            ntype    : 'button',
            cls      : ['devindex-filter-pill'],
            handler  : 'up.onClearOrganizationFilter',
            hidden   : true,
            iconCls  : 'fa-solid fa-building',
            reference: 'organization-filter-pill',
            ui       : 'secondary'
        }, {
            ntype    : 'button',
            cls      : ['devindex-filter-pill'],
            handler  : 'up.onClearTopRepoFilter',
            hidden   : true,
            iconCls  : 'fa-solid fa-code-branch',
            reference: 'top-repo-filter-pill',
            ui       : 'secondary'
        }, '->', {
            ntype    : 'button',
            cls      : ['devindex-filter-explorer-link'],
            handler  : 'onEcosystemNavClick',
            iconCls  : 'fa-solid fa-diagram-project',
            reference: 'back-to-ecosystem-button',
            route    : '/ecosystem',
            text     : 'Ecosystem Explorer',
            ui       : 'ghost'
        }],
        /**
         * @member {Object} layout={ntype:'hbox',align:'center',wrap:'wrap'}
         * @reactive
         */
        layout: {align: 'center', ntype: 'hbox', wrap: 'wrap'},
        /**
         * Bound `DevIndex.store.Contributors` instance driving the active filter pills.
         * @member {Neo.data.Store|null} store_=null
         * @reactive
         */
        store_: null
    }

    /**
     * @summary Binds store filter listeners and synchronizes pill visibility immediately.
     * @param {Neo.data.Store|null} value    Newly bound contributors store.
     * @param {Neo.data.Store|null} oldValue Previously bound contributors store.
     * @protected
     */
    afterSetStore(value, oldValue) {
        let me        = this,
            listeners = {
                filter: me.onStoreFilter,
                scope : me
            };

        oldValue?.un?.(listeners);
        value?.on?.(listeners);

        if (me.isConstructed) {
            me.syncFilterPills()
        }
    }

    /**
     * @summary Disables and clears a single ecosystem filter on the contributors store in one pass.
     * @param {String} property Filter property (`'organization'` or `'topRepo'`).
     * @protected
     */
    clearFilter(property) {
        let filter = this.store?.getFilter(property);

        if (filter && (!filter.disabled || filter.value !== null)) {
            filter.isUpdating = true;

            try {
                filter.set({disabled: true, value: null})
            } finally {
                filter.isUpdating = false
            }
        }
    }

    /**
     * @summary Detaches store listeners before destruction.
     * @param {...*} args Destroy arguments forwarded to `super.destroy`.
     */
    destroy(...args) {
        let me = this;

        me.store?.un?.({
            filter: me.onStoreFilter,
            scope : me
        });

        super.destroy(...args)
    }

    /**
     * @summary Clears only the active `organization` filter on the contributors store.
     */
    onClearOrganizationFilter() {
        this.clearFilter('organization')
    }

    /**
     * @summary Clears only the active `topRepo` filter on the contributors store.
     */
    onClearTopRepoFilter() {
        this.clearFilter('topRepo')
    }

    /**
     * @summary Syncs pill state once child buttons have been created.
     */
    onConstructed() {
        super.onConstructed();
        this.syncFilterPills()
    }

    /**
     * @summary Re-evaluates visible filter pills after every store filter event.
     */
    onStoreFilter() {
        this.syncFilterPills()
    }

    /**
     * @summary Projects the store's active `organization` and `topRepo` filter values into clearable toolbar pills.
     */
    syncFilterPills() {
        let me         = this,
            {store}    = me,
            orgPill    = me.getReference('organization-filter-pill'),
            repoPill   = me.getReference('top-repo-filter-pill'),
            orgFilter  = store?.getFilter('organization'),
            repoFilter = store?.getFilter('topRepo'),
            orgValue   = orgFilter  && !orgFilter.disabled  ? (orgFilter.value  || null) : null,
            repoValue  = repoFilter && !repoFilter.disabled ? (repoFilter.value || null) : null,
            hasAny     = Boolean(orgValue || repoValue);

        if (orgPill) {
            orgPill.set({
                ariaLabel: orgValue ? `Clear organization filter: ${orgValue}` : null,
                hidden   : !orgValue,
                text     : orgValue ? `Organization: ${orgValue} ×` : ''
            })
        }

        if (repoPill) {
            repoPill.set({
                ariaLabel: repoValue ? `Clear top repository filter: ${repoValue}` : null,
                hidden   : !repoValue,
                text     : repoValue ? `Top Repo: ${repoValue} ×` : ''
            })
        }

        me.hidden = !hasAny
    }
}

export default Neo.setupClass(ActiveFilterToolbar);
