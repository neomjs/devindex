import {setup} from '../../../setup.mjs';

setup({
    appConfig: {
        name: 'DevIndexCompareUnitTest'
    }
});

import Neo                from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import                         '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import Component          from '../../../../../node_modules/neo.mjs/src/component/Base.mjs';
import CompareContainer   from '../../../../../apps/devindex/view/compare/CompareContainer.mjs';
import CompareService     from '../../../../../apps/devindex/view/compare/CompareService.mjs';
import CompareTray        from '../../../../../apps/devindex/view/compare/CompareTray.mjs';
import Contributors       from '../../../../../apps/devindex/store/Contributors.mjs';
import HeaderToolbar      from '../../../../../apps/devindex/view/HeaderToolbar.mjs';
import ProfileContainer   from '../../../../../apps/devindex/view/home/ProfileContainer.mjs';
import Viewport           from '../../../../../apps/devindex/view/Viewport.mjs';
import ViewportController from '../../../../../apps/devindex/view/ViewportController.mjs';
import {expect, test}     from '@playwright/test';

const samplePojos = [
    {
        cc: 'US',
        cy: [900, 1100],
        fl: 980,
        fy: 2022,
        hm: {a: 11.2, c: 12, v: 1200},
        i : 'https://avatars.githubusercontent.com/u/1002?v=4',
        l : 'bob_coder',
        n : 'Bob Coder',
        py: [100, 150],
        tc: 4000,
        tr: ['bob/runtime', 2300],
        y : [1800, 2200]
    },
    {
        cc: 'DE',
        cy: [200, 450, 800, 950],
        fl: 420,
        fy: 2020,
        hm: {a: 2.5, c: 6, v: 140},
        i : '1001',
        l : 'AliceDev',
        n : 'Alice Developer',
        py: [50, 100, 150, 200],
        tc: 3500,
        tr: ['alice/neo-grid', 1200],
        y : [400, 800, 1100, 1200]
    },
    {
        cc: 'JP',
        cy: [150, 180, 220],
        fl: 110,
        fy: 2021,
        hm: {a: 1.0, c: 1, v: 20},
        i : '1003',
        l : 'carol',
        n : 'Carol Engineer',
        py: [0, 0, 0],
        tc: 900,
        tr: ['carol/tool', 400],
        y : [250, 300, 350]
    }
];

