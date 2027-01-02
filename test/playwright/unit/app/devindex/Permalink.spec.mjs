import {setup} from '../../../setup.mjs';

const appName = 'DevIndexPermalinkUnitTest';

setup({
    appConfig: {
        name: appName
    }
});

import {expect, test}             from '@playwright/test';
import Neo                        from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import * as core                  from '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import Component                  from '../../../../../node_modules/neo.mjs/src/component/Base.mjs';
import Container                  from '../../../../../node_modules/neo.mjs/src/container/Base.mjs';
import Contributors               from '../../../../../apps/devindex/store/Contributors.mjs';
import ControlsContainer          from '../../../../../apps/devindex/view/home/ControlsContainer.mjs';
import MainContainerController    from '../../../../../apps/devindex/view/home/MainContainerController.mjs';
import MainContainerStateProvider from '../../../../../apps/devindex/view/home/MainContainerStateProvider.mjs';
import PermalinkService           from '../../../../../apps/devindex/view/home/PermalinkService.mjs';
import ProfileContainer           from '../../../../../apps/devindex/view/home/ProfileContainer.mjs';
import ViewportController         from '../../../../../apps/devindex/view/ViewportController.mjs';

const samplePojos = [
    {
        b : 'Rust and WebAssembly engineer in Berlin',
        cc: 'DE',
        cy: [400, 500],
        fl: 420,
        fy: 2024,
        h : 1,
        i : '1001',
        l : 'AliceDev',
        n : 'Alice Developer',
        o : [['neomjs', '53094575']],
        py: [100, 100],
        s : 5,
        tc: 3000,
        tr: ['neomjs/neo', 1200],
        y : [1400, 1600]
    },
    {
        b : 'TypeScript tooling and compilers',
        cc: 'DE',
        cy: [950, 960],
        fl: 180,
        fy: 2024,
        h : 0,
        i : '1002',
        l : 'bot_like_dev',
        n : 'Automated Runner',
        o : [['google', '1342004']],
        py: [0, 0],
        s : 0, // s === 0 IS sponsorable
        tc: 2000,
        tr: ['google/closure', 1500],
        y : [1000, 1000]
    },
    {
        b : 'Distributed systems in Go',
        cc: 'US',
        cy: [300, 400],
        fl: 980,
        fy: 2024,
        h : 1,
        i : '1003',
        l : 'carol_us',
        n : 'Carol Engineer',
        o : [['vercel', '14985020']],
        py: [50, 50],
        s : null, // NOT sponsorable
        tc: 1500,
        tr: ['vercel/next.js', 800],
        y : [700, 800]
    },
    {
        b : 'Open source Rust maintainer',
        cc: 'WI',
        cy: [200, 250],
        fl: 90,
        fy: 2024,
        h : 1,
        i : '1004',
        l : 'dave_wi',
        n : 'Dave Region',
        o : [],
        py: [0, 0],
        // s undefined -> NOT sponsorable
        tc: 900,
        tr: null,
        y : [400, 500]
    }
];

