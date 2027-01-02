import {setup} from '../../../setup.mjs';

const appName = 'DevIndexSponsorSpotlightTest';

setup({
    appConfig: {
        name             : appName,
        isMounted        : () => true,
        vnodeInitialising: false
    },
    neoConfig: {
        allowVdomUpdatesInTests: true,
        unitTestMode           : true,
        useDomApiRenderer      : true,
        useSharedWorkers       : false
    }
});

import {test, expect}             from '@playwright/test';
import Neo                        from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import * as core                  from '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import Container                  from '../../../../../node_modules/neo.mjs/src/container/Base.mjs';
import Observable                 from '../../../../../node_modules/neo.mjs/src/core/Observable.mjs';
import DomApiVnodeCreator         from '../../../../../node_modules/neo.mjs/src/vdom/util/DomApiVnodeCreator.mjs';
import VdomHelper                 from '../../../../../node_modules/neo.mjs/src/vdom/Helper.mjs';
import ContributorsStore          from '../../../../../apps/devindex/store/Contributors.mjs';
import ControlsContainer          from '../../../../../apps/devindex/view/home/ControlsContainer.mjs';
import MainContainerController    from '../../../../../apps/devindex/view/home/MainContainerController.mjs';
import MainContainerStateProvider from '../../../../../apps/devindex/view/home/MainContainerStateProvider.mjs';
import ProfileContainer           from '../../../../../apps/devindex/view/home/ProfileContainer.mjs';
import SavedViewsStore            from '../../../../../apps/devindex/store/SavedViews.mjs';
import ViewportStateProvider      from '../../../../../apps/devindex/view/ViewportStateProvider.mjs';

/**
 * Sample contributor fixtures mirroring `users.jsonl` schema:
 * - `laciferin2024`: neither sponsorable nor hireable (`s` omitted, `h` omitted), commitRatio = 100%
 * - `jasperan`: sponsorable with 0 current sponsors (`s: 0`) AND hireable (`h: 1`), US, commitRatio = 50%
 * - `palewire`: sponsorable with 2 current sponsors (`s: 2`), NOT hireable, US, commitRatio = 40%
 * - `org-dev`: sponsorable with 1 sponsor (`s: 1`) AND hireable (`h: 1`), DE, commitRatio = 95% (filtered by <= 90%)
 * - `hire-only`: NOT sponsorable (`s: null`), hireable (`h: 1`), US, commitRatio = 30%
 */
function createFixtures() {
    return [
        {cc: 'AE', cy: [1000], fy: 2026, l: 'laciferin2024', lu: '2026-12-01T00:00:00Z', n: 'Top Neither',   py: [0], tc: 1000, y: [1000]},
        {cc: 'US', cy: [400],  fy: 2026, h: 1, l: 'jasperan', lu: '2026-12-01T00:00:00Z', n: 'Zero Sponsors', py: [0], s: 0, tc: 800, y: [800]},
        {cc: 'US', cy: [240],  fy: 2026, l: 'palewire',      lu: '2026-12-01T00:00:00Z', n: 'Two Sponsors',  py: [0], s: 2, tc: 600, y: [600]},
        {cc: 'DE', cy: [380],  fy: 2026, h: 1, l: 'org-dev', lu: '2026-12-01T00:00:00Z', n: 'High Commit',   py: [0], s: 1, tc: 400, y: [400]},
        {cc: 'US', cy: [60],   fy: 2026, h: 1, l: 'hire-only', lu: '2026-12-01T00:00:00Z', n: 'Hireable Only', py: [0], s: null, tc: 200, y: [200]}
    ]
}

/**
 * Creates an in-memory persistence adapter compatible with `DevIndex.store.SavedViews#storageAdapter`.
 * @param {Object} [seed={}]
 * @returns {{data: Map<String, String>, read: Function, write: Function}}
 */