test.describe('DevIndex.view.compare.CompareService', () => {
    test('parseCompareParam deduplicates case-insensitively, trims @ prefixes, and enforces the 5-developer cap', () => {
        expect(CompareService.parseCompareParam('?compare=@Alice,bob,alice,Carol,Dave,Eve,Frank')).toEqual([
            'Alice', 'bob', 'Carol', 'Dave', 'Eve'
        ]);
        expect(CompareService.parseCompareParam('#/compare?compare=tobiu,torvalds')).toEqual([
            'tobiu', 'torvalds'
        ]);
        expect(CompareService.parseCompareParam('?theme=neo-theme-neo-light')).toEqual([]);
        expect(CompareService.parseCompareParam('')).toEqual([]);
        expect(CompareService.formatCompareRoute(['tobiu', 'torvalds'])).toBe('/compare?compare=tobiu,torvalds');
        expect(CompareService.formatCompareRoute([])).toBe('/compare')
    });

    test('addLogin and removeLogin enforce uniqueness and maxContributors cap cleanly', () => {
        let logins = ['a', 'b', 'c', 'd'];

        expect(CompareService.addLogin(logins, '@A')).toEqual({
            added     : false,
            atCapacity: false,
            logins    : ['a', 'b', 'c', 'd']
        });

        let fifth = CompareService.addLogin(logins, '@e');
        expect(fifth).toEqual({
            added     : true,
            atCapacity: false,
            logins    : ['a', 'b', 'c', 'd', 'e']
        });

        expect(CompareService.addLogin(fifth.logins, 'f')).toEqual({
            added     : false,
            atCapacity: true,
            logins    : ['a', 'b', 'c', 'd', 'e']
        });

        expect(CompareService.removeLogin(fifth.logins, 'C')).toEqual(['a', 'b', 'd', 'e'])
    });

    test('extractContributorSummary computes consistent metrics for both Turbo-mode POJOs and hydrated records', () => {
        const store = Neo.create(Contributors, {autoLoad: false});

        try {
            store.add(samplePojos.map(item => ({...item})));

            const rawPojo     = store._items.find(item => (item.login ?? item.l) === 'AliceDev'),
                  rawSummary  = CompareService.extractContributorSummary(rawPojo),
                  record      = store.get('AliceDev'),
                  recSummary  = CompareService.extractContributorSummary(record);

            expect(rawSummary.login).toBe('AliceDev');
            expect(rawSummary.rank).toBe(2); // bob_coder has tc=4000 (rank 1), AliceDev tc=3500 (rank 2)
            expect(rawSummary.totalContributions).toBe(3500);
            expect(rawSummary.totalPrivate).toBe(500);
            expect(rawSummary.totalPublic).toBe(3000);
            expect(rawSummary.totalCommits).toBe(2400);
            expect(rawSummary.commitRatio).toBe(80);
            expect(rawSummary.privateRatio).toBe(14.3);
            expect(rawSummary.peakYear).toBe(2023);
            expect(rawSummary.peakContributions).toBe(1200);
            expect(rawSummary.activeSpan).toBe('2020–2023');
            expect(rawSummary.activeYears).toBe(4);
            expect(rawSummary.topRepoName).toBe('alice/neo-grid');
            expect(rawSummary.topRepoCount).toBe(1200);
            expect(rawSummary.heuristicBadges.map(b => b.cls)).toEqual(['bolt', 'trend-up', 'shield']);
            expect(rawSummary.years.public).toEqual([350, 700, 950, 1000]);

            // Record hydration must produce identical metric totals & ratios
            expect(recSummary.totalContributions).toBe(rawSummary.totalContributions);
            expect(recSummary.commitRatio).toBe(rawSummary.commitRatio);
            expect(recSummary.privateRatio).toBe(rawSummary.privateRatio);
            expect(recSummary.peakYear).toBe(rawSummary.peakYear);
            expect(recSummary.activeSpan).toBe(rawSummary.activeSpan);
            expect(recSummary.years).toEqual(rawSummary.years)
        } finally {
            store.destroy()
        }
    });

    test('buildAlignedTimeline aligns differing firstYear spans onto one shared calendar-year X-axis', () => {
        const summaries = [samplePojos[1], samplePojos[0]].map(item => CompareService.extractContributorSummary(item)),
              total     = CompareService.buildAlignedTimeline(summaries, 'total'),
              commits   = CompareService.buildAlignedTimeline(summaries, 'commits'),
              priv      = CompareService.buildAlignedTimeline(summaries, 'private');

        expect(total.years).toEqual([2020, 2021, 2022, 2023]);
        expect(total.series[0].values).toEqual([400, 800, 1100, 1200]);
        // bob_coder starts in 2022, so 2020 and 2021 stay null rather than synthetic zeros
        expect(total.series[1].values).toEqual([null, null, 1800, 2200]);
        expect(total.series[0].points).toHaveLength(4);
        expect(total.series[1].points).toHaveLength(2);
        expect(total.series[1].points[0].year).toBe(2022);
        expect(total.series[1].points[0].x).toBe(total.series[0].points[2].x);
        expect(total.maxValue).toBe(2200);

        expect(commits.series[0].values).toEqual([200, 450, 800, 950]);
        expect(commits.series[1].values).toEqual([null, null, 900, 1100]);
        expect(priv.series[0].values).toEqual([50, 100, 150, 200]);
        expect(priv.series[1].values).toEqual([null, null, 100, 150])
    });

    test('resolveContributors reads unfiltered allItems case-insensitively and preserves global initialRank under active filters', () => {
        const store = Neo.create(Contributors, {autoLoad: false});

        try {
            store.add(samplePojos.map(item => ({...item})));
            // Filter the grid down to DE only — contextual rank for AliceDev becomes 1 while global initialRank remains 2
            store.getFilter('countryCode').value = 'DE';

            const result    = CompareService.resolveContributors(store, ['alicedev', 'nonexistent_user', 'BOB_CODER']),
                  summaries = result.resolved.map(item => CompareService.extractContributorSummary(item));

            expect(result.resolved.map(item => item.login ?? item.l)).toEqual(['AliceDev', 'bob_coder']);
            expect(result.missing).toEqual(['nonexistent_user']);
            expect(summaries.map(s => s.rank)).toEqual([2, 1])
        } finally {
            store.destroy()
        }
    });

    test('getMetricLeaders identifies the lowest rank and highest numeric metrics across 2+ developers', () => {
        const summaries = [
            {...CompareService.extractContributorSummary(samplePojos[1]), rank: 2},
            {...CompareService.extractContributorSummary(samplePojos[0]), rank: 1}
        ];

        const leaders = CompareService.getMetricLeaders(summaries);

        expect(leaders.rank).toBe(1);
        expect(leaders.totalContributions).toBe(4000);
        expect(leaders.peakContributions).toBe(2200);
        expect(leaders.activeYears).toBe(4);
        expect(leaders.followers).toBe(980)
    })
});

