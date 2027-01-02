import Controller         from '../../../../node_modules/neo.mjs/src/controller/Component.mjs';
import Contributors       from '../../store/Contributors.mjs';
import ViewportController from '../ViewportController.mjs';

const
    safeGitHubRepoRegex     = /^[A-Za-z0-9._-]{1,100}$/,
    safeGitHubSegmentRegex  = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/,
    streamAggregateThrottle = 250;

/**
 * @summary Orchestrates worker-side aggregation of organizations and top repositories over `DevIndex.store.Contributors`,
 * instant search, sorting, safe external GitHub URL formatting, and click-to-filter navigation into the main grid.
 *
 * @class DevIndex.view.analytics.EcosystemExplorerController
 * @extends Neo.controller.Component
 */
class EcosystemExplorerController extends Controller {
    static config = {
        /**
         * @member {String} className='DevIndex.view.analytics.EcosystemExplorerController'
         * @protected
         */
        className: 'DevIndex.view.analytics.EcosystemExplorerController'
    }

    /**
     * Timestamp (ms) of the last streaming aggregation pass used to throttle progressive chunk updates.
     * @member {Number} lastStreamAggregateAt=0
     * @protected
     */
    lastStreamAggregateAt = 0
    /**
     * Shared integer formatter for table metrics and KPI summaries.
     * @member {Intl.NumberFormat} numberFormatter=new Intl.NumberFormat()
     */
    numberFormatter = new Intl.NumberFormat()

    /**
     * @summary Applies an ecosystem filter, coordinates keyboard focus handoff/return metadata with the viewport
     * controller when activated via keyboard, and navigates to `/home`.
     * @param {Object}      data           Activation descriptor.
     * @param {Object|null} data.data      Originating DOM click event payload used to distinguish keyboard vs pointer input.
     * @param {String}      data.dataField Grid column `dataField` holding the interactive trigger (`'login'` or `'slug'`).
     * @param {String}      data.gridRef   Grid reference (`'organizations-grid'` or `'repositories-grid'`).
     * @param {String}      data.pillRef   Target `ActiveFilterToolbar` pill reference to focus on keyboard navigation.
     * @param {String}      data.property  Contributors store filter property (`'organization'` or `'topRepo'`).
     * @param {String}      data.recordKey Stable record key in the ecosystem store for sort-safe focus restoration.
     * @param {String}      data.value     Filter value to apply.
     * @protected
     */
    activateFilterCell({data, dataField, gridRef, pillRef, property, recordKey, value}) {
        let me     = this,
            parent = me.getParent();

        me.applyEcosystemFilter(property, value);

        if (ViewportController.isKeyboardActivation(data)) {
            parent?.prepareKeyboardFilterReturn?.({dataField, gridRef, pillRef, recordKey})
        } else {
            parent?.clearKeyboardFilterReturn?.()
        }

        me.navigateToHome()
    }

    /**
     * @summary Applies an `organization` or `topRepo` filter to the shared `Contributors` store, disabling and clearing
     * the complementary ecosystem filter in a single pass while preserving unrelated filters (country, search, etc.).
     * @param {String}      property Filter property (`'organization'` or `'topRepo'`).
     * @param {String|null} value    Filter value to activate, or `null` to clear.
     */
    applyEcosystemFilter(property, value) {
        let me             = this,
            store          = me.getContributorsStore(),
            otherProp      = property === 'organization' ? 'topRepo' : 'organization',
            target         = store?.getFilter(property),
            other          = store?.getFilter(otherProp),
            targetValue    = value || null,
            targetDisabled = !targetValue,
            targetChanged, otherChanged;

        if (!store || !target) {
            return
        }

        targetChanged = target.value !== targetValue || target.disabled !== targetDisabled;
        otherChanged  = Boolean(other && (other.value !== null || !other.disabled));

        if (!targetChanged && !otherChanged) {
            return
        }

        if (otherChanged && targetChanged) {
            other.suspendEvents = true;

            try {
                other.set({disabled: true, value: null})
            } finally {
                other.suspendEvents = false
            }
        } else if (otherChanged) {
            other.isUpdating = true;

            try {
                other.set({disabled: true, value: null})
            } finally {
                other.isUpdating = false
            }

            return
        }

        target.isUpdating = true;

        try {
            target.set({disabled: targetDisabled, value: targetValue})
        } finally {
            target.isUpdating = false
        }
    }