test.describe('DevIndex.view.home.PermalinkService', () => {
    test('parses #home, #/home, /home, and ?search queries with country names, C# bio values, sort order, q alias, and unknown-value filtering', () => {
        expect(PermalinkService.isHomeHash('#/home')).toBe(true);
        expect(PermalinkService.isHomeHash('#/home?user=tobiu')).toBe(true);
        expect(PermalinkService.isHomeHash('#home?user=tobiu')).toBe(true);
        expect(PermalinkService.isHomeHash('home?country=de')).toBe(true);
        expect(PermalinkService.isHomeHash('#/homepage')).toBe(false);
        expect(PermalinkService.isHomeHash('#/compare?compare=a,b')).toBe(false);

        const parsed = PermalinkService.parse('#home?user=@@AliceDev&country=Germany&hireable=1&sponsors=true&noauto=yes&mode=COMMITS&q=rust&org=neomjs&repo=neomjs/neo&sort=commits:desc&utm_source=x');

        expect(parsed).toEqual({
            bio     : 'rust',
            country : 'DE',
            hireable: true,
            login   : null,
            mode    : 'commits',
            name    : null,
            noauto  : true,
            org     : 'neomjs',
            repo    : 'neomjs/neo',
            sort    : {direction: 'DESC', property: 'commitRatio'},
            sponsors: true,
            user    : 'AliceDev'
        });

        // Explicit bio takes precedence over q alias
        expect(PermalinkService.parse('?bio=wasm&q=rust').bio).toBe('wasm');

        // Literal '#' inside query values (e.g. C#, F#) preserves every filter cleanly
        expect(PermalinkService.parse('?country=DE&bio=C#')).toMatchObject({bio: 'C#', country: 'DE'});
        expect(PermalinkService.parse('/home?country=DE&bio=C#')).toMatchObject({bio: 'C#', country: 'DE'});
        expect(PermalinkService.parse('#/home?country=DE&bio=C#')).toMatchObject({bio: 'C#', country: 'DE'});

        // Country accepts ISO codes, full names, and known aliases; ignores unknown values cleanly
        expect(PermalinkService.normalizeCountry('de')).toBe('DE');
        expect(PermalinkService.normalizeCountry('Germany')).toBe('DE');
        expect(PermalinkService.normalizeCountry('United States')).toBe('US');
        expect(PermalinkService.normalizeCountry('USA')).toBe('US');
        expect(PermalinkService.normalizeCountry('Narnia')).toBeNull();
        expect(PermalinkService.normalizeCountry('ZZ')).toBeNull();
        expect(PermalinkService.parse('?country=Narnia&hireable=1')).toMatchObject({country: null, hireable: true});

        // Sort normalization: aliases, raw fields, year fields, invalid rejection, and default omission
        expect(PermalinkService.normalizeSort('commits:desc', 'total')).toEqual({direction: 'DESC', property: 'commitRatio'});
        expect(PermalinkService.normalizeSort('commitRatio:asc', 'total')).toEqual({direction: 'ASC', property: 'commitRatio'});
        expect(PermalinkService.normalizeSort('rank:asc', 'total')).toEqual({direction: 'ASC', property: 'rank'});
        expect(PermalinkService.normalizeSort('y2025:desc', 'total')).toEqual({direction: 'DESC', property: 'y2025'});
        expect(PermalinkService.normalizeSort('total:desc', 'total')).toBeNull();
        expect(PermalinkService.normalizeSort('totalContributions:desc', 'total')).toBeNull();
        expect(PermalinkService.normalizeSort('totalCommits:desc', 'commits')).toBeNull();
        expect(PermalinkService.normalizeSort('total:asc', 'total')).toEqual({direction: 'ASC', property: 'totalContributions'});
        expect(PermalinkService.normalizeSort('nonexistent:desc', 'total')).toBeNull();
        expect(PermalinkService.normalizeSort('commits:sideways', 'total')).toBeNull();

        // Non-home hashes return clean defaults without leaking Compare params
        expect(PermalinkService.parse('#/compare?compare=tobiu,torvalds&country=DE')).toEqual(PermalinkService.normalizeState())
    });

    test('serializes canonical routes deterministically including non-default sort, omits defaults/empties, and strips stale search in buildShareUrl', () => {
        expect(PermalinkService.formatHomeRoute({})).toBe('/home');
        expect(PermalinkService.formatHomeRoute({country: '  ', hireable: false, mode: 'total', sponsors: '0'})).toBe('/home');
        expect(PermalinkService.formatHomeRoute({mode: 'invalid'})).toBe('/home');
        expect(PermalinkService.formatHomeRoute({sort: 'total:desc'})).toBe('/home');
        expect(PermalinkService.hasActiveState({mode: 'total'})).toBe(false);
        expect(PermalinkService.hasActiveState({sponsors: true})).toBe(true);
        expect(PermalinkService.hasActiveState({sort: 'commits:desc'})).toBe(true);

        const route = PermalinkService.formatHomeRoute({
            bio     : 'C#',
            country : 'Germany',
            hireable: true,
            login   : 'alice',
            mode    : 'commits',
            name    : 'Alice',
            noauto  : true,
            org     : 'neomjs',
            repo    : 'neomjs/neo',
            sort    : {direction: 'DESC', property: 'commitRatio'},
            sponsors: true,
            user    : '@AliceDev'
        });

        expect(route).toBe('/home?user=AliceDev&country=DE&hireable=1&sponsors=1&login=alice&name=Alice&bio=C%23&org=neomjs&repo=neomjs%2Fneo&noauto=1&mode=commits&sort=commits%3Adesc');

        // Round-trip parse matches normalized state identically
        expect(PermalinkService.parse(`#${route}`)).toEqual(PermalinkService.normalizeState({
            bio     : 'C#',
            country : 'DE',
            hireable: true,
            login   : 'alice',
            mode    : 'commits',
            name    : 'Alice',
            noauto  : true,
            org     : 'neomjs',
            repo    : 'neomjs/neo',
            sort    : {direction: 'DESC', property: 'commitRatio'},
            sponsors: true,
            user    : 'AliceDev'
        }));

        // buildShareUrl strips stale page ?search so shared links have one clean address
        expect(PermalinkService.buildShareUrl({
            baseUrl: 'https://neomjs.com/devindex/?country=US&compare=a,b#/analytics',
            state  : {user: 'AliceDev'}
        })).toBe('https://neomjs.com/devindex/#/home?user=AliceDev');

        expect(PermalinkService.buildShareUrl({
            baseUrl: 'http://localhost:8090/apps/devindex/?user=old#/home',
            state  : {country: 'de', hireable: true, sort: 'commits:desc', sponsors: true}
        })).toBe('http://localhost:8090/apps/devindex/#/home?country=DE&hireable=1&sponsors=1&sort=commits%3Adesc')
    })
});

