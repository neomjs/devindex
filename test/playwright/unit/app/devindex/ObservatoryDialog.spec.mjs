import {setup} from '../../../setup.mjs';

const appName = 'DevIndexObservatoryDialogTest';

setup({
    appConfig: {
        name: appName
    }
});

import {test, expect} from '@playwright/test';
import Neo            from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import * as core      from '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import Button         from '../../../../../node_modules/neo.mjs/src/button/Base.mjs';
import ContributorsStore from '../../../../../apps/devindex/store/Contributors.mjs';
import ObservatoryDialog from '../../../../../apps/devindex/view/home/ObservatoryDialog.mjs';
import StatusToolbar     from '../../../../../apps/devindex/view/home/StatusToolbar.mjs';

const originalFetch = globalThis.fetch;

/**
 * @summary Restores the real fetch and destroys a test-created contributor store.
 * @param {Neo.data.Store} [store]
 */
function cleanup(store) {
    globalThis.fetch = originalFetch;
    store?.destroy?.()
}

/**
 * @summary Waits for the dialog's async manifest/threshold fetch to settle.
 * @param {Neo.dialog.Base} dialog
 */
async function settleDialog(dialog) {
    await expect.poll(() => dialog.getReference('indexed-count-label')?.text !== 'Loading...').toBe(true)
}