function createMemoryStorage(seed={}) {
    const data = new Map(Object.entries(seed));

    return {
        data,
        read(key) {
            return data.has(key) ? data.get(key) : null
        },
        write(key, value) {
            data.set(key, value)
        }
    }
}

class MockGridView extends core.Base {
    static config = {
        className: 'Test.Unit.DevIndex.SponsorSpotlightMockGridView',
        mixins   : [Observable]
    }
}

MockGridView = Neo.setupClass(MockGridView);

class MockGrid extends Container {
    static config = {
        className: 'Test.Unit.DevIndex.SponsorSpotlightMockGrid',
        bind     : {
            dataMode: data => data.dataMode,
            store   : 'stores.contributors'
        },
        dataMode : 'total',
        isLoading: false,
        store_   : null
    }

    construct(config) {
        super.construct(config);
        this.view = Neo.create(MockGridView)
    }

    destroy(...args) {
        this.view?.destroy();
        this.view = null;
        super.destroy(...args)
    }
}

MockGrid = Neo.setupClass(MockGrid);

/**
 * Builds a wired `ControlsContainer` + `MainContainerController` + `Contributors` + `SavedViews` harness.
 * @param {Object} [options={}]
 * @param {Object} [options.storageAdapter]
 * @returns {Object}
 */
function createHomeHarness({storageAdapter = createMemoryStorage()} = {}) {
    const origGetByPath = Neo.Main?.getByPath;
    Neo.Main            = Neo.Main || {};
    Neo.Main.getByPath  = async () => '';

    const store = Neo.create(ContributorsStore, {
        autoLoad        : false,
        initialChunkSize: 0,
        proxy           : null
    });

    store.add(createFixtures());

    const savedViews = Neo.create(SavedViewsStore, {
        storageAdapter
    });

    const root = Neo.create(Container, {
        appName,
        stateProvider: {
            module: ViewportStateProvider,
            stores: {
                contributors: store,
                savedViews
            }
        },
        items: [{
            module       : Container,
            controller   : MainContainerController,
            reference    : 'home-view',
            stateProvider: MainContainerStateProvider,
            items        : [{
                module   : MockGrid,
                reference: 'grid'
            }, {
                module   : ControlsContainer,
                reference: 'controls'
            }]
        }]
    });

    const view       = root.getReference('home-view'),
          controller = view.controller;

    return {
        controller,
        root,
        savedViews,
        store,
        storageAdapter,
        cleanup() {
            if (!root.isDestroyed) {
                root.destroy()
            }
            if (!savedViews.isDestroyed) {
                savedViews.destroy()
            }
            if (!store.isDestroyed) {
                store.destroy()
            }
            if (origGetByPath === undefined) {
                delete Neo.Main.getByPath
            } else {
                Neo.Main.getByPath = origGetByPath
            }
        }
    }
}

