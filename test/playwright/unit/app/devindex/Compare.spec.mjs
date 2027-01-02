import {setup} from '../../../setup.mjs';

setup({
    appConfig: {
        name: 'DevIndexCompareUnitTest'
    }
});

import Neo                from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import                         '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import ChipList           from '../../../../../node_modules/neo.mjs/src/list/Chip.mjs';
import Component          from '../../../../../node_modules/neo.mjs/src/component/Base.mjs';
import CompareChipList    from '../../../../../apps/devindex/view/compare/CompareChipList.mjs';
import CompareContainer   from '../../../../../apps/devindex/view/compare/CompareContainer.mjs';
import CompareService     from '../../../../../apps/devindex/view/compare/CompareService.mjs';
import CompareTray        from '../../../../../apps/devindex/view/compare/CompareTray.mjs';
import Contributors       from '../../../../../apps/devindex/store/Contributors.mjs';
import HeaderToolbar      from '../../../../../apps/devindex/view/HeaderToolbar.mjs';
import Heuristics         from '../../../../../apps/devindex/view/home/component/Heuristics.mjs';
import ProfileContainer   from '../../../../../apps/devindex/view/home/ProfileContainer.mjs';
import Store              from '../../../../../node_modules/neo.mjs/src/data/Store.mjs';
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

