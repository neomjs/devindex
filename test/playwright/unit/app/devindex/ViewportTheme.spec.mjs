import {setup} from '../../../setup.mjs';

setup({
    appConfig: {
        name: 'DevIndexViewportThemeTest'
    }
});

import fs                 from 'fs';
import path               from 'path';
import {fileURLToPath}    from 'url';
import Neo                from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import                         '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import Component          from '../../../../../node_modules/neo.mjs/src/component/Base.mjs';
import WindowManager      from '../../../../../node_modules/neo.mjs/src/manager/Window.mjs';
import HeaderToolbar      from '../../../../../apps/devindex/view/HeaderToolbar.mjs';
import ViewportController from '../../../../../apps/devindex/view/ViewportController.mjs';
import {expect, test}     from '@playwright/test';

const dark     = 'neo-theme-neo-dark',
      light    = 'neo-theme-neo-light',
      windowId = 'devindex-theme-test',
      repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');

test('neo-config.json declares themeStorageKey and HeaderToolbar defaults match dark-first boot', () => {
    const neoConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, 'apps/devindex/neo-config.json'), 'utf-8')),
          social    = HeaderToolbar.config.items.find(item => item?.reference === 'header-social-icons'),
          themeBtn  = social.items.find(item => item.reference === 'theme-switch-button');

    expect(neoConfig.themes).toEqual([dark, light]);
    expect(neoConfig.themeStorageKey).toBe('devindexTheme');
    expect(themeBtn.iconCls).toBe('fa-solid fa-sun');
    expect(themeBtn.ariaLabel).toBe('Switch to light theme')
});

for (const {name, requested, stored, prefersDarkTheme, expected} of [
    {name: 'explicit light over saved dark', requested: light, stored: dark, prefersDarkTheme: true, expected: light},
    {name: 'explicit dark over saved light', requested: dark, stored: light, prefersDarkTheme: false, expected: dark},
    {name: 'an unknown request restores the saved theme', requested: 'unknown', stored: light, prefersDarkTheme: true, expected: light},
    {name: 'a direct visit restores the saved theme', stored: light, prefersDarkTheme: true, expected: light},
    {name: 'a direct visit can follow the system scheme', stored: null, prefersDarkTheme: true, expected: dark},
    {name: 'a clean visit on a light OS keeps dark default and header toggle in sync', stored: null, prefersDarkTheme: false, expected: dark}
]) {
    test(name, async () => {
        const addon              = Neo.ns('Neo.main.addon', true),
              previousStorage    = addon.LocalStorage,
              previousConfigs    = Neo.windowConfigs,
              previousPreference = Neo.config.prefersDarkTheme,
              state              = {},
              button             = {set(values) { Object.assign(this, values) }},
              readCalls          = [],
              writes             = [],
              controller         = {
                  component: {
                      cls     : [],
                      getTheme: Component.prototype.getTheme,
                      parent  : null,
                      theme   : null,
                      windowId
                  },
                  windowId,
                  getReference: () => button,
                  setState    : (key, value) => state[key] = value,
                  setTheme    : ViewportController.prototype.setTheme
              };

        let finishRead;
        const read = new Promise(resolve => finishRead = resolve);

        try {
            Neo.config.prefersDarkTheme = prefersDarkTheme;
            Neo.windowConfigs = {[windowId]: {
                prefersDarkTheme,
                storedTheme: stored,
                themes     : [dark, light],
                url        : {search: requested ? `?theme=${requested}` : ''}
            }};
            addon.LocalStorage = {
                readLocalStorageItem  : payload => { readCalls.push(payload); return read },
                updateLocalStorageItem: value => writes.push(value)
            };

            ViewportController.prototype.onComponentConstructed.call(controller);

            // Resolved synchronously from the App worker's start-theme contract without waiting on storage IPC
            expect(controller.component.theme).toBe(expected);
            expect(button.iconCls).toBe(expected === dark ? 'fa-solid fa-sun' : 'fa-solid fa-moon');
            expect(button.ariaLabel).toBe(expected === dark ? 'Switch to light theme' : 'Switch to dark theme');
            expect(readCalls).toEqual([{
                key     : ['devindexSlowHeaderVisuals', 'devindexAnimateGridVisuals'],
                windowId
            }]);

            finishRead({value: {devindexSlowHeaderVisuals: 'true', devindexAnimateGridVisuals: 'false'}});
            await read;

            expect(controller.component.theme).toBe(expected);
            expect(state).toEqual({slowHeaderVisuals: true, animateGridVisuals: false});
            expect(writes).toEqual([])
        } finally {
            addon.LocalStorage          = previousStorage;
            Neo.config.prefersDarkTheme = previousPreference;
            Neo.windowConfigs           = previousConfigs
        }
    })
}

