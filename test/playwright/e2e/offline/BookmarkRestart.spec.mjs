import {test, expect, chromium} from '@playwright/test';
import fs                       from 'fs';
import http                     from 'http';
import os                       from 'os';
import path                     from 'path';
import {fileURLToPath}          from 'url';
import {assembleSite}           from '../../../../buildScripts/assemblePagesSite.mjs';

/**
 * @summary Cold offline bookmark proof for the assembled site: the real production build served from a loopback
 * mount with `Cache-Control: no-store`, a persistent Chromium profile warmed online, closed, then relaunched offline
 * before its first navigation. The saved bookmark must boot the shell, mount the Grid and filter synthetic rows.
 *
 * Requires `npm run build-all -- -l no -p no` first. Uses `CHROME_PATH` or `/usr/bin/chromium` when present,
 * otherwise Playwright's installed browser.
 */
const
    REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..'),
    USERS     = [
        {l: 'alice', n: 'Alice', tc: 100, cy: [10], y: [100], py: [], fy: 2026},
        {l: 'bob',   n: 'Bob',   tc: 50,  cy: [5],  y: [50],  py: [], fy: 2026}
    ],
    DATA      = USERS.map(user => JSON.stringify(user)).join('\n') + '\n',
    MIME      = {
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
    const
        production = path.join(REPO_ROOT, 'dist/production/apps/devindex/neo-config.json'),
        shell      = path.join(REPO_ROOT, 'dist/production/serviceworker.js');

    if (!fs.existsSync(production) || !fs.existsSync(shell)) {
        throw new Error('dist/production is missing: run `npm run build-all -- -l no -p no` first')
    }
}

function assemble(out, publicBase='http://127.0.0.1/devindex/') {
    const dataFile = path.join(os.tmpdir(), `devindex-offline-${process.pid}.jsonl`);

    fs.writeFileSync(dataFile, DATA);

    return assembleSite({
        dataFile,
        out,
        publicBase,
        receipt: {commit: 'offline-shell-test'},
        root   : REPO_ROOT
    })
}

/**
 * @summary Serves an assembled site under `mount` (for example `/devindex/`, or `/` when the whole origin belongs
 * to this project), answering every response with `Cache-Control: no-store`.
 */
function serveSite(root, mount) {
    const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://127.0.0.1');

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

        if (!fs.existsSync(target)) {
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

    return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)))
}

function launchProfile(profileDir) {
    const executablePath = process.env.CHROME_PATH || (fs.existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);

    return chromium.launchPersistentContext(profileDir, {
        executablePath,
        headless: true,
        args    : ['--no-sandbox']
    })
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

test.describe('assembled offline bookmark after a browser restart', () => {
    test.beforeAll(() => loadConfig());

    test('direct mount warms its worker, survives a full offline relaunch and filters synthetic rows', async () => {
        const
            out     = fs.mkdtempSync(path.join(os.tmpdir(), 'devindex-offline-site-')),
            profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devindex-offline-profile-')),
            server  = await serveSite(out, '/devindex/'),
            port    = server.address().port,
            origin  = `http://127.0.0.1:${port}`;

        assemble(out);

        let context = await launchProfile(profile);

        try {
            let page = context.pages()[0] || await context.newPage();

            await openBookmark(page, `${origin}/devindex/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            await waitForShellInstalled(page);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});

            const workerInfo = await page.evaluate(async () => {
                const registrations = await navigator.serviceWorker.getRegistrations();
                let storedShell = null;

                for (const name of await caches.keys()) {
                    const match = await (await caches.open(name)).match(location.origin + location.pathname);

                    if (match) {
                        storedShell = {
                            type  : match.headers.get('content-type'),
                            status: match.status
                        }
                    }
                }

                return {
                    controller: navigator.serviceWorker.controller?.scriptURL,
                    registrations: registrations.map(registration => ({
                        active: registration.active?.scriptURL,
                        scope : registration.scope
                    })),
                    storedShell
                }
            });

            expect(workerInfo.registrations).toHaveLength(1);
            expect(workerInfo.registrations[0].scope).toBe(`${origin}/devindex/`);
            expect(workerInfo.registrations[0].active).toContain(`${origin}/devindex/serviceworker.js?buildId=`);
            expect(workerInfo.controller).toContain(`${origin}/devindex/serviceworker.js`);
            expect(workerInfo.storedShell.status).toBe(200);
            expect(workerInfo.storedShell.type).toContain('text/html');

            await context.close();
            context = null;

            // With no live network endpoint, the relaunch must open the saved address from CacheStorage alone
            await new Promise(resolve => server.close(resolve));

            context = await launchProfile(profile);
            page    = context.pages()[0] || await context.newPage();

            await openBookmark(page, `${origin}/devindex/?country=DE#/home`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            expect(page.url()).toBe(`${origin}/devindex/?country=DE#/home`);

            // A sort/filter still works in the reopened shell; hidden virtualized rows keep their DOM nodes
            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
            await page.locator('input[name="login"]').fill('bob');
            await expect(page.locator('.neo-grid-row:visible')).toHaveCount(1, {timeout: 15000});

            const rowsText = await page.locator('.neo-grid-row:visible').allInnerTexts();

            expect(rowsText.join('\n')).toContain('bob');
            expect(rowsText.join('\n')).not.toContain('alice')
        } finally {
            context && await context.close().catch(() => {});
            server.listening && await new Promise(resolve => server.close(resolve))
        }
    });

    test('the same bookmark works when the entire origin belongs to the project', async () => {
        const
            out     = fs.mkdtempSync(path.join(os.tmpdir(), 'devindex-offline-root-')),
            profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devindex-offline-profile-')),
            server  = await serveSite(out, '/'),
            port    = server.address().port,
            origin  = `http://127.0.0.1:${port}`;

        assemble(out, `${origin}/`);

        let context = await launchProfile(profile);

        try {
            let page = context.pages()[0] || await context.newPage();

            await openBookmark(page, `${origin}/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});
            await waitForShellInstalled(page);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000});

            await context.close();
            context = null;
            await new Promise(resolve => server.close(resolve));

            context = await launchProfile(profile);
            page    = context.pages()[0] || await context.newPage();

            await openBookmark(page, `${origin}/`);
            await expect(page.locator('.neo-grid-row')).toHaveCount(2, {timeout: 30000})
        } finally {
            context && await context.close().catch(() => {});
            server.listening && await new Promise(resolve => server.close(resolve))
        }
    });

    test('a failed data response never becomes the shell or a cached index', async () => {
        const
            out     = fs.mkdtempSync(path.join(os.tmpdir(), 'devindex-offline-missing-')),
            profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devindex-offline-profile-')),
            server  = await serveSite(out, '/devindex/'),
            port    = server.address().port,
            origin  = `http://127.0.0.1:${port}`;

        assemble(out);

        const original = server.listeners('request')[0];

        server.removeAllListeners('request');
        server.on('request', (req, res) => {
            if (req.url === '/devindex/apps/devindex/resources/data/users.jsonl') {
                res.writeHead(503, {'Cache-Control': 'no-store'});
                res.end('unavailable');
                return
            }

            original(req, res)
        });

        let context = await launchProfile(profile);

        try {
            let page = context.pages()[0] || await context.newPage();

            await openBookmark(page, `${origin}/devindex/`);
            await waitForShellInstalled(page);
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
            server.listening && await new Promise(resolve => server.close(resolve))
        }
    });
});
