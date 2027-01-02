import {setup} from '../../../setup.mjs';

const appName = 'DevIndexEcosystemExplorerTest';

setup({
    appConfig: {
        name             : appName,
        isMounted        : () => true,
        vnodeInitialising: false
    },
    neoConfig: {
        allowVdomUpdatesInTests: true,
        unitTestMode           : true,
        useDomApiRenderer      : true
    }
});

import {expect, test}              from '@playwright/test';
import Neo                         from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import * as core                   from '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import Container                   from '../../../../../node_modules/neo.mjs/src/container/Base.mjs';
import DomApiVnodeCreator          from '../../../../../node_modules/neo.mjs/src/vdom/util/DomApiVnodeCreator.mjs';
import VdomHelper                  from '../../../../../node_modules/neo.mjs/src/vdom/Helper.mjs';
import ContributorsStore           from '../../../../../apps/devindex/store/Contributors.mjs';
import EcosystemOrganizations      from '../../../../../apps/devindex/store/EcosystemOrganizations.mjs';
import HeaderToolbar               from '../../../../../apps/devindex/view/HeaderToolbar.mjs';
import Viewport                    from '../../../../../apps/devindex/view/Viewport.mjs';
import ViewportController          from '../../../../../apps/devindex/view/ViewportController.mjs';
import ViewportStateProvider       from '../../../../../apps/devindex/view/ViewportStateProvider.mjs';
import EcosystemExplorerContainer  from '../../../../../apps/devindex/view/analytics/EcosystemExplorerContainer.mjs';
import EcosystemExplorerController from '../../../../../apps/devindex/view/analytics/EcosystemExplorerController.mjs';
import ActiveFilterToolbar            from '../../../../../apps/devindex/view/home/ActiveFilterToolbar.mjs';
import EcosystemExplorerStateProvider from '../../../../../apps/devindex/view/analytics/EcosystemExplorerStateProvider.mjs';
import MainContainer                  from '../../../../../apps/devindex/view/home/MainContainer.mjs';
import StatusToolbar                  from '../../../../../apps/devindex/view/home/StatusToolbar.mjs';

/**
 * Builds a deterministic mixed raw/hydrated contributor fixture covering multi-org users,
 * tie-breaks, missing fields, and unsafe slug validation edge cases.
 * @returns {Object[]}
 */
function createSampleContributors() {
    return [
        {
            cc: 'DE',
            l : 'tobiu',
            n : 'Tobias Uhlig',
            o : [['neomjs', '53094575'], ['google', '1342004'], ['neomjs', '53094575']], // duplicate org on same user
            tc: 12000,
            tr: ['neomjs/neo', 9500]
        },
        {
            cc: 'US',
            l : 'alice',
            n : 'Alice Smith',
            o : [['google', '1342004'], ['vercel', '14985020']],
            tc: 25000,
            tr: ['vercel/next.js', 18000]
        },
        {
            cc: 'DE',
            l : 'bob',
            n : 'Bob Builder',
            o : [{avatarUrl: '53094575', login: 'NeoMJS'}], // hydrated-style object + mixed casing
            tc: 8000,
            tr: ['neomjs/neo', 6000]
        },
        {
            cc: 'FR',
            l : 'claire',
            n : 'Claire Dev',
            o : ['google'], // plain string org entry
            tc: 5000,
            tr: ['neomjs/neo', 4500]
        },
        {
            cc: 'JP',
            l : 'daisuke',
            n : 'Daisuke',
            o : null, // missing organizations
            tc: 15000,
            tr: ['facebook/react', 14000]
        },
        {
            cc: 'GB',
            l : 'eve',
            n : '',
            o : [], // empty organizations
            tc: 4000,
            tr: null // missing topRepo
        }
    ]
}

/**
 * Mounts an isolated EcosystemExplorerContainer + ActiveFilterToolbar sharing one Contributors store.
 * @param {Object[]} [initialItems]
 * @returns {Promise<{activeFilterToolbar: DevIndex.view.home.ActiveFilterToolbar, controller: DevIndex.view.analytics.EcosystemExplorerController, explorer: DevIndex.view.analytics.EcosystemExplorerContainer, root: Neo.container.Base, store: DevIndex.store.Contributors}>}
 */
async function createExplorerHarness(initialItems = createSampleContributors()) {
    const store = Neo.create(ContributorsStore, {
        autoLoad        : false,
        initialChunkSize: 0,
        pipeline        : null,
        proxy           : null
    });

    if (initialItems.length > 0) {
        store.add(initialItems)
    }

    const root = Neo.create(Container, {
        appName,
        height       : 700,
        stateProvider: {
            module: ViewportStateProvider,
            stores: {
                contributors: store
            }
        },
        items: [{
            module   : ActiveFilterToolbar,
            bind     : {store: 'stores.contributors'},
            flex     : 'none',
            reference: 'active-filter-toolbar'
        }, {
            module   : EcosystemExplorerContainer,
            flex     : 1,
            reference: 'ecosystem-explorer'
        }]
    });

    await root.initVnode();
    root.mounted = true;

    const explorer            = root.getReference('ecosystem-explorer'),
          activeFilterToolbar = root.getReference('active-filter-toolbar'),
          controller          = explorer.controller;

    return {activeFilterToolbar, controller, explorer, root, store}
}