test('onSwitchTheme toggles cleanly on the first click after a clean light-OS visit and survives transition rejection', async () => {
    const addon              = Neo.ns('Neo.main.addon', true),
          domAccess          = Neo.ns('Neo.main.DomAccess', true),
          previousStorage    = addon.LocalStorage,
          previousStart      = domAccess.startViewTransition,
          previousConfigs    = Neo.windowConfigs,
          previousPreference = Neo.config.prefersDarkTheme,
          button             = {set(values) { Object.assign(this, values) }},
          order              = [],
          writes             = [],
          controller         = {
              component: {
                  cls      : [],
                  getTheme : Component.prototype.getTheme,
                  loadTheme: async theme => { order.push(`load:${theme}`); return true },
                  parent   : null,
                  theme    : null,
                  windowId
              },
              windowId,
              getReference: () => button,
              setTheme    : ViewportController.prototype.setTheme
          };

    try {
        Neo.config.prefersDarkTheme = false;
        Neo.windowConfigs = {[windowId]: {
            prefersDarkTheme: false,
            storedTheme     : null,
            themes          : [dark, light],
            url             : {search: ''}
        }};
        addon.LocalStorage = {
            updateLocalStorageItem: value => writes.push(value)
        };
        domAccess.startViewTransition = async payload => {
            order.push(`transition:${payload.reveal.x},${payload.reveal.y}`);
            return true
        };

        await ViewportController.prototype.onSwitchTheme.call(controller, {clientX: 24, clientY: 16});

        expect(order).toEqual([`load:${light}`, 'transition:24,16']);
        expect(controller.component.theme).toBe(light);
        expect(button.iconCls).toBe('fa-solid fa-moon');
        expect(button.ariaLabel).toBe('Switch to dark theme');
        expect(writes).toEqual([{key: 'devindexTheme', value: light, windowId}]);

        // Second click without pointer coordinates and with a rejected transition still switches back to dark
        domAccess.startViewTransition = async () => { throw new Error('transition rejected') };

        await ViewportController.prototype.onSwitchTheme.call(controller);

        expect(controller.component.theme).toBe(dark);
        expect(button.iconCls).toBe('fa-solid fa-sun');
        expect(button.ariaLabel).toBe('Switch to light theme');
        expect(writes.at(-1)).toEqual({key: 'devindexTheme', value: dark, windowId})
    } finally {
        addon.LocalStorage = previousStorage;
        previousStart
            ? domAccess.startViewTransition = previousStart
            : delete domAccess.startViewTransition;
        Neo.config.prefersDarkTheme = previousPreference;
        Neo.windowConfigs           = previousConfigs
    }
});

/**
 * Builds an isolated ViewportController stub and records theme-switch side effects.
 * @param {Object} [options]
 * @param {String} [options.theme='neo-theme-neo-dark']
 * @returns {{button: Object, controller: Object, writes: Object[]}}
 */
function createSwitchThemeHarness({theme = dark} = {}) {
    const button     = {set(values) { Object.assign(this, values) }},
          writes     = [],
          controller = {
              component: {
                  cls      : [],
                  getTheme : Component.prototype.getTheme,
                  loadTheme: async () => true,
                  parent   : null,
                  theme,
                  windowId
              },
              windowId,
              getReference: () => button,
              setTheme    : ViewportController.prototype.setTheme
          };

    return {button, controller, writes}
}

test('onSwitchTheme passes pointer coordinates to WindowManager.startReveal and switches theme', async () => {
    const {button, controller, writes} = createSwitchThemeHarness(),
          addon                        = Neo.ns('Neo.main.addon', true),
          previousStorage              = addon.LocalStorage,
          previousStart                = WindowManager.startReveal,
          previousConfigs              = Neo.windowConfigs,
          revealCalls                  = [];

    try {
        Neo.windowConfigs = {[windowId]: {
            prefersDarkTheme: true,
            storedTheme     : null,
            themes          : [dark, light],
            url             : {search: ''}
        }};
        addon.LocalStorage = {
            updateLocalStorageItem: value => writes.push(value)
        };
        WindowManager.startReveal = async args => {
            revealCalls.push(args);
            return true
        };

        await ViewportController.prototype.onSwitchTheme.call(controller, {
            detail : 1,
            clientX: 420,
            clientY: 80
        });

        expect(revealCalls).toEqual([{delay: 100, windowId, x: 420, y: 80}]);
        expect(controller.component.theme).toBe(light);
        expect(button.iconCls).toBe('fa-solid fa-moon');
        expect(button.ariaLabel).toBe('Switch to dark theme');
        expect(writes).toEqual([{key: 'devindexTheme', value: light, windowId}])
    } finally {
        addon.LocalStorage        = previousStorage;
        WindowManager.startReveal = previousStart;
        Neo.windowConfigs         = previousConfigs
    }
});

