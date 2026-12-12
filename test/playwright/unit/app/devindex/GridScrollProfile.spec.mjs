import {setup} from '../../../setup.mjs';

const appName = 'DevIndexScrollProfileTest';

setup({
    appConfig: {
        name             : appName,
        isMounted        : () => true, // Mock "Main Thread" mounted state
        vnodeInitialising: false
    },
    neoConfig: {
        allowVdomUpdatesInTests: true,
        unitTestMode           : true,
        useDomApiRenderer      : true
    }
});

import {test, expect}     from '@playwright/test';
import fs                 from 'fs';
import path               from 'path';
import Neo                from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import * as core          from '../../../../../node_modules/neo.mjs/src/core/_export.mjs'; // <--- AUGMENT NEO NAMESPACE
import ComponentController from '../../../../../node_modules/neo.mjs/src/controller/Component.mjs';
import ComponentManager   from '../../../../../node_modules/neo.mjs/src/manager/Component.mjs';
import InstanceManager    from '../../../../../node_modules/neo.mjs/src/manager/Instance.mjs';
import DomApiVnodeCreator from '../../../../../node_modules/neo.mjs/src/vdom/util/DomApiVnodeCreator.mjs'; // <--- RENDERER
import VdomHelper         from '../../../../../node_modules/neo.mjs/src/vdom/Helper.mjs'; // <--- ENGINE
import ContributorsStore  from '../../../../../apps/devindex/store/Contributors.mjs';
import GridContainer      from '../../../../../apps/devindex/view/home/GridContainer.mjs';

class MockController extends ComponentController {
    static config = {
        className: 'DevIndexScrollProfileTest.MockController'
    }
    onGridIsScrollingChange() {}
}
MockController = Neo.setupClass(MockController);

test.describe.serial('DevIndex Grid Scroll Profile', () => {
    let originalCanvas;

    test.beforeEach(async () => {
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

    test('Profile massive VDOM delta on scroll (syncVnodeTree)', async () => {
        // 1. Initialize Store with 50k users (same as StoreFilterProfile.spec.mjs)
        const store = Neo.create(ContributorsStore, {
            autoLoad: false,
            proxy   : null
        });

        // Manually load the JSONL file
        const filePath    = path.join(process.cwd(), 'apps/devindex/resources/data/users.jsonl');
        const fileContent = fs.readFileSync(filePath, 'utf-8');

        const data  = [];
        const lines = fileContent.split(/\r?\n/);
        for (const line of lines) {
            if (line.trim()) {
                data.push(JSON.parse(line));
            }
        }
        store.add(data);
        expect(store.count).toBe(data.length);

        // 2. Initialize the Grid Container
        const grid = Neo.create(GridContainer, {
            appName,
            controller: MockController,
            height: 1000, // Large height to force many rows to render
            store
        });

        // 3. Initial Render
        await grid.initVnode();
        grid.mounted = true;

        // Horizontal column window stays on gridBody; vertical row window lives on grid.view
        const gridBody = grid.body,
              gridView = grid.view;

        // Manually setup column positions (normally done by HeaderToolbar)
        const colPos = grid.columns.items.map((col, index) => ({
            dataField: col.dataField,
            width    : 100,
            x        : index * 100
        }));

        gridBody.columnPositions.clear();
        gridBody.columnPositions.add(colPos);

        gridBody.set({
            containerWidth: 1920,
            mountedColumns: [0, colPos.length - 1]
        });

        // Setting availableHeight on grid.view allows vertical buffer calculation in unit test mode
        gridView.availableHeight = 2000;

        // 4. Wait for the initial VDOM generation to settle
        await grid.timeout(50);
        await gridView.promiseUpdate();

        // At this point, the grid has rendered the first ~40-50 rows.
        // Simulate a large vertical scroll jump via grid.view.syncBodies(), which updates
        // scrollTop/startIndex/mountedRows and recycles every pooled row in one View flush,
        // exercising the full VDOM diff and syncVnodeTree() path.
        expect(gridBody.items.length).toBeGreaterThan(40);
        expect(gridView.mountedRows[0]).toBe(0);

        const start = performance.now();

        // Trigger vertical window sync and VDOM generation for the new scroll position
        gridView.syncBodies(50000);

        // Wait for the complete VDOM update cycle (including executeVdomUpdate -> resolveVdomUpdate -> syncVnodeTree)
        await gridView.promiseUpdate();

        const duration = performance.now() - start;

        expect(gridView.startIndex).toBe(1000);
        expect(gridView.mountedRows[0]).toBe(999);
        expect(gridBody.items.some(row => row.rowIndex === 1000)).toBe(true);

        // Currently, without the optimization, this might take >500ms or even >1000ms.
        // We expect it to drop drastically (e.g. < 200ms or less) with the Map fix.
        expect(duration).toBeLessThan(200);

        grid.destroy();
        store.destroy();
    });
});
