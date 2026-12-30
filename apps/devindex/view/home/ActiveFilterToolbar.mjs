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
            cls      : ['devindex-filter-clear-all'],
            handler  : 'up.onClearAllEcosystemFilters',
            hidden   : true,
            reference: 'clear-all-ecosystem-filters-button',
            text     : 'Clear all',
            ui       : 'ghost'
        }, {
            ntype    : 'button',
            cls      : ['devindex-filter-explorer-link'],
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
     * @summary Clears both `organization` and `topRepo` filters on the contributors store in one pass.
     */
    onClearAllEcosystemFilters() {
        let me         = this,
            {store}    = me,
            orgFilter  = store?.getFilter('organization'),
            repoFilter = store?.getFilter('topRepo');

        if (!store) {
            return
        }

        if (orgFilter && repoFilter && orgFilter.value !== null && repoFilter.value !== null) {
            orgFilter._value = null;
            repoFilter.value = null
        } else if (orgFilter && orgFilter.value !== null) {
            orgFilter.value = null
        } else if (repoFilter && repoFilter.value !== null) {
            repoFilter.value = null
        }
    }

    /**
     * @summary Clears only the active `organization` filter on the contributors store.
     */
    onClearOrganizationFilter() {
        let filter = this.store?.getFilter('organization');

        if (filter && filter.value !== null) {
            filter.value = null
        }
    }

    /**
     * @summary Clears only the active `topRepo` filter on the contributors store.
     */
    onClearTopRepoFilter() {
        let filter = this.store?.getFilter('topRepo');

        if (filter && filter.value !== null) {
            filter.value = null
        }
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
        let me          = this,
            {store}     = me,
            orgPill     = me.getReference('organization-filter-pill'),
            repoPill    = me.getReference('top-repo-filter-pill'),
            clearAllBtn = me.getReference('clear-all-ecosystem-filters-button'),
            orgValue    = store?.getFilter('organization')?.value || null,
            repoValue   = store?.getFilter('topRepo')?.value || null,
            hasAny      = Boolean(orgValue || repoValue);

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

        if (clearAllBtn) {
            clearAllBtn.hidden = !(orgValue && repoValue)
        }

        me.hidden = !hasAny
    }
}

export default Neo.setupClass(ActiveFilterToolbar);