test.describe('DevIndex.store.Contributors hasSponsors filter', () => {
    test('starts disabled (zero streaming cost) and filters s != null identically in Turbo Mode and hydrated mode', () => {
        const turboStore    = Neo.create(Contributors, {autoLoad: false, pipeline: null}),
              hydratedStore = Neo.create(Contributors, {autoInitRecords: true, autoLoad: false, pipeline: null});

        try {
            const turboFilter = turboStore.getFilter('hasSponsors');

            expect(turboFilter).toBeTruthy();
            expect(turboFilter.disabled).toBe(true);
            expect(turboFilter.effective).toBe(false);

            turboStore.add(samplePojos.map(item => ({...item})));
            hydratedStore.add(samplePojos.map(item => ({...item})));

            expect(turboStore.count).toBe(4);
            expect(hydratedStore.count).toBe(4);

            for (const store of [turboStore, hydratedStore]) {
                const filter = store.getFilter('hasSponsors');

                filter.disabled = false;

                // AliceDev (s: 5) and bot_like_dev (s: 0) match; carol_us (s: null) and dave_wi (s: undefined) excluded
                expect(store.items.map(item => item.isRecord ? item.login : item.l)).toEqual(['AliceDev', 'bot_like_dev']);
                expect(store.items.map(item => item.rank)).toEqual([1, 2]);

                // Composes cleanly with country + hireable filters
                store.getFilter('isHireable').value = true;
                expect(store.items.map(item => item.isRecord ? item.login : item.l)).toEqual(['AliceDev']);
                expect(store.items[0].rank).toBe(1)
            }

            // Turbo store never hydrated non-accessed raw rows during filter
            expect(turboStore.allItems._items.every(item => !item.isRecord)).toBe(true)
        } finally {
            turboStore.destroy();
            hydratedStore.destroy()
        }
    })
});

