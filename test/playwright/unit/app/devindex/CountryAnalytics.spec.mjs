import {setup} from '../../../setup.mjs';

const appName = 'DevIndexCountryAnalyticsTest';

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

import {test, expect}            from '@playwright/test';
import Neo                       from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import                                '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import Container                 from '../../../../../node_modules/neo.mjs/src/container/Base.mjs';
import ContributorsStore         from '../../../../../apps/devindex/store/Contributors.mjs';
import CountryAnalyticsContainer from '../../../../../apps/devindex/view/analytics/CountryAnalyticsContainer.mjs';
import CountryStats              from '../../../../../apps/devindex/store/CountryStats.mjs';
import HeaderToolbar             from '../../../../../apps/devindex/view/HeaderToolbar.mjs';
import MainContainerController   from '../../../../../apps/devindex/view/home/MainContainerController.mjs';
import StatusToolbar             from '../../../../../apps/devindex/view/home/StatusToolbar.mjs';
import Viewport                  from '../../../../../apps/devindex/view/Viewport.mjs';
import ViewportController        from '../../../../../apps/devindex/view/ViewportController.mjs';
import ViewportStateProvider     from '../../../../../apps/devindex/view/ViewportStateProvider.mjs';

/**
 * Sample synthetic contributor POJOs covering odd/even medians, sponsorable (`s: 0` vs `s > 0` vs `null`),
 * hireable, tie-breaking top contributors, lowercase/whitespace codes, non-ISO codes, and missing codes.
 */
const SAMPLE_RAW_RECORDS = [
    // US (4 devs — even median of [100, 200, 600, 900] = 400)
    {l: 'us_alpha', cc: 'us',   tc: 900, h: 1, s: 5},
    {l: 'us_beta',  cc: ' US ', tc: 600, h: 0, s: 0},    // s === 0 IS sponsorable
    {l: 'us_gamma', cc: 'US',   tc: 200, h: 1},          // s undefined -> NOT sponsorable
    {l: 'us_delta', cc: 'US',   tc: 100, h: 0, s: null}, // s null -> NOT sponsorable

    // DE (3 devs — odd median of [300, 1200, 1500] = 1200; tie on topContributor tc=1500 -> 'de_a' wins over 'de_b'?)
    // Actually give exact tie to test deterministic tie-break:
    {l: 'de_zeta',  cc: 'DE', tc: 1500, h: 1, s: 2},
    {l: 'de_alpha', cc: 'DE', tc: 1500, h: 0, s: 0},
    {l: 'de_mid',   cc: 'DE', tc: 300,  h: 1},

    // JP (2 devs — even median of [2000, 4000] = 3000; highest median!)
    {l: 'jp_one',   cc: 'JP', tc: 4000, h: 0, s: 1},
    {l: 'jp_two',   cc: 'JP', tc: 2000, h: 0, s: 0},

    // RS (1 dev — valid ISO code missing from CountryFlags.countries, resolved via Intl.DisplayNames)
    {l: 'rs_dev',   cc: 'RS', tc: 500,  h: 1, s: 0},

    // WI (1 dev — non-ISO regional code: filterable, no broken flag URL)
    {l: 'wi_dev',   cc: 'WI', tc: 250,  h: 0},

    // Missing / blank countryCode (2 devs — grouped into UNSPECIFIED, isFilterable: false)
    {l: 'anon_one', cc: null, tc: 700,  h: 1, s: 1},
    {l: 'anon_two', cc: '  ', tc: 300,  h: 0}
];