    /**
     * @summary Detaches store listeners before controller destruction.
     * @param {...*} args Destroy arguments forwarded to `super.destroy`.
     */
    destroy(...args) {
        let me           = this,
            contributors = me.getContributorsStore(),
            orgsStore    = me.getOrganizationsStore(),
            reposStore   = me.getRepositoriesStore();

        contributors?.un?.({
            load : me.onContributorsLoad,
            scope: me
        });

        orgsStore?.un?.({
            filter: me.onOrganizationsStoreFilter,
            scope : me
        });

        reposStore?.un?.({
            filter: me.onRepositoriesStoreFilter,
            scope : me
        });

        super.destroy(...args)
    }

    /**
     * @summary Restores keyboard focus onto the previously chosen organization or repository trigger button,
     * resolving its live row index by stable record key so sorting or virtualization never loses the target.
     * @param {Object} target           Return target descriptor.
     * @param {String} target.dataField Grid column `dataField` holding the trigger button (`'login'` or `'slug'`).
     * @param {String} target.gridRef   Grid reference (`'organizations-grid'` or `'repositories-grid'`).
     * @param {String} target.recordKey Stable record key in the grid store.
     * @returns {Promise<Boolean>} True when focus was dispatched to the matching cell button.
     */
    async focusRecord(target) {
        let me   = this,
            grid = target?.gridRef ? me.getReference(target.gridRef) : null;

        if (!grid || !grid.mounted) {
            return false
        }

        let {body, store, view} = grid,
            record              = store?.get(target.recordKey),
            rowIndex            = record ? store.indexOf(record) : -1;

        if (rowIndex < 0 || !body || !view) {
            return false
        }

        let {availableHeight, mountedRows, rowHeight, visibleRows} = view,
            row                                                    = body.getRow(record),
            isMounted                                              = Boolean(row && row.rowIndex === rowIndex && rowIndex >= mountedRows[0] && rowIndex < mountedRows[1]),
            isVisible                                              = rowIndex >= visibleRows[0] && rowIndex < visibleRows[1];

        if (!isMounted || !isVisible) {
            let maxScroll = rowHeight > 0 && availableHeight > 0
                    ? Math.max(0, store.count * rowHeight - availableHeight)
                    : Infinity,
                targetTop = rowHeight > 0 ? Math.max(0, Math.min(rowIndex * rowHeight, maxScroll)) : 0;

            view.scrollToOffset(targetTop);

            if (!view.paged) {
                view.syncBodies(targetTop)
            }

            if (view.isVdomUpdating || view.needsVdomUpdate) {
                await view.promiseUpdate()
            }

            if (me.isDestroyed || !grid.mounted) {
                return false
            }

            row = body.getRow(record)
        }

        if (!row || row.rowIndex !== rowIndex) {
            return false
        }

        let cellNode = row.vdom?.cn?.find(cell => cell.data?.field === target.dataField),
            cellId   = cellNode?.id || body.getCellId(rowIndex, target.dataField);

        if (!cellId) {
            return false
        }

        grid.focus({
            children: true,
            id      : cellId,
            modality: 'keyboard',
            ...(target.restoreFrom ? {restoreFrom: target.restoreFrom} : {})
        });

        return true
    }

    /**
     * @summary Resolves the shared `DevIndex.store.Contributors` instance from the StateProvider hierarchy.
     * @returns {DevIndex.store.Contributors|null} Shared contributors store or null if unavailable.
     */
    getContributorsStore() {
        return this.getStateProvider()?.getStore('contributors') || null
    }

    /**
     * @summary Resolves the local `EcosystemOrganizations` store from this view's StateProvider.
     * @returns {DevIndex.store.EcosystemOrganizations|null} Aggregated organizations store.
     */
    getOrganizationsStore() {
        return this.getStateProvider()?.getStore('organizations') || null
    }

    /**
     * @summary Resolves the local `EcosystemRepositories` store from this view's StateProvider.
     * @returns {DevIndex.store.EcosystemRepositories|null} Aggregated repositories store.
     */
    getRepositoriesStore() {
        return this.getStateProvider()?.getStore('repositories') || null
    }

    /**
     * @summary Navigates the viewport back to the main Contributors leaderboard route (`/home`).
     */
    navigateToHome() {
        Neo.Main?.setRoute?.({
            value   : '/home',
            windowId: this.component.windowId
        })
    }