test.describe('DevIndex Ecosystem Explorer — worker-side aggregation & URL safety', () => {
    test('aggregateContributors computes accurate organization & top-repository metrics with zero network calls', () => {
        const originalFetch = globalThis.fetch,
              fetchCalls    = [];

        globalThis.fetch = (...args) => {
            fetchCalls.push(args);
            throw new Error('Unexpected network call during worker-side aggregation')
        };

        try {
            const {organizations, repositories} = EcosystemExplorerController.aggregateContributors(createSampleContributors());

            expect(fetchCalls).toEqual([]);

            // Organizations: google (3 devs, 42k tc, top=alice 25k), neomjs (2 devs, 20k tc, top=tobiu 12k), vercel (1 dev, 25k tc)
            expect(organizations).toHaveLength(3);

            const google = organizations.find(o => o.id === 'google'),
                  neomjs = organizations.find(o => o.id === 'neomjs'),
                  vercel = organizations.find(o => o.id === 'vercel');

            expect(google).toMatchObject({
                avatarUrl                  : '1342004',
                contributorCount           : 3,
                githubUrl                  : 'https://github.com/google',
                login                      : 'google',
                topContributorContributions: 25000,
                topContributorLogin        : 'alice',
                topContributorName         : 'Alice Smith',
                totalContributions         : 42000
            });

            // Duplicate ['neomjs', ...] on tobiu must NOT double-count tobiu
            expect(neomjs).toMatchObject({
                avatarUrl                  : '53094575',
                contributorCount           : 2,
                githubUrl                  : 'https://github.com/neomjs',
                login                      : 'neomjs',
                topContributorContributions: 12000,
                topContributorLogin        : 'tobiu',
                topContributorName         : 'Tobias Uhlig',
                totalContributions         : 20000
            });

            expect(vercel).toMatchObject({
                contributorCount           : 1,
                githubUrl                  : 'https://github.com/vercel',
                topContributorContributions: 25000,
                topContributorLogin        : 'alice',
                totalContributions         : 25000
            });

            // Repositories: neomjs/neo (3 devs, 20k), vercel/next.js (1 dev, 18k), facebook/react (1 dev, 14k)
            expect(repositories).toHaveLength(3);

            const neoRepo   = repositories.find(r => r.id === 'neomjs/neo'),
                  nextRepo  = repositories.find(r => r.id === 'vercel/next.js'),
                  reactRepo = repositories.find(r => r.id === 'facebook/react');

            expect(neoRepo).toMatchObject({
                contributorCount           : 3,
                githubUrl                  : 'https://github.com/neomjs/neo',
                name                       : 'neo',
                owner                      : 'neomjs',
                slug                       : 'neomjs/neo',
                topContributorContributions: 9500,
                topContributorLogin        : 'tobiu',
                totalContributions         : 20000
            });

            expect(nextRepo).toMatchObject({
                contributorCount  : 1,
                githubUrl         : 'https://github.com/vercel/next.js',
                name              : 'next.js',
                owner             : 'vercel',
                totalContributions: 18000
            });

            expect(reactRepo).toMatchObject({
                contributorCount  : 1,
                githubUrl         : 'https://github.com/facebook/react',
                totalContributions: 14000
            })
        } finally {
            globalThis.fetch = originalFetch
        }
    });

    test('aggregateContributors handles empty, malformed, and unsafe org/repo values safely', () => {
        expect(EcosystemExplorerController.aggregateContributors([])).toEqual({organizations: [], repositories: []});
        expect(EcosystemExplorerController.aggregateContributors(null)).toEqual({organizations: [], repositories: []});

        const {organizations, repositories} = EcosystemExplorerController.aggregateContributors([
            null,
            undefined,
            {l: 'bad1', o: [['../evil', null], ['ok_org-1', null], ['', null], null], tc: 100, tr: ['../etc/passwd', 50]},
            {l: 'bad2', o: [['javascript:alert(1)', null]], tc: 200, tr: ['owner/repo?x=1', 75]},
            {l: 'tieB', n: 'Tie B', o: [['tieorg', null]], tc: 500, tr: ['valid-org/valid.repo_1', 300]},
            {l: 'tieA', n: 'Tie A', o: [['tieorg', null]], tc: 500, tr: ['valid-org/valid.repo_1', 300]}
        ]);

        const evilOrg  = organizations.find(o => o.id === '../evil'),
              jsOrg    = organizations.find(o => o.id === 'javascript:alert(1)'),
              okOrg    = organizations.find(o => o.id === 'ok_org-1'),
              tieOrg   = organizations.find(o => o.id === 'tieorg'),
              evilRepo = repositories.find(r => r.id === '../etc/passwd'),
              qsRepo   = repositories.find(r => r.id === 'owner/repo?x=1'),
              okRepo   = repositories.find(r => r.id === 'valid-org/valid.repo_1');

        expect(evilOrg.githubUrl).toBeNull();
        expect(jsOrg.githubUrl).toBeNull();
        expect(okOrg.githubUrl).toBe('https://github.com/ok_org-1');

        expect(evilRepo.githubUrl).toBeNull();
        expect(qsRepo.githubUrl).toBeNull();
        expect(okRepo.githubUrl).toBe('https://github.com/valid-org/valid.repo_1');

        // Real dot-prefixed GitHub repository names (e.g. github/.github) stay admitted while . and .. stay blocked
        expect(EcosystemExplorerController.buildGitHubRepoUrl('github/.github')).toBe('https://github.com/github/.github');
        expect(EcosystemExplorerController.buildGitHubRepoUrl('neomjs/.github')).toBe('https://github.com/neomjs/.github');
        expect(EcosystemExplorerController.buildGitHubRepoUrl('owner/.')).toBeNull();
        expect(EcosystemExplorerController.buildGitHubRepoUrl('owner/..')).toBeNull();
        expect(EcosystemExplorerController.buildGitHubRepoUrl('.bad-owner/.github')).toBeNull();

        // Deterministic tie-breaking selects tieA over tieB when contributions are equal
        expect(tieOrg.topContributorLogin).toBe('tieA');
        expect(okRepo.topContributorLogin).toBe('tieA');

        // Avatar URL sanitizer rejects non-http(s) protocols
        expect(EcosystemExplorerController.getAvatarUrl('1342004', 48)).toBe('https://avatars.githubusercontent.com/u/1342004?v=4&s=48');
        expect(EcosystemExplorerController.getAvatarUrl('javascript:alert(1)', 48)).toBeNull()
    });

    test('reactive re-aggregation updates both stores on Contributors load/add even while Contributors is filtered', async () => {
        const {controller, root, store} = await createExplorerHarness();

        try {
            const orgsStore  = controller.getOrganizationsStore(),
                  reposStore = controller.getRepositoriesStore();

            expect(orgsStore.count).toBe(3);
            expect(reposStore.count).toBe(3);
            expect(controller.getStateProvider().getData('contributorCount')).toBe(6);

            // Filter Contributors to google only — Ecosystem Explorer MUST retain full unfiltered population
            controller.applyEcosystemFilter('organization', 'google');
            expect(store.count).toBe(3);
            expect(orgsStore.count).toBe(3);
            expect(reposStore.count).toBe(3);

            // Add a brand new contributor with a new org and topRepo -> store fires load -> re-aggregates
            store.add({
                cc: 'CA',
                l : 'frank',
                n : 'Frank Rust',
                o : [['rust-lang', '5430905']],
                tc: 30000,
                tr: ['rust-lang/rust', 27000]
            });

            expect(orgsStore.count).toBe(4);
            expect(reposStore.count).toBe(4);
            expect(controller.getStateProvider().getData('contributorCount')).toBe(7);
            expect(controller.getStateProvider().getData('organizationCount')).toBe(4);
            expect(controller.getStateProvider().getData('repositoryCount')).toBe(4);
            expect(orgsStore.get('rust-lang').totalContributions).toBe(30000);
            expect(reposStore.get('rust-lang/rust').totalContributions).toBe(27000)
        } finally {
            root.destroy();
            store.destroy()
        }
    });
});

