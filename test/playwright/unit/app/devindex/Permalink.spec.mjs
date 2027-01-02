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
        lu: '2026-01-01T00:00:00Z',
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
        fy: 2021,
        h : 0,
        i : '1002',
        l : 'bot_like_dev',
        lu: '2026-01-02T00:00:00Z',
        n : 'Automated Runner',
        o : [['google', '1342004']],
        py: [0, 0],
        s : 0,
        tc: 2000,
        tr: ['google/closure', 1500],
        y : [1000, 1000]
    },
    {
        b : 'Distributed systems in Go',
        cc: 'US',
        cy: [300, 400],
        fl: 980,
        fy: 2019,
        h : 1,
        i : '1003',
        l : 'carol_us',
        lu: '2026-01-03T00:00:00Z',
        n : 'Carol Engineer',
        o : [['vercel', '14985020']],
        py: [50, 50],
        s : null,
        tc: 1500,
        tr: ['vercel/next.js', 800],
        y : [700, 800]
    },
    {
        b : 'Open source Rust maintainer',
        cc: 'WI',
        cy: [200, 250],
        fl: 90,
        fy: 2023,
        h : 1,
        i : '1004',
        l : 'dave_wi',
        lu: '2026-01-04T00:00:00Z',
        n : 'Dave Region',
        o : [],
        py: [0, 0],
        tc: 900,
        tr: null,
        y : [400, 500]
    }
];