test.describe('DevIndex.view.ViewportController comparison URL hydration and routing', () => {
    test('wires the lazy /compare card and header button cleanly', () => {
        const mainContent = Viewport.config.items.find(item => item.reference === 'main-content'),
              compareBtn  = HeaderToolbar.config.items.find(item => item?.reference === 'compare-button');

        expect(typeof mainContent.items[3].module).toBe('function');
        expect(ViewportController.config.routes['/compare']).toBe('onCompareRoute');
        expect(ViewportController.config.routes['/compare\\?{*query}']).toBe('onCompareRoute');
        expect(compareBtn).toMatchObject({
            reference: 'compare-button',
            route    : '/compare',
            text     : 'Compare'
        })
    });

    test('hydrates ?compare= from url.search on boot and promotes defaultHash to /compare?compare=...', async () => {
        const addon           = Neo.ns('Neo.main.addon', true),
              main            = Neo.ns('Neo.Main', true),
              previousStorage = addon.LocalStorage,
              previousSet     = main.setRoute,
              previousConfigs = Neo.windowConfigs,
              windowId        = 'devindex-compare-boot-test',
              routes          = [],
              state           = {},
              controller      = {
                  component: {
                      cls     : [],
                      getTheme: Component.prototype.getTheme,
                      parent  : null,
                      theme   : null,
                      windowId
                  },
                  defaultHash     : '/home',
                  getReference    : () => null,
                  setState        : (key, value) => state[key] = value,
                  setTheme        : ViewportController.prototype.setTheme,
                  syncCompareRoute: ViewportController.prototype.syncCompareRoute,
                  windowId
              };

        try {
            Neo.windowConfigs = {[windowId]: {
                prefersDarkTheme: true,
                storedTheme     : null,
                themes          : ['neo-theme-neo-dark', 'neo-theme-neo-light'],
                url             : {hash: '', search: '?compare=AliceDev,bob_coder'}
            }};
            addon.LocalStorage = {
                readLocalStorageItem: async () => ({value: {devindexSlowHeaderVisuals: null, devindexAnimateGridVisuals: null}})
            };
            main.setRoute = payload => routes.push(payload);

            ViewportController.prototype.onComponentConstructed.call(controller);

            expect(state.compareLogins).toEqual(['AliceDev', 'bob_coder']);
            expect(controller.defaultHash).toBe('/compare?compare=AliceDev,bob_coder');
            expect(routes).toEqual([{
                replace : true,
                value   : '/compare?compare=AliceDev,bob_coder',
                windowId
            }])
        } finally {
            addon.LocalStorage = previousStorage;
            main.setRoute      = previousSet;
            Neo.windowConfigs  = previousConfigs
        }
    });

    test('prioritizes updated #/compare hash over stale url.search on reload and handles toggle/clear/open actions', () => {
        const addon           = Neo.ns('Neo.main.addon', true),
              main            = Neo.ns('Neo.Main', true),
              previousStorage = addon.LocalStorage,
              previousSet     = main.setRoute,
              previousConfigs = Neo.windowConfigs,
              windowId        = 'devindex-compare-actions-test',
              routes          = [],
              state           = {compareLogins: []},
              cardLayout      = {activeIndex: 0},
              toggleBtn       = {disabled: false},
              storeStub       = {count: 0, isLoaded: false, isLoading: false, isStreaming: false, loadCalls: 0, load() { this.loadCalls++; this.isLoading = true }},
              controller      = {
                  addCompareLogin         : ViewportController.prototype.addCompareLogin,
                  component               : {
                      cls     : [],
                      getTheme: Component.prototype.getTheme,
                      parent  : null,
                      theme   : null,
                      windowId
                  },
                  defaultHash             : '/home',
                  ensureContributorsLoaded: ViewportController.prototype.ensureContributorsLoaded,
                  getReference(ref) {
                      if (ref === 'controls-toggle-button') return toggleBtn;
                      if (ref === 'main-content') return {layout: cardLayout};
                      return null
                  },
                  getState                : key => state[key],
                  getStateProvider        : () => ({getStore: key => key === 'contributors' ? storeStub : null}),
                  isCompareViewActive     : ViewportController.prototype.isCompareViewActive,
                  onClearCompare          : ViewportController.prototype.onClearCompare,
                  onCompareRoute          : ViewportController.prototype.onCompareRoute,
                  onOpenCompareView       : ViewportController.prototype.onOpenCompareView,
                  removeCompareLogin      : ViewportController.prototype.removeCompareLogin,
                  setState                : (key, value) => state[key] = value,
                  setTheme                : ViewportController.prototype.setTheme,
                  syncCompareRoute        : ViewportController.prototype.syncCompareRoute,
                  toggleCompareLogin      : ViewportController.prototype.toggleCompareLogin,
                  windowId
              };

        try {
            Neo.windowConfigs = {[windowId]: {
                prefersDarkTheme: true,
                storedTheme     : null,
                themes          : ['neo-theme-neo-dark', 'neo-theme-neo-light'],
                url             : {hash: '#/compare?compare=AliceDev', search: '?compare=AliceDev,bob_coder'}
            }};
            addon.LocalStorage = {
                readLocalStorageItem: async () => ({value: {devindexSlowHeaderVisuals: null, devindexAnimateGridVisuals: null}})
            };
            main.setRoute = payload => routes.push(payload);

            // Reload after removing bob_coder must keep only AliceDev from hash rather than resurrecting search
            ViewportController.prototype.onComponentConstructed.call(controller);
            expect(state.compareLogins).toEqual(['AliceDev']);
            expect(routes).toEqual([]);

            // Toggle adds bob_coder while on Home (activeIndex=0) without navigating away
            expect(controller.toggleCompareLogin('bob_coder')).toEqual({
                added     : true,
                atCapacity: false,
                logins    : ['AliceDev', 'bob_coder'],
                removed   : false
            });
            expect(routes).toEqual([]);

            // Clicking Compare pushes the compare route with encoded logins
            controller.onOpenCompareView();
            expect(routes.at(-1)).toEqual({
                replace : false,
                value   : '/compare?compare=AliceDev,bob_coder',
                windowId
            });

            // Navigating to /compare activates card index 3, disables drawer toggle, and lazily loads contributors
            controller.onCompareRoute({}, {hashString: '/compare?compare=AliceDev,bob_coder'});
            expect(cardLayout.activeIndex).toBe(3);
            expect(toggleBtn.disabled).toBe(true);
            expect(storeStub.loadCalls).toBe(1);

            // Removing a developer while Compare view is active replaces the URL cleanly
            expect(controller.toggleCompareLogin('AliceDev')).toEqual({
                added     : false,
                atCapacity: false,
                logins    : ['bob_coder'],
                removed   : true
            });
            expect(routes.at(-1)).toEqual({
                replace : true,
                value   : '/compare?compare=bob_coder',
                windowId
            });

            // Clearing resets state and route to /compare
            controller.onClearCompare();
            expect(state.compareLogins).toEqual([]);
            expect(routes.at(-1)).toEqual({
                replace : true,
                value   : '/compare',
                windowId
            })
        } finally {
            addon.LocalStorage = previousStorage;
            main.setRoute      = previousSet;
            Neo.windowConfigs  = previousConfigs
        }
    })
});

