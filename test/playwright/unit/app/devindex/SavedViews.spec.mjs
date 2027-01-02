import {setup} from '../../../setup.mjs';

const appName = 'DevIndexSavedViewsTest';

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

import {test, expect}             from '@playwright/test';
import Neo                        from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import * as core                  from '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import Container                  from '../../../../../node_modules/neo.mjs/src/container/Base.mjs';
import DomApiVnodeCreator         from '../../../../../node_modules/neo.mjs/src/vdom/util/DomApiVnodeCreator.mjs';
import VdomHelper                 from '../../../../../node_modules/neo.mjs/src/vdom/Helper.mjs';
import ContributorsStore          from '../../../../../apps/devindex/store/Contributors.mjs';
import GridContainer              from '../../../../../apps/devindex/view/home/GridContainer.mjs';
import MainContainerController    from '../../../../../apps/devindex/view/home/MainContainerController.mjs';
import MainContainerStateProvider from '../../../../../apps/devindex/view/home/MainContainerStateProvider.mjs';
import ProfileContainer           from '../../../../../apps/devindex/view/home/ProfileContainer.mjs';
import SavedViewsStore            from '../../../../../apps/devindex/store/SavedViews.mjs';
import ViewportStateProvider      from '../../../../../apps/devindex/view/ViewportStateProvider.mjs';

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

/**
 * Builds the canonical two-row synthetic contributor fixture whose total vs private contribution orders diverge:
 * - `de-user`: country `DE`, total `100`, private `[20]` (leads in Total DESC)
 * - `us-user`: country `US`, total `80`,  private `[70]` (leads in Private DESC)
 * @returns {Object[]}
 */
function createTwoRowFixture() {
    return [{
        cc: 'DE',
        cy: [50],
        fy: 2024,
        h : true,
        l : 'de-user',
        lu: '2026-12-01T00:00:00Z',
        n : 'Germany Dev',
        py: [20],
        tc: 100,
        y : [100]
    }, {
        cc: 'US',
        cy: [40],
        fy: 2024,
        h : false,
        l : 'us-user',
        lu: '2026-12-01T00:00:00Z',
        n : 'United States Dev',
        py: [70],
        tc: 80,
        y : [80]
    }]
}

/**
 * Creates a real `Contributors` store, `GridContainer`, `SavedViews`, `ViewportStateProvider`,
 * `MainContainerStateProvider`, and `MainContainerController` wired together just like the live Home view.
 * @param {Object} [options={}]
 * @param {Object} [options.storageAdapter]
 * @returns {Object}
 */