test.describe('DevIndex Ecosystem Explorer — instant search & grid-header sorting', () => {
    test('supports instant search and single-source grid store sorting without redundant sort dropdowns', async () => {
        const {controller, explorer, root, store} = await createExplorerHarness();

        try {
            const orgsStore  = controller.getOrganizationsStore(),
                  reposStore = controller.getRepositoriesStore();

            // Redundant sort ComboBoxes & dead sort-dropdown helpers are removed (grid headers are single source of truth)
            expect(explorer.getReference('organizations-sort-field')).toBeNull();
            expect(explorer.getReference('repositories-sort-field')).toBeNull();
            expect(EcosystemExplorerController.getSortersForKey).toBeUndefined();
            expect(controller.onOrganizationsSortChange).toBeUndefined();
            expect(controller.onRepositoriesSortChange).toBeUndefined();
            expect(controller.sortOrganizations).toBeUndefined();
            expect(controller.sortRepositories).toBeUndefined();

            // Default sort: contributorCount DESC -> google (3), neomjs (2), vercel (1)
            expect(orgsStore.items.map(o => o.login)).toEqual(['google', 'neomjs', 'vercel']);

            // Sort Organizations via store.sort (backing grid header clicks)
            orgsStore.sort({direction: 'DESC', property: 'totalContributions'});
            expect(orgsStore.items.map(o => o.login)).toEqual(['google', 'vercel', 'neomjs']);

            orgsStore.sort({direction: 'ASC', property: 'login'});
            expect(orgsStore.items.map(o => o.login)).toEqual(['google', 'neomjs', 'vercel']);

            orgsStore.sort({direction: 'DESC', property: 'contributorCount'});
            expect(orgsStore.items.map(o => o.login)).toEqual(['google', 'neomjs', 'vercel']);

            // Instant search on Organizations
            controller.onOrganizationsSearchChange({value: 'NEO'});
            expect(orgsStore.items.map(o => o.login)).toEqual(['neomjs']);
            expect(controller.getStateProvider().getData('filteredOrganizationCount')).toBe(1);
            expect(controller.getStateProvider().getData('organizationCount')).toBe(3);

            // Clear search restores all organizations
            controller.onOrganizationsSearchChange({value: ''});
            expect(orgsStore.count).toBe(3);
            expect(controller.getStateProvider().getData('filteredOrganizationCount')).toBe(3);

            // Repositories default sort: contributorCount DESC, tie-break totalContributions DESC
            // neomjs/neo (3, 20k), vercel/next.js (1, 18k), facebook/react (1, 14k)
            expect(reposStore.items.map(r => r.slug)).toEqual(['neomjs/neo', 'vercel/next.js', 'facebook/react']);

            // Sort Repositories via store.sort (backing grid header clicks)
            reposStore.sort({direction: 'ASC', property: 'slug'});
            expect(reposStore.items.map(r => r.slug)).toEqual(['facebook/react', 'neomjs/neo', 'vercel/next.js']);

            reposStore.sort({direction: 'DESC', property: 'totalContributions'});
            expect(reposStore.items.map(r => r.slug)).toEqual(['neomjs/neo', 'vercel/next.js', 'facebook/react']);

            // Instant search on Repositories (matches owner or repo name)
            controller.onRepositoriesSearchChange({value: 'react'});
            expect(reposStore.items.map(r => r.slug)).toEqual(['facebook/react']);
            expect(controller.getStateProvider().getData('filteredRepositoryCount')).toBe(1);

            controller.onRepositoriesSearchChange({value: 'vercel/'});
            expect(reposStore.items.map(r => r.slug)).toEqual(['vercel/next.js']);

            controller.onRepositoriesSearchChange({value: null});
            expect(reposStore.count).toBe(3);
            expect(controller.getStateProvider().getData('filteredRepositoryCount')).toBe(3)
        } finally {
            root.destroy();
            store.destroy()
        }
    });
});