test.describe('DevIndex.view.compare components', () => {
    test('CompareTray stays hidden at 0 selections, renders chips, and enables Compare at 2+', () => {
        const tray = Neo.create(CompareTray, {appName: 'DevIndexCompareUnitTest'});

        try {
            expect(tray.hidden).toBe(true);

            tray.compareLogins = ['AliceDev'];
            expect(tray.hidden).toBe(false);
            expect(tray.getReference('compare-tray-label').text).toBe('Compare (1 / 5)');
            expect(tray.getReference('compare-tray-open').disabled).toBe(true);
            expect(tray.getReference('compare-tray-chips').items).toHaveLength(1);

            tray.compareLogins = ['AliceDev', 'bob_coder'];
            expect(tray.getReference('compare-tray-label').text).toBe('Compare (2 / 5)');
            expect(tray.getReference('compare-tray-open').disabled).toBe(false);
            expect(tray.getReference('compare-tray-open').text).toBe('Compare (2)');
            expect(tray.getReference('compare-tray-chips').items).toHaveLength(2);

            tray.compareLogins = [];
            expect(tray.hidden).toBe(true)
        } finally {
            tray.destroy()
        }
    });

    test('ProfileContainer updates its Compare toggle button across add, selected, and 5/5 full states', () => {
        const profile = Neo.create(ProfileContainer, {appName: 'DevIndexCompareUnitTest'});

        try {
            const compareBtn = profile.profileContent.getReference('profile-compare-button');

            expect(compareBtn).toBeTruthy();
            expect(compareBtn.disabled).toBe(true);

            profile.updateRecord({login: 'AliceDev', name: 'Alice Developer'});
            expect(compareBtn.disabled).toBe(false);
            expect(compareBtn.text).toBe('Add to Compare');

            // Clicking the Profile Compare button resolves ProfileContainer#onCompareButtonClick with ProfileContainer scope
            const toggled = [];
            profile.up = () => ({getController: () => ({toggleCompareLogin: login => toggled.push(login)})});
            compareBtn.callHandler({});
            expect(toggled).toEqual(['AliceDev']);

            profile.compareLogins = ['AliceDev'];
            expect(compareBtn.disabled).toBe(false);
            expect(compareBtn.text).toBe('In Compare');
            expect(compareBtn.pressed).toBe(true);

            profile.compareLogins = ['u1', 'u2', 'u3', 'u4', 'u5'];
            expect(compareBtn.disabled).toBe(true);
            expect(compareBtn.text).toBe('Compare Full (5/5)');
            expect(compareBtn.pressed).toBe(false)
        } finally {
            profile.destroy()
        }
    });

    test('CompareContainer renders aligned SVG timeline, respects streaming load state, supports metric switch and config merging', () => {
        const store     = Neo.create(Contributors, {autoLoad: false}),
              container = Neo.create(CompareContainer, {
                  appName      : 'DevIndexCompareUnitTest',
                  compareLogins: ['AliceDev', 'bob_coder', 'ghost_user'],
                  headerConfig : {cls: ['compare-header', 'custom-compare-header']},
                  store
              });

        try {
            // Declarative [mergeFrom] hook merges subclass/consumer overrides without copying methods
            expect(container.getReference('compare-header').cls).toContain('custom-compare-header');

            // Mid-stream load (isLoading: true) renders resolved cards without flashing premature omitted notice
            store.isStreaming = true;
            store.add(samplePojos.map(item => ({...item})));
            container.onStoreLoad({isLoading: true});

            const chartCard  = container.getReference('compare-chart-card'),
                  cardsGrid  = container.getReference('compare-cards-grid'),
                  notice     = container.getReference('compare-missing-notice'),
                  emptyState = container.getReference('compare-empty-state');

            expect(emptyState.hidden).toBe(true);
            expect(chartCard.hidden).toBe(false);
            expect(cardsGrid.hidden).toBe(false);
            expect(cardsGrid.items).toHaveLength(2);
            expect(notice.hidden).toBe(true);

            // Final load completion reveals omitted-login notice cleanly
            store.isStreaming = false;
            container.onStoreLoad({isLoading: false});
            expect(notice.hidden).toBe(false);
            expect(notice.text).toContain('1 requested login was not present');

            const svgNode   = chartCard.vdom.cn.find(node => node.tag === 'svg'),
                  pathNodes = svgNode.cn.filter(node => node.tag === 'path');

            expect(svgNode.viewBox).toBe('0 0 1120 225');
            expect(pathNodes).toHaveLength(2);

            // Reactive set() switches timeline metric cleanly
            container.set({metricMode: 'commits'});
            const updatedHeader = chartCard.vdom.cn[0].cn[0].text;
            expect(updatedHeader).toContain('Commits Contributions')
        } finally {
            container.destroy();
            store.destroy()
        }
    })
});