test.describe('DevIndex.view.ViewportController Home permalink routing & boot fallback', () => {
    function createViewportStub(windowId) {
        const routes     = [],
              state      = {compareLogins: []},
              cardLayout = {activeIndex: 0},
              toggleBtn  = {
                  changeVdomRootKey(k, v) { this.aria[k] = v },
                  aria    : {},
                  disabled: false,
                  expanded: false
              },
              controls   = {
                  cls: [],
                  toggleCls(cls, add) {
                      const has = this.cls.includes(cls);
                      if (add && !has) this.cls.push(cls);
                      if (!add && has) this.cls.splice(this.cls.indexOf(cls), 1)
                  }
              },
              gridWrap   = {
                  cls: [],
                  toggleCls(cls, add) {
                      const has = this.cls.includes(cls);
                      if (add && !has) this.cls.push(cls);
                      if (!add && has) this.cls.splice(this.cls.indexOf(cls), 1)
                  }
              },
              applied    = [],
              homeCtrl   = {
                  activeUserLogin: null,
                  selectedRecord : null,
                  syncedCount    : 0,
                  applyPermalinkState(parsed) {
                      applied.push(parsed);
                      this.currentRoute = PermalinkService.formatHomeRoute(parsed)
                  },
                  currentRoute: '/home',
                  getCurrentPermalinkRoute() {
                      return this.currentRoute
                  },
                  syncFromActiveStore() {
                      this.syncedCount++
                  }
              },
              storeStub  = {
                  count      : 0,
                  isLoaded   : false,
                  isLoading  : false,
                  isStreaming: false,
                  loadCalls  : 0,
                  load() {
                      this.loadCalls++;
                      this.isLoading = true
                  }
              },
              mainCard   = {
                  items : [{controller: homeCtrl, reference: 'home-view'}, {reference: 'learn-view'}],
                  layout: cardLayout
              },
              controller = {
                  component                  : {cls: [], getTheme: Component.prototype.getTheme, parent: null, theme: null, windowId},
                  consumePendingHomePermalink: ViewportController.prototype.consumePendingHomePermalink,
                  defaultHash                : '/home',
                  ensureContributorsLoaded   : ViewportController.prototype.ensureContributorsLoaded,
                  getCardIndex               : ViewportController.prototype.getCardIndex,
                  getHomeController          : ViewportController.prototype.getHomeController,
                  getReference(ref) {
                      if (ref === 'controls-toggle-button') return toggleBtn;
                      if (ref === 'controls') return controls;
                      if (ref === 'grid-wrapper') return gridWrap;
                      if (ref === 'main-content') return mainCard;
                      return null
                  },
                  getState                   : key => state[key],
                  getStateProvider           : () => ({getStore: key => key === 'contributors' ? storeStub : null}),
                  isDestroyed                : false,
                  isHomeViewActive           : ViewportController.prototype.isHomeViewActive,
                  onHomeRoute                : ViewportController.prototype.onHomeRoute,
                  pendingHomePermalink       : null,
                  pendingSelfHomeRoutes      : [],
                  setControlsExpanded        : ViewportController.prototype.setControlsExpanded,
                  setState                   : (key, value) => state[key] = value,
                  setTheme                   : ViewportController.prototype.setTheme,
                  syncCompareRoute           : ViewportController.prototype.syncCompareRoute,
                  syncHeaderActiveButton     : () => {},
                  syncHomeRoute              : ViewportController.prototype.syncHomeRoute,
                  timeout                    : async () => {},
                  windowId
              };

        return {applied, cardLayout, controller, controls, gridWrap, homeCtrl, mainCard, routes, state, storeStub, toggleBtn}
    }

    test('registers /home?{*query} and #home?{*query} routes alongside /home and normalizes slashless #home permalinks', () => {
        expect(ViewportController.config.routes['/home']).toBe('onHomeRoute');
        expect(ViewportController.config.routes['/home\\?{*query}']).toBe('onHomeRoute');
        expect(ViewportController.config.routes['home']).toBe('onHomeRoute');
        expect(ViewportController.config.routes['home\\?{*query}']).toBe('onHomeRoute');

        const main        = Neo.ns('Neo.Main', true),
              previousSet = main.setRoute,
              windowId    = 'devindex-permalink-route-test',
              {applied, controller, homeCtrl, routes} = createViewportStub(windowId);

        try {
            main.setRoute = payload => routes.push(payload);

            // Opening #home?user=AliceDev applies state AND canonicalizes slashless hash to /home?user=AliceDev
            controller.onHomeRoute({}, {hashString: 'home?user=AliceDev&country=de'});

            expect(applied).toHaveLength(1);
            expect(applied[0]).toMatchObject({country: 'DE', user: 'AliceDev'});
            expect(routes.at(-1)).toEqual({
                replace : true,
                value   : '/home?user=AliceDev&country=DE',
                windowId
            });

            // Re-entering onHomeRoute with the already-applied canonical route for the selected user is a clean no-op
            homeCtrl.selectedRecord = {login: 'AliceDev'};
            controller.onHomeRoute({}, {hashString: '/home?user=AliceDev&country=DE'});
            expect(applied).toHaveLength(1);

            // Rapid consecutive syncHomeRoute calls do not roll back newer filter state when an earlier echo arrives
            homeCtrl.currentRoute = '/home?country=DE&hireable=1&sponsors=1';
            controller.syncHomeRoute('/home?country=DE&hireable=1', true);
            controller.syncHomeRoute('/home?country=DE&hireable=1&sponsors=1', true);

            // Stale echo for the first write arrives while live state already includes sponsors=1 -> ignored cleanly
            controller.onHomeRoute({}, {hashString: '/home?country=DE&hireable=1'});
            expect(applied).toHaveLength(1);

            // Second echo arrives and drains the queue cleanly
            controller.onHomeRoute({}, {hashString: '/home?country=DE&hireable=1&sponsors=1'});
            expect(applied).toHaveLength(1);
            expect(controller.pendingSelfHomeRoutes).toEqual([]);

            // Subsequent external navigation (e.g. browser Back to another query) applies normally
            controller.onHomeRoute({}, {hashString: '/home?country=US'});
            expect(applied).toHaveLength(2);
            expect(applied[1]).toMatchObject({country: 'US'});

            // Browser Back from /home?country=US to plain /home resets Home state instead of calling syncFromActiveStore()
            const syncedBeforeBack = homeCtrl.syncedCount;
            controller.onHomeRoute({}, {hashString: '/home'}, {hashString: '/home?country=US'});
            expect(applied).toHaveLength(3);
            expect(applied[2]).toEqual(PermalinkService.normalizeState());
            expect(homeCtrl.syncedCount).toBe(syncedBeforeBack)
        } finally {
            main.setRoute = previousSet
        }
    });

    test('imports ?user= and ?country= boot search both without hash and with legacy ?country=de#/home, while hash query wins', () => {
        const addon           = Neo.ns('Neo.main.addon', true),
              main            = Neo.ns('Neo.Main', true),
              previousStorage = addon.LocalStorage,
              previousSet     = main.setRoute,
              previousConfigs = Neo.windowConfigs;

        try {
            addon.LocalStorage = {
                readLocalStorageItem: async () => ({value: {devindexSlowHeaderVisuals: null, devindexAnimateGridVisuals: null}})
            };

            // 1. No hash + ?user=AliceDev&country=de -> imported into defaultHash & pendingHomePermalink
            {
                const windowId = 'devindex-permalink-boot-search',
                      {controller, routes} = createViewportStub(windowId);

                main.setRoute = payload => routes.push(payload);
                Neo.windowConfigs = {[windowId]: {
                    prefersDarkTheme: true,
                    themes          : ['neo-theme-neo-dark', 'neo-theme-neo-light'],
                    url             : {
                        base  : 'http://localhost:8090/apps/devindex/',
                        href  : 'http://localhost:8090/apps/devindex/?user=AliceDev&country=de',
                        search: '?user=AliceDev&country=de'
                    }
                }};

                ViewportController.prototype.onComponentConstructed.call(controller);

                expect(controller.defaultHash).toBe('/home?user=AliceDev&country=DE');
                expect(routes).toEqual([{
                    replace : true,
                    value   : '/home?user=AliceDev&country=DE',
                    windowId
                }]);
                expect(controller.consumePendingHomePermalink()).toMatchObject({
                    country: 'DE',
                    user   : 'AliceDev'
                });
                expect(controller.consumePendingHomePermalink()).toBeNull()
            }

            // 2. Legacy search + bare #/home (?country=de#/home) -> preserves search filter and canonicalizes to #/home?country=DE
            {
                const windowId = 'devindex-permalink-boot-legacy-search-home-hash',
                      {applied, controller, routes} = createViewportStub(windowId);

                main.setRoute = payload => routes.push(payload);
                Neo.windowConfigs = {[windowId]: {
                    prefersDarkTheme: true,
                    themes          : ['neo-theme-neo-dark', 'neo-theme-neo-light'],
                    url             : {
                        base  : 'http://localhost:8090/apps/devindex/',
                        href  : 'http://localhost:8090/apps/devindex/?country=de#/home',
                        search: '?country=de'
                    }
                }};

                ViewportController.prototype.onComponentConstructed.call(controller);

                expect(routes).toEqual([{
                    replace : true,
                    value   : '/home?country=DE',
                    windowId
                }]);

                // Initial /home route dispatch consumes and applies pendingHomePermalink instead of wiping it
                controller.onHomeRoute({}, {hashString: '/home'});
                expect(applied).toHaveLength(1);
                expect(applied[0]).toMatchObject({country: 'DE'});
                expect(controller.consumePendingHomePermalink()).toBeNull()
            }

            // 3. Hash already carries its own query (?country=DE#/home?country=FR) -> hash query wins over search
            {
                const windowId = 'devindex-permalink-boot-hash-query-wins',
                      {controller, routes} = createViewportStub(windowId);

                main.setRoute = payload => routes.push(payload);
                Neo.windowConfigs = {[windowId]: {
                    prefersDarkTheme: true,
                    themes          : ['neo-theme-neo-dark', 'neo-theme-neo-light'],
                    url             : {
                        base  : 'http://localhost:8090/apps/devindex/',
                        href  : 'http://localhost:8090/apps/devindex/?country=DE#/home?country=FR',
                        search: '?country=DE'
                    }
                }};

                ViewportController.prototype.onComponentConstructed.call(controller);

                expect(routes).toEqual([]);
                expect(controller.consumePendingHomePermalink()).toBeNull()
            }
        } finally {
            addon.LocalStorage = previousStorage;
            main.setRoute      = previousSet;
            Neo.windowConfigs  = previousConfigs
        }
    });

    test('setControlsExpanded synchronizes toggle button ARIA state, drawer class, and ignores stale open timeout after rapid double-click', async () => {
        const {controller, controls, gridWrap, toggleBtn} = createViewportStub('devindex-controls-expand');

        await controller.setControlsExpanded(true);
        expect(toggleBtn.expanded).toBe(true);
        expect(toggleBtn.aria['aria-expanded']).toBe('true');
        expect(controls.cls).toContain('neo-expanded');
        expect(gridWrap.cls).toContain('neo-extend-margin-right');

        // Calling expand again is a clean no-op
        await controller.setControlsExpanded(true);
        expect(controls.cls).toEqual(['neo-expanded']);

        await controller.setControlsExpanded(false);
        expect(toggleBtn.expanded).toBe(false);
        expect(toggleBtn.aria['aria-expanded']).toBe('false');
        expect(controls.cls).not.toContain('neo-expanded');
        expect(gridWrap.cls).not.toContain('neo-extend-margin-right');

        // Rapid double-click within 250ms: open starts timer, close completes immediately, stale open timer must NOT re-add margin
        let releaseOpenTimer;
        controller.timeout = ms => ms > 0 ? new Promise(resolve => { releaseOpenTimer = resolve }) : Promise.resolve();

        const openPromise = controller.setControlsExpanded(true);
        await controller.setControlsExpanded(false);

        expect(controls.cls).not.toContain('neo-expanded');
        expect(gridWrap.cls).not.toContain('neo-extend-margin-right');

        releaseOpenTimer();
        await openPromise;

        expect(toggleBtn.expanded).toBe(false);
        expect(controls.cls).not.toContain('neo-expanded');
        expect(gridWrap.cls).not.toContain('neo-extend-margin-right')
    })
});