function createHomeControllerHarness({getByPath = () => Promise.resolve(''), storageAdapter = createMemoryStorage()} = {}) {
    const contributors = Neo.create(ContributorsStore, {
        autoLoad        : false,
        initialChunkSize: 0,
        proxy           : null
    });

    contributors.add(createTwoRowFixture());

    const savedViews = Neo.create(SavedViewsStore, {
        storageAdapter
    });

    let countryValue = null;
    const countryField = {
        name : 'countryCode',
        store: new Map([
            ['de', {code: 'de', name: 'germany'}],
            ['us', {code: 'us', name: 'united states'}]
        ]),
        getSubmitValue() {
            return countryValue
        },
        get value() {
            return countryValue
        },
        set value(next) {
            countryValue = next
        }
    };

    const makeTextField = name => ({
        name,
        value: null,
        getSubmitValue() {
            return this.value
        }
    });

    const makeRadio = mode => ({
        checked : mode === 'total',
        dataMode: mode,
        name    : 'dataMode'
    });

    const makeCheckBox = name => ({
        checked: false,
        name
    });

    const statusComponent = {
        cls   : [],
        hidden: true,
        text  : '',
        removeCls(name) {
            this.cls = this.cls.filter(item => item !== name)
        },
        set(values) {
            Object.assign(this, values)
        },
        toggleCls(name, add) {
            if (add) {
                if (!this.cls.includes(name)) this.cls.push(name)
            } else {
                this.removeCls(name)
            }
        }
    };

    const extraRefs = {
        'bio-field'               : makeTextField('bio'),
        'controls-tab-container'  : {on() {}, un() {}},
        'country-field'           : countryField,
        'data-mode-commits'       : makeRadio('commits'),
        'data-mode-private'       : makeRadio('private'),
        'data-mode-public'        : makeRadio('public'),
        'data-mode-total'         : makeRadio('total'),
        'hide-automation-checkbox': makeCheckBox('commitRatio'),
        'hireable-checkbox'       : makeCheckBox('isHireable'),
        'login-field'             : makeTextField('login'),
        'name-field'              : makeTextField('name'),
        'preset-name-field'       : makeTextField('presetName'),
        'saved-presets-list'      : {items: [], add(items) { this.items.push(...items) }, removeAll() { this.items = [] }},
        'saved-views-status'      : statusComponent,
        'views-json-field'        : makeTextField('viewsJson'),
        'views-json-panel'        : {hidden: true},
        'watchlist-only-checkbox' : makeCheckBox('watchlistOnly')
    };

    const prevGetByPath = Neo.Main?.getByPath;

    if (Neo.Main) {
        Neo.Main.getByPath = getByPath
    }

    const root = Neo.create(Container, {
        appName,
        height       : 240,
        stateProvider: {
            module: ViewportStateProvider,
            stores: {
                contributors,
                savedViews
            }
        },
        items: [{
            module       : Container,
            controller   : MainContainerController,
            flex         : 1,
            height       : 240,
            reference    : 'home-view',
            stateProvider: MainContainerStateProvider,
            items        : [{
                module   : GridContainer,
                bind     : {
                    dataMode: data => data.dataMode,
                    store   : 'stores.contributors'
                },
                height   : 200,
                reference: 'grid'
            }]
        }]
    });

    if (Neo.Main) {
        Neo.Main.getByPath = prevGetByPath
    }

    const view       = root.getReference('home-view'),
          grid       = view.getReference('grid'),
          controller = view.controller,
          origGetRef = controller.getReference.bind(controller);

    controller.getReference = ref => extraRefs[ref] || origGetRef(ref);

    return {
        contributors,
        controller,
        countryField,
        grid,
        refs         : {...extraRefs, grid},
        root,
        savedViews,
        stateProvider: view.stateProvider,
        storageAdapter,
        cleanup() {
            root.destroy();
            savedViews.destroy();
            contributors.destroy()
        }
    }
}