    /**
     * @summary Subscribes to the shared `Contributors` store and local aggregated stores, then runs the initial aggregation.
     */
    onComponentConstructed() {
        super.onComponentConstructed();

        let me           = this,
            contributors = me.getContributorsStore(),
            orgsStore    = me.getOrganizationsStore(),
            reposStore   = me.getRepositoriesStore();

        contributors?.on?.({
            load : me.onContributorsLoad,
            scope: me
        });

        orgsStore?.on?.({
            filter: me.onOrganizationsStoreFilter,
            scope : me
        });

        reposStore?.on?.({
            filter: me.onRepositoriesStoreFilter,
            scope : me
        });

        me.refreshAggregations()
    }

    /**
     * @summary Re-aggregates organizations and repositories whenever the Contributors store loads or mutates.
     * Progressive streaming chunks are lightly throttled; final loads and local mutations run immediately.
     * @param {Object} [data] Store load event payload.
     */
    onContributorsLoad(data) {
        let me  = this,
            now = Date.now();

        if (data?.isLoading) {
            if (now - me.lastStreamAggregateAt < streamAggregateThrottle) {
                return
            }
            me.lastStreamAggregateAt = now
        } else {
            me.lastStreamAggregateAt = 0
        }

        me.refreshAggregations()
    }

    /**
     * @summary Handles clicks on the Top Organizations grid to filter the main Contributors grid by organization.
     * External GitHub icon-link clicks are ignored so the link opens without changing routes.
     * @param {Object} data Grid `cellClick` event payload containing `data`, `dataField`, and `record`.
     */
    onOrganizationCellClick(data) {
        if (!data?.record || data.dataField === 'githubUrl') {
            return
        }

        let login = data.record.login;

        if (!login) {
            return
        }

        this.activateFilterCell({
            data     : data.data,
            dataField: 'login',
            gridRef  : 'organizations-grid',
            pillRef  : 'organization-filter-pill',
            property : 'organization',
            recordKey: data.record.id || login.toLowerCase(),
            value    : login
        })
    }

    /**
     * @summary Applies instant text filtering to the aggregated Organizations store.
     * @param {Object} data TextField `change` event payload.
     */
    onOrganizationsSearchChange(data) {
        let store  = this.getOrganizationsStore(),
            filter = store?.getFilter('login'),
            value  = data?.value?.trim?.() || null;

        if (filter) {
            filter.value = value
        }
    }

    /**
     * @summary Updates the visible organization count badge after local instant-search filtering.
     */
    onOrganizationsStoreFilter() {
        let store = this.getOrganizationsStore();

        if (store) {
            this.setState('filteredOrganizationCount', store.count)
        }
    }

    /**
     * @summary Applies instant text filtering to the aggregated Top Repositories store.
     * @param {Object} data TextField `change` event payload.
     */
    onRepositoriesSearchChange(data) {
        let store  = this.getRepositoriesStore(),
            filter = store?.getFilter('slug'),
            value  = data?.value?.trim?.() || null;

        if (filter) {
            filter.value = value
        }
    }

    /**
     * @summary Updates the visible repository count badge after local instant-search filtering.
     */
    onRepositoriesStoreFilter() {
        let store = this.getRepositoriesStore();

        if (store) {
            this.setState('filteredRepositoryCount', store.count)
        }
    }

    /**
     * @summary Handles clicks on the Top Repositories grid to filter the main Contributors grid by top repository.
     * External GitHub icon-link clicks are ignored so the link opens without changing routes.
     * @param {Object} data Grid `cellClick` event payload containing `data`, `dataField`, and `record`.
     */
    onRepositoryCellClick(data) {
        if (!data?.record || data.dataField === 'githubUrl') {
            return
        }

        let slug = data.record.slug;

        if (!slug) {
            return
        }

        this.activateFilterCell({
            data     : data.data,
            dataField: 'slug',
            gridRef  : 'repositories-grid',
            pillRef  : 'top-repo-filter-pill',
            property : 'topRepo',
            recordKey: data.record.id || slug.toLowerCase(),
            value    : slug
        })
    }

    /**
     * @summary Recomputes both organization and top-repository aggregations from the full unfiltered population of
     * `DevIndex.store.Contributors` with zero network requests.
     */
    refreshAggregations() {
        let me           = this,
            contributors = me.getContributorsStore(),
            orgsStore    = me.getOrganizationsStore(),
            reposStore   = me.getRepositoriesStore();

        if (!contributors || !orgsStore || !reposStore) {
            return
        }

        let sourceItems = contributors.allItems ? contributors.allItems._items : contributors._items,
            result      = EcosystemExplorerController.aggregateContributors(sourceItems);

        EcosystemExplorerController.replaceStoreItems(orgsStore, result.organizations);
        EcosystemExplorerController.replaceStoreItems(reposStore, result.repositories);

        me.getStateProvider().setData({
            contributorCount         : sourceItems.length,
            filteredOrganizationCount: orgsStore.count,
            filteredRepositoryCount  : reposStore.count,
            organizationCount        : result.organizations.length,
            repositoryCount          : result.repositories.length
        })
    }

