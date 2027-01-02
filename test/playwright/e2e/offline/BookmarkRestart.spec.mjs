import {test, expect, chromium} from '@playwright/test';
import fs                       from 'fs';
import http                     from 'http';
import os                       from 'os';
import path                     from 'path';
import {fileURLToPath}          from 'url';
import zlib                     from 'zlib';
import {assembleSite}           from '../../../../buildScripts/assemblePagesSite.mjs';

/**
 * @summary Cold offline bookmark proof for the assembled site: the real production build served from loopback origins
 * with `Cache-Control: no-store`, persistent Chromium profiles warmed online, closed, then relaunched offline before
 * their first navigation. The saved bookmark must boot the shell, mount the Grid, filter synthetic rows and keep
 * index data out of `CacheStorage`; a failed build change must not displace the active build.
 *
 * Requires `npm run build-all -- -l no -p no` first. Uses `CHROME_PATH` or `/usr/bin/chromium` when present,
 * otherwise Playwright's installed browser.
 */
const
    REPO_ROOT  = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..'),
    PROD_CONFIG = path.join(REPO_ROOT, 'dist/production/apps/devindex/neo-config.json'),
    USERS      = [
        {l: 'alice', n: 'Alice', tc: 100, cy: [10], y: [100], py: [], fy: 2026},
        {l: 'bob',   n: 'Bob',   tc: 50,  cy: [5],  y: [50],  py: [], fy: 2026}
    ],
    DATA       = USERS.map(user => JSON.stringify(user)).join('\n') + '\n',
    DATA_ROUTE = '**/resources/data/users.jsonl**',
    MIME       = {
        '.css'  : 'text/css',
        '.html' : 'text/html',
        '.js'   : 'text/javascript',
        '.json' : 'application/json',
        '.jsonl': 'application/json',
        '.mjs'  : 'text/javascript',
        '.svg'  : 'image/svg+xml',
        '.woff2': 'font/woff2'
    };

function loadConfig() {
    const production = PROD_CONFIG,
          shell      = path.join(REPO_ROOT, 'dist/production/serviceworker.js');

    if (!fs.existsSync(production) || !fs.existsSync(shell)) {
        throw new Error('dist/production is missing: run `npm run build-all -- -l no -p no` first')
    }

    return JSON.parse(fs.readFileSync(production, 'utf-8')).buildId
}

function tempDir(prefix) {
    // Chromium's `SingletonSocket` path must stay under the Unix socket limit; a worktree-local TMPDIR can exceed it.
    const base = fs.existsSync('/tmp') ? '/tmp' : os.tmpdir();

    return fs.mkdtempSync(path.join(base, prefix))
}

function assemble(out, publicBase='http://127.0.0.1/devindex/') {
    const dataDir  = tempDir('devindex-offline-data-'),
          dataFile = path.join(dataDir, 'users.jsonl');

    fs.writeFileSync(dataFile, DATA);

    const receipt = assembleSite({
        dataFile,
        out,
        publicBase,
        receipt: {commit: 'offline-shell-test'},
        root   : REPO_ROOT
    });

    fs.rmSync(dataDir, {recursive: true, force: true});

    return receipt
}

/**
 * @summary Serves an assembled site under `mount` (`/devindex/`, or `/` when the whole origin belongs to this
 * project), answering every response with `Cache-Control: no-store`. `requests` records every answered path.
 */
function serveSite(root, mount, {failedPaths = new Set()} = {}) {
    const requests = [];

    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');

        requests.push(req.url);

        if (!url.pathname.startsWith(mount)) {
            res.writeHead(404, {'Cache-Control': 'no-store'});
            res.end('outside mount');
            return
        }

        const
            relative = url.pathname.slice(mount.length),
            file     = path.join(root, relative || 'index.html');

        let target = file;

        if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
            target = path.join(target, 'index.html')
        }

        if (failedPaths.has(relative) || !fs.existsSync(target)) {
            res.writeHead(404, {'Cache-Control': 'no-store'});
            res.end('missing');
            return
        }

        res.writeHead(200, {
            'Cache-Control': 'no-store',
            'Content-Type' : MIME[path.extname(target)] || 'application/octet-stream'
        });

        fs.createReadStream(target).pipe(res)
    });

    server.requests = requests;

    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)))
}

/**
 * @summary A second loopback origin that forwards `/devindex/` to the direct origin's server, without adding a
 * cache of its own. Used to prove the bookmark works on a forwarding host as well as the direct one.
 */
function serveForwarding(targetPort, mount) {
    const requests = [];

    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');

        requests.push(req.url);

        if (!url.pathname.startsWith(mount)) {
            res.writeHead(404, {'Cache-Control': 'no-store'});
            res.end('outside mount');
            return
        }

        const upstream = http.request({
            host: '127.0.0.1',
            port: targetPort,
            path: url.pathname
        }, response => {
            res.writeHead(response.statusCode, {
                'Cache-Control': 'no-store',
                'Content-Type' : response.headers['content-type'] || 'application/octet-stream'
            });
            response.pipe(res)
        });

        upstream.on('error', () => {
            res.writeHead(502, {'Cache-Control': 'no-store'});
            res.end('bad gateway')
        });

        upstream.end()
    });

    server.requests = requests;

    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)))
}