test.describe('DevIndex Index Health & Transparency dialog', () => {
    test.afterEach(() => {
        globalThis.fetch = originalFetch
    });

    test('renders manifest metrics and direct opt-in, opt-out and learn links', async () => {
        globalThis.fetch = async url => {
            if (String(url).endsWith('manifest.json')) {
                return {
                    ok  : true,
                    json: async () => ({
                        schemaVersion: 1,
                        generatedAt  : '2026-12-28T00:00:00.000Z',
                        sha256       : 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
                        byteLength   : 123,
                        userCount    : 50000,
                        rankCutoffTc : 5907
                    })
                }
            }

            return {ok: false, json: async () => null}
        };

        const dialog = Neo.create(ObservatoryDialog, {
            appName   : appName,
            draggable : false,
            modal     : false,
            resizable : false
        });

        try {
            await settleDialog(dialog);

            expect(dialog.getReference('indexed-count-label').text).toBe('50,000 / 50,000');
            expect(dialog.getReference('entry-bar-label').text).toBe('5,907');
            expect(dialog.getReference('updated-label').text).toBe('2026-12-28 00:00:00 UTC');
            expect(dialog.getReference('digest-label').text).toBe('abcdef012345...');
            expect(dialog.getReference('source-label').text).toBe('Source: published manifest.json');

            expect(dialog.getReference('methodology-button').route).toBe('/learn/Methodology');
            expect(dialog.getReference('manifesto-button').route).toBe('/learn/EthicalManifesto');
            expect(dialog.getReference('opt-in-button').url).toBe('https://github.com/neomjs/devindex-opt-in');
            expect(dialog.getReference('opt-out-button').url).toBe('https://github.com/neomjs/devindex-opt-out')
        } finally {
            dialog.destroy(true, true)
        }
    });

    test('falls back to the live contributor store and threshold.json when manifest.json is missing', async () => {
        const store = Neo.create(ContributorsStore, {
            autoLoad        : false,
            initialChunkSize: 0,
            proxy           : null
        });

        store.add([{
            lu: '2026-12-20T12:30:00Z',
            l : 'ada',
            tc: 7000
        }, {
            lu: '2026-12-27T08:15:00Z',
            l : 'grace',
            tc: 5907
        }]);

        globalThis.fetch = async url => {
            if (String(url).endsWith('threshold.json')) {
                return {ok: true, json: async () => ({tc: 5907})}
            }

            return {ok: false, json: async () => null}
        };

        const dialog = Neo.create(ObservatoryDialog, {
            appName   : appName,
            draggable : false,
            modal     : false,
            resizable : false,
            store
        });

        try {
            await settleDialog(dialog);

            expect(dialog.getReference('indexed-count-label').text).toBe('2 / 50,000');
            expect(dialog.getReference('entry-bar-label').text).toBe('5,907');
            expect(dialog.getReference('updated-label').text).toBe('2026-12-27 08:15:00 UTC');
            expect(dialog.getReference('digest-label').text).toBe('Unavailable');
            expect(dialog.getReference('source-label').text)
                .toBe('Source: live contributor store (manifest.json unavailable)')
        } finally {
            dialog.destroy(true, true);
            cleanup(store)
        }
    });

    test('resolves data files against the document base across shipped environments', () => {
        const Ctor = ObservatoryDialog;

        expect(Ctor.resolveDataUrl('manifest.json', {
            basePath: '../../',
            url     : {base: 'http://127.0.0.1:8080/apps/devindex/'}
        })).toBe('http://127.0.0.1:8080/apps/devindex/resources/data/manifest.json');

        expect(Ctor.resolveDataUrl('manifest.json', {
            basePath: '../../',
            url     : {base: 'https://neomjs.com/devindex/dist/production/'}
        })).toBe('https://neomjs.com/devindex/apps/devindex/resources/data/manifest.json');

        expect(Ctor.resolveDataUrl('manifest.json', {
            basePath: '../../../../',
            url     : {base: 'https://neomjs.com/devindex/dist/esm/apps/devindex/'}
        })).toBe('https://neomjs.com/devindex/apps/devindex/resources/data/manifest.json');

        expect(Ctor.resolveDataUrl('threshold.json', {basePath: '../../', url: null}))
            .toBe('../../apps/devindex/resources/data/threshold.json')
    });

    test('uses the last record contribution count when neither manifest nor threshold is available', async () => {
        const store = Neo.create(ContributorsStore, {
            autoLoad        : false,
            initialChunkSize: 0,
            proxy           : null
        });

        store.add([{
            lu: '2026-12-27T08:15:00Z',
            l : 'grace',
            tc: 5907
        }]);

        globalThis.fetch = async () => ({ok: false, json: async () => null});

        const dialog = Neo.create(ObservatoryDialog, {
            appName   : appName,
            draggable : false,
            modal     : false,
            resizable : false,
            store
        });

        try {
            await settleDialog(dialog);

            expect(dialog.getReference('indexed-count-label').text).toBe('1 / 50,000');
            expect(dialog.getReference('entry-bar-label').text).toBe('5,907');
            expect(dialog.getReference('updated-label').text).toBe('2026-12-27 08:15:00 UTC');
            expect(dialog.getReference('digest-label').text).toBe('Unavailable')
        } finally {
            dialog.destroy(true, true);
            cleanup(store)
        }
    });

    test('adopts the owning window theme class for dark and light themes', () => {
        for (const theme of ['neo-theme-neo-dark', 'neo-theme-neo-light']) {
            const dialog = Neo.create(ObservatoryDialog, {
                appName   : appName,
                draggable : false,
                modal     : false,
                resizable : false,
                theme
            });

            try {
                expect(dialog.cls).toContain(theme)
            } finally {
                dialog.destroy(true, true)
            }
        }
    });

    test('Escape closes the dialog and returns focus to its opener', () => {
        const opener = Neo.create(Button, {
            appName: appName,
            text   : 'Observatory'
        });

        const dialog = Neo.create(ObservatoryDialog, {
            appName   : appName,
            draggable : false,
            modal     : false,
            openerId  : opener.id,
            resizable : false
        });

        const focusCalls    = [],
              previousFocus = Neo.main.DomAccess.focus;

        try {
            Neo.main.DomAccess.focus = payload => focusCalls.push(payload);
            dialog.containsFocus      = true;
            dialog.keys.onKeyDown({key: 'Escape'});

            expect(dialog.isDestroyed).toBe(true);
            expect(focusCalls[0]).toEqual({
                children          : false,
                id                : opener.id,
                modality          : undefined,
                preventScroll     : undefined,
                restoreFrom       : undefined,
                unlessFocusWithin : undefined,
                windowId          : dialog.windowId
            });
            expect(focusCalls.at(-1).id).toBe(opener.id);
            expect(focusCalls.at(-1).restoreFrom).toBe(dialog.id)
        } finally {
            Neo.main.DomAccess.focus = previousFocus;
            opener.destroy(true, true)
        }
    });

    test('getFocusReturnTarget prefers a focused relatedTarget over the opener fallback', () => {
        const opener  = Neo.create(Button, {appName: appName, text: 'Observatory'}),
              related = Neo.create(Button, {appName: appName, text: 'Related'}),
              dialog  = Neo.create(ObservatoryDialog, {
                  appName   : appName,
                  draggable : false,
                  modal     : false,
                  openerId  : opener.id,
                  resizable : false
              });

        try {
            expect(dialog.getFocusReturnTarget()).toBe(opener);

            dialog.focusEnterData = {relatedTarget: {id: related.id}};
            expect(dialog.getFocusReturnTarget()).toBe(related)
        } finally {
            dialog.destroy(true, true);
            opener.destroy(true, true);
            related.destroy(true, true)
        }
    });

    test('the status toolbar opens and closes the dialog from its accessible observatory button', async () => {
        const store = Neo.create(ContributorsStore, {
            autoLoad        : false,
            initialChunkSize: 0,
            proxy           : null
        });

        globalThis.fetch = async () => ({ok: false, json: async () => null});

        const toolbar = Neo.create(StatusToolbar, {
            appName   : appName,
            dataMode  : 'total',
            store,
            windowId  : 1
        });

        try {
            const button = toolbar.getReference('observatory-button');

            expect(button.ariaLabel).toBe('Index Health & Transparency');
            expect(button.iconCls).toBe('fa-solid fa-heart-pulse');

            toolbar.onObservatoryButtonClick({component: button});
            expect(toolbar.observatoryDialog).toBeTruthy();
            expect(toolbar.observatoryDialog.isDestroyed).toBeFalsy();

            toolbar.onObservatoryButtonClick({component: button});
            expect(toolbar.observatoryDialog).toBe(null)
        } finally {
            toolbar.destroy(true, true);
            cleanup(store)
        }
    });
});
