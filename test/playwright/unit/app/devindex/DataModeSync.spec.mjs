import {setup} from '../../../setup.mjs';

const appName = 'DevIndexDataModeSyncTest';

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
import MainContainer              from '../../../../../apps/devindex/view/home/MainContainer.mjs';
import MainContainerController    from '../../../../../apps/devindex/view/home/MainContainerController.mjs';
import MainContainerStateProvider from '../../../../../apps/devindex/view/home/MainContainerStateProvider.mjs';
import StatusToolbar              from '../../../../../apps/devindex/view/home/StatusToolbar.mjs';
import ViewportStateProvider      from '../../../../../apps/devindex/view/ViewportStateProvider.mjs';

class TestDataModeController extends MainContainerController {
    static config = {
        className: 'Test.Unit.DevIndex.DataModeController'
    }

    onComponentConstructed() {}

    onGridIsScrollingChange() {}
}

TestDataModeController = Neo.setupClass(TestDataModeController);

/**
 * Drains all pending VDOM flights on the View and its bodies.
 * @param {Neo.grid.Container} grid
 */
async function settleGrid(grid) {
    await expect.poll(() => Boolean(
        grid.view.isVdomUpdating || grid.view.needsVdomUpdate ||
        grid.view.bodies.some(body => body.isVdomUpdating || body.needsVdomUpdate)
    )).toBe(false)
}

/**
 * Builds a mounted home-view slice mirroring MainContainer's StateProvider + GridContainer + StatusToolbar wiring.
 * @returns {Promise<{grid: Neo.grid.Container, root: Neo.container.Base, statusToolbar: Neo.grid.footer.Toolbar, store: Neo.data.Store, view: Neo.container.Base}>}
 */
async function createHomeSlice() {
    const store = Neo.create(ContributorsStore, {
        autoLoad        : false,
        initialChunkSize: 0,
        proxy           : null
    });

    // Two contributors spanning 2024..2026 with distinct total, public, private, and commit totals:
    // dev1: total=1000 (y=[400,300,300]), private=120 (py=[50,40,30]), public=880, commits=360 (cy=[150,110,100])
    // dev2: total=500  (y=[200,200,100]), private=80  (py=[30,30,20]), public=420, commits=190 (cy=[80,70,40])
    // Sums: total=1500, public=1300, private=200, commits=550
    store.add([{
        cc: 'DE',
        cy: [150, 110, 100],
        fy: 2024,
        l : 'dev1',
        lu: '2026-12-01T00:00:00Z',
        py: [50, 40, 30],
        tc: 1000,
        y : [400, 300, 300]
    }, {
        cc: 'US',
        cy: [80, 70, 40],
        fy: 2024,
        l : 'dev2',
        lu: '2026-12-01T00:00:00Z',
        py: [30, 30, 20],
        tc: 500,
        y : [200, 200, 100]
    }]);

    const root = Neo.create(Container, {
        appName,
        height       : 240,
        stateProvider: ViewportStateProvider,
        items        : [{
            module       : Container,
            controller   : TestDataModeController,
            flex         : 1,
            height       : 240,
            reference    : 'home-view',
            stateProvider: {
                module: MainContainerStateProvider,
                stores: {
                    contributors: store
                }
            },
            items: [{
                module   : GridContainer,
                bind     : {
                    dataMode: data => data.dataMode,
                    store   : 'stores.contributors'
                },
                height   : 200,
                reference: 'grid'
            }, {
                module   : StatusToolbar,
                bind     : {
                    dataMode: data => data.dataMode,
                    store   : 'stores.contributors'
                },
                flex     : 'none',
                reference: 'status-toolbar'
            }]
        }]
    });

    const view          = root.getReference('home-view'),
          grid          = view.getReference('grid'),
          statusToolbar = view.getReference('status-toolbar');

    await root.initVnode();
    root.mounted = true;

    const colPos = grid.columns.items.map((col, index) => ({
        dataField: col.dataField,
        width    : 100,
        x        : index * 100
    }));

    grid.body.columnPositions.clear();
    grid.body.columnPositions.add(colPos);

    grid.body.set({
        containerWidth: 1920,
        mountedColumns: [0, colPos.length - 1]
    });

    grid.view.availableHeight = 200;
    await settleGrid(grid);

    return {grid, root, statusToolbar, store, view}
}