test.describe('DevIndex Ecosystem Explorer — click-to-filter & ActiveFilterToolbar round-trip', () => {
    test('ecosystem filters start disabled (zero streaming cost), toggle cleanly in one pass, compose with other filters, and clear via pill', async () => {
        const {activeFilterToolbar, controller, root, store} = await createExplorerHarness(),
              previousSetRoute                               = Neo.Main.setRoute,
              routeCalls                                     = [];

        Neo.Main.setRoute = payload => routeCalls.push(payload);

        let filterEvents = 0;
        const onFilter = () => { filterEvents++ };
        store.on('filter', onFilter);

        try {
            const orgPill    = activeFilterToolbar.getReference('organization-filter-pill'),
                  repoPill   = activeFilterToolbar.getReference('top-repo-filter-pill'),
                  orgFilter  = store.getFilter('organization'),
                  repoFilter = store.getFilter('topRepo');

            // Both custom filterBy filters start disabled so Contributors#add/splice skips per-row callbacks at boot
            expect(orgFilter.disabled).toBe(true);
            expect(orgFilter.effective).toBe(false);
            expect(repoFilter.disabled).toBe(true);
            expect(repoFilter.effective).toBe(false);

            // Dead "Clear all" control and write-only state fields are absent
            expect(activeFilterToolbar.getReference('clear-all-ecosystem-filters-button')).toBeNull();
            expect(activeFilterToolbar.onClearAllEcosystemFilters).toBeUndefined();
            expect(controller.syncActiveFilters).toBeUndefined();
            expect(controller.onContributorsFilter).toBeUndefined();
            expect(Object.hasOwn(EcosystemExplorerStateProvider.config.data, 'activeOrganizationFilter')).toBe(false);
            expect(Object.hasOwn(EcosystemExplorerStateProvider.config.data, 'activeTopRepoFilter')).toBe(false);

            // Starts hidden when no ecosystem filter is active
            expect(activeFilterToolbar.hidden).toBe(true);
            expect(store.count).toBe(6);

            // 1. Clicking GitHub icon link cell must NOT filter or navigate
            controller.onOrganizationCellClick({
                dataField: 'githubUrl',
                record   : controller.getOrganizationsStore().get('google')
            });
            expect(store.count).toBe(6);
            expect(routeCalls).toHaveLength(0);
            expect(filterEvents).toBe(0);

            // 2. Clicking an organization row enables organization filter in 1 pass, navigates to /home, shows pill
            controller.onOrganizationCellClick({
                dataField: 'login',
                record   : controller.getOrganizationsStore().get('google')
            });

            expect(filterEvents).toBe(1);
            expect(routeCalls).toHaveLength(1);
            expect(routeCalls[0].value).toBe('/home');
            expect(orgFilter.disabled).toBe(false);
            expect(orgFilter.value).toBe('google');
            expect(repoFilter.disabled).toBe(true);
            expect(repoFilter.value).toBeNull();
            expect(store.items.map(i => i.l)).toEqual(['alice', 'tobiu', 'claire']);
            // Structural rank recalculated within google: alice=1, tobiu=2, claire=3
            expect(store.items.map(i => i.rank)).toEqual([1, 2, 3]);

            expect(activeFilterToolbar.hidden).toBe(false);
            expect(orgPill.hidden).toBe(false);
            expect(orgPill.text).toBe('Organization: google ×');
            expect(orgPill.ariaLabel).toBe('Clear organization filter: google');
            expect(repoPill.hidden).toBe(true);

            // 3. Compose with an existing filter (countryCode = 'DE') -> narrows to tobiu only
            store.getFilter('countryCode').value = 'DE';
            expect(store.items.map(i => i.l)).toEqual(['tobiu']);
            expect(filterEvents).toBe(2);

            // 4. Switch to a repository filter by clicking a Top Repository row -> disables org & enables topRepo in 1 pass
            controller.onRepositoryCellClick({
                dataField: 'slug',
                record   : controller.getRepositoriesStore().get('neomjs/neo')
            });

            expect(filterEvents).toBe(3);
            expect(routeCalls).toHaveLength(2);
            expect(routeCalls[1].value).toBe('/home');
            expect(orgFilter.disabled).toBe(true);
            expect(orgFilter.value).toBeNull();
            expect(repoFilter.disabled).toBe(false);
            expect(repoFilter.value).toBe('neomjs/neo');
            expect(store.getFilter('countryCode').value).toBe('DE');
            // Among DE users whose topRepo is neomjs/neo: tobiu and bob (claire is FR)
            expect(store.items.map(i => i.l)).toEqual(['tobiu', 'bob']);

            expect(activeFilterToolbar.hidden).toBe(false);
            expect(orgPill.hidden).toBe(true);
            expect(repoPill.hidden).toBe(false);
            expect(repoPill.text).toBe('Top Repo: neomjs/neo ×');
            expect(repoPill.ariaLabel).toBe('Clear top repository filter: neomjs/neo');

            // 5. Clear topRepo pill -> disables topRepo in 1 pass, preserves countryCode='DE', hides ActiveFilterToolbar
            activeFilterToolbar.onClearTopRepoFilter();
            expect(filterEvents).toBe(4);
            expect(repoFilter.disabled).toBe(true);
            expect(repoFilter.value).toBeNull();
            expect(repoFilter.effective).toBe(false);
            expect(store.getFilter('countryCode').value).toBe('DE');
            expect(store.items.map(i => i.l)).toEqual(['tobiu', 'bob']);
            expect(activeFilterToolbar.hidden).toBe(true);

            // 6. Clear countryCode -> restores full unfiltered grid
            store.getFilter('countryCode').value = null;
            expect(store.count).toBe(6)
        } finally {
            store.un('filter', onFilter);
            Neo.Main.setRoute = previousSetRoute;
            root.destroy();
            store.destroy()
        }
    });

    test('StatusToolbar bound to an already-loaded Contributors store displays counts and hides progress controls', async () => {
        const store = Neo.create(ContributorsStore, {
            autoLoad        : false,
            initialChunkSize: 0,
            pipeline        : null,
            proxy           : null
        });

        store.add(createSampleContributors());
        store.isLoaded    = true;
        store.isLoading   = false;
        store.isStreaming = false;

        const toolbar = Neo.create(StatusToolbar, {
            appName,
            store
        });

        try {
            const fmt = new Intl.NumberFormat();

            expect(toolbar.getReference('count-rows-label').text).toBe('Visible Rows: 6');
            expect(toolbar.getReference('total-contributions-label').text).toBe(`Total Contributions: ${fmt.format(69000)}`);
            expect(toolbar.getReference('progress').hidden).toBe(true);
            expect(toolbar.getReference('progress-label').hidden).toBe(true);
            expect(toolbar.getReference('stop-button').hidden).toBe(true)
        } finally {
            toolbar.destroy();
            store.destroy()
        }
    });

    test('Viewport wires /ecosystem route, keeps Contributors store lazy for /learn, and renders safe VDOM cells', () => {
        // Navigation wiring checks
        const ecosystemBtn = HeaderToolbar.config.items.find(item => item?.reference === 'ecosystem-button');
        expect(ecosystemBtn).toMatchObject({route: '/ecosystem', text: 'Ecosystem'});

        const mainContent = Viewport.config.items.find(item => item?.reference === 'main-content');
        expect(mainContent.items.length).toBeGreaterThanOrEqual(4);
        expect(ViewportController.config.routes['/ecosystem']).toBe('onEcosystemRoute');
        expect(ViewportStateProvider.config.stores.contributors.autoLoad).toBe(false);

        const homeWrapper = MainContainer.config.items.find(item => item?.reference === 'grid-wrapper');
        expect(homeWrapper.items.some(item => item.module === ActiveFilterToolbar)).toBe(true);

        // Route lazy-load behavior: /learn never loads Contributors; /ecosystem loads once
        let loadCalls = 0;

        const mockStore = {
            count      : 0,
            isLoaded   : false,
            isLoading  : false,
            isStreaming: false,
            pipeline   : {},
            load() {
                loadCalls++;
                this.isLoading = true
            }
        };

        const activeLayout   = {activeIndex: null},
              controlsToggle = {disabled: false},
              headerToolbar  = {activeId: null},
              refs           = {
                  'controls-toggle-button': controlsToggle,
                  'ecosystem-button'      : {id: 'eco-btn'},
                  'header-toolbar'        : headerToolbar,
                  'home-button'           : {id: 'home-btn'},
                  'learn-button'          : {id: 'learn-btn'},
                  'main-content'          : {layout: activeLayout}
              },
              stubController = Object.assign(Object.create(ViewportController.prototype), {
                  getReference    : ref => refs[ref] || null,
                  getStateProvider: () => ({getStore: () => mockStore})
              });

        ViewportController.prototype.onLearnRoute.call(stubController);
        expect(loadCalls).toBe(0);
        expect(activeLayout.activeIndex).toBe(1);
        expect(controlsToggle.disabled).toBe(true);
        expect(headerToolbar.activeId).toBe('learn-btn');

        ViewportController.prototype.onEcosystemRoute.call(stubController);
        expect(loadCalls).toBe(1);
        expect(activeLayout.activeIndex).toBe(3);
        expect(controlsToggle.disabled).toBe(true);
        expect(headerToolbar.activeId).toBe('eco-btn');

        // Switching to /home while already loading must NOT trigger a duplicate load
        ViewportController.prototype.onHomeRoute.call(stubController);
        expect(loadCalls).toBe(1);
        expect(activeLayout.activeIndex).toBe(0);
        expect(controlsToggle.disabled).toBe(false);
        expect(headerToolbar.activeId).toBe('home-btn');

        // Safe VDOM cell renderers emit keyboard-activatable <button> triggers and text nodes, never raw html strings
        const rendererScope = {numberFormatter: new Intl.NumberFormat()},
              xssOrgCell    = EcosystemExplorerController.prototype.renderOrganizationCell.call(rendererScope, {record: {avatarUrl: null}, value: '<img src=x onerror=alert(1)>'}),
              xssRepoCell   = EcosystemExplorerController.prototype.renderRepositoryCell.call(rendererScope, {record: {name: '<svg>', owner: '<b>'}, value: '<b>/<svg>'}),
              xssTopCell    = EcosystemExplorerController.prototype.renderTopContributorCell.call(rendererScope, {record: {topContributorContributions: 42, topContributorLogin: '<u>', topContributorName: '<script>'}});

        expect(xssOrgCell.tag).toBe('button');
        expect(xssOrgCell.type).toBe('button');
        expect(xssOrgCell['aria-label']).toContain('<img src=x onerror=alert(1)>');
        expect(xssRepoCell.tag).toBe('button');
        expect(xssRepoCell.type).toBe('button');
        expect(xssRepoCell['aria-label']).toContain('<b>/<svg>');
        expect(JSON.stringify(xssOrgCell)).not.toContain('"html"');
        expect(JSON.stringify(xssRepoCell)).not.toContain('"html"');
        expect(JSON.stringify(xssTopCell)).not.toContain('"html"');

        // Record-bound trigger button IDs keep focus tied to the record, not a recycled DOM row slot
        const stableOrgCell  = EcosystemExplorerController.prototype.renderOrganizationCell.call(rendererScope, {record: {avatarUrl: null, id: 'neomjs'}, row: {id: 'body-1__row-0'}, value: 'neomjs'}),
              otherOrgCell   = EcosystemExplorerController.prototype.renderOrganizationCell.call(rendererScope, {record: {avatarUrl: null, id: 'vitejs'}, row: {id: 'body-1__row-0'}, value: 'vitejs'}),
              stableRepoCell = EcosystemExplorerController.prototype.renderRepositoryCell.call(rendererScope, {record: {id: 'neomjs/neo', name: 'neo', owner: 'neomjs'}, row: {id: 'body-2__row-0'}, value: 'neomjs/neo'});

        expect(stableOrgCell.id).toBe('body-1__row-0__neomjs__login-trigger');
        expect(otherOrgCell.id).toBe('body-1__row-0__vitejs__login-trigger');
        expect(otherOrgCell.id).not.toBe(stableOrgCell.id);
        expect(stableRepoCell.id).toBe('body-2__row-0__neomjs/neo__slug-trigger');

        // Layout uses CSS-driven base layout (no inline flex beating responsive media queries) & visitor-facing copy
        const panelsCfg = EcosystemExplorerContainer.config.items.find(item => item?.reference === 'ecosystem-panels'),
              headerCfg = EcosystemExplorerContainer.config.items.find(item => item?.reference === 'ecosystem-header');

        expect(EcosystemExplorerContainer.config.layout).toEqual({ntype: 'base'});
        expect(panelsCfg.flex).toBeUndefined();
        expect(headerCfg.flex).toBeUndefined();
        expect(JSON.stringify(headerCfg)).not.toContain('Live worker-side');

        // Repeated identical replaceStoreItems calls (stream-end load matching final chunk) must never stick isLoading=true
        const orgsStore = Neo.create(EcosystemOrganizations, {appName: 'DevIndexEcoIsLoadingTest'});
        try {
            const sample = [{avatarUrl: null, contributorCount: 3, githubUrl: 'https://github.com/neo', id: 'neo', login: 'neo', topContributorContributions: 100, topContributorLogin: 'a', topContributorName: 'A', totalContributions: 200}];
            EcosystemExplorerController.replaceStoreItems(orgsStore, sample);
            EcosystemExplorerController.replaceStoreItems(orgsStore, sample.map(item => ({...item})));
            expect(orgsStore.isLoading).toBe(false);
            expect(orgsStore.count).toBe(1);
            orgsStore.getFilter('login').value = 'neo';
            expect(orgsStore.count).toBe(1);
            orgsStore.getFilter('login').value = 'missing';
            expect(orgsStore.count).toBe(0);
            expect(orgsStore.isLoading).toBe(false)
        } finally {
            orgsStore.destroy()
        }
    });
});

