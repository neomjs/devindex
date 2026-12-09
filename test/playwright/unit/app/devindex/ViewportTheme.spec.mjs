import Neo                from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import                         '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import ViewportController from '../../../../../apps/devindex/view/ViewportController.mjs';
import {expect, test}      from '@playwright/test';

const dark     = 'neo-theme-neo-dark',
      light    = 'neo-theme-neo-light',
      windowId = 'devindex-theme-test';

for (const {name, requested, stored, prefersDarkTheme, expected, explicit} of [
    {name: 'explicit light over saved dark', requested: light, stored: dark, prefersDarkTheme: true, expected: light, explicit: true},
    {name: 'explicit dark over saved light', requested: dark, stored: light, prefersDarkTheme: false, expected: dark, explicit: true},
    {name: 'an unknown request restores the saved theme', requested: 'unknown', stored: light, prefersDarkTheme: true, expected: light},
    {name: 'a direct visit restores the saved theme', stored: light, prefersDarkTheme: true, expected: light},
    {name: 'a direct visit can follow the system scheme', stored: null, prefersDarkTheme: true, expected: dark}
]) {
    test(name, async () => {
        const addon = Neo.ns('Neo.main.addon', true),
              previousStorage = addon.LocalStorage,
              previousConfigs = Neo.windowConfigs,
              previousPreference = Neo.config.prefersDarkTheme,
              state = {},
              button = {set(values) { Object.assign(this, values) }},
              writes = [],
              controller = {
                  component: {},
                  windowId,
                  getReference: () => button,
                  setState: (key, value) => state[key] = value,
                  setTheme: ViewportController.prototype.setTheme
              };

        let finishRead;
        const read = new Promise(resolve => finishRead = resolve);

        try {
            Neo.config.prefersDarkTheme = prefersDarkTheme;
            Neo.windowConfigs = {[windowId]: {
                prefersDarkTheme,
                themes: [dark, light],
                url: {search: requested ? `?theme=${requested}` : ''}
            }};
            addon.LocalStorage = {
                readLocalStorageItem: () => read,
                updateLocalStorageItem: value => writes.push(value)
            };

            ViewportController.prototype.onComponentConstructed.call(controller);
            expect(controller.component.theme).toBe(explicit ? expected : undefined);

            finishRead({value: {devindexTheme: stored, devindexSlowHeaderVisuals: 'true', devindexAnimateGridVisuals: 'false'}});
            await read;

            expect(controller.component.theme).toBe(expected);
            expect(button.iconCls).toBe(expected === dark ? 'fa-solid fa-sun' : 'fa-solid fa-moon');
            expect(button.ariaLabel).toBe(expected === dark ? 'Switch to light theme' : 'Switch to dark theme');
            expect(state).toEqual({slowHeaderVisuals: true, animateGridVisuals: false});
            expect(writes).toEqual([])
        } finally {
            addon.LocalStorage = previousStorage;
            Neo.config.prefersDarkTheme = previousPreference;
            Neo.windowConfigs = previousConfigs
        }
    })
}