    /**
     * @summary Formats numeric grid cell values with locale thousands separators.
     * @param {Object} data       Grid renderer payload.
     * @param {Number} data.value Numeric metric value.
     * @returns {Object} Safe VDOM text cell payload.
     */
    renderNumberCell({value}) {
        return {
            cls : ['devindex-eco-numeric'],
            text: this.numberFormatter.format(Number(value) || 0)
        }
    }

    /**
     * @summary Renders a keyboard-activatable organization button cell with an optional avatar (or fallback icon)
     * and login handle.
     * @param {Object}            data        Grid renderer payload.
     * @param {Object}            data.record Aggregated organization record.
     * @param {Neo.grid.Row|null} [data.row]  Owning pooled grid row used to derive a stable button DOM id.
     * @param {String}            data.value  Organization login.
     * @returns {Object} Safe VDOM button node tree for the cell.
     */
    renderOrganizationCell({record, row, value}) {
        let avatarSrc = EcosystemExplorerController.getAvatarUrl(record?.avatarUrl, 48),
            label     = value || '',
            cn        = [];

        if (avatarSrc) {
            cn.push({
                tag    : 'img',
                alt    : '',
                cls    : ['devindex-eco-org-avatar'],
                loading: 'lazy',
                src    : avatarSrc
            })
        } else {
            cn.push({
                tag: 'span',
                cls: ['devindex-eco-org-fallback', 'fa-solid', 'fa-building']
            })
        }

        cn.push({
            tag : 'span',
            cls : ['devindex-eco-org-login'],
            text: label
        });

        return {
            tag         : 'button',
            'aria-label': `Filter leaderboard by organization ${label}`,
            cls         : ['devindex-eco-org-cell', 'devindex-eco-filter-trigger'],
            ...(row ? {id: `${row.id}__${record?.id ?? label}__login-trigger`} : {}),
            type        : 'button',
            cn
        }
    }

    /**
     * @summary Renders a keyboard-activatable repository button cell split into muted owner prefix and emphasized
     * repository name.
     * @param {Object}            data        Grid renderer payload.
     * @param {Object}            data.record Aggregated repository record.
     * @param {Neo.grid.Row|null} [data.row]  Owning pooled grid row used to derive a stable button DOM id.
     * @param {String}            data.value  Repository slug (`owner/name`).
     * @returns {Object} Safe VDOM button node tree for the cell.
     */
    renderRepositoryCell({record, row, value}) {
        let owner = record?.owner || '',
            name  = record?.name || value || '',
            label = value || (owner ? `${owner}/${name}` : name),
            cn    = [{
                tag: 'span',
                cls: ['devindex-eco-repo-icon', 'fa-solid', 'fa-code-branch']
            }];

        if (owner) {
            cn.push({
                tag : 'span',
                cls : ['devindex-eco-repo-owner'],
                text: `${owner}/`
            })
        }

        cn.push({
            tag : 'span',
            cls : ['devindex-eco-repo-name'],
            text: name
        });

        return {
            tag         : 'button',
            'aria-label': `Filter leaderboard by repository ${label}`,
            cls         : ['devindex-eco-repo-cell', 'devindex-eco-filter-trigger'],
            ...(row ? {id: `${row.id}__${record?.id ?? label}__slug-trigger`} : {}),
            type        : 'button',
            cn
        }
    }

    /**
     * @summary Renders an organization's top contributor with display name/handle and formatted lifetime contributions.
     * @param {Object} data        Grid renderer payload.
     * @param {Object} data.record Aggregated organization record.
     * @returns {Object} Safe VDOM node tree for the cell.
     */
    renderTopContributorCell({record}) {
        let login    = record?.topContributorLogin || '',
            name     = record?.topContributorName || '',
            contribs = Number(record?.topContributorContributions) || 0,
            label    = name && name !== login ? `${name} (@${login})` : (login ? `@${login}` : '—');

        return {
            cls: ['devindex-eco-top-contributor'],
            cn : [{
                tag : 'span',
                cls : ['devindex-eco-top-contributor-name'],
                text: label
            }, {
                tag : 'span',
                cls : ['devindex-eco-top-contributor-count'],
                text: login ? this.numberFormatter.format(contribs) : ''
            }]
        }
    }

