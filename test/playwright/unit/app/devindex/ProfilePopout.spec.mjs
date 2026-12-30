import {setup} from '../../../setup.mjs';

const appName = 'DevIndexProfilePopoutTest';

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
        useSharedWorkers       : true
    }
});

import {test, expect}          from '@playwright/test';
import fs                      from 'fs';
import path                    from 'path';
import {fileURLToPath}         from 'url';
import Neo                     from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import * as core               from '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import Container               from '../../../../../node_modules/neo.mjs/src/container/Base.mjs';
import Observable              from '../../../../../node_modules/neo.mjs/src/core/Observable.mjs';
import DomApiVnodeCreator      from '../../../../../node_modules/neo.mjs/src/vdom/util/DomApiVnodeCreator.mjs';
import VdomHelper              from '../../../../../node_modules/neo.mjs/src/vdom/Helper.mjs';
import MainContainerController from '../../../../../apps/devindex/view/home/MainContainerController.mjs';
import ProfileContainer        from '../../../../../apps/devindex/view/home/ProfileContainer.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../..');

class MockWorker extends core.Base {
    static config = {
        className: 'Test.Unit.DevIndex.MockWorker',
        mixins   : [Observable]
    }

    isSharedWorker = true

    canPaintTheme() {
        return true
    }

    insertThemeFiles() {}
}

MockWorker = Neo.setupClass(MockWorker);

/**
 * @param {Object} [options={}]
 * @param {Boolean} [options.isSharedWorker=true]
 * @param {Boolean} [options.useSharedWorkers=true]
 * @returns {{cleanup: Function, profile: DevIndex.view.home.ProfileContainer, worker: Object}}
 */
function createProfileHarness({isSharedWorker = true, useSharedWorkers = true} = {}) {
    const
        prevUseSharedWorkers = Neo.config.useSharedWorkers,
        prevCurrentWorker    = Neo.currentWorker,
        worker               = Neo.create(MockWorker, {isSharedWorker});

    Neo.config.useSharedWorkers = useSharedWorkers;
    Neo.currentWorker           = worker;

    const profile = Neo.create(ProfileContainer, {
        appName,
        windowId: 1
    });

    return {
        profile,
        worker,
        cleanup() {
            profile.destroy();
            worker.destroy();
            Neo.config.useSharedWorkers = prevUseSharedWorkers;
            Neo.currentWorker           = prevCurrentWorker
        }
    }
}