test.describe('DevIndex.view.compare.CompareService & Store/Model SSoT', () => {
    test('parseCompareParam deduplicates case-insensitively, trims @ prefixes, and enforces the 5-developer cap', () => {
        expect(CompareService.normalizeLogin('  @@Alice  ')).toBe('Alice');
        expect(CompareService.normalizeLogin(null)).toBe('');
        expect(CompareService.seriesColors).toBeUndefined();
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

    test('Contributors store resolves mixed-case logins in O(1) via store.get() in Turbo mode and under active filters, using Contributor & Heuristics SSoT', () => {
        // Duplicate calculation and scan helpers are deleted from CompareService
        expect(CompareService.resolveContributors).toBeUndefined();
        expect(CompareService.extractContributorSummary).toBeUndefined();
        expect(CompareService.describeHeuristics).toBeUndefined();

        const store = Neo.create(Contributors, {autoLoad: false});

        try {
            store.add(samplePojos.map(item => ({...item})));

            // Case-insensitive O(1) lookup in Turbo mode returns a hydrated Contributor record
            const alice = store.get('alicedev');

            expect(alice).toBeTruthy();
            expect(alice.isRecord).toBe(true);
            expect(alice.login).toBe('AliceDev');
            expect(alice.initialRank).toBe(2); // bob_coder has tc=4000 (rank 1), AliceDev tc=3500 (rank 2)
            expect(alice.totalContributions).toBe(3500);
            expect(alice.totalPrivateContributions).toBe(500);
            expect(alice.totalPublicContributions).toBe(3000);
            expect(alice.totalCommits).toBe(2400);
            expect(Number(alice.commitRatio.toFixed(1))).toBe(80);
            expect(Number(alice.privateContributionsRatio.toFixed(1))).toBe(14.3);
            expect(alice.topRepo).toEqual(['alice/neo-grid', 1200]);
            expect(alice.topRepoCount).toBe(1200);

            const stats = CompareService.getCareerStats(alice);
            expect(stats).toEqual({
                activeSpan       : '2020–2023',
                activeYears      : 4,
                lastYear         : 2023,
                peakContributions: 1200,
                peakYear         : 2023
            });

            // Single source of truth for heuristic badge thresholds on Heuristics
            expect(Heuristics.getBadges(alice.heuristics).map(b => b.cls)).toEqual(['bolt', 'trend-up', 'shield']);

            // Filter the grid down to DE only — allItems.get() still resolves BOB_CODER in O(1) and keeps global initialRank
            store.getFilter('countryCode').value = 'DE';

            const source = store.allItems || store,
                  bob    = source.get('BOB_CODER'),
                  ghost  = source.get('nonexistent_user');

            expect(bob?.login).toBe('bob_coder');
            expect(bob?.initialRank).toBe(1);
            expect(source.get('alicedev')?.initialRank).toBe(2);
            expect(ghost).toBeNull()
        } finally {
            store.destroy()
        }
    });

    test('buildAlignedTimeline aligns differing firstYear spans and uses responsive viewBox & non-overlapping ticks across breakpoints', () => {
        const store = Neo.create(Contributors, {autoLoad: false});

        try {
            store.add(samplePojos.map(item => ({...item})));

            const records = [store.get('AliceDev'), store.get('bob_coder')],
                  total   = CompareService.buildAlignedTimeline({metric: 'total',   records, size: 'large'}),
                  commits = CompareService.buildAlignedTimeline({metric: 'commits', records, size: 'large'}),
                  priv    = CompareService.buildAlignedTimeline({metric: 'private', records, size: 'large'}),
                  pub     = CompareService.buildAlignedTimeline({metric: 'public',  records, size: 'large'}),
                  mobile  = CompareService.buildAlignedTimeline({metric: 'total',   records, size: 'x-small'}),
                  tablet  = CompareService.buildAlignedTimeline({metric: 'total',   records, size: 'small'});

            expect(total.chartWidth).toBe(1120);
            expect(total.chartHeight).toBe(215);
            expect(tablet.chartWidth).toBe(680);
            expect(tablet.chartHeight).toBe(215);
            expect(mobile.chartWidth).toBe(340);
            expect(mobile.chartHeight).toBe(200);

            expect(total.years).toEqual([2020, 2021, 2022, 2023]);
            expect(total.series[0].color).toBeUndefined();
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
            expect(priv.series[1].values).toEqual([null, null, 100, 150]);
            expect(pub.series[0].values).toEqual([350, 700, 950, 1000]);

            // Long 15-year career on 360px ('x-small') keeps X-axis ticks spaced >= 52px apart without collisions
            const longSpan = CompareService.buildAlignedTimeline({
                metric : 'total',
                records: [{
                    firstYear           : 2012,
                    login               : 'veteran',
                    name                : 'Veteran Dev',
                    privateContributions: [],
                    yearsArray          : Array.from({length: 15}, (_, i) => (i + 1) * 100)
                }],
                size   : 'x-small'
            });

            expect(longSpan.xTicks[0].year).toBe(2012);
            expect(longSpan.xTicks.at(-1).year).toBe(2026);

            for (let i = 1; i < longSpan.xTicks.length; i++) {
                expect(longSpan.xTicks[i].x - longSpan.xTicks[i - 1].x).toBeGreaterThanOrEqual(52)
            }
        } finally {
            store.destroy()
        }
    });

    test('getMetricLeaders identifies the lowest rank and highest numeric metrics across 2+ hydrated Contributor records', () => {
        const store = Neo.create(Contributors, {autoLoad: false});

        try {
            store.add(samplePojos.map(item => ({...item})));

            const leaders = CompareService.getMetricLeaders([store.get('AliceDev'), store.get('bob_coder')]);

            expect(leaders.rank).toBe(1);
            expect(leaders.totalContributions).toBe(4000);
            expect(leaders.peakContributions).toBe(2200);
            expect(leaders.activeYears).toBe(4);
            expect(leaders.followers).toBe(980)
        } finally {
            store.destroy()
        }
    })
});

test.describe('DevIndex.view.ViewportController single-address URL hydration and card reference lookup', () => {
    function createControllerStub({cardItems, windowId}) {
        const routes     = [],
              state      = {compareLogins: []},
              cardLayout = {activeIndex: 0},
              toggleBtn  = {disabled: false},
              storeStub  = {
                  count      : 0,
                  isLoaded   : false,
                  isLoading  : false,
                  isStreaming: false,
                  loadCalls  : 0,
                  load() {
                      this.loadCalls++;
                      this.isLoading = true
                  }
              },
              mainCard   = {
                  items : cardItems || [
                      {reference: 'home-view'},
                      {reference: 'learn-view'},
                      {reference: 'analytics-view'},
                      {reference: 'compare-view'}
                  ],
                  layout: cardLayout
              },
              controller = {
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
                  getCardIndex            : ViewportController.prototype.getCardIndex,
                  getReference(ref) {
                      if (ref === 'controls-toggle-button') return toggleBtn;
                      if (ref === 'main-content') return mainCard;
                      return mainCard.items.find(item => item?.reference === ref && item.isConstructed) || null
                  },
                  getState                : key => state[key],
                  getStateProvider        : () => ({getStore: key => key === 'contributors' ? storeStub : null}),
                  isCompareViewActive     : ViewportController.prototype.isCompareViewActive,
                  onClearCompare          : ViewportController.prototype.onClearCompare,
                  onCompareRoute          : ViewportController.prototype.onCompareRoute,
                  onOpenCompareView       : ViewportController.prototype.onOpenCompareView,
                  removeCompareLogin      : ViewportController.prototype.removeCompareLogin,
                  setCompareLogins        : ViewportController.prototype.setCompareLogins,
                  setState                : (key, value) => state[key] = value,
                  setTheme                : ViewportController.prototype.setTheme,
                  syncCompareRoute        : ViewportController.prototype.syncCompareRoute,
                  toggleCompareLogin      : ViewportController.prototype.toggleCompareLogin,
                  windowId
              };

        return {cardLayout, controller, mainCard, routes, state, storeStub, toggleBtn}
    }

    test('wires the lazy /compare card by compare-view reference so shifting card positions never collides', () => {
        const mainContent = Viewport.config.items.find(item => item.reference === 'main-content'),
              compareCard = mainContent.items.find(item => item.reference === 'compare-view'),
              compareBtn  = HeaderToolbar.config.items.find(item => item?.reference === 'compare-button');

        expect(compareCard).toBeTruthy();
        expect(typeof compareCard.module).toBe('function');
        expect(ViewportController.config.routes['/compare']).toBe('onCompareRoute');
        expect(ViewportController.config.routes['/compare\\?{*query}']).toBe('onCompareRoute');
        expect(compareBtn).toMatchObject({
            reference: 'compare-button',
            route    : '/compare',
            text     : 'Compare'
        });

        // Even if another feature inserts a card ahead of compare-view (shifting it to index 4), reference lookup tracks it
        const {cardLayout, controller} = createControllerStub({
            cardItems: [
                {reference: 'home-view'},
                {reference: 'learn-view'},
                {reference: 'analytics-view'},
                {reference: 'future-view'},
                {reference: 'compare-view'}
            ],
            windowId: 'devindex-compare-card-index-test'
        });

        controller.onCompareRoute({}, {hashString: '/compare?compare=AliceDev'});
        expect(cardLayout.activeIndex).toBe(4);
        expect(controller.isCompareViewActive()).toBe(true)
    });

    test('imports ?compare= from real Neo.config.url (href/search/base, no url.hash) once on boot only when no hash is present', () => {
        const addon           = Neo.ns('Neo.main.addon', true),
              main            = Neo.ns('Neo.Main', true),
              previousStorage = addon.LocalStorage,
              previousSet     = main.setRoute,
              previousConfigs = Neo.windowConfigs,
              windowId        = 'devindex-compare-boot-test',
              {controller, routes, state} = createControllerStub({windowId});

        try {
            // Exact shape populated by Neo.worker.Manager#createWorkers (no url.hash property)
            Neo.windowConfigs = {[windowId]: {
                prefersDarkTheme: true,
                storedTheme     : null,
                themes          : ['neo-theme-neo-dark', 'neo-theme-neo-light'],
                url             : {
                    base  : 'http://localhost:8090/apps/devindex/',
                    href  : 'http://localhost:8090/apps/devindex/?compare=AliceDev,bob_coder',
                    search: '?compare=AliceDev,bob_coder'
                }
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

    test('single-address reload invariants: (a) open ?compare=a,b, add c, reload keeps a,b,c; (b) clear all, go home, reload stays home; (c) clear on /compare stays empty', () => {
        const addon           = Neo.ns('Neo.main.addon', true),
              main            = Neo.ns('Neo.Main', true),
              previousStorage = addon.LocalStorage,
              previousSet     = main.setRoute,
              previousConfigs = Neo.windowConfigs;

        try {
            addon.LocalStorage = {
                readLocalStorageItem: async () => ({value: {devindexSlowHeaderVisuals: null, devindexAnimateGridVisuals: null}})
            };

            // (a) Boot with ?compare=a,b -> user adds c (hash becomes #/compare?compare=a,b,c while search stays ?compare=a,b) -> reload keeps a,b,c
            {
                const windowId = 'devindex-compare-reload-added',
                      {cardLayout, controller, routes, state, storeStub, toggleBtn} = createControllerStub({windowId});

                main.setRoute = payload => routes.push(payload);
                Neo.windowConfigs = {[windowId]: {
                    prefersDarkTheme: true,
                    storedTheme     : null,
                    themes          : ['neo-theme-neo-dark', 'neo-theme-neo-light'],
                    url             : {
                        base  : 'http://localhost:8090/apps/devindex/',
                        href  : 'http://localhost:8090/apps/devindex/?compare=a,b',
                        search: '?compare=a,b'
                    }
                }};

                ViewportController.prototype.onComponentConstructed.call(controller);
                controller.onCompareRoute({}, {hashString: '/compare?compare=a,b'});
                expect(cardLayout.activeIndex).toBe(3);
                expect(toggleBtn.disabled).toBe(true);
                expect(storeStub.loadCalls).toBe(1);

                controller.addCompareLogin('c');
                expect(state.compareLogins).toEqual(['a', 'b', 'c']);
                expect(routes.at(-1)).toEqual({
                    replace : true,
                    value   : '/compare?compare=a,b,c',
                    windowId
                });

                // Simulate full page reload with the updated hash and unchanged browser query string
                const reloadWindowId = 'devindex-compare-reload-added-2',
                      reloaded       = createControllerStub({windowId: reloadWindowId});

                main.setRoute = payload => reloaded.routes.push(payload);
                Neo.windowConfigs = {[reloadWindowId]: {
                    prefersDarkTheme: true,
                    storedTheme     : null,
                    themes          : ['neo-theme-neo-dark', 'neo-theme-neo-light'],
                    url             : {
                        base  : 'http://localhost:8090/apps/devindex/',
                        href  : 'http://localhost:8090/apps/devindex/?compare=a,b#/compare?compare=a,b,c',
                        search: '?compare=a,b'
                    }
                }};

                ViewportController.prototype.onComponentConstructed.call(reloaded.controller);
                expect(reloaded.state.compareLogins).toEqual(['a', 'b', 'c']);
                expect(reloaded.routes).toEqual([])
            }

            // (b) Clear all, navigate to #/home, reload -> stays on /home with empty compareLogins (stale ?compare=a,b NEVER overrides)
            {
                const windowId = 'devindex-compare-reload-home',
                      {controller, routes, state} = createControllerStub({windowId});

                main.setRoute = payload => routes.push(payload);
                Neo.windowConfigs = {[windowId]: {
                    prefersDarkTheme: true,
                    storedTheme     : null,
                    themes          : ['neo-theme-neo-dark', 'neo-theme-neo-light'],
                    url             : {
                        base  : 'http://localhost:8090/apps/devindex/',
                        href  : 'http://localhost:8090/apps/devindex/?compare=a,b#/home',
                        search: '?compare=a,b'
                    }
                }};

                ViewportController.prototype.onComponentConstructed.call(controller);
                expect(state.compareLogins).toEqual([]);
                expect(controller.defaultHash).toBe('/home');
                expect(routes).toEqual([])
            }

            // (c) Clear all on #/compare, reload -> stays on empty #/compare (stale ?compare=a,b NEVER resurrects)
            {
                const windowId = 'devindex-compare-reload-cleared',
                      {controller, routes, state} = createControllerStub({windowId});

                main.setRoute = payload => routes.push(payload);
                Neo.windowConfigs = {[windowId]: {
                    prefersDarkTheme: true,
                    storedTheme     : null,
                    themes          : ['neo-theme-neo-dark', 'neo-theme-neo-light'],
                    url             : {
                        base  : 'http://localhost:8090/apps/devindex/',
                        href  : 'http://localhost:8090/apps/devindex/?compare=a,b#/compare',
                        search: '?compare=a,b'
                    }
                }};

                ViewportController.prototype.onComponentConstructed.call(controller);
                expect(state.compareLogins).toEqual([]);
                expect(routes).toEqual([])
            }
        } finally {
            addon.LocalStorage = previousStorage;
            main.setRoute      = previousSet;
            Neo.windowConfigs  = previousConfigs
        }
    });

    test('clicking Compare in the header while on #/compare?compare=a,b preserves the active selection, while Back/Forward and Clear still update it', () => {
        const main        = Neo.ns('Neo.Main', true),
              previousSet = main.setRoute,
              windowId    = 'devindex-compare-header-click-test',
              {controller, routes, state} = createControllerStub({windowId});

        try {
            main.setRoute = payload => routes.push(payload);

            // Hydrate initial selection from #/compare?compare=a,b
            controller.onCompareRoute({}, {hashString: '/compare?compare=a,b'});
            expect(state.compareLogins).toEqual(['a', 'b']);

            // Clicking the header Compare link emits /compare with oldValue=/compare?compare=a,b -> selection MUST survive
            controller.onCompareRoute({}, {hashString: '/compare'}, {hashString: '/compare?compare=a,b'});
            expect(state.compareLogins).toEqual(['a', 'b']);
            expect(routes.at(-1)).toEqual({
                replace : true,
                value   : '/compare?compare=a,b',
                windowId
            });

            // Navigating to another pair and stepping Back updates state from each route
            controller.onCompareRoute({}, {hashString: '/compare?compare=c,d'}, {hashString: '/compare?compare=a,b'});
            expect(state.compareLogins).toEqual(['c', 'd']);

            controller.onCompareRoute({}, {hashString: '/compare?compare=a,b'}, {hashString: '/compare?compare=c,d'});
            expect(state.compareLogins).toEqual(['a', 'b']);

            // Explicit clear empties compareLogins and stays empty on /compare
            controller.onClearCompare();
            expect(state.compareLogins).toEqual([]);
            expect(routes.at(-1)).toEqual({
                replace : true,
                value   : '/compare',
                windowId
            });

            controller.onCompareRoute({}, {hashString: '/compare'}, {hashString: '/compare?compare=a,b'});
            expect(state.compareLogins).toEqual([])
        } finally {
            main.setRoute = previousSet
        }
    })
});

test.describe('DevIndex.view.compare components', () => {
    test('CompareTray uses store-backed Neo.list.Chip, reuses surviving chips on removal, and restores keyboard focus to adjacent chip', () => {
        const tray = Neo.create(CompareTray, {appName: 'DevIndexCompareUnitTest'});

        try {
            const chips = tray.getReference('compare-tray-chips');

            expect(tray.hidden).toBe(true);
            expect(chips).toBeInstanceOf(ChipList);
            expect(chips).toBeInstanceOf(CompareChipList);
            expect(chips.store).toBeInstanceOf(Store);

            tray.compareLogins = ['AliceDev', 'bob_coder', 'carol'];
            expect(tray.hidden).toBe(false);
            expect(tray.getReference('compare-tray-label').text).toBe('Compare (3 / 5)');
            expect(tray.getReference('compare-tray-open').disabled).toBe(false);
            expect(tray.getReference('compare-tray-open').text).toBe('Compare (3)');
            expect(chips.store.count).toBe(3);
            expect(chips.items).toHaveLength(3);

            const chip0      = chips.items[0],
                  chip1      = chips.items[1],
                  focusCalls = [];

            chip0.focus = opts => focusCalls.push({chip: chip0, opts});
            chip1.focus = opts => focusCalls.push({chip: chip1, opts});

            // Keyboard remove of middle chip (index 1: bob_coder) preserves surviving chip instances and focuses slot 1 (now @carol)
            tray.onTrayChipRemove({index: 1, login: 'bob_coder', modality: 'keyboard'});

            expect(tray.compareLogins).toEqual(['AliceDev', 'carol']);
            expect(chips.store.count).toBe(2);
            expect(chips.items[0]).toBe(chip0);
            expect(chips.items[1]).toBe(chip1);
            expect(chip1.text).toBe('@carol');
            expect(focusCalls.at(-1)).toEqual({
                chip: chip1,
                opts: {id: `${chip1.id}__close`, modality: 'keyboard'}
            });

            // Keyboard remove of trailing chip (index 1: carol) moves focus to previous chip (slot 0: @AliceDev)
            tray.onTrayChipRemove({index: 1, login: 'carol', modality: 'keyboard'});

            expect(tray.compareLogins).toEqual(['AliceDev']);
            expect(tray.getReference('compare-tray-open').disabled).toBe(true);
            expect(focusCalls.at(-1)).toEqual({
                chip: chip0,
                opts: {id: `${chip0.id}__close`, modality: 'keyboard'}
            });

            tray.compareLogins = [];
            expect(tray.hidden).toBe(true);
            expect(chips.store.count).toBe(0)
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

    test('CompareContainer drops unknown logins from selection and URL once stream ends, re-enables Add, and names dropped logins', () => {
        const store     = Neo.create(Contributors, {autoLoad: false}),
              synced    = [],
              container = Neo.create(CompareContainer, {
                  appName      : 'DevIndexCompareUnitTest',
                  compareLogins: ['AliceDev', 'x1', 'x2', 'x3', 'x4'],
                  headerConfig : {cls: ['compare-header', 'custom-compare-header']},
                  store
              });

        container.up = () => ({
            getController: () => ({
                setCompareLogins(logins) {
                    synced.push(logins);
                    container.compareLogins = logins
                }
            })
        });

        try {
            // Declarative [mergeFrom] hook merges subclass/consumer overrides cleanly
            expect(container.getReference('compare-header').cls).toContain('custom-compare-header');

            const addBtn    = container.getReference('compare-add-button'),
                  addField  = container.getReference('compare-add-field'),
                  cardsGrid = container.getReference('compare-cards-grid'),
                  notice    = container.getReference('compare-missing-notice');

            // Mid-stream load (isLoading: true): 1 valid card shown, unknown slots wait until stream completes
            store.isStreaming = true;
            store.add(samplePojos.map(item => ({...item})));
            container.onStoreLoad({isLoading: true});

            expect(cardsGrid.items).toHaveLength(1);
            expect(notice.hidden).toBe(true);
            expect(addBtn.disabled).toBe(true);

            // Final load completion prunes x1..x4 from selection + URL, re-enables Add, and names every dropped login
            store.isStreaming = false;
            container.onStoreLoad({isLoading: false});

            expect(synced).toEqual([['AliceDev']]);
            expect(container.compareLogins).toEqual(['AliceDev']);
            expect(cardsGrid.items).toHaveLength(1);
            expect(addBtn.disabled).toBe(false);
            expect(addField.disabled).toBe(false);
            expect(notice.hidden).toBe(false);
            expect(notice.text).toContain('@x1');
            expect(notice.text).toContain('@x2');
            expect(notice.text).toContain('@x3');
            expect(notice.text).toContain('@x4')
        } finally {
            container.destroy();
            store.destroy()
        }
    });

    test('CompareContainer renders responsive SVG viewBox, updates cards incrementally, and preserves keyboard focus on card removal', () => {
        const store     = Neo.create(Contributors, {autoLoad: false}),
              container = Neo.create(CompareContainer, {
                  appName      : 'DevIndexCompareUnitTest',
                  compareLogins: ['AliceDev', 'bob_coder', 'carol'],
                  store,
                  viewportSize : 'x-small'
              });

        try {
            store.add(samplePojos.map(item => ({...item})));
            container.onStoreLoad({isLoading: false});

            const chartCard = container.getReference('compare-chart-card'),
                  cardsGrid = container.getReference('compare-cards-grid'),
                  addField  = container.getReference('compare-add-field');

            // Narrow viewport ('x-small') renders the compact 340×200 responsive viewBox
            let svgNode = chartCard.vdom.cn.find(node => node.tag === 'svg');
            expect(svgNode.viewBox).toBe('0 0 340 200');
            expect(svgNode.cn.filter(node => node.tag === 'path')).toHaveLength(3);

            // Desktop viewport ('large') updates to 1120×215
            container.viewportSize = 'large';
            svgNode = chartCard.vdom.cn.find(node => node.tag === 'svg');
            expect(svgNode.viewBox).toBe('0 0 1120 215');

            // Reactive set() switches timeline metric cleanly
            container.set({metricMode: 'commits'});
            expect(chartCard.vdom.cn[0].cn[0].text).toContain('Commits Contributions');

            // Capture surviving card instances before incremental removal
            const [card0, card1, card2] = cardsGrid.items,
                  card2RemoveBtn        = card2.down({isCompareRemoveButton: true}),
                  focusCalls            = [];

            card2RemoveBtn.focus = opts => focusCalls.push({target: 'card2-remove', opts});
            addField.focus       = opts => focusCalls.push({target: 'add-field', opts});

            // Remove middle card (bob_coder) via keyboard Enter: surviving card0 & card2 instances MUST NOT rebuild
            container.controller.onRemoveCompareCard({
                component: card1.down({isCompareRemoveButton: true}),
                detail   : 0
            });

            expect(cardsGrid.items).toHaveLength(2);
            expect(cardsGrid.items[0]).toBe(card0);
            expect(cardsGrid.items[1]).toBe(card2);
            expect(card2.cls).toContain('compare-series-2');
            expect(focusCalls.at(-1)).toEqual({
                target: 'card2-remove',
                opts  : {modality: 'keyboard'}
            });

            // Removing remaining cards down to 0 hands focus cleanly to the quick-add input
            container.controller.onRemoveCompareCard({
                component: card2.down({isCompareRemoveButton: true}),
                detail   : 0
            });
            container.controller.onRemoveCompareCard({
                component: card0.down({isCompareRemoveButton: true}),
                detail   : 0
            });

            expect(cardsGrid.items).toHaveLength(0);
            expect(focusCalls.at(-1)).toEqual({
                target: 'add-field',
                opts  : {modality: 'keyboard'}
            })
        } finally {
            container.destroy();
            store.destroy()
        }
    })
});