    /**
     * @summary Pure worker-side aggregation over raw contributor POJOs or hydrated `Contributor` records.
     * Computes Top Organizations and Top Repositories in a single O(N) pass with zero network calls.
     * @param {Array<Object>} items Contributor items from `store.allItems._items` or `store._items`.
     * @returns {{organizations: Object[], repositories: Object[]}} Aggregated organization and repository arrays.
     * @static
     */
    static aggregateContributors(items) {
        if (!Array.isArray(items) || items.length === 0) {
            return {organizations: [], repositories: []}
        }

        let orgMap  = new Map(),
            repoMap = new Map(),
            i       = 0,
            len     = items.length,
            item, isRecord, login, name, totalContributions, orgs, seenOrgs,
            j, orgLen, orgEntry, orgLogin, orgAvatar, orgKey, orgAgg,
            topRepo, repoSlug, repoContribs, repoParts, repoKey, repoAgg;

        for (; i < len; i++) {
            item = items[i];

            if (!item || typeof item !== 'object') {
                continue
            }

            isRecord           = Boolean(item.isRecord);
            login              = String(isRecord ? (item.login ?? '') : (item.l ?? item.login ?? '')).trim();
            name               = String(isRecord ? (item.name ?? '') : (item.n ?? item.name ?? '')).trim();
            totalContributions = Number(isRecord ? item.totalContributions : (item.tc ?? item.totalContributions ?? 0)) || 0;

            // 1. Organization aggregation
            orgs = isRecord ? item.organizations : (Array.isArray(item.organizations) ? item.organizations : item.o);

            if (Array.isArray(orgs) && orgs.length > 0) {
                orgLen   = orgs.length;
                seenOrgs = orgLen > 1 ? new Set() : null;

                for (j = 0; j < orgLen; j++) {
                    orgEntry = orgs[j];
                    orgLogin = Contributors.getOrganizationLogin(orgEntry);

                    if (!orgLogin) {
                        continue
                    }

                    orgKey = orgLogin.toLowerCase();

                    if (seenOrgs) {
                        if (seenOrgs.has(orgKey)) {
                            continue
                        }
                        seenOrgs.add(orgKey)
                    }

                    orgAvatar = Array.isArray(orgEntry)
                        ? (orgEntry[1] ?? null)
                        : (orgEntry && typeof orgEntry === 'object' ? (orgEntry.avatarUrl ?? null) : null);

                    orgAgg = orgMap.get(orgKey);

                    if (!orgAgg) {
                        orgAgg = {
                            avatarUrl                  : orgAvatar,
                            contributorCount           : 1,
                            githubUrl                  : EcosystemExplorerController.buildGitHubOrgUrl(orgLogin),
                            id                         : orgKey,
                            login                      : orgLogin,
                            topContributorContributions: totalContributions,
                            topContributorLogin        : login,
                            topContributorName         : name || login,
                            totalContributions
                        };
                        orgMap.set(orgKey, orgAgg)
                    } else {
                        orgAgg.contributorCount   += 1;
                        orgAgg.totalContributions += totalContributions;

                        if (!orgAgg.avatarUrl && orgAvatar) {
                            orgAgg.avatarUrl = orgAvatar
                        }

                        if (
                            totalContributions > orgAgg.topContributorContributions ||
                            (totalContributions === orgAgg.topContributorContributions &&
                                login && (!orgAgg.topContributorLogin || login.toLowerCase() < orgAgg.topContributorLogin.toLowerCase()))
                        ) {
                            orgAgg.topContributorContributions = totalContributions;
                            orgAgg.topContributorLogin         = login;
                            orgAgg.topContributorName          = name || login
                        }
                    }
                }
            }

            // 2. Top-Repository aggregation
            topRepo  = isRecord ? item.topRepo : (item.tr ?? item.topRepo);
            repoSlug = Contributors.getTopRepoSlug(item);

            if (repoSlug) {
                repoContribs = Array.isArray(topRepo) ? (Number(topRepo[1]) || 0) : 0;
                repoParts    = repoSlug.split('/');
                repoKey      = repoSlug.toLowerCase();
                repoAgg      = repoMap.get(repoKey);

                if (!repoAgg) {
                    repoAgg = {
                        contributorCount           : 1,
                        githubUrl                  : EcosystemExplorerController.buildGitHubRepoUrl(repoSlug),
                        id                         : repoKey,
                        name                       : repoParts.length === 2 ? repoParts[1] : repoSlug,
                        owner                      : repoParts.length === 2 ? repoParts[0] : '',
                        slug                       : repoSlug,
                        topContributorContributions: repoContribs,
                        topContributorLogin        : login,
                        topContributorName         : name || login,
                        totalContributions         : repoContribs
                    };
                    repoMap.set(repoKey, repoAgg)
                } else {
                    repoAgg.contributorCount   += 1;
                    repoAgg.totalContributions += repoContribs;

                    if (
                        repoContribs > repoAgg.topContributorContributions ||
                        (repoContribs === repoAgg.topContributorContributions &&
                            login && (!repoAgg.topContributorLogin || login.toLowerCase() < repoAgg.topContributorLogin.toLowerCase()))
                    ) {
                        repoAgg.topContributorContributions = repoContribs;
                        repoAgg.topContributorLogin         = login;
                        repoAgg.topContributorName          = name || login
                    }
                }
            }
        }

        return {
            organizations: Array.from(orgMap.values()),
            repositories : Array.from(repoMap.values())
        }
    }

