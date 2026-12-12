import {setup} from '../../../setup.mjs';

const appName = 'DevIndexGridViewWindowTest';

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

import {test, expect}         from '@playwright/test';
import Neo                    from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import * as core              from '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import Container              from '../../../../../node_modules/neo.mjs/src/container/Base.mjs';
import DomApiVnodeCreator     from '../../../../../node_modules/neo.mjs/src/vdom/util/DomApiVnodeCreator.mjs';
import Store                  from '../../../../../node_modules/neo.mjs/src/data/Store.mjs';
import VdomHelper             from '../../../../../node_modules/neo.mjs/src/vdom/Helper.mjs';
import ContributorsStore      from '../../../../../apps/devindex/store/Contributors.mjs';
import GridContainer          from '../../../../../apps/devindex/view/home/GridContainer.mjs';
import MainContainerController from '../../../../../apps/devindex/view/home/MainContainerController.mjs';

class TestGridViewWindowController extends MainContainerController {
    static config = {
        className: 'Test.Unit.DevIndex.GridViewWindowController'
    }

    onComponentConstructed() {}

    onGridIsScrollingChange() {}
}

TestGridViewWindowController = Neo.setupClass(TestGridViewWindowController);

/**
 * Finds the rendered cell text inside a row's vnode for a given dataField.
 * @param {Neo.grid.Row} row
 * @param {String}       field
 * @returns {String|undefined}
 */
function vnodeCellText(row, field) {
    const cell = row?.vnode?.childNodes?.find(node => node.attributes?.['data-field'] === field);

    return cell?.innerHTML ?? cell?.textContent ?? cell?.childNodes?.[0]?.textContent
}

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
 * Builds a mounted DevIndex GridContainer wrapped in a Container using MainContainerController.
 * @param {Number} [count=25]
 * @param {Number} [availableHeight=200]
 * @returns {Promise<{grid: Neo.grid.Container, store: Neo.data.Store, wrapper: Neo.container.Base}>}
 */
async function createDevIndexGrid(count=25, availableHeight=200) {
    const store = Neo.create(ContributorsStore, {
        autoLoad        : false,
        initialChunkSize: 0,
        proxy           : null
    });

    const data = Array.from({length: count}, (_, index) => ({
        cc: 'DE',
        cy: [100 + index, 50, 25],
        fy: 2024,
        l : `dev${index + 1}`,
        lu: '2026-12-01T00:00:00Z',
        py: [20, 10, 5],
        tc: 1000 - index * 10,
        y : [400, 300, 300 - index * 10]
    }));

    store.add(data);

    const wrapper = Neo.create(Container, {
        appName,
        controller: TestGridViewWindowController,
        height    : availableHeight,
        items     : [{
            module   : GridContainer,
            height   : availableHeight,
            reference: 'grid',
            store
        }]
    });

    const grid = wrapper.getReference('grid');

    await wrapper.initVnode();
    wrapper.mounted = true;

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

    grid.view.availableHeight = availableHeight;
    await settleGrid(grid);

    return {grid, store, wrapper}
}

test.describe('DevIndex Grid View-Owned Row Window', () => {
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

    test('AC-1: switching dataMode repaints cells via grid.repaintCells() without throwing', async () => {
        const {grid, store, wrapper} = await createDevIndexGrid(10, 200);

        try {
            expect(grid.view.bufferRowRange).toBe(1);
            expect(grid.body.items.length).toBeGreaterThan(0);

            const firstRow = grid.body.items[0];
            expect(firstRow.record.login).toBe('dev1');
            expect(vnodeCellText(firstRow, 'totalContributions')).toBe(new Intl.NumberFormat().format(1000));

            grid.dataMode = 'commits';
            await settleGrid(grid);

            const totalCol = grid.columns.items.find(col => col.text === 'Total');
            expect(totalCol.dataField).toBe('totalCommits');
            // Active DESC sorter switches from totalContributions to totalCommits (dev10 has highest commits: 109+50+25=184)
            expect(firstRow.record.login).toBe('dev10');
            expect(vnodeCellText(firstRow, 'totalCommits')).toBe(new Intl.NumberFormat().format(184))
        } finally {
            wrapper.destroy();
            store.destroy()
        }
    });

    test('AC-2: MainContainerController.onBufferRowRangeChange updates grid.view.bufferRowRange and live row pool', async () => {
        const {grid, store, wrapper} = await createDevIndexGrid(30, 200);

        try {
            // Scroll to middle so expanding bufferRowRange adds rows both above and below the viewport
            grid.view.syncBodies(500);
            await settleGrid(grid);

            const {availableRows}    = grid.view,
                  initialPoolSize    = grid.body.items.length,
                  initialMountedSpan = grid.view.mountedRows[1] - grid.view.mountedRows[0];

            expect(grid.view.bufferRowRange).toBe(1);
            expect(initialMountedSpan).toBe(availableRows + 2);

            wrapper.controller.onBufferRowRangeChange({oldValue: '1', value: '5'});
            await settleGrid(grid);

            expect(grid.view.bufferRowRange).toBe(5);
            expect(grid.view.mountedRows[1] - grid.view.mountedRows[0]).toBe(availableRows + 10);
            expect(grid.body.items.length).toBeGreaterThan(initialPoolSize);

            // ComboBox emits real Neo.data.Record instances as well as string values; shrinking updates mountedRows cleanly
            const rangeStore = Neo.create(Store, {
                data : [{id: '2'}],
                model: {fields: [{name: 'id', type: 'String'}]}
            });

            try {
                wrapper.controller.onBufferRowRangeChange({oldValue: '5', value: rangeStore.getAt(0)});
                await settleGrid(grid);

                expect(grid.view.bufferRowRange).toBe(2);
                expect(grid.view.mountedRows[1] - grid.view.mountedRows[0]).toBe(availableRows + 4)
            } finally {
                rangeStore.destroy()
            }
        } finally {
            wrapper.destroy();
            store.destroy()
        }
    });
});