test.describe('DevIndex ProfileContainer SharedWorker pop-out', () => {
    test('apps/devindex and childapps/inspector neo-config.json enable SharedWorker and resolve identical workerBasePath', () => {
        const
            parentConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, 'apps/devindex/neo-config.json'), 'utf-8')),
            childConfig  = JSON.parse(fs.readFileSync(path.join(repoRoot, 'apps/devindex/childapps/inspector/neo-config.json'), 'utf-8')),
            origin       = 'http://localhost:8090/';

        expect(parentConfig.useSharedWorkers).toBe(true);
        expect(childConfig.useSharedWorkers).toBe(true);

        const
            parentWorkerUrl = new URL(parentConfig.workerBasePath, new URL('apps/devindex/', origin)).href,
            childWorkerUrl  = new URL(childConfig.workerBasePath, new URL('apps/devindex/childapps/inspector/', origin)).href;

        expect(childWorkerUrl).toBe(parentWorkerUrl);
        expect(new URL(childConfig.basePath, new URL('apps/devindex/childapps/inspector/', origin)).href).toBe(origin)
    });

    test('capability guard shows Pop-out only when both useSharedWorkers and isSharedWorker are true', () => {
        const shared = createProfileHarness({isSharedWorker: true, useSharedWorkers: true});

        try {
            expect(shared.profile.canPopout).toBe(true);
            expect(shared.profile.getReference('profile-actions').hidden).toBe(false);
            expect(shared.profile.popout).toBeTruthy()
        } finally {
            shared.cleanup()
        }

        // Dedicated-worker fallback (e.g. browser lacking window.SharedWorker): config stays true, isSharedWorker is false
        const fallback = createProfileHarness({isSharedWorker: false, useSharedWorkers: true});

        try {
            expect(fallback.profile.canPopout).toBe(false);
            expect(fallback.profile.getReference('profile-actions').hidden).toBe(true);
            expect(fallback.profile.popout).toBeNull();

            // Single-window profile rendering remains 100% functional
            fallback.profile.updateRecord({
                avatarUrl: '12345',
                bio      : 'Fallback bio',
                company  : 'Neo',
                location : 'Berlin',
                login    : 'fallback-dev',
                name     : 'Fallback Dev'
            });

            expect(fallback.profile.profileContent.getReference('details-wrapper').hidden).toBe(false);
            expect(fallback.profile.profileContent.getReference('profile-bio').text).toBe('Fallback bio')
        } finally {
            fallback.cleanup()
        }

        // Config explicitly disables SharedWorker
        const disabled = createProfileHarness({isSharedWorker: true, useSharedWorkers: false});

        try {
            expect(disabled.profile.canPopout).toBe(false);
            expect(disabled.profile.getReference('profile-actions').hidden).toBe(true);
            expect(disabled.profile.popout).toBeNull()
        } finally {
            disabled.cleanup()
        }
    });

    test('getPopoutUrl resolves the childapp entry cleanly across local builds and GitHub Pages <base> mounts', () => {
        const {profile, cleanup} = createProfileHarness(),
              prevWindowConfigs  = Neo.windowConfigs;

        const cases = [
            ['local dev',          'http://localhost:8090/apps/devindex/',                            {basePath: '../../',     environment: 'development'},      'http://localhost:8090/apps/devindex/childapps/inspector/index.html'],
            ['local dist/esm',     'http://localhost:8090/dist/esm/apps/devindex/',                   {basePath: '../../../../', environment: 'dist/esm'},       'http://localhost:8090/dist/esm/apps/devindex/childapps/inspector/index.html'],
            ['local dist/dev',     'http://localhost:8090/dist/development/apps/devindex/',           {basePath: '../../../../', environment: 'dist/development'}, 'http://localhost:8090/dist/development/apps/devindex/childapps/inspector/index.html'],
            ['local dist/prod',    'http://localhost:8090/dist/production/apps/devindex/',            {basePath: '../../../../', environment: 'dist/production'}, 'http://localhost:8090/dist/production/apps/devindex/childapps/inspector/index.html'],
            ['pages dev',          'https://neomjs.com/devindex/apps/devindex/',                      {basePath: '../../',     environment: 'development'},      'https://neomjs.com/devindex/apps/devindex/childapps/inspector/index.html'],
            ['pages dist/esm',     'https://neomjs.com/devindex/dist/esm/apps/devindex/',             {basePath: '../../../../', environment: 'dist/esm'},       'https://neomjs.com/devindex/dist/esm/apps/devindex/childapps/inspector/index.html'],
            ['pages dist/dev',     'https://neomjs.com/devindex/dist/development/',                   {basePath: '../../',     environment: 'dist/development'}, 'https://neomjs.com/devindex/dist/development/apps/devindex/childapps/inspector/index.html'],
            ['pages dist/prod',    'https://neomjs.com/devindex/dist/production/',                    {basePath: '../../',     environment: 'dist/production'}, 'https://neomjs.com/devindex/dist/production/apps/devindex/childapps/inspector/index.html'],
            ['pages root (prod)',  'https://neomjs.com/devindex/dist/production/',                    {basePath: '../../'},                                      'https://neomjs.com/devindex/dist/production/apps/devindex/childapps/inspector/index.html']
        ];

        try {
            for (const [label, documentBaseUri, windowConfig, expected] of cases) {
                Neo.windowConfigs = {1: windowConfig};
                const url = profile.getPopoutUrl();

                expect(new URL(url, documentBaseUri).href, label).toBe(expected)
            }
        } finally {
            Neo.windowConfigs = prevWindowConfigs;
            cleanup()
        }
    });

    test('MainContainerController#onGridSelect updates ProfileContainer while popped out even when activeIndex !== 1', () => {
        const
            {profile, cleanup} = createProfileHarness(),
            tabContainer       = {activeIndex: 0},
            updatedRecords     = [],
            origUpdate         = profile.updateRecord.bind(profile);

        profile.updateRecord = record => {
            updatedRecords.push(record);
            return origUpdate(record)
        };

        const refs = {
            'controls-tab-container': tabContainer,
            'profile-container'     : profile
        };

        const controller = Neo.create(MainContainerController, {
            component: {
                down        : ({reference}) => refs[reference] || null,
                getReference: ref => refs[ref] || null,
                on() {},
                un() {}
            }
        });

        try {
            // Docked on Search tab (activeIndex === 0): lazy behavior skips updateRecord
            controller.onGridSelect({record: {login: 'alice', name: 'Alice'}});
            expect(updatedRecords).toHaveLength(0);
            expect(controller.selectedRecord.login).toBe('alice');

            // Popped out while still on Search tab (activeIndex === 0): updates immediately
            profile.isPoppedOut = true;
            controller.onGridSelect({record: {login: 'bob', name: 'Bob', bio: 'Detached sync'}});
            expect(updatedRecords.map(r => r.login)).toEqual(['bob']);
            expect(profile.profileContent.getReference('profile-bio').text).toBe('Detached sync');

            // Popped out while on Settings tab (activeIndex === 2): still updates immediately
            tabContainer.activeIndex = 2;
            controller.onGridSelect({record: {login: 'carol', name: 'Carol', bio: 'Settings tab sync'}});
            expect(updatedRecords.map(r => r.login)).toEqual(['bob', 'carol']);
            expect(profile.profileContent.getReference('profile-bio').text).toBe('Settings tab sync')
        } finally {
            controller.destroy();
            cleanup()
        }
    });

    test('Popout lifecycle moves live content into Window 2, continues receiving updates, and restores on disconnect', () => {
        const
            {profile, worker, cleanup} = createProfileHarness(),
            prevApps                   = Neo.apps,
            prevWindowConfigs          = Neo.windowConfigs,
            target                     = Neo.create(Container, {appName: 'DevIndexInspector', windowId: 2}),
            homeMainView               = Neo.create(Container, {appName, theme: 'neo-theme-neo-dark', windowId: 1});

        Neo.apps = {
            ...(prevApps || {}),
            1: {mainView: homeMainView},
            2: {mainView: target}
        };
        Neo.windowConfigs = {
            ...(prevWindowConfigs || {}),
            2: {url: {search: `?id=${profile.popout.id}`}}
        };

        // Ensure owner.getTheme() works in unit harness without full Viewport hierarchy
        profile.popoutHost.getTheme = () => homeMainView.theme;

        try {
            profile.updateRecord({login: 'first-dev', name: 'First Dev', bio: 'Initial bio'});

            // Simulate Window 2 connecting to SharedWorker
            worker.fire('connect', {windowId: 2});

            expect(profile.isPoppedOut).toBe(true);
            expect(target.items).toContain(profile.profileContent);
            expect(profile.popoutHost.items).toHaveLength(0);
            expect(profile.getReference('profile-actions').hidden).toBe(true);
            expect(profile.getReference('detached-placeholder').hidden).toBe(false);
            expect(profile.getReference('profile-popout-host').hidden).toBe(true);

            // Update while detached updates the live instance inside Window 2
            profile.updateRecord({login: 'second-dev', name: 'Second Dev', bio: 'Updated while detached'});
            expect(profile.profileContent.getReference('profile-bio').text).toBe('Updated while detached');

            // Simulate Window 2 closing / disconnecting
            worker.fire('disconnect', {windowId: 2});

            expect(profile.isPoppedOut).toBe(false);
            expect(profile.popoutHost.items).toContain(profile.profileContent);
            expect(target.items).toHaveLength(0);
            expect(profile.getReference('profile-actions').hidden).toBe(false);
            expect(profile.getReference('detached-placeholder').hidden).toBe(true);
            expect(profile.getReference('profile-popout-host').hidden).toBe(false);
            // Latest selected contributor state survived re-attach intact
            expect(profile.profileContent.getReference('profile-bio').text).toBe('Updated while detached')
        } finally {
            target.destroy();
            homeMainView.destroy();
            Neo.apps          = prevApps;
            Neo.windowConfigs = prevWindowConfigs;
            cleanup()
        }
    });

    test('popup-blocked (false or rejected open) shows inline notice, preserves docked state, and clears on dismiss or success', async () => {
        const {profile, worker, cleanup} = createProfileHarness(),
              listenerCountBefore        = worker.listeners.connect?.length || 0;

        try {
            // Case 1: browser blocks window.open -> Popout#open() resolves to false
            profile.popout.open = async () => false;

            const blockedResult = await profile.openPopout();

            expect(blockedResult).toBe(false);
            expect(profile.isPoppedOut).toBe(false);
            expect(profile.popoutHost.items).toContain(profile.profileContent);
            expect(profile.getReference('popup-blocked-notice').hidden).toBe(false);
            expect(profile.getReference('detached-placeholder').hidden).toBe(true);
            expect(worker.listeners.connect?.length || 0).toBe(listenerCountBefore);

            // Dismiss button hides the notice cleanly
            profile.getReference('popup-blocked-dismiss').handler();
            expect(profile.getReference('popup-blocked-notice').hidden).toBe(true);

            // Case 2: Popout#open() rejects -> caught cleanly, inline notice shown, no leaked listeners
            profile.popout.open = async () => {
                throw new Error('Popup refused')
            };

            const rejectedResult = await profile.openPopout();

            expect(rejectedResult).toBe(false);
            expect(profile.isPoppedOut).toBe(false);
            expect(profile.getReference('popup-blocked-notice').hidden).toBe(false);
            expect(worker.listeners.connect?.length || 0).toBe(listenerCountBefore);

            // Case 3: subsequent successful open clears the inline notice automatically
            profile.popout.open = async () => true;

            const openedResult = await profile.openPopout();

            expect(openedResult).toBe(true);
            expect(profile.getReference('popup-blocked-notice').hidden).toBe(true)
        } finally {
            cleanup()
        }
    })
});