test.describe('DevIndex Sponsorable & Hireable Filters and Profile CTA', () => {
    test('Contributors.filterByHasSponsors switches by filter.disabled alone and preserves 0-sponsor maintainers in Turbo Mode and hydrated records', () => {
        const store = Neo.create(ContributorsStore, {
            autoLoad        : false,
            initialChunkSize: 0,
            proxy           : null
        });

        let filterEvents = 0;
        const onFilter   = () => { filterEvents++ };
        store.on('filter', onFilter);

        try {
            const hasSponsorsFilter = store.getFilter('hasSponsors');

            expect(hasSponsorsFilter).toBeTruthy();
            expect(hasSponsorsFilter.disabled).toBe(true);
            expect(hasSponsorsFilter.value).toBeNull();
            expect(hasSponsorsFilter.effective).toBe(false);

            store.add(createFixtures());
            expect(store.count).toBe(5);
            expect(store.allItems).toBeNull();

            // Direct static helper assertions across raw POJOs and canonical fields (no value parameter needed)
            expect(ContributorsStore.filterByHasSponsors({item: {s: 0}})).toBe(false);
            expect(ContributorsStore.filterByHasSponsors({item: {s: 2}})).toBe(false);
            expect(ContributorsStore.filterByHasSponsors({item: {s: null}})).toBe(true);
            expect(ContributorsStore.filterByHasSponsors({item: {}})).toBe(true);
            expect(ContributorsStore.filterByHasSponsors({item: {hasSponsors: 0}})).toBe(false);
            expect(ContributorsStore.filterByHasSponsors({item: {hasSponsors: null}})).toBe(true);

            // Enable solely via filter.disabled = false -> single filter event, value remains null
            hasSponsorsFilter.disabled = false;

            expect(filterEvents).toBe(1);
            expect(hasSponsorsFilter.effective).toBe(true);
            expect(hasSponsorsFilter.value).toBeNull();
            expect(store.count).toBe(3);
            expect(store._items.map(i => i.l)).toEqual(['jasperan', 'palewire', 'org-dev']);
            // Contextual ranks recalculated among sponsorable contributors (1..3)
            expect(store._items.map(i => i.rank)).toEqual([1, 2, 3]);

            // Hydrate records via store.get() and verify hydrated Record parity
            const hydratedRecords = store._items.map(item => store.get(item.l));

            expect(hydratedRecords.every(rec => rec.isRecord)).toBe(true);
            expect(hydratedRecords[0].hasSponsors).toBe(0);
            expect(hydratedRecords[1].hasSponsors).toBe(2);
            expect(hydratedRecords[2].hasSponsors).toBe(1);

            // Disable solely via filter.disabled = true -> single filter event, global ranks restored
            hasSponsorsFilter.disabled = true;

            expect(filterEvents).toBe(2);
            expect(hasSponsorsFilter.effective).toBe(false);
            expect(hasSponsorsFilter.value).toBeNull();
            expect(store.count).toBe(5);
            expect(store._items.map(i => i.rank)).toEqual([1, 2, 3, 4, 5]);

            // Hydrate all 5 rows and re-enable filter to confirm hydrated Record parity
            const allRecords = store._items.map(item => store.get(item.l));
            expect(allRecords[0].hasSponsors).toBeNull();
            expect(allRecords[4].hasSponsors).toBeNull();

            hasSponsorsFilter.disabled = false;

            expect(filterEvents).toBe(3);
            expect(store.count).toBe(3);
            expect(store._items.map(rec => rec.login)).toEqual(['jasperan', 'palewire', 'org-dev']);
            expect(store._items.map(rec => rec.rank)).toEqual([1, 2, 3])
        } finally {
            store.un('filter', onFilter);
            store.destroy()
        }
    });

    test('Contextual rank recalculates for hasSponsors alone and combined with countryCode, isHireable, commitRatio, and login search', () => {
        const store = Neo.create(ContributorsStore, {
            autoLoad        : false,
            initialChunkSize: 0,
            proxy           : null
        });

        try {
            store.add(createFixtures());

            // 1. hasSponsors alone -> jasperan (1), palewire (2), org-dev (3)
            store.getFilter('hasSponsors').disabled = false;
            expect(store._items.map(i => [i.l, i.rank])).toEqual([
                ['jasperan', 1],
                ['palewire', 2],
                ['org-dev',  3]
            ]);

            // 2. Add search filter (login = 'palewire') -> narrows visible row without altering structural rank (stays 2)
            store.getFilter('login').value = 'palewire';
            expect(store._items.map(i => [i.l, i.rank])).toEqual([
                ['palewire', 2]
            ]);

            // 3. Clear search filter, combine hasSponsors + isHireable -> jasperan (1), org-dev (2)
            store.getFilter('login').value      = null;
            store.getFilter('isHireable').value = true;
            expect(store._items.map(i => [i.l, i.rank])).toEqual([
                ['jasperan', 1],
                ['org-dev',  2]
            ]);

            // 4. Add commitRatio <= 90 -> excludes org-dev (95%), keeps jasperan (50%) at rank 1
            store.getFilter('commitRatio').value = 90;
            expect(store._items.map(i => [i.l, i.rank])).toEqual([
                ['jasperan', 1]
            ]);

            // 5. Add countryCode = 'US', clear isHireable -> jasperan (1), palewire (2)
            store.getFilter('isHireable').value  = null;
            store.getFilter('countryCode').value = 'US';
            expect(store._items.map(i => [i.l, i.rank])).toEqual([
                ['jasperan', 1],
                ['palewire', 2]
            ]);

            // 6. Search within structural intersection preserves rank 2 for palewire
            store.getFilter('login').value = 'palewire';
            expect(store._items.map(i => [i.l, i.rank])).toEqual([
                ['palewire', 2]
            ]);

            // 7. Clearing all structural filters restores global initialRank
            store.getFilter('login').value          = null;
            store.getFilter('countryCode').value    = null;
            store.getFilter('commitRatio').value    = null;
            store.getFilter('hasSponsors').disabled = true;

            expect(store._items.map(i => [i.l, i.rank])).toEqual([
                ['laciferin2024', 1],
                ['jasperan',      2],
                ['palewire',      3],
                ['org-dev',       4],
                ['hire-only',     5]
            ])
        } finally {
            store.destroy()
        }
    });

    test('ControlsContainer exposes one Sponsorable Only checkbox in Filters routed through applyFilterChange without duplicate spotlight pills', async () => {
        const harness    = createHomeHarness();
        let filterEvents = 0;
        const onFilter   = () => { filterEvents++ };

        harness.store.on('filter', onFilter);

        try {
            const {controller, store}  = harness,
                  sponsorsCheckbox     = controller.getReference('sponsors-checkbox'),
                  hireableCheckbox     = controller.getReference('hireable-checkbox'),
                  automationCheckbox   = controller.getReference('hide-automation-checkbox'),
                  watchlistCheckbox    = controller.getReference('watchlist-only-checkbox'),
                  hasSponsorsFilter    = store.getFilter('hasSponsors');

            // No duplicate Spotlight quick-filter pills remain
            expect(controller.getReference('spotlight-sponsorable')).toBeNull();
            expect(controller.getReference('spotlight-hireable')).toBeNull();
            expect(controller.getReference('spotlight-organic')).toBeNull();

            // Exact labels across all four filter checkboxes
            expect(hireableCheckbox.valueLabel).toBe('Hireable Only');
            expect(automationCheckbox.valueLabel).toBe('Hide Commit Ratio > 90%');
            expect(watchlistCheckbox.valueLabel).toBe('Watchlist Only');
            expect(sponsorsCheckbox.valueLabel).toBe('Sponsorable Only');
            expect(sponsorsCheckbox.checked).toBe(false);

            // 1. Check Sponsorable Only -> toggles filter.disabled alone with a single filter event
            await controller.onSponsorsChange({value: true});
            expect(filterEvents).toBe(1);
            expect(hasSponsorsFilter.disabled).toBe(false);
            expect(hasSponsorsFilter.value).toBeNull();
            expect(store._items.map(i => i.l)).toEqual(['jasperan', 'palewire', 'org-dev']);

            // 2. Combine with Hireable Only and Hide Commit Ratio > 90%
            await controller.onHireableChange({value: true});
            expect(filterEvents).toBe(2);
            expect(store._items.map(i => i.l)).toEqual(['jasperan', 'org-dev']);

            await controller.onHideAutomationChange({value: true});
            expect(filterEvents).toBe(3);
            expect(store._items.map(i => i.l)).toEqual(['jasperan']);

            // 3. Uncheck Sponsorable Only -> disables filter alone and keeps Hireable + Organic active
            await controller.onSponsorsChange({value: false});
            expect(filterEvents).toBe(4);
            expect(hasSponsorsFilter.disabled).toBe(true);
            expect(hasSponsorsFilter.value).toBeNull();
            expect(store._items.map(i => i.l)).toEqual(['jasperan', 'hire-only'])
        } finally {
            harness.store.un('filter', onFilter);
            harness.cleanup()
        }
    });

    test('Sponsorable Only persists in SavedViews across reload, restores identical rows on apply, and remains schema-v1 backwards compatible', async () => {
        const storage  = createMemoryStorage(),
              sessionA = createHomeHarness({storageAdapter: storage});

        let savedRows;

        try {
            const {controller, store} = sessionA;

            // 1. Activate Sponsorable Only and verify filtered rows
            await controller.onSponsorsChange({value: true});
            savedRows = store._items.map(i => [i.l, i.rank]);
            expect(savedRows).toEqual([
                ['jasperan', 1],
                ['palewire', 2],
                ['org-dev',  3]
            ]);

            // 2. Save the current view as a named preset
            const preset = controller.saveCurrentView('Sponsorable Maintainers');
            expect(preset).toBeTruthy();
            expect(preset.filters.hasSponsors).toBe(true);
        } finally {
            sessionA.cleanup()
        }

        // 3. Reload into a brand-new session sharing the same backing storage
        const sessionB = createHomeHarness({storageAdapter: storage});

        try {
            const {controller, savedViews, store} = sessionB,
                  sponsorsCheckbox                = controller.getReference('sponsors-checkbox'),
                  hasSponsorsFilter               = store.getFilter('hasSponsors');

            expect(await savedViews.loadFromStorage()).toBe(true);
            expect(store.count).toBe(5);
            expect(sponsorsCheckbox.checked).toBe(false);
            expect(hasSponsorsFilter.disabled).toBe(true);

            // 4. Apply the reloaded preset and assert identical sponsorable rows, ranks, filter, and checkbox state
            const applied = controller.applyPreset('sponsorable-maintainers');
            expect(applied).toBeTruthy();
            expect(applied.filters.hasSponsors).toBe(true);
            expect(hasSponsorsFilter.disabled).toBe(false);
            expect(hasSponsorsFilter.value).toBeNull();
            expect(sponsorsCheckbox.checked).toBe(true);
            expect(controller.activePresetId).toBe('sponsorable-maintainers');
            expect(store._items.map(i => [i.l, i.rank])).toEqual(savedRows);

            // 5. Unchecking Sponsorable Only clears activePresetId; re-checking rematches the saved preset
            await controller.onSponsorsChange({value: false});
            expect(controller.activePresetId).toBeNull();
            expect(store.count).toBe(5);

            await controller.onSponsorsChange({value: true});
            expect(controller.activePresetId).toBe('sponsorable-maintainers');
            expect(store._items.map(i => [i.l, i.rank])).toEqual(savedRows);

            // 6. Legacy schema-v1 preset omitting hasSponsors resets Sponsorable Only cleanly
            controller.applyPreset({
                dataMode     : 'total',
                filters      : {countryCode: 'US'},
                id           : 'legacy-us',
                name         : 'Legacy US',
                sortDirection: 'DESC',
                sortProperty : 'totalContributions'
            });

            expect(hasSponsorsFilter.disabled).toBe(true);
            expect(sponsorsCheckbox.checked).toBe(false);
            expect(store._items.map(i => i.l)).toEqual(['jasperan', 'palewire', 'hire-only'])
        } finally {
            sessionB.cleanup()
        }
    });

    test('ProfileContainer#updateRecord renders Sponsor CTA (including 0-sponsor) and Open-to-Work badge accurately alongside watchlist and compare actions', () => {
        const prevWorker = Neo.currentWorker;

        Neo.currentWorker = {
            canPaintTheme() { return true },
            insertThemeFiles() {},
            isSharedWorker: false
        };

        const profile = Neo.create(ProfileContainer, {
            appName,
            windowId: 1
        });

        try {
            const content       = profile.profileContent,
                  hireableBadge = content.getReference('profile-hireable-badge'),
                  sponsorCta    = content.getReference('profile-sponsor-cta'),
                  watchlistBtn  = content.getReference('profile-watchlist-button'),
                  compareBtn    = content.getReference('profile-compare-button'),
                  details       = content.getReference('details-wrapper'),
                  placeholder   = content.getReference('placeholder');

            // Starts hidden before any selection; watchlist and compare actions remain present
            expect(hireableBadge.hidden).toBe(true);
            expect(sponsorCta.hidden).toBe(true);
            expect(watchlistBtn).toBeTruthy();
            expect(compareBtn).toBeTruthy();
            expect(sponsorCta.vdom.tag).toBe('a');
            expect(sponsorCta.vdom.target).toBe('_blank');
            expect(sponsorCta.vdom.rel).toBe('noopener noreferrer');

            // 1. Sponsorable with 0 current sponsors AND hireable (jasperan)
            profile.updateRecord({
                avatarUrl  : '100',
                bio        : 'Zero sponsors maintainer',
                hasSponsors: 0,
                isHireable : true,
                login      : 'jasperan',
                name       : 'Jasper'
            });

            expect(details.hidden).toBe(false);
            expect(placeholder.hidden).toBe(true);
            expect(hireableBadge.hidden).toBe(false);
            expect(sponsorCta.hidden).toBe(false);
            expect(sponsorCta.vdom.tag).toBe('a');
            expect(sponsorCta.vdom.href).toBe('https://github.com/sponsors/jasperan');
            expect(sponsorCta.vdom.target).toBe('_blank');
            expect(sponsorCta.vdom.rel).toBe('noopener noreferrer');
            expect(sponsorCta.vdom['aria-label']).toBe('Sponsor @jasperan on GitHub');

            // 2. Sponsorable with >=1 sponsors AND NOT hireable (palewire)
            profile.updateRecord({
                avatarUrl  : '200',
                bio        : 'Has two sponsors',
                hasSponsors: 2,
                isHireable : false,
                login      : 'palewire',
                name       : 'Ben Welsh'
            });

            expect(hireableBadge.hidden).toBe(true);
            expect(sponsorCta.hidden).toBe(false);
            expect(sponsorCta.vdom.href).toBe('https://github.com/sponsors/palewire');
            expect(sponsorCta.vdom['aria-label']).toBe('Sponsor @palewire on GitHub');

            // 3. Non-sponsorable (hasSponsors: null) AND hireable
            profile.updateRecord({
                avatarUrl  : '300',
                bio        : 'Hireable only',
                hasSponsors: null,
                isHireable : true,
                login      : 'hire-only',
                name       : 'Hire Only'
            });

            expect(hireableBadge.hidden).toBe(false);
            expect(sponsorCta.hidden).toBe(true);
            expect(sponsorCta.vdom.href).toBeUndefined();
            expect(sponsorCta.vdom['aria-label']).toBeUndefined();

            // 4. Neither sponsorable nor hireable
            profile.updateRecord({
                avatarUrl  : '400',
                bio        : 'Neither',
                hasSponsors: null,
                isHireable : false,
                login      : 'laciferin2024',
                name       : 'Neither'
            });

            expect(hireableBadge.hidden).toBe(true);
            expect(sponsorCta.hidden).toBe(true);

            // 5. Reset to null record clears CTA and hides badge cleanly
            profile.updateRecord({
                hasSponsors: 5,
                isHireable : true,
                login      : 'reset-check'
            });
            expect(hireableBadge.hidden).toBe(false);
            expect(sponsorCta.hidden).toBe(false);

            profile.updateRecord(null);
            expect(details.hidden).toBe(true);
            expect(placeholder.hidden).toBe(false);
            expect(hireableBadge.hidden).toBe(true);
            expect(sponsorCta.hidden).toBe(true);
            expect(sponsorCta.vdom.href).toBeUndefined();
            expect(sponsorCta.vdom['aria-label']).toBeUndefined()
        } finally {
            profile.destroy();
            Neo.currentWorker = prevWorker
        }
    })
});