test.describe('DevIndex Watchlist & Saved Filter Presets', () => {
    let originalCanvas, originalGetAddon, patchedGetAddon;

    test.beforeEach(() => {
        originalCanvas    = Neo.worker.Canvas;
        Neo.worker.Canvas = {loadModule: async () => {}, unregisterCanvas() {}};
        patchedGetAddon   = false;

        if (Neo.currentWorker && typeof Neo.currentWorker.getAddon !== 'function') {
            originalGetAddon           = Neo.currentWorker.getAddon;
            patchedGetAddon            = true;
            Neo.currentWorker.getAddon = async () => ({
                register  : () => {},
                setConfigs: async () => {},
                show      : async () => true,
                unregister: () => {}
            })
        }
    });

    test.afterEach(() => {
        if (originalCanvas === undefined) {
            delete Neo.worker.Canvas
        } else {
            Neo.worker.Canvas = originalCanvas
        }

        if (patchedGetAddon && Neo.currentWorker) {
            if (originalGetAddon === undefined) {
                delete Neo.currentWorker.getAddon
            } else {
                Neo.currentWorker.getAddon = originalGetAddon
            }
        }
    });

    test('SavedViews normalizes, deduplicates, toggles, and persists watchlist logins across reloads', async () => {
        const storage = createMemoryStorage(),
              storeA  = Neo.create(SavedViewsStore, {storageAdapter: storage});

        try {
            expect(storeA.addBookmark('@Alice')).toBe(true);
            expect(storeA.addBookmark('  ALICE  ')).toBe(false);
            expect(storeA.addBookmark('Bob')).toBe(true);
            expect(storeA.watchlist).toEqual(['alice', 'bob']);
            expect(storeA.isBookmarked('ALICE')).toBe(true);
            expect(storeA.isBookmarked('charlie')).toBe(false);

            const toggledOff = storeA.toggleBookmark('Alice');
            expect(toggledOff).toEqual({
                bookmarked: false,
                login     : 'alice',
                watchlist : ['bob']
            });

            const toggledOn = storeA.toggleBookmark('@Charlie');
            expect(toggledOn).toEqual({
                bookmarked: true,
                login     : 'charlie',
                watchlist : ['bob', 'charlie']
            });
        } finally {
            storeA.destroy()
        }

        // Reload into a brand-new SavedViews instance sharing the same backing storage
        const storeB = Neo.create(SavedViewsStore, {storageAdapter: storage});

        try {
            const loaded = await storeB.loadFromStorage();

            expect(loaded).toBe(true);
            expect(storeB.isHydrated).toBe(true);
            expect(storeB.watchlist).toEqual(['bob', 'charlie']);
            expect(storeB.isBookmarked('BOB')).toBe(true);
            expect(storeB.isBookmarked('alice')).toBe(false)
        } finally {
            storeB.destroy()
        }
    });

    test('delayed boot storage hydration cannot overwrite newer local bookmark mutations', async () => {
        let resolveRead;
        const readPromise = new Promise(resolve => { resolveRead = resolve }),
              storage     = {
                  read : () => readPromise,
                  write: () => {}
              },
              store       = Neo.create(SavedViewsStore, {storageAdapter: storage});

        try {
            const hydration = store.loadFromStorage();

            // User bookmarks a developer while boot storage read is still in flight
            store.addBookmark('fresh-dev');

            resolveRead(JSON.stringify({
                presets  : [],
                version  : 1,
                watchlist: ['stale-dev']
            }));

            const loaded = await hydration;

            expect(loaded).toBe(false);
            expect(store.watchlist).toEqual(['fresh-dev'])
        } finally {
            store.destroy()
        }
    });

    test('Contributors lazy watchlist filter isolates bookmarked rows, handles empty watchlists, and cleans up on disable', () => {
        const contributors = Neo.create(ContributorsStore, {
            autoLoad: false,
            proxy   : null
        });

        contributors.add(createTwoRowFixture());

        try {
            // Inactive by default: zero extra filter registered
            expect(contributors.getFilter('watchlist')).toBeNull();
            expect(contributors.count).toBe(2);

            // Active with empty watchlist yields zero rows
            contributors.setWatchlistFilter(new Set());
            expect(contributors.count).toBe(0);

            // Adding a bookmarked login immediately narrows to that contributor and updates contextual rank
            contributors.setWatchlistFilter(new Set(['us-user']));
            expect(contributors.count).toBe(1);
            expect(contributors.getAt(0).login).toBe('us-user');
            expect(contributors.getAt(0).rank).toBe(1);

            // Disabling Watchlist Only removes the lazy filter and restores global rows and ranks
            contributors.setWatchlistFilter(null);
            expect(contributors.getFilter('watchlist')).toBeNull();
            expect(contributors.count).toBe(2);
            expect(contributors.getAt(0).login).toBe('de-user');
            expect(contributors.getAt(0).rank).toBe(1);
            expect(contributors.getAt(1).login).toBe('us-user');
            expect(contributors.getAt(1).rank).toBe(2)
        } finally {
            contributors.destroy()
        }
    });

    test('SavedViews preset save/delete and JSON export/import round-trip cleanly while rejecting malformed payloads atomically', async () => {
        const storage = createMemoryStorage(),
              storeA  = Neo.create(SavedViewsStore, {storageAdapter: storage});

        let exportedJson;

        try {
            storeA.addBookmark('de-user');

            const saved = storeA.savePreset({
                dataMode     : 'private',
                filters      : {countryCode: 'de', isHireable: true, watchlistOnly: true},
                name         : 'German Private Watchlist',
                sortDirection: 'desc',
                sortProperty : 'totalPrivateContributions'
            });

            expect(saved).toBeTruthy();
            expect(saved.id).toBe('german-private-watchlist');
            expect(saved.filters.countryCode).toBe('DE');
            expect(saved.filters.isHireable).toBe(true);
            expect(saved.filters.watchlistOnly).toBe(true);
            expect(saved.dataMode).toBe('private');
            expect(saved.sortDirection).toBe('DESC');

            exportedJson = storeA.exportJSON();

            // Malformed inputs must fail cleanly without altering existing presets or watchlist
            const invalidPayloads = [
                '',
                '{not valid json',
                '[]',
                '{"version": 99, "presets": []}',
                '{"version": 1}',
                '{"version": 1, "watchlist": "not-an-array"}',
                '{"version": 1, "watchlist": ["ok", 42]}',
                '{"version": 1, "presets": "not-an-array"}',
                '{"version": 1, "presets": [{"name": ""}]}',
                '{"version": 1, "presets": [{"name": "Bad Mode", "dataMode": "invalid"}]}',
                '{"version": 1, "presets": [{"name": "Bad Dir", "sortDirection": "SIDEWAYS"}]}',
                '{"version": 1, "presets": [{"name": "Bad Filters", "filters": []}]}'
            ];

            for (const bad of invalidPayloads) {
                const res = storeA.importJSON(bad);

                expect(res.ok, `should reject: ${bad}`).toBe(false);
                expect(res.error).toBeTruthy();
                expect(storeA.count).toBe(1);
                expect(storeA.watchlist).toEqual(['de-user'])
            }

            // Delete removes preset cleanly
            expect(storeA.deletePreset(saved.id)).toBe(true);
            expect(storeA.count).toBe(0);
            expect(storeA.deletePreset('missing-id')).toBe(false)
        } finally {
            storeA.destroy()
        }

        // Import exported JSON into an isolated store
        const storeB = Neo.create(SavedViewsStore, {storageAdapter: createMemoryStorage()});

        try {
            const importRes = storeB.importJSON(exportedJson);

            expect(importRes).toEqual({
                error            : null,
                importedPresets  : 1,
                importedWatchlist: 1,
                ok               : true
            });
            expect(storeB.watchlist).toEqual(['de-user']);
            expect(storeB.count).toBe(1);
            expect(storeB.getAt(0).name).toBe('German Private Watchlist');
            expect(storeB.getAt(0).dataMode).toBe('private');
            expect(storeB.getAt(0).sortProperty).toBe('totalPrivateContributions')
        } finally {
            storeB.destroy()
        }
    });

    test('delayed earlier onFilterChange cannot overwrite a later deliberate preset across control, Store filter, and visible row', async () => {
        const harness = createHomeControllerHarness();
        let releaseDelayedFilter;

        try {
            // Hold the first onFilterChange at its timeout(5) pause after reading DE
            harness.controller.timeout = () => new Promise(resolve => {
                releaseDelayedFilter = resolve
            });

            harness.countryField.value = 'de';
            const firstCall = harness.controller.onFilterChange({
                component: harness.countryField,
                value    : 'de'
            });

            expect(typeof releaseDelayedFilter).toBe('function');

            // Apply a deliberate US preset while the earlier DE filter is still pending
            harness.controller.applyPreset({
                dataMode     : 'total',
                filters      : {countryCode: 'US'},
                id           : 'us-view',
                name         : 'US View',
                sortDirection: 'DESC',
                sortProperty : 'totalContributions'
            });

            expect(harness.countryField.value).toBe('us');
            expect(harness.contributors.getFilter('countryCode').value).toBe('US');
            expect(harness.contributors.count).toBe(1);
            expect(harness.contributors.getAt(0).login).toBe('us-user');

            // Release the delayed earlier DE call and verify the later preset still wins everywhere
            releaseDelayedFilter();
            await firstCall;

            expect(harness.countryField.value).toBe('us');
            expect(harness.contributors.getFilter('countryCode').value).toBe('US');
            expect(harness.contributors.count).toBe(1);
            expect(harness.contributors.getAt(0).login).toBe('us-user');
            expect(harness.grid.isLoading).toBe(false)
        } finally {
            harness.cleanup()
        }
    });

    test('delayed earlier onFilterChange cannot overwrite a later interactive onFilterChange on the same field', async () => {
        const harness = createHomeControllerHarness();
        let releaseFirstCall;

        try {
            harness.controller.timeout = () => new Promise(resolve => {
                releaseFirstCall = resolve
            });

            // Start DE filter and pause at timeout(5)
            harness.countryField.value = 'de';
            const firstCall = harness.controller.onFilterChange({
                component: harness.countryField,
                value    : 'de'
            });

            // Apply US through the same handler while firstCall is still suspended
            harness.countryField.value = 'us';
            await harness.controller.onFilterChange({
                component: harness.countryField,
                value    : 'us'
            });

            expect(harness.countryField.value).toBe('us');
            expect(harness.contributors.getFilter('countryCode').value).toBe('US');
            expect(harness.contributors.getAt(0).login).toBe('us-user');

            // Release delayed DE call -> must be ignored
            releaseFirstCall();
            await firstCall;

            expect(harness.countryField.value).toBe('us');
            expect(harness.contributors.getFilter('countryCode').value).toBe('US');
            expect(harness.contributors.count).toBe(1);
            expect(harness.contributors.getAt(0).login).toBe('us-user')
        } finally {
            harness.cleanup()
        }
    });

    test('delayed startup location.search read cannot overwrite a deliberate preset applied before URL hydration resolves', async () => {
        let resolveUrlRead;
        const harness = createHomeControllerHarness({
            getByPath: () => new Promise(resolve => {
                resolveUrlRead = resolve
            })
        });

        try {
            expect(typeof resolveUrlRead).toBe('function');

            // User deliberately applies an unfiltered Private Descending preset before startup URL read settles
            harness.controller.applyPreset({
                dataMode     : 'private',
                filters      : {countryCode: null},
                id           : 'private-leaders',
                name         : 'Private Leaders',
                sortDirection: 'DESC',
                sortProperty : 'totalPrivateContributions'
            });

            // Now the delayed ?country=de startup URL read settles
            resolveUrlRead('?country=de');
            await Promise.resolve();
            await Promise.resolve();

            // Control, Store filter, dataMode, and visible leading row all agree with the deliberate preset
            expect(harness.countryField.value).toBeNull();
            expect(harness.contributors.getFilter('countryCode').value).toBeNull();
            expect(harness.grid.dataMode).toBe('private');
            expect(harness.contributors.count).toBe(2);
            expect(harness.contributors.getAt(0).login).toBe('us-user')
        } finally {
            harness.cleanup()
        }
    });

    test('round-tripping a private descending preset through JSON restores dataMode, sort column, direction, and leading row order atomically', () => {
        const harness = createHomeControllerHarness();

        try {
            // Baseline Total Contributions DESC: de-user (100) leads us-user (80)
            expect(harness.grid.dataMode).toBe('total');
            expect(harness.contributors.sorters[0].property).toBe('totalContributions');
            expect(harness.contributors.sorters[0].direction).toBe('DESC');
            expect(harness.contributors.getAt(0).login).toBe('de-user');
            expect(harness.contributors.getAt(1).login).toBe('us-user');

            // Switch to Private mode: sorter remaps to totalPrivateContributions DESC and us-user (70) leads de-user (20)
            harness.controller.onDataModeChange({component: {dataMode: 'private'}, value: true});
            expect(harness.grid.dataMode).toBe('private');
            expect(harness.contributors.sorters[0].property).toBe('totalPrivateContributions');
            expect(harness.contributors.sorters[0].direction).toBe('DESC');
            expect(harness.contributors.getAt(0).login).toBe('us-user');
            expect(harness.contributors.getAt(1).login).toBe('de-user');

            // Save the private descending preset and serialize to JSON
            const saved = harness.controller.saveCurrentView('Private Leaders');
            expect(saved).toBeTruthy();

            const json = harness.savedViews.exportJSON();

            // Switch completely away: Total mode, country filtered to DE, sorted ASC by login
            harness.controller.applyPreset({
                dataMode     : 'total',
                filters      : {countryCode: 'DE'},
                id           : 'temp-de',
                name         : 'Temp DE',
                sortDirection: 'ASC',
                sortProperty : 'login'
            });

            expect(harness.grid.dataMode).toBe('total');
            expect(harness.contributors.sorters[0].property).toBe('login');
            expect(harness.contributors.sorters[0].direction).toBe('ASC');
            expect(harness.contributors.count).toBe(1);
            expect(harness.contributors.getAt(0).login).toBe('de-user');

            // Re-import the exported JSON into a clean store state and reapply Private Leaders
            const importResult = harness.savedViews.importJSON(json, {replace: true});
            expect(importResult.ok).toBe(true);

            const restored = harness.savedViews.getPreset('private-leaders');
            expect(restored).toBeTruthy();

            harness.controller.applyPreset(restored);

            // Verify mode, column, direction, controls, and actual row order together
            const totalColumn = harness.grid.columns.items.find(col => col.text === 'Total');

            expect(harness.grid.dataMode).toBe('private');
            expect(harness.stateProvider.getData('dataMode')).toBe('private');
            expect(harness.refs['data-mode-private'].checked).toBe(true);
            expect(harness.countryField.value).toBeNull();
            expect(harness.contributors.getFilter('countryCode').value).toBeNull();
            expect(harness.contributors.sorters[0].property).toBe('totalPrivateContributions');
            expect(harness.contributors.sorters[0].direction).toBe('DESC');
            expect(totalColumn?.dataField).toBe('totalPrivateContributions');
            expect(harness.contributors.count).toBe(2);
            expect(harness.contributors.getAt(0).login).toBe('us-user');
            expect(harness.contributors.getAt(1).login).toBe('de-user')
        } finally {
            harness.cleanup()
        }
    });

    test('ProfileContainer bookmark toggle updates aria-pressed, accessible label, and works across inline and popped-out views', () => {
        const storage = createMemoryStorage(),
              root    = Neo.create(Container, {
                  appName,
                  stateProvider: {
                      module: ViewportStateProvider,
                      stores: {
                          savedViews: {
                              module: SavedViewsStore,
                              storageAdapter: storage
                          }
                      }
                  },
                  items: [{
                      module   : ProfileContainer,
                      reference: 'profile'
                  }]
              }),
              profile    = root.getReference('profile'),
              savedViews = root.stateProvider.getStore('savedViews'),
              watchBtn   = profile.profileContent.getReference('profile-watchlist-button');

        savedViews.on('watchlistChange', ({watchlist}) => {
            root.stateProvider.setData('watchlistLogins', watchlist)
        });

        try {
            // Disabled with pressed=false before a contributor is selected
            expect(watchBtn.disabled).toBe(true);
            expect(watchBtn.pressed).toBe(false);
            expect(watchBtn.vdom['aria-pressed']).toBe('false');

            // Select contributor inline
            profile.updateRecord({bio: 'Core contributor', login: 'Us-User', name: 'US Dev'});

            expect(watchBtn.disabled).toBe(false);
            expect(watchBtn.pressed).toBe(false);
            expect(watchBtn.text).toBe('Bookmark');
            expect(watchBtn.ariaLabel).toBe('Bookmark @Us-User to watchlist');

            // Click Bookmark -> toggles state and persists normalized login
            profile.onWatchlistButtonClick();

            expect(savedViews.watchlist).toEqual(['us-user']);
            expect(watchBtn.pressed).toBe(true);
            expect(watchBtn.vdom['aria-pressed']).toBe('true');
            expect(watchBtn.text).toBe('Bookmarked');
            expect(watchBtn.ariaLabel).toBe('Remove @Us-User from watchlist');

            // Simulate detached pop-out mode and unbookmark the same contributor
            profile.isPoppedOut = true;
            profile.onWatchlistButtonClick();

            expect(savedViews.watchlist).toEqual([]);
            expect(watchBtn.pressed).toBe(false);
            expect(watchBtn.vdom['aria-pressed']).toBe('false');
            expect(watchBtn.text).toBe('Bookmark');
            expect(watchBtn.ariaLabel).toBe('Bookmark @Us-User to watchlist')
        } finally {
            root.destroy()
        }
    });
});