test.describe('DevIndex Ecosystem Explorer — keyboard focus handoff & return', () => {
    test('isKeyboardActivation distinguishes keyboard clicks from mouse/touch clicks', () => {
        expect(ViewportController.isKeyboardActivation({detail: 0, pointerType: ''})).toBe(true);
        expect(ViewportController.isKeyboardActivation({detail: 0})).toBe(true);
        expect(ViewportController.isKeyboardActivation({detail: 1, pointerType: 'mouse'})).toBe(false);
        expect(ViewportController.isKeyboardActivation({detail: 0, pointerType: 'touch'})).toBe(false);
        expect(ViewportController.isKeyboardActivation({detail: 1})).toBe(false);
        expect(ViewportController.isKeyboardActivation(null)).toBe(false);
        expect(ViewportController.isKeyboardActivation(undefined)).toBe(false)
    });

    test('keyboard filter activation suppresses stale departure focus bounce, focuses the active pill, and mouse clicks leave focus untouched', async () => {
        const {activeFilterToolbar, controller, explorer, root, store} = await createExplorerHarness(),
              previousSetRoute = Neo.Main.setRoute,
              previousFocus    = Neo.main.DomAccess.focus,
              focusCalls       = [],
              routeCalls       = [];

        Neo.Main.setRoute        = payload => routeCalls.push(payload);
        Neo.main.DomAccess.focus = payload => { focusCalls.push(payload); return {id: payload.id} };

        const orgPill     = activeFilterToolbar.getReference('organization-filter-pill'),
              repoPill    = activeFilterToolbar.getReference('top-repo-filter-pill'),
              panels      = explorer.getReference('ecosystem-panels'),
              orgsPanel   = explorer.getReference('organizations-panel'),
              orgsGrid    = explorer.getReference('organizations-grid'),
              discordBtn  = {focus: payload => focusCalls.push({id: 'discord-btn', ...payload}), id: 'discord-btn'},
              layoutState = {activeIndex: 3},
              vpRefs      = {
                  'controls-toggle-button': {disabled: true},
                  'ecosystem-button'      : {id: 'eco-btn'},
                  'header-toolbar'        : {activeId: null},
                  'home-button'           : {id: 'home-btn'},
                  'main-content'          : {
                      items : [root, {}, {}, explorer],
                      layout: layoutState,
                      on    : () => {},
                      un    : () => {}
                  }
              },
              vpController = Neo.create(ViewportController, {
                  component: {
                      isConstructed: false,
                      on           : () => {}
                  }
              });

        vpController.getReference     = ref => vpRefs[ref] || null;
        vpController.getStateProvider = () => root.stateProvider;
        controller.parent             = vpController;

        // Seed stale focusEnterData pointing at Join Discord on explorer and its nested containers
        const fakeFocusEnter = {relatedTarget: {id: 'discord-btn'}};
        explorer.containsFocus   = true;
        explorer.focusEnterData  = fakeFocusEnter;
        panels.containsFocus     = true;
        panels.focusEnterData    = fakeFocusEnter;
        orgsPanel.containsFocus  = true;
        orgsPanel.focusEnterData = fakeFocusEnter;

        const origGetComponent = Neo.getComponent;
        Neo.getComponent = id => id === 'discord-btn' ? discordBtn : origGetComponent.call(Neo, id);

        try {
            // 1. Keyboard Enter on an organization triggers pill focus + return target and suppresses Join Discord bounce
            controller.onOrganizationCellClick({
                data     : {detail: 0, pointerType: ''},
                dataField: 'login',
                record   : controller.getOrganizationsStore().get('google')
            });

            expect(vpController.pendingHomeFocusPillRef).toBe('organization-filter-pill');
            expect(vpController.ecosystemReturnTarget).toEqual({
                dataField: 'login',
                gridRef  : 'organizations-grid',
                recordKey: 'google'
            });

            // Simulate route transition /ecosystem -> /home where explorer unmounts and orgPill mounts
            orgPill._mounted = false;
            vpController.onHomeRoute();

            // Unmounting explorer must NOT call focus on Join Discord
            explorer.mounted = false;
            expect(focusCalls.filter(c => c.id === 'discord-btn')).toEqual([]);

            // Once orgPill mounts, keyboard focus lands on organization-filter-pill
            orgPill.mounted = true;
            await Promise.resolve();

            expect(focusCalls.some(c => c.id === orgPill.id && c.modality === 'keyboard' && c.restoreFrom === explorer.id)).toBe(true);

            // 2. Pointer navigation to /ecosystem clears ecosystemReturnTarget (AC-4)
            vpController.onEcosystemNavClick({detail: 1, pointerType: 'mouse'});
            expect(vpController.ecosystemReturnTarget).toBeNull();

            // 3. Keyboard Space on a repository sets top-repo-filter-pill + repositories-grid return target
            focusCalls.length = 0;
            controller.onRepositoryCellClick({
                data     : {detail: 0, pointerType: ''},
                dataField: 'slug',
                record   : controller.getRepositoriesStore().get('neomjs/neo')
            });

            expect(vpController.pendingHomeFocusPillRef).toBe('top-repo-filter-pill');
            expect(vpController.ecosystemReturnTarget).toEqual({
                dataField: 'slug',
                gridRef  : 'repositories-grid',
                recordKey: 'neomjs/neo'
            });

            // Keyboard Enter on Ecosystem nav button preserves ecosystemReturnTarget and records restoreFrom trigger (AC-3)
            vpController.onEcosystemNavClick({component: {id: 'eco-btn'}, detail: 0, pointerType: ''});
            expect(vpController.ecosystemReturnTarget).toEqual({
                dataField: 'slug',
                gridRef  : 'repositories-grid',
                recordKey: 'neomjs/neo'
            });
            expect(vpController.returnTriggerId).toBe('eco-btn');

            // 4. Mouse click on an organization clears keyboard handoff & never steals focus onto the pill (AC-4)
            focusCalls.length = 0;
            controller.onOrganizationCellClick({
                data     : {detail: 1, pointerType: 'mouse'},
                dataField: 'login',
                record   : controller.getOrganizationsStore().get('vercel')
            });

            expect(vpController.pendingHomeFocusPillRef).toBeNull();
            expect(vpController.ecosystemReturnTarget).toBeNull();

            vpController.onHomeRoute();
            await Promise.resolve();
            expect(focusCalls.filter(c => c.id === orgPill.id || c.id === repoPill.id)).toEqual([]);
            expect(orgsGrid).toBeTruthy()
        } finally {
            Neo.getComponent         = origGetComponent;
            Neo.Main.setRoute        = previousSetRoute;
            Neo.main.DomAccess.focus = previousFocus;
            vpController.destroy();
            root.destroy();
            store.destroy()
        }
    });

    test('focusRecord locates the chosen record by stable key after sorting changes its row index and focuses its cell button', async () => {
        const {controller, explorer, root, store} = await createExplorerHarness(),
              previousFocus                       = Neo.main.DomAccess.focus,
              focusCalls                          = [];

        Neo.main.DomAccess.focus = payload => { focusCalls.push(payload); return {id: payload.id} };

        try {
            const orgsGrid  = explorer.getReference('organizations-grid'),
                  orgsStore = controller.getOrganizationsStore();

            // Default sort: google (0), neomjs (1), vercel (2)
            expect(orgsStore.items.map(o => o.id)).toEqual(['google', 'neomjs', 'vercel']);

            // Sort by totalContributions DESC -> google (0), vercel (1), neomjs (2)
            orgsStore.sort({direction: 'DESC', property: 'totalContributions'});
            expect(orgsStore.items.map(o => o.id)).toEqual(['google', 'vercel', 'neomjs']);

            // Stub mounted grid view/body window reflecting the sorted order (simulating off-window scroll too)
            const scrollCalls = [],
                  syncCalls   = [],
                  targetRec   = orgsStore.get('neomjs'),
                  mockRow     = {
                      record  : targetRec,
                      rowIndex: 2,
                      vdom    : {cn: [{data: {field: 'login'}, id: 'sorted-row-2__login'}]}
                  };

            let rowMounted = false;

            const fakeGrid = {
                body: {
                    getCellId: (rowIdx, field) => `fallback-row-${rowIdx}__${field}`,
                    getRow   : rec => rowMounted && rec === targetRec ? mockRow : null
                },
                focus  : opts => Neo.main.DomAccess.focus({...opts, windowId: explorer.windowId}),
                mounted: true,
                store  : orgsStore,
                view   : {
                    availableHeight: 46,
                    isVdomUpdating : false,
                    mountedRows    : [0, 1],
                    needsVdomUpdate: false,
                    paged          : false,
                    promiseUpdate  : async () => {},
                    rowHeight      : 46,
                    scrollToOffset : top => { scrollCalls.push(top) },
                    syncBodies     : top => {
                        syncCalls.push(top);
                        rowMounted = true;
                        fakeGrid.view.mountedRows = [0, 3];
                        fakeGrid.view.visibleRows = [2, 3]
                    },
                    visibleRows: [0, 1]
                }
            };

            const origGetRef = controller.getReference.bind(controller);
            controller.getReference = ref => ref === 'organizations-grid' ? fakeGrid : origGetRef(ref);

            const focused = await controller.focusRecord({
                dataField: 'login',
                gridRef  : 'organizations-grid',
                recordKey: 'neomjs'
            });

            expect(focused).toBe(true);
            // Row index 2 * 46px = 92px (clamped to maxScroll = 3 * 46 - 46 = 92px)
            expect(scrollCalls).toEqual([92]);
            expect(syncCalls).toEqual([92]);
            expect(focusCalls).toEqual([{
                children: true,
                id      : 'sorted-row-2__login',
                modality: 'keyboard',
                windowId: explorer.windowId
            }]);
            expect(orgsGrid).toBeTruthy()
        } finally {
            Neo.main.DomAccess.focus = previousFocus;
            root.destroy();
            store.destroy()
        }
    });
});