test.describe('DevIndex ProfileContainer Copy Profile Link & neutral unknown-developer notice', () => {
    let previousWorker;

    test.beforeEach(() => {
        previousWorker    = Neo.currentWorker;
        Neo.currentWorker = {
            canPaintTheme   : () => true,
            insertThemeFiles: () => {},
            isSharedWorker  : false,
            on              : () => {},
            un              : () => {}
        }
    });

    test.afterEach(() => {
        Neo.currentWorker = previousWorker
    });

    test('Copy Profile Link writes canonical #/home?user= URL through DomAccess and announces accessible Copied! feedback', async () => {
        const domAccess       = Neo.ns('Neo.main.DomAccess', true),
              prevWrite       = domAccess.writeClipboardText,
              prevConfigs     = Neo.windowConfigs,
              clipboardWrites = [],
              profile         = Neo.create(ProfileContainer, {appName, windowId: 1});

        profile.timeout = async () => {};

        try {
            Neo.windowConfigs = {
                1: {url: {href: 'https://neomjs.com/devindex/?country=US#/home?country=DE'}}
            };
            domAccess.writeClipboardText = async payload => {
                clipboardWrites.push(payload);
                return true
            };

            const copyBtn = profile.profileContent.getReference('profile-copy-link-button'),
                  status  = profile.profileContent.getReference('profile-copy-status');

            expect(copyBtn.disabled).toBe(true);
            expect(status.vdom['aria-live']).toBe('polite');
            expect(status.vdom.role).toBe('status');

            profile.updateRecord({login: 'AliceDev', name: 'Alice Developer'});
            expect(copyBtn.disabled).toBe(false);
            expect(copyBtn.ariaLabel).toBe('Copy canonical profile link for @AliceDev');

            // Observe feedback before timeout resolves
            let releaseTimeout;
            profile.timeout = () => new Promise(resolve => { releaseTimeout = resolve });

            const copyPromise = profile.onCopyProfileLinkClick();
            await Promise.resolve();
            await Promise.resolve();

            expect(clipboardWrites).toEqual([{
                text    : 'https://neomjs.com/devindex/#/home?user=AliceDev',
                windowId: 1
            }]);
            expect(copyBtn.text).toBe('Copied!');
            expect(status.text).toContain('Copied!');

            releaseTimeout();
            expect(await copyPromise).toBe(true);
            expect(copyBtn.text).toBe('Copy Profile Link');
            expect(status.text).toBe('');

            // Clipboard refusal reports failure without throwing or falsely claiming Copied!
            domAccess.writeClipboardText = async () => false;
            profile.timeout = () => new Promise(resolve => { releaseTimeout = resolve });

            const deniedPromise = profile.onCopyProfileLinkClick();
            await Promise.resolve();
            await Promise.resolve();

            expect(copyBtn.text).toBe('Copy Profile Link');
            expect(status.text).toContain('Could not copy');

            releaseTimeout();
            expect(await deniedPromise).toBe(false)
        } finally {
            domAccess.writeClipboardText = prevWrite;
            Neo.windowConfigs            = prevConfigs;
            profile.destroy()
        }
    });

    test('unknown-developer notice uses neutral top-50,000 copy, links to devindex-opt-in, dismisses cleanly, and clears on valid profile', () => {
        const profile   = Neo.create(ProfileContainer, {appName, windowId: 1}),
              dismissed = [];

        profile.getController = () => ({
            getHandlerScope             : () => null,
            onUnknownUserNoticeDismissed: () => dismissed.push(true)
        });

        try {
            const notice     = profile.profileContent.getReference('unknown-user-notice'),
                  noticeText = profile.profileContent.getReference('unknown-user-text'),
                  noticeLink = profile.profileContent.getReference('unknown-user-link'),
                  dismissBtn = profile.profileContent.getReference('unknown-user-dismiss');

            expect(notice.hidden).toBe(true);

            profile.showUnknownUserNotice('@missing_dev_999');

            expect(notice.hidden).toBe(false);
            expect(noticeText.text).toContain('@missing_dev_999');
            expect(noticeText.text).toContain('not currently in the top 50,000');
            expect(noticeText.text.toLowerCase()).not.toContain('opt-out');
            expect(noticeText.text.toLowerCase()).not.toContain('opted out');
            expect(noticeLink.vdom.cn[0].href).toBe('https://github.com/neomjs/devindex-opt-in');

            // Dismissing hides notice and notifies controller
            dismissBtn.callHandler({});
            expect(notice.hidden).toBe(true);
            expect(dismissed).toEqual([true]);

            // Showing again then selecting a valid developer hides notice automatically
            profile.showUnknownUserNotice('missing_dev_999');
            expect(notice.hidden).toBe(false);
            profile.updateRecord({login: 'AliceDev', name: 'Alice Developer'});
            expect(notice.hidden).toBe(true)
        } finally {
            profile.destroy()
        }
    })
});

