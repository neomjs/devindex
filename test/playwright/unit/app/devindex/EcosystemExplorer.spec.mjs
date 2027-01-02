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
              stubController = {
                  ensureContributorsLoaded: ViewportController.prototype.ensureContributorsLoaded,
                  getReference            : ref => refs[ref] || null,
                  getStateProvider        : () => ({getStore: () => mockStore}),
                  syncHeaderActiveButton  : ViewportController.prototype.syncHeaderActiveButton
              };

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