test.describe('DevIndex dataMode sync (StatusToolbar + Sparkline usePulse binding)', () => {
    let originalCanvas;

    test.beforeEach(() => {
        originalCanvas    = Neo.worker.Canvas;
        Neo.worker.Canvas = {loadModule: async () => {}, unregisterCanvas() {}}
    });

    test.afterEach(() => {
        if (originalCanvas === undefined) {
            delete Neo.worker.Canvas
        } else {
            Neo.worker.Canvas = originalCanvas
        }
    });

    test('MainContainer binds dataMode on both GridContainer and StatusToolbar from MainContainerStateProvider', () => {
        const wrapper       = MainContainer.config.items.find(item => item.reference === 'grid-wrapper'),
              gridCfg       = wrapper.items.find(item => item.module === GridContainer),
              toolbarCfg    = wrapper.items.find(item => item.module === StatusToolbar);

        expect(MainContainerStateProvider.config.data.dataMode).toBe('total');
        expect(typeof gridCfg.bind.dataMode).toBe('function');
        expect(typeof toolbarCfg.bind.dataMode).toBe('function');
        expect(gridCfg.bind.dataMode({dataMode: 'public'})).toBe('public');
        expect(toolbarCfg.bind.dataMode({dataMode: 'public'})).toBe('public')
    });

    test('StatusToolbar updates dataMode and summary label whenever dataMode changes', async () => {
        const {grid, root, statusToolbar, store, view} = await createHomeSlice(),
              fmt                                      = new Intl.NumberFormat();

        try {
            statusToolbar.updateLabels();
            expect(statusToolbar.dataMode).toBe('total');
            expect(statusToolbar.getReference('total-contributions-label').text).toBe(`Total Contributions: ${fmt.format(1500)}`);
            expect(statusToolbar.getReference('count-rows-label').text).toBe('Visible Rows: 2');

            for (const [mode, label, expectedSum] of [
                ['public',  'Public Contributions',  1300],
                ['private', 'Private Contributions', 200],
                ['commits', 'Total Commits',         550],
                ['total',   'Total Contributions',   1500]
            ]) {
                view.controller.onDataModeChange({component: {dataMode: mode}, value: true});
                await settleGrid(grid);

                expect(grid.dataMode, `grid mode for ${mode}`).toBe(mode);
                expect(statusToolbar.dataMode, `toolbar mode for ${mode}`).toBe(mode);
                expect(
                    statusToolbar.getReference('total-contributions-label').text,
                    `toolbar label for ${mode}`
                ).toBe(`${label}: ${fmt.format(expectedSum)}`)
            }
        } finally {
            root.destroy();
            store.destroy()
        }
    });

    test('Activity Sparkline column preserves bind.usePulse across every dataMode change', async () => {
        const {grid, root, store} = await createHomeSlice();

        try {
            const activityCol = grid.columns.items.find(col => col.dataField === 'activity'),
                  record      = store.getAt(0),
                  endYear     = new Date().getFullYear(),
                  yearIndex   = year => year - 2010;

            expect(activityCol).toBeTruthy();

            const initialCfg = activityCol.component({record});
            expect(typeof initialCfg.bind?.usePulse).toBe('function');
            expect(initialCfg.bind.usePulse({animateGridVisuals: true})).toBe(true);
            expect(initialCfg.bind.usePulse({animateGridVisuals: false})).toBe(false);
            expect(initialCfg.values.length).toBe(endYear - 2010 + 1);
            expect(initialCfg.values[yearIndex(2024)]).toBe(400);

            for (const [mode, expected2024] of [
                ['public',  350],
                ['private', 50],
                ['commits', 150],
                ['total',   400]
            ]) {
                grid.dataMode = mode;
                await settleGrid(grid);

                const cfg = activityCol.component({record});

                expect(typeof cfg.bind?.usePulse, `${mode}: bind.usePulse remains a function`).toBe('function');
                expect(cfg.bind.usePulse({animateGridVisuals: true}), `${mode}: true propagates`).toBe(true);
                expect(cfg.bind.usePulse({animateGridVisuals: false}), `${mode}: false propagates`).toBe(false);
                expect(cfg.values[yearIndex(2024)], `${mode}: 2024 sparkline value`).toBe(expected2024)
            }

            // Instantiate a fresh pooled sparkline cell AFTER a dataMode switch and verify live StateProvider reactivity
            grid.dataMode = 'public';
            await settleGrid(grid);

            const freshCell = activityCol.cellRenderer({
                column       : activityCol,
                columnIndex  : 0,
                dataField    : 'activity',
                gridContainer: grid,
                record,
                row          : grid.body.items[0],
                rowIndex     : 0,
                store
            });

            try {
                expect(freshCell.usePulse).toBe(true);
                root.stateProvider.setData({animateGridVisuals: false});
                expect(freshCell.usePulse).toBe(false);
                root.stateProvider.setData({animateGridVisuals: true});
                expect(freshCell.usePulse).toBe(true)
            } finally {
                freshCell.destroy()
            }
        } finally {
            root.destroy();
            store.destroy()
        }
    });

    test('StatusToolbar renders the offline list date strictly for the flagged window and clears when online', () => {
        const
            previousConfig = Neo.config.offlineDataWindows,
            previousWorker = Neo.currentWorker,
            listeners      = [];

        try {
            Neo.currentWorker = {
                ...previousWorker,
                insertThemeFiles() {},
                on(event, fn, scope) {
                    listeners.push({event, fn, scope})
                },
                un(event, fn, scope) {
                    const idx = listeners.findIndex(item => item.event === event && item.fn === fn && item.scope === scope);

                    idx >= 0 && listeners.splice(idx, 1)
                }
            };
            Neo.config.offlineDataWindows = {
                'win-1': {date: 'Fri, 01 Jan 2027 06:00:00 GMT', offline: true}
            };

            const
                toolbarA = Neo.create(StatusToolbar, {appName, windowId: 'win-1'}),
                toolbarB = Neo.create(StatusToolbar, {appName, windowId: 'win-2'}),
                labelA   = toolbarA.getReference('offline-data-label'),
                labelB   = toolbarB.getReference('offline-data-label');

            expect(labelA.vdom.role).toBe('status');
            expect(labelA.vdom['aria-live']).toBe('polite');
            expect(labelA.text).toBe('Offline, list of 1 January');
            expect(labelB.text).toBe('');

            Neo.config.offlineDataWindows['win-2'] = {date: null, offline: true};
            listeners.forEach(({fn, scope}) => fn.call(scope, {offlineDataWindows: Neo.config.offlineDataWindows}));
            expect(labelB.text).toBe('Offline, cached list');

            Neo.config.offlineDataWindows['win-1'] = null;
            listeners.forEach(({fn, scope}) => fn.call(scope, {offlineDataWindows: Neo.config.offlineDataWindows}));
            expect(labelA.text).toBe('');

            toolbarA.destroy();
            toolbarB.destroy();
            expect(listeners).toHaveLength(0)
        } finally {
            Neo.currentWorker             = previousWorker;
            Neo.config.offlineDataWindows = previousConfig
        }
    });
});