test.describe('DevIndex.view.home.MainContainerController permalink hydration, streaming, and Copy View Link', () => {
    let previousWorker;

    test.beforeEach(() => {
        previousWorker    = Neo.currentWorker;
        Neo.currentWorker = {
            canPaintTheme   : () => true,
            insertThemeFiles: () => {},
            isSharedWorker  : false,
            on              : () => {},
            un              : () => {}
        }
    });

    test.afterEach(() => {
        Neo.currentWorker = previousWorker
    });

    function createHomeControllerHarness({initialItems=[], isStreaming=false, windowId=1}={}) {
        const store         = Neo.create(Contributors, {autoLoad: false, pipeline: null}),
              syncedRoutes  = [],
              expandedCalls = [],
              selectedRows  = [],
              scrolledTo    = [];

        store.isStreaming = isStreaming;

        if (initialItems.length > 0) {
            store.add(initialItems.map(item => ({...item})))
        }

        const viewportCtrl = {
            homeActive: true,
            isHomeViewActive() { return this.homeActive },
            setControlsExpanded(val) { expandedCalls.push(val) },
            syncHomeRoute(route, replace) { syncedRoutes.push({replace, route}) }
        };

        const controls = Neo.create(ControlsContainer, {appName, windowId}),
              profile  = controls.getReference('profile-container'),
              tabs     = controls.getReference('controls-tab-container');

        const gridStub = {
            isLoading: false,
            rowHeight: 50,
            store,
            view     : {
                availableHeight  : 500,
                isVdomUpdating   : false,
                mounted          : true,
                getRecordId      : record => record.login,
                on() {},
                rowSelectionModel: {
                    deselectAllRows: () => {},
                    selectRow      : id => selectedRows.push(id)
                },
                scrollToOffset   : offset => scrolledTo.push(offset),
                un() {}
            }
        };

        const state = {dataMode: 'total'},
              root  = Neo.create(Container, {
                  appName,
                  controller   : MainContainerController,
                  stateProvider: MainContainerStateProvider,
                  windowId,
                  items        : [controls]
              });

        const controller = root.controller;

        // Wire mock grid and viewport controller cleanly without altering real ControlsContainer / ProfileContainer
        const origGetRef = controller.getReference.bind(controller);
        controller.getReference = ref => ref === 'grid' ? gridStub : origGetRef(ref);
        controller.getViewportController = () => viewportCtrl;
        controller.getState = key => state[key];
        controller.setState = (key, val) => { state[key] = val };
        controller.timeout  = async () => {};

        store.on({
            filter: controller.onContributorsStoreFilter,
            load  : controller.onContributorsStoreLoad,
            sort  : controller.onContributorsStoreSort,
            scope : controller
        });

        return {
            cleanup() {
                root.destroy();
                store.destroy()
            },
            controller,
            controls,
            expandedCalls,
            gridStub,
            profile,
            scrolledTo,
            selectedRows,
            state,
            store,
            syncedRoutes,
            tabs,
            viewportCtrl
        }
    }

    test('applies all permalink filters & dataMode in one batched pass without feedback loops and syncs ControlsContainer', async () => {
        const h = createHomeControllerHarness({initialItems: samplePojos});

        let filterEvents = 0;
        const onFilter = () => { filterEvents++ };
        h.store.on('filter', onFilter);

        try {
            h.controller.applyPermalinkState(PermalinkService.parse(
                '#/home?country=de&hireable=1&sponsors=1&login=alice&name=Alice&bio=Rust&org=neomjs&repo=neomjs/neo&noauto=1&mode=commits'
            ));

            // Single batched store.filter() pass and ZERO route echo loops back into ViewportController
            expect(filterEvents).toBe(1);
            expect(h.syncedRoutes).toEqual([]);
            expect(h.state.dataMode).toBe('commits');
            expect(h.store.count).toBe(1);
            expect(h.store.items[0].l).toBe('AliceDev');

            // ControlsContainer inputs, checkboxes, and dataMode radio all synchronized
            expect(h.controls.getReference('country-field').getSubmitValue()).toBe('de');
            expect(h.controls.getReference('login-field').getSubmitValue()).toBe('alice');
            expect(h.controls.getReference('name-field').getSubmitValue()).toBe('Alice');
            expect(h.controls.getReference('bio-field').getSubmitValue()).toBe('Rust');
            expect(h.controls.getReference('hireable-checkbox').checked).toBe(true);
            expect(h.controls.getReference('sponsors-checkbox').checked).toBe(true);
            expect(h.controls.getReference('hide-automation-checkbox').checked).toBe(true);
            expect(h.controls.getReference('data-mode-commits').checked).toBe(true);
            expect(h.controls.getReference('data-mode-total').checked).toBe(false);

            // External route protection: filtering while another view is active never clobbers its route
            h.viewportCtrl.homeActive = false;
            h.store.getFilter('login').value = null;
            expect(h.syncedRoutes).toEqual([]);

            // Re-activating Home and toggling sponsors updates URL cleanly
            h.viewportCtrl.homeActive = true;
            await h.controller.onSponsorsChange({value: false});
            expect(h.store.getFilter('hasSponsors').disabled).toBe(true);
            expect(h.syncedRoutes.at(-1).route).not.toContain('sponsors=1')
        } finally {
            h.store.un('filter', onFilter);
            h.cleanup()
        }
    });

    test('handles progressive streaming for ?user= without premature unknown notice, resolves case-insensitively, and surfaces unknown only after load completes', async () => {
        const h = createHomeControllerHarness({initialItems: [samplePojos[2]], isStreaming: true});

        try {
            // 1. Deep-link to mixed-case 'alicedev' while streaming chunk 1 only has carol_us
            h.controller.applyPermalinkState(PermalinkService.parse('#home?user=alicedev'));

            const notice = h.profile.profileContent.getReference('unknown-user-notice');
            expect(notice.hidden).toBe(true);
            expect(h.profile.currentRecord).toBeNull();
            expect(h.expandedCalls).toEqual([]);

            // 2. Chunk 2 arrives containing AliceDev while still streaming -> scrolls immediately AND schedules settled re-scroll
            h.store.add([samplePojos[0]]);
            await Promise.resolve();

            expect(h.profile.currentRecord?.login).toBe('AliceDev');
            expect(h.selectedRows).toEqual(['AliceDev']);
            expect(h.scrolledTo).toHaveLength(1);
            expect(h.tabs.activeIndex).toBe(1);
            expect(h.expandedCalls).toEqual([true]);
            expect(notice.hidden).toBe(true);
            expect(h.syncedRoutes.at(-1)?.route).toBe('/home?user=AliceDev');

            // 2b. Final chunk settles stream -> re-scrolls once to updated full-height offset unless user scrolled manually
            h.store.add([samplePojos[1]]);
            h.store.isStreaming = false;
            h.store.fire('load', {isLoading: false, items: h.store.items});
            await Promise.resolve();
            expect(h.scrolledTo).toHaveLength(2);

            // 2c. Manual user scroll during streaming cancels the post-stream re-scroll
            h.store.isStreaming = true;
            h.controller.applyPermalinkState(PermalinkService.parse('#/home?user=bot_like_dev'));
            await Promise.resolve();
            const countAfterInitialScroll = h.scrolledTo.length;

            h.controller.programmaticScrollUntil = 0;
            h.controller.onGridIsScrollingChange({value: true});
            h.store.isStreaming = false;
            h.store.fire('load', {isLoading: false, items: h.store.items});
            await Promise.resolve();
            expect(h.scrolledTo).toHaveLength(countAfterInitialScroll);

            // 2d. Clicking a row writes ?user=<login> to URL
            h.controller.onGridSelect({record: {login: 'carol_us'}});
            expect(h.syncedRoutes.at(-1)?.route).toBe('/home?user=carol_us');

            // 3. Unknown user while still streaming does NOT show notice prematurely
            h.store.isStreaming = true;
            h.controller.applyPermalinkState(PermalinkService.parse('#/home?user=not_in_index_xyz'));
            expect(notice.hidden).toBe(true);

            // 4. Stream completes -> neutral notice appears with opt-in link
            h.store.isStreaming = false;
            h.store.fire('load', {isLoading: false, items: h.store.items});

            expect(notice.hidden).toBe(false);
            expect(h.profile.profileContent.getReference('unknown-user-text').text).toContain('@not_in_index_xyz');
            expect(h.profile.profileContent.getReference('unknown-user-text').text).toContain('not currently in the top 50,000');
            expect(h.tabs.activeIndex).toBe(1)
        } finally {
            h.cleanup()
        }
    });

    test('Copy View Link copies canonical active-filters and sort URL and announces accessible Copied! feedback', async () => {
        const domAccess       = Neo.ns('Neo.main.DomAccess', true),
              prevWrite       = domAccess.writeClipboardText,
              prevConfigs     = Neo.windowConfigs,
              clipboardWrites = [],
              h               = createHomeControllerHarness({initialItems: samplePojos});

        try {
            Neo.windowConfigs = {
                1: {url: {href: 'https://neomjs.com/devindex/?legacy=1#/home'}}
            };
            domAccess.writeClipboardText = async payload => {
                clipboardWrites.push(payload);
                return true
            };

            h.controller.applyPermalinkState({
                country : 'DE',
                hireable: true,
                mode    : 'public',
                sort    : 'commits:desc',
                sponsors: true
            });

            expect(h.store.sorters[0].property).toBe('commitRatio');
            expect(h.store.sorters[0].direction).toBe('DESC');

            // User-triggered sort updates the Home URL route
            h.store.sort({direction: 'ASC', property: 'rank'});
            expect(h.syncedRoutes.at(-1)?.route).toBe('/home?country=DE&hireable=1&sponsors=1&mode=public&sort=rank%3Aasc');

            h.store.sort({direction: 'DESC', property: 'commitRatio'});

            const copyBtn = h.controls.getReference('copy-view-link-button'),
                  status  = h.controls.getReference('controls-copy-status');

            expect(status.vdom['aria-live']).toBe('polite');
            expect(status.vdom.role).toBe('status');

            let releaseTimeout;
            h.controller.timeout = () => new Promise(resolve => { releaseTimeout = resolve });

            const copyPromise = h.controller.onCopyViewLinkClick();
            await Promise.resolve();
            await Promise.resolve();

            expect(clipboardWrites).toEqual([{
                text    : 'https://neomjs.com/devindex/#/home?country=DE&hireable=1&sponsors=1&mode=public&sort=commits%3Adesc',
                windowId: 1
            }]);
            expect(copyBtn.text).toBe('Copied!');
            expect(status.text).toContain('Copied!');

            releaseTimeout();
            expect(await copyPromise).toBe(true);
            expect(copyBtn.text).toBe('Copy View Link');
            expect(status.text).toBe('')
        } finally {
            domAccess.writeClipboardText = prevWrite;
            Neo.windowConfigs            = prevConfigs;
            h.cleanup()
        }
    })
});