function launchProfile(profileDir) {
    const executablePath = process.env.CHROME_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);

    // Chromium puts its `SingletonSocket` under TMPDIR; a long harness TMPDIR exceeds the Unix socket path limit.
    const env = fs.existsSync('/tmp') ? {...process.env, TMPDIR: '/tmp'} : process.env;

    return chromium.launchPersistentContext(profileDir, {
        executablePath,
        env,
        headless: true,
        args    : ['--no-sandbox']
    })
}

/**
 * @param {import('@playwright/test').BrowserContext} context
 * @param {Import['Playwright']['CDPSession']} page
 */
function trackErrors(page, errors) {
    page.on('pageerror', error => errors.push(`pageerror: ${error.message}`));
    page.on('console', message => {
        if (message.type() === 'error') {
            const text = message.text();

            // Third-party font hosts are outside this shell's control; only local failures and code errors count
            if (text.includes('ERR_NAME_NOT_RESOLVED')) {
                return
            }

            errors.push(`console.error: ${text}`)
        }
    })
}

/**
 * @summary Routes only the index data request at Playwright's data boundary, so the shell stays independent of the
 * worker's IndexedDB hydration: the synthetic two-row source is supplied without the server cache and without the
 * shell `CacheStorage` ever holding index data.
 * @param {import('@playwright/test').BrowserContext} context
 */
async function routeSyntheticData(context) {
    await context.route(DATA_ROUTE, route => route.fulfill({
        status     : 200,
        contentType: 'application/json',
        body       : DATA
    }))
}

async function openBookmark(page, url) {
    await page.goto(url, {waitUntil: 'load', timeout: 30000});
    await page.waitForSelector('.devindex-status-toolbar', {timeout: 30000})
}

/**
 * @summary Waits for the mount's worker to become active, own this page and hold the saved document; then waits for
 * the shell to finish booting and the grid to render its rows under that worker's control.
 * @param {import('@playwright/test').Page} page
 */
async function waitForShellInstalled(page) {
    await page.waitForFunction(async () => {
        const registration = await navigator.serviceWorker.ready;

        if (!registration.active) {
            return false
        }

        for (const name of await caches.keys()) {
            const match = await (await caches.open(name)).match(location.origin + location.pathname, {ignoreSearch: true});

            if (match?.ok) {
                return Boolean(navigator.serviceWorker.controller)
            }
        }

        return false
    }, null, {timeout: 30000});

    // Claiming the page fires `controllerchange`, which reloads it once so the next load is worker-controlled
    await page.waitForLoadState('load');
    await page.waitForSelector('.devindex-status-toolbar', {timeout: 30000})
}

/**
 * @summary Waits until the worker's dedicated data cache holds a verified `users.jsonl` snapshot.
 * @param {import('@playwright/test').Page} page
 */
async function waitForDataCached(page) {
    await page.waitForFunction(async () => {
        for (const name of await caches.keys()) {
            if (name.startsWith('devindex-data-')) {
                const keys = await (await caches.open(name)).keys();

                if (keys.some(key => key.url.endsWith('/resources/data/users.jsonl'))) {
                    return true
                }
            }
        }

        return false
    }, null, {timeout: 30000})
}

/**
 * @summary Reads the worker's registration, stored shell and cache keys in the page.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<Object>}
 */
async function inspectShell(page) {
    // A worker activation can still be reloading the page; retry until one evaluation reads a live document
    for (let attempt = 0; ; attempt++) {
        try {
            return await page.evaluate(async () => {
                const registrations     = await navigator.serviceWorker.getRegistrations(),
                      cacheNames        = await caches.keys(),
                      cacheEntries      = [],
                      shellCacheEntries = [],
                      dataCacheEntries  = [];

                let storedShell = null;

                for (const name of cacheNames) {
                    const cache = await caches.open(name),
                          urls  = (await cache.keys()).map(key => key.url);

                    cacheEntries.push(...urls);

                    if (name.startsWith('devindex-data-')) {
                        dataCacheEntries.push(...urls)
                    } else {
                        shellCacheEntries.push(...urls)
                    }

                    const match = await cache.match(location.origin + location.pathname, {ignoreSearch: true});

                    if (match) {
                        storedShell = {
                            type  : match.headers.get('content-type'),
                            status: match.status
                        }
                    }
                }

                return {
                    cacheEntries,
                    cacheNames,
                    controller: navigator.serviceWorker.controller?.scriptURL,
                    dataCacheEntries,
                    registrations: registrations.map(registration => ({
                        active : registration.active?.scriptURL,
                        scope  : registration.scope,
                        waiting: registration.waiting?.scriptURL
                    })),
                    shellCacheEntries,
                    storedShell
                }
            })
        } catch (error) {
            if (attempt >= 20) {
                throw error
            }

            await page.waitForLoadState('load').catch(() => {});
            await new Promise(resolve => setTimeout(resolve, 250))
        }
    }
}

/**
 * @param {import('@playwright/test').Page} page
 * @param {String} url
 * @returns {Promise<Object>}
 */
async function fetchScriptInfo(page, url) {
    return page.evaluate(async target => {
        const response = await fetch(target, {cache: 'no-store'});

        return {
            contentType: response.headers.get('content-type'),
            status     : response.status
        }
    }, url)
}

/**
 * @summary Asserts the shell invariants on a warmed page: mount scope, build-keyed worker, JavaScript MIME, stored
 * HTML shell, build identity, no index data in the shell cache, and only `users.jsonl` in the dedicated data cache.
 */