test.describe('DevIndex.view.home.PermalinkService', () => {
    test('parses routes and queries into SavedViews-compatible presets plus user, preserving C#, country names, and dropping unknown countries', () => {
        expect(PermalinkService.isHomeHash('#/home')).toBe(true);
        expect(PermalinkService.isHomeHash('#/home?user=tobiu')).toBe(true);
        expect(PermalinkService.isHomeHash('#home?user=tobiu')).toBe(true);
        expect(PermalinkService.isHomeHash('home?country=de')).toBe(true);
        expect(PermalinkService.isHomeHash('#/homepage')).toBe(false);
        expect(PermalinkService.isHomeHash('#/compare?compare=a,b')).toBe(false);

        const parsed = PermalinkService.parse('#home?user=@@AliceDev&country=Germany&hireable=1&sponsors=true&noauto=yes&mode=COMMITS&q=rust&org=neomjs&repo=neomjs/neo&sort=commits:desc&utm_source=x');

        expect(parsed).toEqual({
            dataMode: 'commits',
            filters : {
                bio          : 'rust',
                commitRatio  : 90,
                countryCode  : 'DE',
                hasSponsors  : true,
                isHireable   : true,
                login        : null,
                name         : null,
                organization : 'neomjs',
                topRepo      : 'neomjs/neo',
                watchlistOnly: false
            },
            sortDirection: 'DESC',
            sortProperty : 'commitRatio',
            user         : 'AliceDev'
        });

        // Explicit bio takes precedence over q alias
        expect(PermalinkService.parse('?bio=wasm&q=rust').filters.bio).toBe('wasm');

        // Literal '#' inside query values (e.g. C#, F#) preserves every filter cleanly
        expect(PermalinkService.parse('?country=DE&bio=C#').filters).toMatchObject({bio: 'C#', countryCode: 'DE'});
        expect(PermalinkService.parse('/home?country=DE&bio=C#').filters).toMatchObject({bio: 'C#', countryCode: 'DE'});
        expect(PermalinkService.parse('#/home?country=DE&bio=C#').filters).toMatchObject({bio: 'C#', countryCode: 'DE'});

        // Country accepts ISO codes, full names, and aliases; drops unknown values cleanly
        expect(PermalinkService.normalizeCountry('de')).toBe('DE');
        expect(PermalinkService.normalizeCountry('Germany')).toBe('DE');
        expect(PermalinkService.normalizeCountry('United States')).toBe('US');
        expect(PermalinkService.normalizeCountry('USA')).toBe('US');
        expect(PermalinkService.normalizeCountry('WI')).toBe('WI');
        expect(PermalinkService.normalizeCountry('Narnia')).toBeNull();
        expect(PermalinkService.normalizeCountry('XX')).toBeNull();
        expect(PermalinkService.parse('?country=Narnia&hireable=1').filters).toMatchObject({countryCode: null, isHireable: true});

        // Non-home hashes return clean defaults without leaking Compare params
        expect(PermalinkService.parse('#/compare?compare=tobiu,torvalds&country=DE')).toEqual(PermalinkService.parse(''))
    });

    test('serializes and restores ALL sortable DevIndex columns including Since, Updated, Sponsors, Top Repo, and year columns', () => {
        const allSortableCases = [
            ['rank',                      'ASC',  'rank:asc',       'rank'],
            ['login',                     'DESC', 'login:desc',     'login'],
            ['totalContributions',        'ASC',  'total:asc',      'totalContributions'],
            ['commitRatio',               'DESC', 'commits:desc',   'commitRatio'],
            ['privateContributionsRatio', 'DESC', 'private:desc',   'privateContributionsRatio'],
            ['heuristics',                'DESC', 'heuristics:desc','heuristics'],
            ['activity',                  'DESC', 'activity:desc',  'activity'],
            ['topRepo',                   'DESC', 'repo:desc',      'topRepoCount'],
            ['topRepoCount',              'ASC',  'repo:asc',       'topRepoCount'],
            ['company',                   'ASC',  'company:asc',    'company'],
            ['website',                   'DESC', 'website:desc',   'website'],
            ['linkedinUrl',               'DESC', 'linkedin:desc',  'linkedinUrl'],
            ['isHireable',                'DESC', 'hireable:desc',  'isHireable'],
            ['twitter',                   'DESC', 'twitter:desc',   'twitter'],
            ['organizations',             'DESC', 'orgs:desc',      'organizations'],
            ['followers',                 'DESC', 'followers:desc', 'followers'],
            ['hasSponsors',               'DESC', 'sponsors:desc',  'hasSponsors'],
            ['firstYear',                 'ASC',  'since:asc',      'firstYear'],
            ['lastUpdated',               'DESC', 'updated:desc',   'lastUpdated'],
            ['y2025',                     'DESC', 'y2025:desc',     'y2025'],
            ['id',                        'ASC',  'id:asc',         'id']
        ];

        for (const [sortProperty, sortDirection, expectedToken, expectedRestored] of allSortableCases) {
            const route = PermalinkService.formatHomeRoute({
                dataMode: 'total',
                filters : {},
                sortDirection,
                sortProperty
            });

            expect(route, `formatHomeRoute for ${sortProperty}:${sortDirection}`).toBe(`/home?sort=${encodeURIComponent(expectedToken)}`);

            const parsed = PermalinkService.parse(`#${route}`);
            expect(parsed.sortProperty, `restored sortProperty for ${sortProperty}`).toBe(expectedRestored);
            expect(parsed.sortDirection, `restored sortDirection for ${sortProperty}`).toBe(sortDirection)
        }

        // Mode-default DESC total sorts omit sort param; invalid sort tokens/directions drop cleanly
        expect(PermalinkService.formatHomeRoute({dataMode: 'total', sortDirection: 'DESC', sortProperty: 'totalContributions'})).toBe('/home');
        expect(PermalinkService.formatHomeRoute({dataMode: 'commits', sortDirection: 'DESC', sortProperty: 'totalCommits'})).toBe('/home?mode=commits');
        expect(PermalinkService.normalizeSort('nonexistent:desc', 'total')).toBeNull();
        expect(PermalinkService.normalizeSort('since:sideways', 'total')).toBeNull();

        // Watchlist filter is local-only and omitted from share URLs
        expect(PermalinkService.formatHomeRoute({filters: {watchlistOnly: true}})).toBe('/home');

        // Full round-trip with C# bio and buildShareUrl stripping stale page query
        const fullRoute = PermalinkService.formatHomeRoute({
            dataMode     : 'commits',
            filters      : {
                bio         : 'C#',
                commitRatio : 90,
                countryCode : 'Germany',
                hasSponsors : true,
                isHireable  : true,
                login       : 'alice',
                name        : 'Alice',
                organization: 'neomjs',
                topRepo     : 'neomjs/neo'
            },
            sortDirection: 'DESC',
            sortProperty : 'commitRatio'
        }, '@AliceDev');

        expect(fullRoute).toBe('/home?user=AliceDev&country=DE&hireable=1&sponsors=1&login=alice&name=Alice&bio=C%23&org=neomjs&repo=neomjs%2Fneo&noauto=1&mode=commits&sort=commits%3Adesc');
        expect(PermalinkService.formatHomeRoute(PermalinkService.parse(`#${fullRoute}`))).toBe(fullRoute);

        expect(PermalinkService.buildShareUrl({
            baseUrl: 'https://neomjs.com/devindex/?country=US&compare=a,b#/analytics',
            user   : 'AliceDev'
        })).toBe('https://neomjs.com/devindex/#/home?user=AliceDev')
    })
});