test('onSwitchTheme omits x and y from WindowManager.startReveal on keyboard activation and switches theme', async () => {
    const {button, controller, writes} = createSwitchThemeHarness(),
          addon                        = Neo.ns('Neo.main.addon', true),
          previousStorage              = addon.LocalStorage,
          previousStart                = WindowManager.startReveal,
          previousConfigs              = Neo.windowConfigs,
          revealCalls                  = [];

    try {
        Neo.windowConfigs = {[windowId]: {
            prefersDarkTheme: true,
            storedTheme     : null,
            themes          : [dark, light],
            url             : {search: ''}
        }};
        addon.LocalStorage = {
            updateLocalStorageItem: value => writes.push(value)
        };
        WindowManager.startReveal = async args => {
            revealCalls.push(args);
            return true
        };

        await ViewportController.prototype.onSwitchTheme.call(controller, {
            detail : 0,
            clientX: 0,
            clientY: 0
        });

        expect(revealCalls).toHaveLength(1);
        expect(revealCalls[0]).toEqual({delay: 100, windowId});
        expect('x' in revealCalls[0]).toBe(false);
        expect('y' in revealCalls[0]).toBe(false);
        expect(controller.component.theme).toBe(light);
        expect(button.iconCls).toBe('fa-solid fa-moon');
        expect(button.ariaLabel).toBe('Switch to dark theme');
        expect(writes).toEqual([{key: 'devindexTheme', value: light, windowId}])
    } finally {
        addon.LocalStorage        = previousStorage;
        WindowManager.startReveal = previousStart;
        Neo.windowConfigs         = previousConfigs
    }
});

test('onSwitchTheme respects Neo.config.prefersReducedMotion through real WindowManager.startReveal and still switches theme', async () => {
    const {button, controller, writes} = createSwitchThemeHarness(),
          addon                        = Neo.ns('Neo.main.addon', true),
          domAccess                    = Neo.ns('Neo.main.DomAccess', true),
          previousStorage              = addon.LocalStorage,
          previousTransition           = domAccess.startViewTransition,
          previousStartReveal          = WindowManager.startReveal,
          previousConfigs              = Neo.windowConfigs,
          previousReducedMotion        = Neo.config.prefersReducedMotion,
          transitionCalls              = [],
          revealResults                = [];

    try {
        Neo.config.prefersReducedMotion = true;
        Neo.windowConfigs = {[windowId]: {
            prefersDarkTheme: true,
            storedTheme     : null,
            themes          : [dark, light],
            url             : {search: ''}
        }};
        addon.LocalStorage = {
            updateLocalStorageItem: value => writes.push(value)
        };
        domAccess.startViewTransition = async payload => {
            transitionCalls.push(payload);
            return true
        };
        WindowManager.startReveal = async function (...args) {
            const result = await previousStartReveal.apply(this, args);
            revealResults.push(result);
            return result
        };

        await ViewportController.prototype.onSwitchTheme.call(controller, {
            detail : 1,
            clientX: 420,
            clientY: 80
        });

        expect(revealResults).toEqual([false]);
        expect(transitionCalls).toEqual([]);
        expect(controller.component.theme).toBe(light);
        expect(button.iconCls).toBe('fa-solid fa-moon');
        expect(button.ariaLabel).toBe('Switch to dark theme');
        expect(writes).toEqual([{key: 'devindexTheme', value: light, windowId}])
    } finally {
        addon.LocalStorage        = previousStorage;
        previousTransition
            ? domAccess.startViewTransition = previousTransition
            : delete domAccess.startViewTransition;
        WindowManager.startReveal       = previousStartReveal;
        Neo.config.prefersReducedMotion = previousReducedMotion;
        Neo.windowConfigs               = previousConfigs
    }
});

test('onSwitchTheme toggles cleanly when WindowManager.startReveal returns false or rejects', async () => {
    const {button, controller, writes} = createSwitchThemeHarness(),
          addon                        = Neo.ns('Neo.main.addon', true),
          previousStorage              = addon.LocalStorage,
          previousStart                = WindowManager.startReveal,
          previousConfigs              = Neo.windowConfigs;

    try {
        Neo.windowConfigs = {[windowId]: {
            prefersDarkTheme: true,
            storedTheme     : null,
            themes          : [dark, light],
            url             : {search: ''}
        }};
        addon.LocalStorage = {
            updateLocalStorageItem: value => writes.push(value)
        };

        WindowManager.startReveal = async () => false;

        await ViewportController.prototype.onSwitchTheme.call(controller, {
            detail : 1,
            clientX: 420,
            clientY: 80
        });

        expect(controller.component.theme).toBe(light);
        expect(button.iconCls).toBe('fa-solid fa-moon');
        expect(button.ariaLabel).toBe('Switch to dark theme');
        expect(writes).toEqual([{key: 'devindexTheme', value: light, windowId}]);

        WindowManager.startReveal = async () => { throw new Error('reveal rejected') };

        await ViewportController.prototype.onSwitchTheme.call(controller, {
            detail : 1,
            clientX: 420,
            clientY: 80
        });

        expect(controller.component.theme).toBe(dark);
        expect(button.iconCls).toBe('fa-solid fa-sun');
        expect(button.ariaLabel).toBe('Switch to light theme');
        expect(writes.at(-1)).toEqual({key: 'devindexTheme', value: dark, windowId})
    } finally {
        addon.LocalStorage        = previousStorage;
        WindowManager.startReveal = previousStart;
        Neo.windowConfigs         = previousConfigs
    }
});