async function expectWarmShell(page, {origin, mount, buildId, requests, errors}) {
    const shell = await inspectShell(page);

    expect(shell.registrations).toHaveLength(1);
    expect(shell.registrations[0].scope).toBe(`${origin}${mount}`);
    expect(shell.registrations[0].active).toBe(`${origin}${mount}serviceworker.js?buildId=${buildId}`);
    expect(shell.controller).toBe(`${origin}${mount}serviceworker.js?buildId=${buildId}`);
    expect(shell.storedShell).toEqual({status: 200, type: 'text/html'});

    // Index data never enters the build-keyed shell cache; the data cache holds only users.jsonl
    expect(shell.shellCacheEntries.filter(url => url.includes('/resources/data/'))).toEqual([]);
    expect(shell.dataCacheEntries.every(url => url.endsWith('/resources/data/users.jsonl'))).toBe(true);

    const script = await fetchScriptInfo(page, `${origin}${mount}serviceworker.js`);

    expect(script.status).toBe(200);
    expect(script.contentType).toContain('javascript');

    // The served production config carries the same build identity the worker registered under
    const servedConfig = await page.evaluate(async target => (await fetch(target)).json(), `${origin}${mount}dist/production/neo-config.json`);

    expect(servedConfig.buildId).toBe(buildId);

    expect(errors).toEqual([]);
    expect(requests.length).toBeGreaterThan(0)
}

