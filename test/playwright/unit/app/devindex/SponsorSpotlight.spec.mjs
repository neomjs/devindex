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
import ViewportStateProvider      from '../../../../../apps/devindex/view/ViewportStateProvider.mjs';

/**
 * Sample contributor fixtures mirroring `users.jsonl` schema:
 * - `laciferin2024`: neither sponsorable nor hireable (`s` omitted, `h` omitted), commitRatio = 100%
 * - `jasperan`: sponsorable with 0 current sponsors (`s: 0`) AND hireable (`h: 1`), US, commitRatio = 50%
 * - `palewire`: sponsorable with 2 current sponsors (`s: 2`), NOT hireable, US, commitRatio = 40%
 * - `org-dev`: sponsorable with 1 sponsor (`s: 1`) AND hireable (`h: 1`), DE, commitRatio = 95% (filtered by organic <= 90)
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
 * @param {DevIndex.store.Contributors} store
 * @param {Boolean} active
 */
function setSponsorableFilter(store, active) {
    const filter = store.getFilter('hasSponsors');

    filter.isUpdating = true;

    try {
        filter.set({
            disabled: !active,
            value   : active ? true : null
        })
    } finally {
        filter.isUpdating = false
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
            store: 'stores.contributors'
        },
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

test.describe('DevIndex Sponsorable & Hireable Spotlight (#287)', () => {
    test('Contributors.filterBySponsorable preserves 0-sponsor maintainers in Turbo Mode and hydrated records', () => {
        const store = Neo.create(ContributorsStore, {
            autoLoad        : false,
            initialChunkSize: 0,
            proxy           : null
        });

        try {
            const hasSponsorsFilter = store.getFilter('hasSponsors');

            expect(hasSponsorsFilter).toBeTruthy();
            expect(hasSponsorsFilter.disabled).toBe(true);
            expect(hasSponsorsFilter.effective).toBe(false);

            store.add(createFixtures());
            expect(store.count).toBe(5);
            expect(store.allItems).toBeNull();

            // Direct static helper assertions across raw POJOs, canonical POJOs, and hydrated records
            expect(ContributorsStore.filterBySponsorable({item: {s: null}, value: null})).toBe(false);
            expect(ContributorsStore.filterBySponsorable({item: {s: 0},    value: true})).toBe(false);
            expect(ContributorsStore.filterBySponsorable({item: {s: 2},    value: true})).toBe(false);
            expect(ContributorsStore.filterBySponsorable({item: {s: null}, value: true})).toBe(true);
            expect(ContributorsStore.filterBySponsorable({item: {},        value: true})).toBe(true);
            expect(ContributorsStore.filterBySponsorable({item: {hasSponsors: 0},    value: true})).toBe(false);
            expect(ContributorsStore.filterBySponsorable({item: {hasSponsors: null}, value: true})).toBe(true);

            // Turbo Mode filtering (autoInitRecords: false) keeps s: 0, s: 2, s: 1 and excludes s: null / undefined
            setSponsorableFilter(store, true);

            expect(store.count).toBe(3);
            expect(store._items.map(i => i.l)).toEqual(['jasperan', 'palewire', 'org-dev']);
            // Contextual ranks recalculated among sponsorable contributors (1..3)
            expect(store._items.map(i => i.rank)).toEqual([1, 2, 3]);

            // Hydrate records via store.get() and re-apply filter to verify hydrated Record parity
            const hydratedRecords = store._items.map(item => store.get(item.l));

            expect(hydratedRecords.every(rec => rec.isRecord)).toBe(true);
            expect(hydratedRecords[0].hasSponsors).toBe(0);
            expect(hydratedRecords[1].hasSponsors).toBe(2);
            expect(hydratedRecords[2].hasSponsors).toBe(1);

            setSponsorableFilter(store, false);
            expect(store.count).toBe(5);
            // Global ranks restored
            expect(store._items.map(i => i.rank)).toEqual([1, 2, 3, 4, 5]);

            // Hydrate all 5 rows and filter again
            const allRecords = store._items.map(item => store.get(item.l));
            expect(allRecords[0].hasSponsors).toBeNull();
            expect(allRecords[4].hasSponsors).toBeNull();

            setSponsorableFilter(store, true);
            expect(store.count).toBe(3);
            expect(store._items.map(rec => rec.login)).toEqual(['jasperan', 'palewire', 'org-dev']);
            expect(store._items.map(rec => rec.rank)).toEqual([1, 2, 3])
        } finally {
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
            setSponsorableFilter(store, true);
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

            // 4. Add commitRatio <= 90 (High-Consistency Organic) -> excludes org-dev (95%), keeps jasperan (50%) at rank 1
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
            store.getFilter('login').value       = null;
            store.getFilter('countryCode').value = null;
            store.getFilter('commitRatio').value = null;
            setSponsorableFilter(store, false);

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

    test('MainContainerController syncs Spotlight quick-filter pills and legacy checkboxes bidirectionally from store SSOT', async () => {
        const origGetByPath = Neo.Main?.getByPath;
        Neo.Main            = Neo.Main || {};
        Neo.Main.getByPath  = async () => '';

        const store = Neo.create(ContributorsStore, {
            autoLoad        : false,
            initialChunkSize: 0,
            proxy           : null
        });

        store.add(createFixtures());

        const root = Neo.create(Container, {
            appName,
            stateProvider: ViewportStateProvider,
            items        : [{
                module       : Container,
                controller   : MainContainerController,
                reference    : 'home-view',
                stateProvider: {
                    module: MainContainerStateProvider,
                    stores: {
                        contributors: store
                    }
                },
                items: [{
                    module   : MockGrid,
                    reference: 'grid'
                }, {
                    module   : ControlsContainer,
                    reference: 'controls'
                }]
            }]
        });

        let filterEvents = 0;
        const onFilter   = () => { filterEvents++ };
        store.on('filter', onFilter);

        try {
            const view               = root.getReference('home-view'),
                  controller         = view.controller,
                  sponsorablePill    = controller.getReference('spotlight-sponsorable'),
                  hireablePill       = controller.getReference('spotlight-hireable'),
                  organicPill        = controller.getReference('spotlight-organic'),
                  hireableCheckbox   = controller.getReference('hireable-checkbox'),
                  automationCheckbox = controller.getReference('hide-automation-checkbox');

            // Compatibility: legacy checkboxes keep exact labels for device-benchmark.mjs
            expect(hireableCheckbox.valueLabel).toBe('Hireable Only');
            expect(automationCheckbox.valueLabel).toBe('Hide Commit Ratio > 90%');

            // Initial unpressed / unchecked state with accessible aria-pressed="false"
            expect(sponsorablePill.pressed).toBe(false);
            expect(sponsorablePill.vdom['aria-pressed']).toBe('false');
            expect(hireablePill.pressed).toBe(false);
            expect(hireablePill.vdom['aria-pressed']).toBe('false');
            expect(organicPill.pressed).toBe(false);
            expect(organicPill.vdom['aria-pressed']).toBe('false');
            expect(hireableCheckbox.checked).toBe(false);
            expect(automationCheckbox.checked).toBe(false);

            // 1. Toggle Sponsorable Maintainers pill ON
            await controller.onSpotlightToggle({component: sponsorablePill});
            expect(filterEvents).toBe(1);
            expect(sponsorablePill.pressed).toBe(true);
            expect(sponsorablePill.vdom['aria-pressed']).toBe('true');
            expect(sponsorablePill.cls).toContain('pressed');
            expect(store._items.map(i => i.l)).toEqual(['jasperan', 'palewire', 'org-dev']);

            // 2. Toggle Hireable Contributors pill ON -> syncs Hireable Only checkbox without re-entering handler
            await controller.onSpotlightToggle({component: hireablePill});
            expect(filterEvents).toBe(2);
            expect(hireablePill.pressed).toBe(true);
            expect(hireablePill.vdom['aria-pressed']).toBe('true');
            expect(hireableCheckbox.checked).toBe(true);
            expect(store._items.map(i => i.l)).toEqual(['jasperan', 'org-dev']);

            // 3. Toggle High-Consistency Organic pill ON -> syncs Hide Commit Ratio > 90% checkbox
            await controller.onSpotlightToggle({component: organicPill});
            expect(filterEvents).toBe(3);
            expect(organicPill.pressed).toBe(true);
            expect(organicPill.vdom['aria-pressed']).toBe('true');
            expect(automationCheckbox.checked).toBe(true);
            expect(store._items.map(i => i.l)).toEqual(['jasperan']);

            // 4. Uncheck Hireable Only checkbox -> syncs Hireable Contributors pill OFF
            await controller.onHireableChange({value: false});
            expect(filterEvents).toBe(4);
            expect(hireablePill.pressed).toBe(false);
            expect(hireablePill.vdom['aria-pressed']).toBe('false');
            expect(hireableCheckbox.checked).toBe(false);
            expect(store._items.map(i => i.l)).toEqual(['jasperan', 'palewire']);

            // 5. Uncheck Hide Commit Ratio > 90% checkbox -> syncs High-Consistency Organic pill OFF
            await controller.onHideAutomationChange({value: false});
            expect(filterEvents).toBe(5);
            expect(organicPill.pressed).toBe(false);
            expect(automationCheckbox.checked).toBe(false);
            expect(store._items.map(i => i.l)).toEqual(['jasperan', 'palewire', 'org-dev']);

            // 6. Toggle Sponsorable Maintainers pill OFF -> restores all 5 rows
            await controller.onSpotlightToggle({component: sponsorablePill});
            expect(filterEvents).toBe(6);
            expect(sponsorablePill.pressed).toBe(false);
            expect(sponsorablePill.vdom['aria-pressed']).toBe('false');
            expect(store.count).toBe(5);

            // 7. External/programmatic store filter mutation syncs BOTH pill and checkbox
            store.getFilter('isHireable').value = true;
            expect(hireablePill.pressed).toBe(true);
            expect(hireableCheckbox.checked).toBe(true);

            // 8. Controller destroy unsubscribes from store cleanly
            root.destroy();
            expect(() => {
                store.getFilter('isHireable').value = null
            }).not.toThrow()
        } finally {
            store.un('filter', onFilter);
            if (!root.isDestroyed) {
                root.destroy()
            }
            store.destroy();
            if (origGetByPath === undefined) {
                delete Neo.Main.getByPath
            } else {
                Neo.Main.getByPath = origGetByPath
            }
        }
    });

    test('ProfileContainer#updateRecord renders Sponsor CTA (including 0-sponsor) and Open-to-Work badge accurately', () => {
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
                  details       = content.getReference('details-wrapper'),
                  placeholder   = content.getReference('placeholder');

            // Starts hidden before any selection
            expect(hireableBadge.hidden).toBe(true);
            expect(sponsorCta.hidden).toBe(true);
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