    /**
     * @summary Builds a validated, safely encoded external GitHub URL for an organization login.
     * @param {String} login GitHub organization login.
     * @returns {String|null} Safe `https://github.com/<org>` URL or null if the login fails segment validation.
     * @static
     */
    static buildGitHubOrgUrl(login) {
        if (typeof login !== 'string') {
            return null
        }

        let trimmed = login.trim();

        if (!trimmed || trimmed === '.' || trimmed === '..' || !safeGitHubSegmentRegex.test(trimmed)) {
            return null
        }

        return `https://github.com/${encodeURIComponent(trimmed)}`
    }

    /**
     * @summary Builds a validated, safely encoded external GitHub URL for an `owner/name` repository slug.
     * @param {String} slug Repository slug in `owner/name` format.
     * @returns {String|null} Safe `https://github.com/<owner>/<name>` URL or null if validation fails.
     * @static
     */
    static buildGitHubRepoUrl(slug) {
        if (typeof slug !== 'string') {
            return null
        }

        let trimmed = slug.trim(),
            parts   = trimmed.split('/');

        if (parts.length !== 2) {
            return null
        }

        let [owner, repo] = parts;

        if (
            !owner || !repo ||
            owner === '.' || owner === '..' || repo === '.' || repo === '..' ||
            !safeGitHubSegmentRegex.test(owner) || !safeGitHubRepoRegex.test(repo)
        ) {
            return null
        }

        return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`
    }

    /**
     * @summary Normalizes a raw GitHub avatar ID or URL into a safe, size-constrained HTTPS avatar URL.
     * @param {String|Number|null} src       Numeric GitHub avatar ID or absolute HTTP(S) avatar URL.
     * @param {Number}             [size=48] Requested avatar width/height in pixels.
     * @returns {String|null} Safe avatar URL or null when invalid.
     * @static
     */
    static getAvatarUrl(src, size=48) {
        if (src === null || src === undefined) {
            return null
        }

        let urlStr = String(src).trim();

        if (!urlStr) {
            return null
        }

        if (/^\d+$/.test(urlStr)) {
            return `https://avatars.githubusercontent.com/u/${urlStr}?v=4&s=${size}`
        }

        try {
            let url = new URL(urlStr);

            if (url.protocol === 'https:' || url.protocol === 'http:') {
                url.searchParams.set('s', size);
                return url.toString()
            }
        } catch {}

        return null
    }

    /**
     * @summary Replaces a Turbo-mode aggregation store's items without deep `Neo.isEqual` array comparisons or the
     * `Store#beforeSetData` `isLoading` short-circuit when two consecutive stream passes produce equal arrays.
     * Required on Engine `14.3.0`; retire on the `14.4` upgrade once `Store#beforeSetData` handles identical stream passes.
     * @param {Neo.data.Store} store Target aggregation store (`organizations` or `repositories`).
     * @param {Object[]}       items Freshly aggregated item array.
     * @static
     */
    static replaceStoreItems(store, items) {
        if (!items.length) {
            store.isLoading = false;
            store.count > 0 && store.clear();
            return
        }

        if (store.count > 0 || store.allItems?.count > 0) {
            store.suspendEvents = true;
            store.clear();
            store.suspendEvents = false
        }

        store.isLoading = false;
        store.add(items, false)
    }
}

export default Neo.setupClass(EcosystemExplorerController);