test.describe('DevIndex Country & Region Analytics', () => {
    test('aggregateByCountry computes exact metrics on raw Turbo-Mode POJOs without instantiating records', () => {
        const rows = CountryStats.aggregateByCountry(SAMPLE_RAW_RECORDS);

        // 13 total records across 6 buckets (US, DE, JP, UNSPECIFIED, RS, WI)
        expect(rows).toHaveLength(6);

        // Default order is developerCount DESC, totalContributions DESC, countryCode ASC
        expect(rows.map(r => r.countryCode)).toEqual(['US', 'DE', 'JP', 'UNSPECIFIED', 'RS', 'WI']);

        const us = rows.find(r => r.countryCode === 'US');
        expect(us).toMatchObject({
            countryCode                : 'US',
            countryName                : 'United States',
            developerCount             : 4,
            flagCode                   : 'US',
            hireableCount              : 2,
            isFilterable               : true,
            medianContributions        : 400,
            sponsorableCount           : 2,
            topContributorContributions: 900,
            topContributorLogin        : 'us_alpha',
            totalContributions         : 1800
        });
        expect(us.sharePercent).toBeCloseTo((4 / 13) * 100, 6);
        expect(us.relativeSharePercent).toBeCloseTo(100, 6);

        const de = rows.find(r => r.countryCode === 'DE');
        expect(de).toMatchObject({
            countryCode                : 'DE',
            countryName                : 'Germany',
            developerCount             : 3,
            flagCode                   : 'DE',
            hireableCount              : 2,
            isFilterable               : true,
            medianContributions        : 1500, // [300, 1500, 1500] -> middle element 1500
            sponsorableCount           : 2,
            topContributorContributions: 1500,
            topContributorLogin        : 'de_alpha', // deterministic tie-break: 'de_alpha' < 'de_zeta'
            totalContributions         : 3300
        });
        expect(de.sharePercent).toBeCloseTo((3 / 13) * 100, 6);

        const jp = rows.find(r => r.countryCode === 'JP');
        expect(jp).toMatchObject({
            countryCode                : 'JP',
            countryName                : 'Japan',
            developerCount             : 2,
            flagCode                   : 'JP',
            hireableCount              : 0,
            isFilterable               : true,
            medianContributions        : 3000,
            sponsorableCount           : 2,
            topContributorContributions: 4000,
            topContributorLogin        : 'jp_one',
            totalContributions         : 6000
        });

        const rs = rows.find(r => r.countryCode === 'RS');
        expect(rs).toMatchObject({
            countryCode : 'RS',
            countryName : 'Serbia',
            flagCode    : 'RS',
            isFilterable: true
        });

        const wi = rows.find(r => r.countryCode === 'WI');
        expect(wi).toMatchObject({
            countryCode : 'WI',
            countryName : 'WI',
            flagCode    : null, // Non-ISO code avoids broken flag 404 requests
            isFilterable: true
        });

        const unspecified = rows.find(r => r.countryCode === CountryStats.UNSPECIFIED_CODE);
        expect(unspecified).toMatchObject({
            countryCode                : 'UNSPECIFIED',
            countryName                : 'Unspecified',
            developerCount             : 2,
            flagCode                   : null,
            hireableCount              : 1,
            isFilterable               : false,
            medianContributions        : 500, // (300 + 700) / 2
            sponsorableCount           : 1,
            topContributorContributions: 700,
            topContributorLogin        : 'anon_one',
            totalContributions         : 1000
        });

        // Raw POJOs remained plain objects (never hydrated into Contributor records)
        expect(SAMPLE_RAW_RECORDS.every(item => !item.isRecord)).toBe(true)
    });

    test('aggregateByCountry produces identical results for hydrated Contributor records', () => {
        const store = Neo.create(ContributorsStore, {
            autoInitRecords: true,
            autoLoad       : false,
            pipeline       : null
        });

        try {
            store.add(SAMPLE_RAW_RECORDS.map(item => ({...item})));

            const hydratedItems = store.items;
            expect(hydratedItems.every(item => item.isRecord)).toBe(true);

            const fromRaw      = CountryStats.aggregateByCountry(SAMPLE_RAW_RECORDS),
                  fromHydrated = CountryStats.aggregateByCountry(hydratedItems);

            expect(fromHydrated).toEqual(fromRaw)
        } finally {
            store.destroy()
        }
    });

    test('CountryStats store sorts accurately across all five required metric columns', () => {
        const statsStore = Neo.create(CountryStats, {
            data: CountryStats.aggregateByCountry(SAMPLE_RAW_RECORDS)
        });

        try {
            // 1. developerCount DESC (default)
            expect(statsStore.items.map(r => r.countryCode)).toEqual(['US', 'DE', 'JP', 'UNSPECIFIED', 'RS', 'WI']);

            // 2. totalContributions DESC (JP=6000, DE=3300, US=1800, UNSPECIFIED=1000, RS=500, WI=250)
            statsStore.sort({property: 'totalContributions', direction: 'DESC'});
            expect(statsStore.items.map(r => r.countryCode)).toEqual(['JP', 'DE', 'US', 'UNSPECIFIED', 'RS', 'WI']);

            // 3. medianContributions DESC (JP=3000, DE=1500, UNSPECIFIED=500 & RS=500, US=400, WI=250)
            statsStore.sort({property: 'medianContributions', direction: 'DESC'});
            expect(statsStore.items.slice(0, 2).map(r => r.countryCode)).toEqual(['JP', 'DE']);
            expect(statsStore.items.slice(-2).map(r => r.countryCode)).toEqual(['US', 'WI']);

            // 4. sponsorableCount DESC (US/DE/JP = 2, UNSPECIFIED/RS = 1, WI = 0)
            statsStore.sort({property: 'sponsorableCount', direction: 'DESC'});
            expect(statsStore.items.slice(0, 3).map(r => r.sponsorableCount)).toEqual([2, 2, 2]);
            expect(statsStore.items.at(-1).countryCode).toBe('WI');

            // 5. hireableCount DESC (US/DE = 2, RS/UNSPECIFIED = 1, JP/WI = 0)
            statsStore.sort({property: 'hireableCount', direction: 'DESC'});
            expect(statsStore.items.slice(0, 2).map(r => r.hireableCount)).toEqual([2, 2]);
            expect(statsStore.items.slice(-2).map(r => r.hireableCount)).toEqual([0, 0])
        } finally {
            statsStore.destroy()
        }
    });

    test('loadFromContributors aggregates the full unfiltered population even while Contributors is filtered', () => {
        const contributorsStore = Neo.create(ContributorsStore, {
                  autoLoad: false,
                  pipeline: null
              }),
              statsStore        = Neo.create(CountryStats);

        try {
            contributorsStore.add(SAMPLE_RAW_RECORDS.map(item => ({...item})));
            contributorsStore.getFilter('countryCode').value = 'DE';

            // Active view only shows 3 German rows, but analytics must reflect all 13 indexed developers
            expect(contributorsStore.count).toBe(3);

            const summary = statsStore.loadFromContributors(contributorsStore);

            expect(summary.developerCount).toBe(13);
            expect(summary.specifiedCountryCount).toBe(4); // US, DE, JP, RS (excludes non-ISO WI and UNSPECIFIED)
            expect(summary.topCountry.countryCode).toBe('US');
            expect(statsStore.count).toBe(6);

            // Repeated identical loads must never wedge store.isLoading=true (Neo.data.Store#beforeSetData guard)
            const secondSummary = statsStore.loadFromContributors(contributorsStore);
            expect(secondSummary.developerCount).toBe(13);
            expect(statsStore.isLoading).toBe(false);
            expect(statsStore.count).toBe(6)
        } finally {
            statsStore.destroy();
            contributorsStore.destroy()
        }
    });

    test('CountryAnalyticsContainer binds live Contributors without network calls, reacts to load completion, and filters on row click', () => {
        const contributorsStore = Neo.create(ContributorsStore, {
            autoLoad: false,
            pipeline: null
        });

        let loadSpyCalls = 0;
        contributorsStore.load = () => { loadSpyCalls++ };

        const routeCalls       = [],
              previousMain     = Neo.Main,
              countryFieldStub = {
                  store: new Map([['de', {code: 'de', name: 'germany'}], ['us', {code: 'us', name: 'united states'}]]),
                  value: null
              };

        Neo.Main = {
            ...previousMain,
            setRoute(payload) {
                routeCalls.push(payload)
            }
        };

        const root = Neo.create(Container, {
            appName,
            stateProvider: {
                module: ViewportStateProvider,
                stores: {
                    contributors: contributorsStore
                }
            },
            items: [{
                module    : CountryAnalyticsContainer,
                gridConfig: {rowHeight: 48}, // Two-operation consumer customization check via [mergeFrom]
                reference : 'analytics-view'
            }]
        });

        try {
            const view       = root.getReference('analytics-view'),
                  grid       = view.getReference('country-grid'),
                  controller = view.controller;

            expect(grid.rowHeight).toBe(48);
            expect(view.contributorsStore).toBe(contributorsStore);
            expect(loadSpyCalls).toBe(0);

            // Override getCountryField to verify syncing Home's Country selector when mounted
            controller.getCountryField = () => countryFieldStub;

            // Simulate streaming first chunk (`isStreaming: true`), second chunk, then final `load` (`isLoading: false`)
            contributorsStore.isStreaming = true;
            contributorsStore.add(SAMPLE_RAW_RECORDS.slice(0, 4).map(item => ({...item})));

            expect(grid.store.count).toBe(1);
            expect(view.getReference('developers-count-label').text).toBe('Indexed Developers: 4');

            // Second mid-stream chunk should NOT thrash aggregation while streaming preview is active
            contributorsStore.add(SAMPLE_RAW_RECORDS.slice(4, 9).map(item => ({...item})));
            expect(grid.store.count).toBe(1);

            // Final stream completion triggers full exact aggregation
            contributorsStore.isStreaming = false;
            contributorsStore.add(SAMPLE_RAW_RECORDS.slice(9).map(item => ({...item})));

            expect(grid.store.count).toBe(6);
            expect(view.getReference('countries-count-label').text).toBe('Countries: 4');
            expect(view.getReference('developers-count-label').text).toBe('Indexed Developers: 13');
            expect(view.getReference('top-country-label').text).toContain('United States');

            // Sort-only load event on Contributors must NOT re-trigger analytics work
            let refreshCalls = 0;
            const origRefresh = controller.refreshAggregation.bind(controller);
            controller.refreshAggregation = () => {
                refreshCalls++;
                return origRefresh()
            };
            contributorsStore.fire('load', {isSort: true, items: contributorsStore.items});
            expect(refreshCalls).toBe(0);

            // Clicking the UNSPECIFIED row is a clean no-op (no invalid filter, no navigation)
            const unspecifiedRecord = grid.store.get(CountryStats.UNSPECIFIED_CODE);
            controller.onCountryRowClick({record: unspecifiedRecord});
            expect(contributorsStore.getFilter('countryCode').value).toBeNull();
            expect(countryFieldStub.value).toBeNull();
            expect(routeCalls).toHaveLength(0);

            // Clicking Germany sets the Contributors countryCode filter, syncs country-field, and navigates to /home
            const deRecord = grid.store.get('DE');
            controller.onCountryRowClick({record: deRecord});

            expect(contributorsStore.getFilter('countryCode').value).toBe('DE');
            expect(contributorsStore.count).toBe(3);
            expect(countryFieldStub.value).toBe('de');
            expect(routeCalls).toEqual([{value: '/home', windowId: controller.windowId}]);

            // Clicking a non-ISO code (WI) clears stale country-field ('de' -> null) while keeping the WI filter active
            const wiRecord = grid.store.get('WI');
            controller.onCountryRowClick({record: wiRecord});

            expect(contributorsStore.getFilter('countryCode').value).toBe('WI');
            expect(contributorsStore.count).toBe(1);
            expect(countryFieldStub.value).toBeNull();
            expect(loadSpyCalls).toBe(0)
        } finally {
            Neo.Main = previousMain;
            root.destroy();
            contributorsStore.destroy()
        }
    });

    test('Viewport, ViewportController, ViewportStateProvider, and HeaderToolbar wire the lazy /analytics route cleanly', () => {
        const mainContent  = Viewport.config.items.find(item => item.reference === 'main-content'),
              analyticsBtn = HeaderToolbar.config.items.find(item => item?.reference === 'analytics-button');

        expect(mainContent.items.length).toBeGreaterThanOrEqual(4);
        expect(typeof mainContent.items[2].module).toBe('function');
        expect(typeof mainContent.items[3].module).toBe('function');
        expect(ViewportController.config.routes['/analytics']).toBe('onAnalyticsRoute');
        expect(ViewportStateProvider.config.stores.contributors).toMatchObject({
            autoLoad: false,
            module  : ContributorsStore
        });
        expect(Object.hasOwn(ViewportStateProvider.prototype, 'normalizeProviderStoreConfig')).toBe(false);
        expect(analyticsBtn).toMatchObject({
            reference: 'analytics-button',
            route    : '/analytics',
            text     : 'Analytics'
        });

        let loadCalls = 0;
        const storeStub  = {
                  count      : 0,
                  isLoaded   : false,
                  isLoading  : false,
                  isStreaming: false,
                  load() {
                      loadCalls++;
                      this.isLoading = true
                  }
              },
              toggleBtn  = {disabled: false},
              cardLayout = {activeIndex: 0},
              ctrlStub   = {
                  ensureContributorsLoaded: ViewportController.prototype.ensureContributorsLoaded,
                  getReference(ref) {
                      if (ref === 'controls-toggle-button') return toggleBtn;
                      if (ref === 'main-content') return {layout: cardLayout};
                      return null
                  },
                  getStateProvider() {
                      return {getStore: key => key === 'contributors' ? storeStub : null}
                  }
              };

        // Learn route must NOT trigger contributors.load()
        ViewportController.prototype.onLearnRoute.call(ctrlStub);
        expect(toggleBtn.disabled).toBe(true);
        expect(cardLayout.activeIndex).toBe(1);
        expect(loadCalls).toBe(0);

        // Analytics route triggers lazy load once
        ViewportController.prototype.onAnalyticsRoute.call(ctrlStub);
        expect(toggleBtn.disabled).toBe(true);
        expect(cardLayout.activeIndex).toBe(2);
        expect(loadCalls).toBe(1);

        // Home route does NOT trigger a duplicate load once loading/loaded
        ViewportController.prototype.onHomeRoute.call(ctrlStub);
        expect(toggleBtn.disabled).toBe(false);
        expect(cardLayout.activeIndex).toBe(0);
        expect(loadCalls).toBe(1)
    });

    test('CountryAnalyticsContainer populates immediately when constructed after Contributors is already loaded', () => {
        const contributorsStore = Neo.create(ContributorsStore, {
            autoLoad: false,
            pipeline: null
        });

        contributorsStore.add(SAMPLE_RAW_RECORDS.map(item => ({...item})));

        const root = Neo.create(Container, {
            appName,
            stateProvider: {
                module: ViewportStateProvider,
                stores: {
                    contributors: contributorsStore
                }
            },
            items: [{
                module   : CountryAnalyticsContainer,
                reference: 'analytics-view'
            }]
        });

        try {
            const view = root.getReference('analytics-view'),
                  grid = view.getReference('country-grid');

            expect(grid.store.count).toBe(6);
            expect(view.getReference('countries-count-label').text).toBe('Countries: 4');
            expect(view.getReference('developers-count-label').text).toBe('Indexed Developers: 13');
            expect(view.getReference('top-country-label').text).toContain('United States')
        } finally {
            root.destroy();
            contributorsStore.destroy()
        }
    });

    test('StatusToolbar syncs visible row counts and hides streaming chrome when mounted after Contributors already loaded', () => {
        const contributorsStore = Neo.create(ContributorsStore, {
            autoLoad: false,
            pipeline: null
        });

        contributorsStore.add(SAMPLE_RAW_RECORDS.map(item => ({...item})));
        contributorsStore.getFilter('countryCode').value = 'DE';

        const toolbar = Neo.create(StatusToolbar, {
            appName,
            store: contributorsStore
        });

        try {
            expect(toolbar.getReference('count-rows-label').text).toBe('Visible Rows: 3');
            expect(toolbar.getReference('total-contributions-label').text).toBe('Total Contributions: 3,300');
            expect(toolbar.getReference('progress').hidden).toBe(true);
            expect(toolbar.getReference('progress-label').hidden).toBe(true);
            expect(toolbar.getReference('stop-button').hidden).toBe(true)
        } finally {
            toolbar.destroy();
            contributorsStore.destroy()
        }
    });

    test('MainContainerController preserves active country filter over stale ?country= URL param and clears unknown codes cleanly', async () => {
        const contributorsStore = Neo.create(ContributorsStore, {
            autoLoad: false,
            pipeline: null
        });

        contributorsStore.add(SAMPLE_RAW_RECORDS.map(item => ({...item})));
        contributorsStore.getFilter('countryCode').value = 'US';

        const previousMain = Neo.Main;
        let getByPathCalls = 0;

        Neo.Main = {
            ...previousMain,
            async getByPath() {
                getByPathCalls++;
                return '?country=de'
            }
        };

        let fieldVal = null;
        const countryField = {
                  name: 'countryCode',
                  store: new Map([['de', {code: 'de', name: 'germany'}], ['us', {code: 'us', name: 'united states'}]]),
                  getSubmitValue() { return fieldVal },
                  get value() { return fieldVal },
                  set value(next) {
                      fieldVal = next;
                      MainContainerController.prototype.onFilterChange.call(ctrlStub, {component: countryField, value: next})
                  }
              },
              ctrlStub = {
                  firstFiltering     : false,
                  isDestroyed        : false,
                  syncCountryField   : MainContainerController.prototype.syncCountryField,
                  syncingCountryField: false,
                  windowId           : 1,
                  getReference(ref) {
                      if (ref === 'grid') return {isLoading: false, store: contributorsStore, view: {on() {}}};
                      if (ref === 'controls-tab-container') return {on() {}};
                      if (ref === 'country-field') return countryField;
                      return null
                  }
              };

        try {
            MainContainerController.prototype.onComponentConstructed.call(ctrlStub);
            await Promise.resolve();

            // Active US filter wins over stale ?country=de URL param
            expect(getByPathCalls).toBe(0);
            expect(contributorsStore.getFilter('countryCode').value).toBe('US');
            expect(countryField.value).toBe('us');

            // Switching to non-ISO code WI clears country-field without clobbering the WI store filter
            contributorsStore.getFilter('countryCode').value = 'WI';
            ctrlStub.syncCountryField('WI');
            expect(countryField.value).toBeNull();
            expect(contributorsStore.getFilter('countryCode').value).toBe('WI');
            expect(contributorsStore.count).toBe(1)
        } finally {
            Neo.Main = previousMain;
            contributorsStore.destroy()
        }
    });
});