test.describe('DevIndex.store.Contributors case-insensitive lookup & single Sponsorable checkbox', () => {
    test('getCanonicalKey resolves logins even when store was re-sorted mid-stream, and ControlsContainer renders exactly 1 Sponsorable Only checkbox', () => {
        const store = Neo.create(Contributors, {autoLoad: false, pipeline: null});

        try {
            store.sort({direction: 'DESC', property: 'followers'});
            store.add([{...samplePojos[0]}, {...samplePojos[1]}]);
            expect(store.get('alicedev')?.login).toBe('AliceDev');

            // Adding a higher-follower item inserts at index 0 (< loginIndexCount); fallback scan still resolves it
            store.add([{...samplePojos[2]}]);
            expect(store.get('CAROL_US')?.login).toBe('carol_us')
        } finally {
            store.destroy()
        }

        const searchItems    = ControlsContainer.config.items[0].items[0].items,
              sponsorChecks  = searchItems.filter(item => item.valueLabel === 'Sponsorable Only');

        expect(sponsorChecks).toHaveLength(1)
    })
});

test.describe('DevIndex.view.ViewportController Home permalink routing & rapid toggle guard', () => {
    function createViewportStub(windowId) {
        const routes     = [],
              state      = {compareLogins: []},
              cardLayout = {activeIndex: 0},
              toggleBtn  = {
                  aria    : {},
                  changeVdomRootKey(k, v) { this.aria[k] = v },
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
                  applyPermalink(parsed) {
                      applied.push(parsed)
                  }
              },
              storeStub  = {
                  count      : 0,
                  isLoaded   : false,
                  isLoading  : false,
                  isStreaming: false,
                  load() { this.isLoading = true }
              },
              mainCard   = {
                  items : [{controller: homeCtrl, reference: 'home-view'}, {reference: 'learn-view'}],
                  layout: cardLayout
              },
              controller = {
                  appliedBootHomeRoute       : null,
                  component                  : {cls: [], getTheme: Component.prototype.getTheme, parent: null, theme: null, windowId},
                  consumePendingHomePermalink: ViewportController.prototype.consumePendingHomePermalink,
                  controlsToggleSeq          : 0,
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
                  onHomeRoute                : ViewportController.prototype.onHomeRoute,
                  pendingHomePermalink       : null,
                  setControlsExpanded        : ViewportController.prototype.setControlsExpanded,
                  setState                   : (key, value) => state[key] = value,
                  setTheme                   : ViewportController.prototype.setTheme,
                  syncCompareRoute           : ViewportController.prototype.syncCompareRoute,
                  syncHeaderActiveButton     : () => {},
                  timeout                    : async () => {},
                  windowId
              };

        return {applied, cardLayout, controller, controls, gridWrap, homeCtrl, mainCard, routes, state, storeStub, toggleBtn}
    }

    test('routes #home? and #/home? read-only without overwriting URL, resets on Back from /home?..., and preserves filtered state on plain /home', () => {
        expect(ViewportController.config.routes['/home']).toBe('onHomeRoute');
        expect(ViewportController.config.routes['/home\\?{*query}']).toBe('onHomeRoute');
        expect(ViewportController.config.routes['home']).toBe('onHomeRoute');
        expect(ViewportController.config.routes['home\\?{*query}']).toBe('onHomeRoute');

        const main        = Neo.ns('Neo.Main', true),
              previousSet = main.setRoute,
              windowId    = 'devindex-permalink-route-test',
              {applied, controller, routes} = createViewportStub(windowId);

        try {
            main.setRoute = payload => routes.push(payload);

            // Opening #home?user=AliceDev&country=de applies parsed state and writes ZERO routes
            controller.onHomeRoute({}, {hashString: 'home?user=AliceDev&country=de'});
            expect(applied).toHaveLength(1);
            expect(applied[0].user).toBe('AliceDev');
            expect(applied[0].filters.countryCode).toBe('DE');
            expect(routes).toEqual([]);

            // Navigating to plain /home from /analytics preserves active Home state (does NOT reset)
            controller.onHomeRoute({}, {hashString: '/home'}, {hashString: '/analytics'});
            expect(applied).toHaveLength(1);

            // Clicking DevIndex while already on plain /home preserves active Home state (RA-6)
            controller.onHomeRoute({}, {hashString: '/home'}, {hashString: '/home'});
            expect(applied).toHaveLength(1);

            // Browser Back from /home?country=US to plain /home resets cleanly
            controller.onHomeRoute({}, {hashString: '/home'}, {hashString: '/home?country=US'});
            expect(applied).toHaveLength(2);
            expect(applied[1]).toEqual(PermalinkService.parse(''))
        } finally {
            main.setRoute = previousSet
        }
    });

    test('imports ?user= and legacy ?country=de#/home on boot while hash query and non-home hashes win', () => {
        const addon           = Neo.ns('Neo.main.addon', true),
              main            = Neo.ns('Neo.Main', true),
              previousStorage = addon.LocalStorage,
              previousSet     = main.setRoute,
              previousConfigs = Neo.windowConfigs;

        try {
            addon.LocalStorage = {
                readLocalStorageItem: async () => ({value: {devindexSlowHeaderVisuals: null, devindexAnimateGridVisuals: null}})
            };

            // 1. Bare ?user=AliceDev&country=de without hash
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
                expect(routes).toEqual([{replace: true, value: '/home?user=AliceDev&country=DE', windowId}]);
                expect(controller.consumePendingHomePermalink()).toMatchObject({filters: {countryCode: 'DE'}, user: 'AliceDev'})
            }

            // 2. Legacy ?country=de#/home
            {
                const windowId = 'devindex-permalink-boot-legacy',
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
                expect(routes).toEqual([{replace: true, value: '/home?country=DE', windowId}]);

                controller.onHomeRoute({}, {hashString: '/home'});
                expect(applied).toHaveLength(1);
                expect(applied[0].filters.countryCode).toBe('DE');

                // Echo of the boot setRoute does not double-apply
                controller.onHomeRoute({}, {hashString: '/home?country=DE'});
                expect(applied).toHaveLength(1)
            }

            // 3. Hash query wins (?country=DE#/home?country=FR) and non-home hash ignores search (?country=de#/analytics)
            for (const href of [
                'http://localhost:8090/apps/devindex/?country=DE#/home?country=FR',
                'http://localhost:8090/apps/devindex/?country=de#/analytics'
            ]) {
                const windowId = `devindex-permalink-boot-${href.length}`,
                      {controller, routes} = createViewportStub(windowId);

                main.setRoute = payload => routes.push(payload);
                Neo.windowConfigs = {[windowId]: {
                    prefersDarkTheme: true,
                    themes          : ['neo-theme-neo-dark', 'neo-theme-neo-light'],
                    url             : {base: 'http://localhost:8090/apps/devindex/', href, search: '?country=de'}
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

    test('setControlsExpanded guards stale 250ms open timer after rapid double-click (RA-7)', async () => {
        const {controller, controls, gridWrap, toggleBtn} = createViewportStub('devindex-controls-expand');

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

    test('Copy Profile Link writes canonical #/home?user= URL and resets after 2s feedback', async () => {
        const domAccess       = Neo.ns('Neo.main.DomAccess', true),
              prevWrite       = domAccess.writeClipboardText,
              prevConfigs     = Neo.windowConfigs,
              clipboardWrites = [],
              profile         = Neo.create(ProfileContainer, {appName, windowId: 1});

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
            profile.updateRecord({login: 'AliceDev', name: 'Alice Developer'});
            expect(copyBtn.disabled).toBe(false);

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

            // Clipboard refusal does not falsely claim Copied!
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

    test('unknown-developer notice uses neutral copy, links to devindex-opt-in, dismisses cleanly, and clears on valid profile', () => {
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
            expect(noticeLink.vdom.cn[0].href).toBe('https://github.com/neomjs/devindex-opt-in');

            dismissBtn.callHandler({});
            expect(notice.hidden).toBe(true);
            expect(dismissed).toEqual([true]);

            profile.showUnknownUserNotice('missing_dev_999');
            profile.updateRecord({login: 'AliceDev', name: 'Alice Developer'});
            expect(notice.hidden).toBe(true)
        } finally {
            profile.destroy()
        }
    })
});

test.describe('DevIndex.view.home.MainContainerController permalink hydration, single-scroll height gate, cancellation, and Copy View Link', () => {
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

    function createHomeControllerHarness({bodyHeightPx=null, initialItems=[], isStreaming=false, windowId=1}={}) {
        const store         = Neo.create(Contributors, {autoLoad: false, pipeline: null}),
              expandedCalls = [],
              selectedRows  = [],
              scrolledTo    = [];

        let pendingUpdateResolve = null;

        store.isStreaming = isStreaming;

        if (initialItems.length > 0) {
            store.add(initialItems.map(item => ({...item})))
        }

        const viewportCtrl = {
            setControlsExpanded(val) { expandedCalls.push(val) }
        };

        const controls = Neo.create(ControlsContainer, {appName, windowId}),
              profile  = controls.getReference('profile-container'),
              tabs     = controls.getReference('controls-tab-container');

        const gridStub = {
            dataMode : 'total',
            isLoading: false,
            repaintCells() {},
            rowHeight: 50,
            store,
            syncHeaderSortState() {},
            view     : {
                availableHeight  : 500,
                body             : bodyHeightPx !== null ? {vnode: {style: {height: `${bodyHeightPx}px`}}} : null,
                getRecordId      : record => record.login,
                mounted          : true,
                on() {},
                promiseUpdate() {
                    return new Promise(resolve => { pendingUpdateResolve = resolve })
                },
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

        const controller = root.controller,
              origGetRef = controller.getReference.bind(controller);

        controller.getReference          = ref => ref === 'grid' ? gridStub : origGetRef(ref);
        controller.getViewportController = () => viewportCtrl;
        controller.getState              = key => state[key];
        controller.setState              = (key, val) => { state[key] = val };
        controller.timeout               = async () => {};
        controller.bindContributorsStore(store);

        return {
            cleanup() {
                root.destroy();
                store.destroy()
            },
            controller,
            controls,
            expandedCalls,
            flushViewHeight(heightPx) {
                gridStub.view.body = {vnode: {style: {height: `${heightPx}px`}}};
                const resolve = pendingUpdateResolve;
                pendingUpdateResolve = null;
                resolve?.()
            },
            gridStub,
            profile,
            scrolledTo,
            selectedRows,
            state,
            store,
            tabs
        }
    }

    test('applyPermalink delegates to applyPreset in one filter pass and syncs ControlsContainer', () => {
        const h = createHomeControllerHarness({initialItems: samplePojos});

        let filterEvents = 0;
        const onFilter = () => { filterEvents++ };
        h.store.on('filter', onFilter);

        try {
            h.controller.applyPermalink(PermalinkService.parse(
                '#/home?country=de&hireable=1&sponsors=1&login=alice&name=Alice&bio=Rust&org=neomjs&repo=neomjs/neo&noauto=1&mode=commits&sort=since:asc'
            ));

            expect(filterEvents).toBe(1);
            expect(h.state.dataMode).toBe('commits');
            expect(h.store.count).toBe(1);
            expect(h.store.items[0].l).toBe('AliceDev');
            expect(h.store.sorters[0].property).toBe('firstYear');
            expect(h.store.sorters[0].direction).toBe('ASC');

            expect(h.controls.getReference('country-field').getSubmitValue()).toBe('de');
            expect(h.controls.getReference('login-field').getSubmitValue()).toBe('alice');
            expect(h.controls.getReference('name-field').getSubmitValue()).toBe('Alice');
            expect(h.controls.getReference('bio-field').getSubmitValue()).toBe('Rust');
            expect(h.controls.getReference('hireable-checkbox').checked).toBe(true);
            expect(h.controls.getReference('sponsors-checkbox').checked).toBe(true);
            expect(h.controls.getReference('hide-automation-checkbox').checked).toBe(true);
            expect(h.controls.getReference('data-mode-commits').checked).toBe(true)
        } finally {
            h.store.un('filter', onFilter);
            h.cleanup()
        }
    });

    test('waits until committed DOM body height can reach target row, scrolls ONCE, cancels on vertical input, and ignores sideways input', async () => {
        const items = Array.from({length: 100}, (_, idx) => ({
            ...samplePojos[0],
            l : idx === 90 ? 'DeepTarget' : `user_${idx}`,
            tc: 10000 - idx
        }));

        // Body height is only 2000px (cannot reach row 90 at 4500px yet)
        const h = createHomeControllerHarness({bodyHeightPx: 2000, initialItems: items});

        try {
            h.controller.applyPermalink(PermalinkService.parse('#/home?user=deeptarget'));

            // Profile opens immediately, row selected, ZERO premature clamped scroll!
            expect(h.profile.currentRecord?.login).toBe('DeepTarget');
            expect(h.selectedRows).toEqual(['DeepTarget']);
            expect(h.scrolledTo).toEqual([]);

            // Horizontal ArrowRight and body isScrollingChange (sideways scroll) do NOT cancel arrival
            h.controller.onGridUserInteract({key: 'ArrowRight', type: 'keydown'});
            h.controller.onGridIsScrollingChange({value: true});

            // Once VDOM body height commits to 5050px, ONE scroll lands cleanly
            h.flushViewHeight(5050);
            await Promise.resolve();
            await Promise.resolve();

            expect(h.scrolledTo).toHaveLength(1);
            expect(h.scrolledTo[0]).toBe(90 * 50 - Math.floor((500 - 50) / 2));

            // Subsequent store loads never trigger a second scroll
            h.store.fire('load', {isLoading: false, items: h.store.items});
            expect(h.scrolledTo).toHaveLength(1);

            // Vertical user scroll BEFORE height arrives cancels the scroll wish cleanly
            h.gridStub.view.body = {vnode: {style: {height: '2000px'}}};
            h.controller.applyPermalink(PermalinkService.parse('#/home?user=deeptarget'));
            expect(h.scrolledTo).toHaveLength(1);

            h.controller.onGridViewScrollTopChange(1500, 0);
            h.flushViewHeight(5050);
            await Promise.resolve();
            await Promise.resolve();
            expect(h.scrolledTo).toHaveLength(1);

            // Unknown user waits until stream settles
            h.store.isStreaming = true;
            h.controller.applyPermalink(PermalinkService.parse('#/home?user=not_in_index_xyz'));
            const notice = h.profile.profileContent.getReference('unknown-user-notice');
            expect(notice.hidden).toBe(true);

            h.store.isStreaming = false;
            h.store.fire('load', {isLoading: false, items: h.store.items});
            expect(notice.hidden).toBe(false);
            expect(h.profile.profileContent.getReference('unknown-user-text').text).toContain('@not_in_index_xyz')
        } finally {
            h.cleanup()
        }
    });

    test('Copy View Link copies canonical URL from captureCurrentViewState including Since/Updated/Sponsors/Top Repo sorts', async () => {
        const domAccess       = Neo.ns('Neo.main.DomAccess', true),
              prevWrite       = domAccess.writeClipboardText,
              prevConfigs     = Neo.windowConfigs,
              clipboardWrites = [],
              h               = createHomeControllerHarness({initialItems: samplePojos});

        try {
            Neo.windowConfigs = {1: {url: {href: 'https://neomjs.com/devindex/?legacy=1#/home'}}};
            domAccess.writeClipboardText = async payload => {
                clipboardWrites.push(payload);
                return true
            };

            h.controller.applyPermalink(PermalinkService.parse('#/home?country=DE&hireable=1&sponsors=1&mode=public&sort=repo:desc'));

            let releaseTimeout;
            h.controller.timeout = () => new Promise(resolve => { releaseTimeout = resolve });

            const copyBtn     = h.controls.getReference('copy-view-link-button'),
                  status      = h.controls.getReference('controls-copy-status'),
                  copyPromise = h.controller.onCopyViewLinkClick();

            await Promise.resolve();
            await Promise.resolve();

            expect(clipboardWrites).toEqual([{
                text    : 'https://neomjs.com/devindex/#/home?country=DE&hireable=1&sponsors=1&mode=public&sort=repo%3Adesc',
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