test.describe('assembled offline bookmark after a browser restart', () => {
    let buildId;

    test.beforeAll(() => {
        buildId = loadConfig()
    });

    test('direct mount warms its worker, keeps data out of CacheStorage, survives an offline relaunch and filters', async () => {
        const
            out     = tempDir('devindex-offline-site-'),
            profile = tempDir('devindex-offline-profile-'),
            server  = await serveSite(out, '/devindex/'),
            port    = server.address().port,
            origin  = `http://127.0.0.1:${port}`,
            errors  = [];

        let context = await launchProfile(profile);

        try {
            assemble(out);
            await routeSyntheticData(context);

            let page = context.pages()[0] || await context.newPage();

            trackErrors(page, errors);

            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            await waitForShellInstalled(page);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});

            await expectWarmShell(page, {buildId, errors, mount: '/devindex/', origin, requests: server.requests});

            const requestsAtStop = server.requests.length;

            await context.close();
            context = null;

            // With no live network endpoint, the relaunch must open the saved address from CacheStorage alone
            await new Promise(resolve => server.close(resolve));

            context = await launchProfile(profile);
            await routeSyntheticData(context);
            page = context.pages()[0] || await context.newPage();
            trackErrors(page, errors);

            await openBookmark(page, `${origin}/devindex/?country=DE#/home`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            expect(page.url()).toBe(`${origin}/devindex/?country=DE#/home`);

            // A sort/filter still works in the reopened shell; hidden virtualized rows keep their DOM nodes
            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
            await page.locator('input[name="login"]').fill('bob');
            await expect(page.locator('.neo-grid-row:visible')).toHaveCount(1, {timeout: 15000});

            const rowsText = await page.locator('.neo-grid-row:visible').allInnerTexts();

            expect(rowsText.join('\n')).toContain('bob');
            expect(rowsText.join('\n')).not.toContain('alice');
            expect(errors).toEqual([]);
            expect(server.requests.length).toBe(requestsAtStop)
        } finally {
            context && await context.close().catch(() => {});
            server.listening && await new Promise(resolve => server.close(resolve));
            fs.rmSync(out,     {recursive: true, force: true});
            fs.rmSync(profile, {recursive: true, force: true})
        }
    });

    test('a second origin forwarding the mount warms its own worker and survives an offline relaunch', async () => {
        const
            out      = tempDir('devindex-offline-fwd-'),
            profile  = tempDir('devindex-offline-profile-'),
            direct   = await serveSite(out, '/devindex/'),
            forward  = await serveForwarding(direct.address().port, '/devindex/'),
            origin   = `http://127.0.0.1:${forward.address().port}`,
            errors   = [];

        let context = await launchProfile(profile);

        try {
            assemble(out);
            await routeSyntheticData(context);

            let page = context.pages()[0] || await context.newPage();

            trackErrors(page, errors);

            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            await waitForShellInstalled(page);

            await expectWarmShell(page, {buildId, errors, mount: '/devindex/', origin, requests: forward.requests});

            const forwardAtStop = forward.requests.length,
                  directAtStop  = direct.requests.length;

            await context.close();
            context = null;
            await new Promise(resolve => forward.close(resolve));
            await new Promise(resolve => direct.close(resolve));

            context = await launchProfile(profile);
            await routeSyntheticData(context);
            page = context.pages()[0] || await context.newPage();
            trackErrors(page, errors);

            await openBookmark(page, `${origin}/devindex/#/home`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            expect(errors).toEqual([]);
            expect(forward.requests.length).toBe(forwardAtStop);
            expect(direct.requests.length).toBe(directAtStop)
        } finally {
            context && await context.close().catch(() => {});
            forward.listening && await new Promise(resolve => forward.close(resolve));
            direct.listening  && await new Promise(resolve => direct.close(resolve));
            fs.rmSync(out,     {recursive: true, force: true});
            fs.rmSync(profile, {recursive: true, force: true})
        }
    });

    test('the same bookmark works when the entire origin belongs to the project', async () => {
        const
            out     = tempDir('devindex-offline-root-'),
            profile = tempDir('devindex-offline-profile-'),
            server  = await serveSite(out, '/'),
            port    = server.address().port,
            origin  = `http://127.0.0.1:${port}`,
            errors  = [];

        assemble(out, `${origin}/`);

        let context = await launchProfile(profile);

        try {
            await routeSyntheticData(context);

            let page = context.pages()[0] || await context.newPage();

            trackErrors(page, errors);

            await openBookmark(page, `${origin}/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            await waitForShellInstalled(page);
            await expectWarmShell(page, {buildId, errors, mount: '/', origin, requests: server.requests});

            const requestsAtStop = server.requests.length;

            await context.close();
            context = null;
            await new Promise(resolve => server.close(resolve));

            context = await launchProfile(profile);
            await routeSyntheticData(context);
            page = context.pages()[0] || await context.newPage();
            trackErrors(page, errors);

            await openBookmark(page, `${origin}/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            expect(errors).toEqual([]);
            expect(server.requests.length).toBe(requestsAtStop)
        } finally {
            context && await context.close().catch(() => {});
            server.listening && await new Promise(resolve => server.close(resolve));
            fs.rmSync(out,     {recursive: true, force: true});
            fs.rmSync(profile, {recursive: true, force: true})
        }
    });

    test('a clean profile does not report a successful offline install', async () => {
        const
            out     = tempDir('devindex-offline-clean-'),
            profile = tempDir('devindex-offline-profile-'),
            server  = await serveSite(out, '/devindex/'),
            port    = server.address().port,
            origin  = `http://127.0.0.1:${port}`;

        assemble(out);

        // A clean profile never warmed the shell: with the site unavailable, the bookmark must not boot the app
        fs.rmSync(out, {recursive: true, force: true});

        const context = await launchProfile(profile);

        try {
            const page = context.pages()[0] || await context.newPage();

            const response = await page.goto(`${origin}/devindex/`, {waitUntil: 'load', timeout: 30000});

            expect(response.status()).toBe(404);
            expect(await page.evaluate(async () => ({
                toolbar   : document.querySelector('.devindex-status-toolbar'),
                controller: Boolean(navigator.serviceWorker.controller),
                caches    : await caches.keys(),
                workers   : (await navigator.serviceWorker.getRegistrations()).length
            }))).toEqual({toolbar: null, controller: false, caches: [], workers: 0})
        } finally {
            await context.close().catch(() => {});
            server.listening && await new Promise(resolve => server.close(resolve));
            fs.rmSync(profile, {recursive: true, force: true})
        }
    });

    test('a failed data response never becomes the shell or a cached index', async () => {
        const
            out     = tempDir('devindex-offline-missing-'),
            profile = tempDir('devindex-offline-profile-'),
            server  = await serveSite(out, '/devindex/', {failedPaths: new Set(['apps/devindex/resources/data/users.jsonl'])}),
            port    = server.address().port,
            origin  = `http://127.0.0.1:${port}`;

        assemble(out);

        let context = await launchProfile(profile);

        try {
            let page = context.pages()[0] || await context.newPage();

            // No Playwright data route here: the data request gets the 503 (or offline failure) every time
            await openBookmark(page, `${origin}/devindex/`);
            await waitForShellInstalled(page);

            const shell = await inspectShell(page);

            expect(shell.cacheEntries.filter(url => url.includes('/resources/data/'))).toEqual([]);

            await context.close();
            context = null;
            await new Promise(resolve => server.close(resolve));

            context = await launchProfile(profile);
            page    = context.pages()[0] || await context.newPage();

            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.devindex-status-toolbar')).toBeVisible();
            await expect(page.locator('.neo-grid-row')).toHaveCount(0)
        } finally {
            context && await context.close().catch(() => {});
            server.listening && await new Promise(resolve => server.close(resolve));
            fs.rmSync(out,     {recursive: true, force: true});
            fs.rmSync(profile, {recursive: true, force: true})
        }
    });

    test('build B with a missing file never displaces build A, and opens offline after the file returns', async () => {
        const
            outA          = tempDir('devindex-offline-build-a-'),
            outB          = tempDir('devindex-offline-build-b-'),
            profile       = tempDir('devindex-offline-profile-'),
            buildB        = `${buildId}b`,
            failedRelative = 'dist/production/apps/devindex/resources/device-benchmark.mjs',
            failedPaths   = new Set([failedRelative]),
            errors        = [];

        assemble(outA);

        // Build B: a new build id, its own shell document title and main script marker, served after build A
        fs.cpSync(outA, outB, {recursive: true});

        for (const configPath of ['dist/production/neo-config.json', 'dist/production/apps/devindex/neo-config.json']) {
            const full   = path.join(outB, configPath),
                  config = JSON.parse(fs.readFileSync(full, 'utf-8'));

            config.buildId = buildB;
            fs.writeFileSync(full, JSON.stringify(config))
        }

        const shellManifestPath = path.join(outB, 'devindex-shell.json'),
              shellManifest     = JSON.parse(fs.readFileSync(shellManifestPath, 'utf-8'));

        shellManifest.buildId = buildB;
        fs.writeFileSync(shellManifestPath, JSON.stringify(shellManifest, null, 2));

        for (const workerPath of ['serviceworker.js', 'dist/production/serviceworker.js']) {
            const full  = path.join(outB, workerPath),
                  stamp = `neo-build-id:${buildId}`;

            fs.writeFileSync(full, fs.readFileSync(full, 'utf-8').replace(stamp, `neo-build-id:${buildB}`))
        }

        const rootIndexB = path.join(outB, 'index.html');

        fs.writeFileSync(rootIndexB, fs.readFileSync(rootIndexB, 'utf-8').replace(
            '<title>DevIndex: Top 50,000 GitHub Developers by Contributions</title>',
            '<title>DevIndex Build B</title>'
        ));

        const mainB = path.join(outB, 'dist/production/main.js');

        fs.appendFileSync(mainB, '\n// build-b-marker\n');

        // A single server whose document root switches from build A to build B; build B is served with one required
        // manifest file missing until the test restores it.
        let serveFailures = new Set(),
            serverRoot    = outA;

        const server = http.createServer((req, res) => {
                  const
                      url      = new URL(req.url, 'http://127.0.0.1'),
                      mount    = '/devindex/',
                      relative = url.pathname.startsWith(mount) ? url.pathname.slice(mount.length) : null;

                  if (relative === null) {
                      res.writeHead(404, {'Cache-Control': 'no-store'});
                      res.end('outside mount');
                      return
                  }

                  const served = serveFailures.has(relative) ? null : path.join(serverRoot, relative || 'index.html');

                  if (!served || !fs.existsSync(served)) {
                      res.writeHead(404, {'Cache-Control': 'no-store'});
                      res.end('missing');
                      return
                  }

                  res.writeHead(200, {
                      'Cache-Control': 'no-store',
                      'Content-Type' : MIME[path.extname(served)] || 'application/octet-stream'
                  });
                  fs.createReadStream(served).pipe(res)
              });

        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

        const
            port   = server.address().port,
            origin = `http://127.0.0.1:${port}`;

        let context = await launchProfile(profile);

        try {
            await routeSyntheticData(context);

            let page = context.pages()[0] || await context.newPage();

            trackErrors(page, errors);

            // Warm build A
            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            await waitForShellInstalled(page);

            expect(await page.title()).not.toContain('Build B');

            // Now serve build B without one required manifest file: its install must fail and build A must stay active
            serverRoot    = outB;
            serveFailures = failedPaths;

            await page.goto(`${origin}/devindex/`, {waitUntil: 'load', timeout: 30000});
            await page.waitForTimeout(3000);

            const afterFailedB = await inspectShell(page);

            expect(afterFailedB.registrations).toHaveLength(1);
            expect(afterFailedB.registrations[0].active).toBe(`${origin}/devindex/serviceworker.js?buildId=${buildId}`);
            expect(afterFailedB.cacheEntries.some(url => url.includes(`:${buildB}`))).toBe(false);

            // Build A's cached assets stay A: the attempted B transfer never mixed into them
            const cachedMain = await page.evaluate(async () => (await fetch('/devindex/dist/production/main.js')).text());

            expect(cachedMain).not.toContain('build-b-marker');

            // Offline restart still boots the complete build A
            await context.close();
            context = null;
            await new Promise(resolve => server.close(resolve));

            context = await launchProfile(profile);
            await routeSyntheticData(context);
            page = context.pages()[0] || await context.newPage();
            trackErrors(page, errors);

            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            expect(await page.title()).not.toContain('Build B');
            expect(await page.evaluate(async () => (await fetch('/devindex/dist/production/main.js')).text())).not.toContain('build-b-marker');

            // Visit online with the missing file restored: build B installs and activates
            await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
            serveFailures = new Set();

            await page.goto(`${origin}/devindex/`, {waitUntil: 'load', timeout: 30000});

            // Activating build B reloads this page once (`reloadWhenActive`), so retry until the registration settles
            await expect.poll(async () => {
                try {
                    return await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL)
                } catch {
                    return null
                }
            }, {timeout: 30000}).toBe(`${origin}/devindex/serviceworker.js?buildId=${buildB}`);

            await page.waitForLoadState('load');
            await page.waitForTimeout(500);

            const afterB = await inspectShell(page);

            expect(afterB.registrations[0].active).toBe(`${origin}/devindex/serviceworker.js?buildId=${buildB}`);
            expect(afterB.shellCacheEntries.some(url => url.includes('/resources/data/'))).toBe(false);
            expect(afterB.cacheNames.some(name => name.startsWith('devindex-data-v1:'))).toBe(true);

            await context.close();
            context = null;
            await new Promise(resolve => server.close(resolve));

            // Next offline restart opens build B as a whole
            context = await launchProfile(profile);
            await routeSyntheticData(context);
            page = context.pages()[0] || await context.newPage();
            trackErrors(page, errors);

            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            expect(await page.title()).toContain('Build B');
            expect(await page.evaluate(async () => (await fetch('/devindex/dist/production/main.js')).text())).toContain('build-b-marker');
            expect(await page.evaluate(async target => (await (await fetch(target)).json()).buildId, `${origin}/devindex/dist/production/neo-config.json`)).toBe(buildB);

            // The two console errors below belong to the deliberate failed B install and the build-change reload
            expect(errors.filter(message =>
                !message.includes('DevIndex shell install incomplete') &&
                !message.includes('The build changed,')
            )).toEqual([])
        } finally {
            context && await context.close().catch(() => {});
            server.listening && await new Promise(resolve => server.close(resolve));
            for (const dir of [outA, outB, profile]) {
                fs.rmSync(dir, {recursive: true, force: true})
            }
        }
    });

    /**
     * @summary Serves an assembled site under `/devindex/` with `Cache-Control: no-store`, routing `users.jsonl` to
     * `handleUsers` and tracking open responses so hanging-request tests close cleanly.
     */
    function serveDataSite(out, handleUsers) {
        const openSockets = new Set();
        const server      = http.createServer((req, res) => {
            const
                url      = new URL(req.url, 'http://127.0.0.1'),
                mount    = '/devindex/',
                relative = url.pathname.startsWith(mount) ? url.pathname.slice(mount.length) : null;

            if (relative === null) {
                res.writeHead(404, {'Cache-Control': 'no-store'});
                res.end();
                return
            }

            if (relative === 'apps/devindex/resources/data/users.jsonl') {
                handleUsers(req, res);
                return
            }

            let target = path.join(out, relative || 'index.html');

            if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
                target = path.join(target, 'index.html')
            }

            if (!fs.existsSync(target)) {
                res.writeHead(404, {'Cache-Control': 'no-store'});
                res.end();
                return
            }

            res.writeHead(200, {
                'Cache-Control': 'no-store',
                'Content-Type' : MIME[path.extname(target)] || 'application/octet-stream'
            });
            fs.createReadStream(target).pipe(res)
        });

        server.on('connection', socket => {
            openSockets.add(socket);
            socket.on('close', () => openSockets.delete(socket))
        });

        server.closeAll = () => {
            for (const socket of openSockets) {
                socket.destroy()
            }

            return server.listening ? new Promise(resolve => server.close(resolve)) : Promise.resolve()
        };

        return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)))
    }

    test('changed list online shows the new rows with no old row', async () => {
        const
            out     = tempDir('devindex-changed-site-'),
            profile = tempDir('devindex-changed-profile-'),
            usersV2 = [
                {l: 'carol', n: 'Carol', tc: 300, cy: [30], y: [300], py: [], fy: 2026},
                {l: 'dave',  n: 'Dave',  tc: 200, cy: [20], y: [200], py: [], fy: 2026},
                {l: 'eve',   n: 'Eve',   tc: 100, cy: [10], y: [100], py: [], fy: 2026}
            ],
            dataV2  = usersV2.map(user => JSON.stringify(user)).join('\n') + '\n',
            errors  = [];

        let active = {body: DATA, etag: '"v1"', lastModified: 'Fri, 01 Jan 2027 06:00:00 GMT'};

        assemble(out);

        const
            server = await serveDataSite(out, (_req, res) => {
                res.writeHead(200, {
                    'Cache-Control' : 'no-store',
                    'Content-Length': String(Buffer.byteLength(active.body)),
                    'Content-Type'  : 'application/json',
                    ETag            : active.etag,
                    'Last-Modified' : active.lastModified
                });
                res.end(active.body)
            }),
            origin = `http://127.0.0.1:${server.address().port}`;

        let context = await launchProfile(profile);

        try {
            let page = context.pages()[0] || await context.newPage();

            trackErrors(page, errors);

            // Visit 1: warm shell + v1 dataset
            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            await waitForShellInstalled(page);
            await waitForDataCached(page);
            await expect(page.locator('.devindex-offline-data-label')).toBeHidden();

            await context.close();
            context = null;

            // Visit 2: dataset changed to v2 online — streams v2 immediately with zero old rows
            active  = {body: dataV2, etag: '"v2"', lastModified: 'Sat, 02 Jan 2027 06:00:00 GMT'};
            context = await launchProfile(profile);
            page    = context.pages()[0] || await context.newPage();
            trackErrors(page, errors);

            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(3, {timeout: 30000});

            const rowsText = (await page.locator('.neo-grid-row').allInnerTexts()).join('\n');

            expect(rowsText).toContain('carol');
            expect(rowsText).toContain('dave');
            expect(rowsText).toContain('eve');
            expect(rowsText).not.toContain('alice');
            expect(rowsText).not.toContain('bob');
            await expect(page.locator('.devindex-offline-data-label')).toBeHidden();

            // Background clone updates data cache to v2
            await expect.poll(async () => page.evaluate(async () => {
                for (const name of await caches.keys()) {
                    if (name.startsWith('devindex-data-')) {
                        const cache = await caches.open(name),
                              keys  = await cache.keys(),
                              match = keys[0] ? await cache.match(keys[0]) : null;

                        return match?.headers.get('etag')
                    }
                }

                return null
            }), {timeout: 15000}).toBe('"v2"');

            expect(errors).toEqual([])
        } finally {
            context && await context.close().catch(() => {});
            await server.closeAll();
            fs.rmSync(out,     {recursive: true, force: true});
            fs.rmSync(profile, {recursive: true, force: true})
        }
    });

    test('offline after more than ten minutes shows 50,000 rows and the list date', async () => {
        const
            out       = tempDir('devindex-offline-50k-site-'),
            profile   = tempDir('devindex-offline-50k-profile-'),
            rowCount  = 50000,
            lines     = new Array(rowCount),
            errors    = [];

        for (let i = 0; i < rowCount; i++) {
            const rank = i + 1;

            lines[i] = `{"l":"user${rank}","n":"User ${rank}","tc":${rowCount - i},"cy":[10],"y":[${rowCount - i}],"py":[],"fy":2026}`
        }

        const gzipped50k = zlib.gzipSync(lines.join('\n') + '\n');

        let dataRequests = 0;

        assemble(out);

        // `Cache-Control: max-age=600` with `Age: 601` mirrors a response older than ten minutes so the browser's
        // HTTP cache cannot answer offline and the ServiceWorker data cache must serve all 50,000 rows.
        const
            server = await serveDataSite(out, (_req, res) => {
                dataRequests++;
                res.writeHead(200, {
                    Age               : '601',
                    'Cache-Control'   : 'max-age=600',
                    'Content-Encoding': 'gzip',
                    'Content-Length'  : String(gzipped50k.length),
                    'Content-Type'    : 'application/json',
                    ETag              : '"50k-v1"',
                    'Last-Modified'   : 'Fri, 01 Jan 2027 06:00:00 GMT'
                });
                res.end(gzipped50k)
            }),
            origin = `http://127.0.0.1:${server.address().port}`;

        let context = await launchProfile(profile);

        try {
            let page = context.pages()[0] || await context.newPage();

            trackErrors(page, errors);

            await openBookmark(page, `${origin}/devindex/`);
            await waitForShellInstalled(page);
            await expect(page.locator('.devindex-status-toolbar')).toContainText(/Visible Rows:\s*50[,. ]000/, {timeout: 60000});
            await waitForDataCached(page);
            await expect(page.locator('.devindex-offline-data-label')).toBeHidden();

            const requestsAtStop = dataRequests;

            await context.close();
            context = null;
            await server.closeAll();

            // Relaunch completely offline past HTTP cache expiry: full 50,000 rows + list date from SW data cache
            context = await launchProfile(profile);
            page    = context.pages()[0] || await context.newPage();
            trackErrors(page, errors);

            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.devindex-status-toolbar')).toContainText(/Visible Rows:\s*50[,. ]000/, {timeout: 60000});
            await expect(page.locator('.devindex-offline-data-label')).toBeVisible({timeout: 15000});
            await expect(page.locator('.devindex-offline-data-label')).toHaveText('Offline, list of 1 January');

            await expect.poll(
                async () => (await page.locator('.neo-grid-row').allInnerTexts()).join('\n'),
                {timeout: 15000}
            ).toContain('user1');
            expect(dataRequests).toBe(requestsAtStop);
            expect(errors).toEqual([])
        } finally {
            context && await context.close().catch(() => {});
            await server.closeAll();
            fs.rmSync(out,     {recursive: true, force: true});
            fs.rmSync(profile, {recursive: true, force: true})
        }
    });

    test('a download cut in the middle leaves the stored list whole', async () => {
        const
            out     = tempDir('devindex-cut-site-'),
            profile = tempDir('devindex-cut-profile-'),
            errors  = [];

        let mode          = 'v1',
            brokenAttempt = 0;

        assemble(out);

        const
            server = await serveDataSite(out, (_req, res) => {
                if (mode === 'v1') {
                    res.writeHead(200, {
                        'Cache-Control' : 'no-store',
                        'Content-Length': String(Buffer.byteLength(DATA)),
                        'Content-Type'  : 'application/json',
                        ETag            : '"v1"',
                        'Last-Modified' : 'Fri, 01 Jan 2027 06:00:00 GMT'
                    });
                    res.end(DATA);
                    return
                }

                brokenAttempt++;

                if (mode === 'cut-chunked') {
                    res.writeHead(200, {
                        'Cache-Control': 'no-store',
                        'Content-Type' : 'application/json',
                        ETag           : '"v2-cut-chunked"'
                    });
                    res.write('{"l":"dave","tc":888}\n');
                    setTimeout(() => res.socket?.destroy(), 20);
                    return
                }

                // Fixed Content-Length stream destroyed mid-body
                res.writeHead(200, {
                    'Cache-Control' : 'no-store',
                    'Content-Length': '500',
                    'Content-Type'  : 'application/json',
                    ETag            : '"v2-cut-length"'
                });
                res.write('{"l":"carol","tc":999}\n');
                setTimeout(() => res.destroy(), 20)
            }),
            origin = `http://127.0.0.1:${server.address().port}`;

        let context = await launchProfile(profile);

        try {
            let page = context.pages()[0] || await context.newPage();

            trackErrors(page, errors);

            // Warm complete v1
            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            await waitForShellInstalled(page);
            await waitForDataCached(page);

            // Revisit against both fixed-length and chunked mid-stream cuts
            for (const nextMode of ['cut-length', 'cut-chunked']) {
                const before = brokenAttempt;

                mode = nextMode;
                await openBookmark(page, `${origin}/devindex/`);
                await expect.poll(() => brokenAttempt, {timeout: 15000}).toBeGreaterThan(before);
                await page.waitForTimeout(400)
            }

            // Go completely offline: v1 must survive intact and render both complete rows with its date
            await context.close();
            context = null;
            await server.closeAll();

            context = await launchProfile(profile);
            page    = context.pages()[0] || await context.newPage();
            trackErrors(page, errors);

            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            await expect(page.locator('.devindex-offline-data-label')).toHaveText('Offline, list of 1 January');

            const rowsText = (await page.locator('.neo-grid-row').allInnerTexts()).join('\n');

            expect(rowsText).toContain('alice');
            expect(rowsText).toContain('bob');
            expect(rowsText).not.toContain('carol');
            expect(rowsText).not.toContain('dave');
            expect(errors.filter(message =>
                !message.includes('ERR_CONTENT_LENGTH_MISMATCH') &&
                !message.includes('ERR_INCOMPLETE_CHUNKED_ENCODING') &&
                !message.includes('Failed to fetch') &&
                !message.includes('network error')
            )).toEqual([])
        } finally {
            context && await context.close().catch(() => {});
            await server.closeAll();
            fs.rmSync(out,     {recursive: true, force: true});
            fs.rmSync(profile, {recursive: true, force: true})
        }
    });

    test('a full storage still shows the new list online and preserves the previous cached list', async () => {
        const
            out     = tempDir('devindex-quota-site-'),
            profile = tempDir('devindex-quota-profile-'),
            usersV2 = [
                {l: 'carol', n: 'Carol', b: 'x'.repeat(2048), tc: 300, cy: [30], y: [300], py: [], fy: 2026},
                {l: 'dave',  n: 'Dave',  b: 'y'.repeat(2048), tc: 200, cy: [20], y: [200], py: [], fy: 2026},
                {l: 'eve',   n: 'Eve',   b: 'z'.repeat(2048), tc: 100, cy: [10], y: [100], py: [], fy: 2026}
            ],
            dataV2  = usersV2.map(user => JSON.stringify(user)).join('\n') + '\n',
            errors  = [];

        let active = {body: DATA, etag: '"v1"', lastModified: 'Fri, 01 Jan 2027 06:00:00 GMT'};

        assemble(out);

        const
            server = await serveDataSite(out, (_req, res) => {
                res.writeHead(200, {
                    'Cache-Control' : 'no-store',
                    'Content-Length': String(Buffer.byteLength(active.body)),
                    'Content-Type'  : 'application/json',
                    ETag            : active.etag,
                    'Last-Modified' : active.lastModified
                });
                res.end(active.body)
            }),
            origin = `http://127.0.0.1:${server.address().port}`;

        let context = await launchProfile(profile);

        try {
            const page = context.pages()[0] || await context.newPage();

            trackErrors(page, errors);

            // Warm shell + v1 dataset
            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            await waitForShellInstalled(page);
            await waitForDataCached(page);

            // Enforce 1 KB storage quota so cache.put() rejects with QuotaExceededError on v2
            const cdp = await context.newCDPSession(page);

            await cdp.send('Storage.overrideQuotaForOrigin', {origin, quotaSize: 1024});

            try {
                active = {body: dataV2, etag: '"v2"', lastModified: 'Sat, 02 Jan 2027 06:00:00 GMT'};
                await openBookmark(page, `${origin}/devindex/`);
                await expect(page.locator('.neo-grid-row')).toHaveCount(3, {timeout: 30000});

                const rowsText = (await page.locator('.neo-grid-row').allInnerTexts()).join('\n');

                expect(rowsText).toContain('carol');
                expect(rowsText).toContain('dave');
                expect(rowsText).toContain('eve');
                expect(rowsText).not.toContain('alice');
                await expect(page.locator('.devindex-offline-data-label')).toBeHidden();

                // Give background cache.put() time to settle and verify v1 stayed untouched in data cache
                await page.waitForTimeout(400);

                const storedEtag = await page.evaluate(async () => {
                    for (const name of await caches.keys()) {
                        if (name.startsWith('devindex-data-')) {
                            const cache = await caches.open(name),
                                  keys  = await cache.keys(),
                                  match = keys[0] ? await cache.match(keys[0]) : null;

                            return match?.headers.get('etag')
                        }
                    }

                    return null
                });

                expect(storedEtag).toBe('"v1"');
                expect(errors).toEqual([])
            } finally {
                await cdp.send('Storage.overrideQuotaForOrigin', {origin}).catch(() => {})
            }
        } finally {
            context && await context.close().catch(() => {});
            await server.closeAll();
            fs.rmSync(out,     {recursive: true, force: true});
            fs.rmSync(profile, {recursive: true, force: true})
        }
    });

    test('a hanging request falls back to the stored list with its date after the header timeout', async () => {
        const
            out     = tempDir('devindex-hang-site-'),
            profile = tempDir('devindex-hang-profile-'),
            errors  = [];

        let hangMode     = false,
            hangRequests = 0;

        assemble(out);

        const
            server = await serveDataSite(out, (_req, res) => {
                if (hangMode) {
                    hangRequests++;
                    return
                }

                res.writeHead(200, {
                    'Cache-Control' : 'no-store',
                    'Content-Length': String(Buffer.byteLength(DATA)),
                    'Content-Type'  : 'application/json',
                    ETag            : '"v1"',
                    'Last-Modified' : 'Fri, 01 Jan 2027 06:00:00 GMT'
                });
                res.end(DATA)
            }),
            origin = `http://127.0.0.1:${server.address().port}`;

        let context = await launchProfile(profile);

        try {
            let page = context.pages()[0] || await context.newPage();

            trackErrors(page, errors);

            // Warm shell + v1 dataset
            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            await waitForShellInstalled(page);
            await waitForDataCached(page);

            await context.close();
            context = null;

            // Server now accepts users.jsonl and never sends headers: worker falls back after 8 s
            hangMode = true;
            context  = await launchProfile(profile);
            page     = context.pages()[0] || await context.newPage();
            trackErrors(page, errors);

            const startedAt = Date.now();

            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 20000});
            await expect(page.locator('.devindex-offline-data-label')).toHaveText('Offline, list of 1 January', {timeout: 10000});

            const elapsedMs = Date.now() - startedAt;

            expect(hangRequests).toBeGreaterThan(0);
            expect(elapsedMs).toBeGreaterThanOrEqual(7500);
            expect(elapsedMs).toBeLessThan(20000);

            const rowsText = (await page.locator('.neo-grid-row').allInnerTexts()).join('\n');

            expect(rowsText).toContain('alice');
            expect(rowsText).toContain('bob');
            expect(errors).toEqual([])
        } finally {
            context && await context.close().catch(() => {});
            await server.closeAll();
            fs.rmSync(out,     {recursive: true, force: true});
            fs.rmSync(profile, {recursive: true, force: true})
        }
    });
});
