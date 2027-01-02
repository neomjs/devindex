import {test, expect} from '@playwright/test';
import {readFileSync} from 'node:fs';
import http           from 'node:http';
import path           from 'node:path';
import {fileURLToPath} from 'node:url';

const
    numberFormatter = new Intl.NumberFormat(),
    datasetTotal    = (() => {
        const filePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../apps/devindex/resources/data/users.jsonl');
        return readFileSync(filePath, 'utf-8').trim().split('\n').filter(Boolean).length
    })();

/**
 * @summary Evaluates an expression inside the active DevIndex App worker (SharedWorker or Dedicated Worker) via CDP.
 * @param {import('@playwright/test').CDPSession} browserCdp
 * @param {String}                                expression
 * @param {Object}                                [options={}]
 * @returns {Promise<*>}
 */
async function evaluateInAppWorker(browserCdp, expression, {awaitPromise = false, urlMatch = null} = {}) {
    const {targetInfos} = await browserCdp.send('Target.getTargets'),
          workers       = targetInfos.filter(t =>
              (t.type === 'shared_worker' || t.type === 'worker') &&
              /App\.mjs(\?|$)/.test(t.url) &&
              (!urlMatch || t.url.includes(urlMatch))
          );

    if (workers.length === 0) {
        return null
    }

    const {sessionId} = await browserCdp.send('Target.attachToTarget', {
        flatten : false,
        targetId: workers[0].targetId
    });

    try {
        return await new Promise((resolve, reject) => {
            const msgId = Math.floor(Math.random() * 1e9) + 1;

            const onMessage = ({message, sessionId: incomingId}) => {
                if (incomingId !== sessionId) return;

                const payload = JSON.parse(message);

                if (payload.id === msgId) {
                    browserCdp.off('Target.receivedMessageFromTarget', onMessage);

                    if (payload.error) {
                        reject(new Error(payload.error.message))
                    } else if (payload.result?.exceptionDetails) {
                        reject(new Error(payload.result.exceptionDetails.text || 'Worker evaluation failed'))
                    } else {
                        resolve(payload.result?.result?.value)
                    }
                }
            };

            browserCdp.on('Target.receivedMessageFromTarget', onMessage);

            browserCdp.send('Target.sendMessageToTarget', {
                message: JSON.stringify({
                    id    : msgId,
                    method: 'Runtime.evaluate',
                    params: {
                        awaitPromise,
                        expression,
                        returnByValue: true
                    }
                }),
                sessionId
            }).catch(err => {
                browserCdp.off('Target.receivedMessageFromTarget', onMessage);
                reject(err)
            })
        })
    } finally {
        await browserCdp.send('Target.detachFromTarget', {sessionId}).catch(() => {})
    }
}

/**
 * @summary Polls CDP targets until no App worker remains attached to `urlMatch` after closing all pages.
 * @param {import('@playwright/test').CDPSession} browserCdp
 * @param {String}                                urlMatch
 */
async function waitForAppWorkerExit(browserCdp, urlMatch) {
    await expect.poll(async () => {
        const {targetInfos} = await browserCdp.send('Target.getTargets');
        return targetInfos.filter(t =>
            (t.type === 'shared_worker' || t.type === 'worker') &&
            /App\.mjs(\?|$)/.test(t.url) &&
            t.url.includes(urlMatch)
        ).length
    }, {timeout: 15000}).toBe(0)
}

/**
 * @summary Reads the persisted `meta` record from `devindex-cache` in the page's origin IndexedDB.
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<Object|null>}
 */
async function readOriginCacheMeta(page) {
    return page.evaluate(() => new Promise(resolve => {
        const req = indexedDB.open('devindex-cache', 1);

        req.onerror = () => resolve(null);
        req.onsuccess = () => {
            const db = req.result;

            if (!db.objectStoreNames.contains('meta')) {
                db.close();
                resolve(null);
                return
            }

            try {
                const tx    = db.transaction(['meta'], 'readonly'),
                      getRq = tx.objectStore('meta').get('contributors');

                getRq.onsuccess = () => {
                    const value = getRq.result ?? null;
                    db.close();
                    resolve(value)
                };
                getRq.onerror = () => {
                    db.close();
                    resolve(null)
                }
            } catch {
                db.close();
                resolve(null)
            }
        }
    }))
}

/**
 * @summary Starts a loopback proxy forwarding the DevIndex dev server while overriding `manifest.json` and
 * `users.jsonl` from mutable in-memory state and counting every worker and page request to those endpoints.
 * @param {String} upstreamBaseUrl
 * @param {Object} state
 * @returns {Promise<{origin: String, server: http.Server}>}
 */
async function startMutableDataProxy(upstreamBaseUrl, state) {
    const upstream = new URL(upstreamBaseUrl);

    const server = http.createServer((req, res) => {
        const parsed = new URL(req.url, 'http://127.0.0.1');

        if (parsed.pathname.endsWith('/apps/devindex/resources/data/manifest.json')) {
            state.manifestRequests++;
            res.writeHead(200, {
                'Cache-Control': 'no-store',
                'Content-Type' : 'application/json'
            });
            res.end(JSON.stringify(state.manifest));
            return
        }

        if (parsed.pathname.endsWith('/apps/devindex/resources/data/users.jsonl')) {
            state.usersRequests++;
            res.writeHead(200, {
                'Cache-Control': 'no-store',
                'Content-Type' : 'application/x-ndjson'
            });
            res.end(state.jsonl);
            return
        }

        const proxyReq = http.request({
            headers: {...req.headers, host: upstream.host},
            host   : upstream.hostname,
            method : req.method,
            path   : req.url,
            port   : upstream.port
        }, proxyRes => {
            res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
            proxyRes.pipe(res)
        });

        proxyReq.on('error', () => {
            res.writeHead(502);
            res.end('proxy error')
        });

        req.pipe(proxyReq)
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

    return {
        origin: `http://127.0.0.1:${server.address().port}`,
        server
    }
}

test.describe('DevIndex Worker IndexedDB Cache E2E', () => {

    test('real 50k dataset cold boot populates worker IndexedDB and warm reload hydrates with zero users.jsonl requests', async ({browser, baseURL}) => {
        const context       = await browser.newContext({viewport: {width: 1440, height: 900}}),
              browserCdp    = await browser.newBrowserCDPSession(),
              consoleErrors = [],
              pageErrors    = [],
              originHost    = new URL(baseURL).host;

        try {
            // 1. Cold boot on real 50k dataset
            const page1 = await context.newPage();

            page1.on('console', msg => {
                if (msg.type() === 'error') consoleErrors.push(msg.text())
            });
            page1.on('pageerror', err => pageErrors.push(err.message));

            await page1.goto('/apps/devindex/');
            await page1.waitForSelector('.devindex-grid-container .neo-grid-row', {state: 'visible', timeout: 30000});

            const visibleRowsLabel1 = page1.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});
            await expect(visibleRowsLabel1).toHaveText(`Visible Rows: ${numberFormatter.format(datasetTotal)}`, {timeout: 30000});

            // Wait until the worker IndexedDB snapshot commits cleanly
            await expect.poll(async () => (await readOriginCacheMeta(page1))?.userCount ?? 0, {timeout: 30000})
                .toBe(datasetTotal);

            const coldMeta = await readOriginCacheMeta(page1);
            expect(coldMeta.schemaVersion).toBe(1);
            expect(typeof coldMeta.digest).toBe('string');
            expect(coldMeta.digest.length).toBeGreaterThan(10);

            const coldFetches = await evaluateInAppWorker(browserCdp, `({
                manifest: performance.getEntriesByType('resource').filter(e => /manifest\\.json(\\?|$)/.test(e.name)).length,
                users   : performance.getEntriesByType('resource').filter(e => /users\\.jsonl(\\?|$)/.test(e.name)).length
            })`, {urlMatch: originHost});

            expect(coldFetches.users).toBe(1);
            expect(coldFetches.manifest).toBe(1);

            // Terminate page1 so the SharedWorker exits cleanly before testing a genuine warm cold-worker boot
            await page1.close();
            await waitForAppWorkerExit(browserCdp, originHost);

            // 2. Warm boot in a brand-new App worker reading persisted IndexedDB
            const page2 = await context.newPage();

            page2.on('console', msg => {
                if (msg.type() === 'error') consoleErrors.push(msg.text())
            });
            page2.on('pageerror', err => pageErrors.push(err.message));

            const navStart = performance.now();
            await page2.goto('/apps/devindex/');
            await page2.waitForSelector('.devindex-grid-container .neo-grid-row', {state: 'visible', timeout: 30000});

            const visibleRowsLabel2 = page2.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});
            await expect(visibleRowsLabel2).toHaveText(`Visible Rows: ${numberFormatter.format(datasetTotal)}`, {timeout: 30000});
            const navToRowsMs = Number((performance.now() - navStart).toFixed(1));

            // Await background manifest validation inside the new App worker
            const warmReport = await evaluateInAppWorker(browserCdp, `(async () => {
                const store = Neo.manager.Store.items.find(s => s.className === 'DevIndex.store.Contributors');
                if (store?.backgroundRefreshPromise) {
                    await store.backgroundRefreshPromise
                }
                const first = store?.getAt(0);
                return {
                    cacheDigest    : store?.cacheDigest ?? null,
                    count          : store?.count ?? 0,
                    firstInitial   : first?.initialRank ?? null,
                    firstLogin     : first?.login ?? null,
                    firstRank      : first?.rank ?? null,
                    isLoaded       : Boolean(store?.isLoaded),
                    lastHydrationMs: store?.lastHydrationMs ?? null,
                    manifestFetches: performance.getEntriesByType('resource').filter(e => /manifest\\.json(\\?|$)/.test(e.name)).length,
                    usersFetches   : performance.getEntriesByType('resource').filter(e => /users\\.jsonl(\\?|$)/.test(e.name)).length
                }
            })()`, {awaitPromise: true, urlMatch: originHost});

            console.log(
                `[E2E IndexedDBCache 50k] workerHydrationMs=${warmReport.lastHydrationMs}ms, ` +
                `navTo50kRowsMs=${navToRowsMs}ms, usersFetches=${warmReport.usersFetches}, ` +
                `manifestFetches=${warmReport.manifestFetches}, digest=${warmReport.cacheDigest?.slice(0, 12)}`
            );

            expect(warmReport.isLoaded).toBe(true);
            expect(warmReport.count).toBe(datasetTotal);
            expect(warmReport.firstInitial).toBe(1);
            expect(warmReport.firstRank).toBe(1);
            expect(warmReport.cacheDigest).toBe(coldMeta.digest);
            expect(warmReport.manifestFetches).toBe(1);
            // Zero users.jsonl downloads on warm boot with unchanged manifest digest
            expect(warmReport.usersFetches).toBe(0);
            expect(typeof warmReport.lastHydrationMs).toBe('number');
            expect(warmReport.lastHydrationMs).toBeGreaterThan(0);

            // Streaming controls stay hidden after warm hydration
            await expect(page2.locator('.devindex-status-toolbar .devindex-stop-stream-button')).toBeHidden();
            await expect(page2.locator('.devindex-status-toolbar .neo-progress')).toBeHidden();

            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await browserCdp.detach().catch(() => {});
            await context.close()
        }
    });

    test('changing manifest digest triggers staged background refresh in real worker IndexedDB with exact rank parity and zero stale entries', async ({browser, baseURL}) => {
        const rowsV1 = [
                  {l: 'alpha', tc: 201, cc: 'DE', n: 'Alpha', fy: 2020, y: [201], cy: [180], py: [0]},
                  {l: 'old',   tc: 101, cc: 'US', n: 'Old',   fy: 2020, y: [101], cy: [90],  py: [0]}
              ],
              rowsV2 = [
                  {l: 'new_leader', tc: 201, cc: 'DE', n: 'New Leader', fy: 2020, y: [201], cy: [190], py: [0]},
                  {l: 'alpha',      tc: 101, cc: 'DE', n: 'Alpha V2',   fy: 2020, y: [101], cy: [80],  py: [0]}
              ],
              proxyState = {
                  jsonl           : rowsV1.map(r => JSON.stringify(r)).join('\n') + '\n',
                  manifest        : {generatedAt: '2027-01-01T00:00:00.000Z', schemaVersion: 1, sha256: 'e2e-sha-v1', userCount: 2},
                  manifestRequests: 0,
                  usersRequests   : 0
              },
              {origin, server} = await startMutableDataProxy(baseURL, proxyState),
              proxyHost        = new URL(origin).host,
              context          = await browser.newContext({viewport: {width: 1440, height: 900}}),
              browserCdp       = await browser.newBrowserCDPSession(),
              consoleErrors    = [],
              pageErrors       = [];

        const attachErrorTrackers = page => {
            page.on('console', msg => {
                if (msg.type() === 'error') consoleErrors.push(msg.text())
            });
            page.on('pageerror', err => pageErrors.push(err.message))
        };

        try {
            // 1. Cold boot with v1
            const page1 = await context.newPage();
            attachErrorTrackers(page1);
            await page1.goto(`${origin}/apps/devindex/`);
            await expect(page1.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/}))
                .toHaveText('Visible Rows: 2', {timeout: 30000});

            await expect.poll(async () => (await readOriginCacheMeta(page1))?.digest, {timeout: 15000})
                .toBe('e2e-sha-v1');
            expect(proxyState.usersRequests).toBe(1);

            await page1.close();
            await waitForAppWorkerExit(browserCdp, proxyHost);

            // 2. Warm reload with unchanged manifest -> ZERO users.jsonl requests
            const usersBeforeWarm = proxyState.usersRequests;
            const page2           = await context.newPage();
            attachErrorTrackers(page2);
            await page2.goto(`${origin}/apps/devindex/`);
            await expect(page2.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/}))
                .toHaveText('Visible Rows: 2', {timeout: 30000});

            const warmUnchanged = await evaluateInAppWorker(browserCdp, `(async () => {
                const store = Neo.manager.Store.items.find(s => s.className === 'DevIndex.store.Contributors');
                if (store?.backgroundRefreshPromise) await store.backgroundRefreshPromise;
                return store._items.map(item => ({
                    initialRank: item.initialRank,
                    login      : item.isRecord ? item.login : item.l,
                    rank       : item.rank,
                    tc         : item.isRecord ? item.totalContributions : item.tc
                }))
            })()`, {awaitPromise: true, urlMatch: proxyHost});

            expect(proxyState.usersRequests).toBe(usersBeforeWarm);
            expect(warmUnchanged).toEqual([
                {initialRank: 1, login: 'alpha', rank: 1, tc: 201},
                {initialRank: 2, login: 'old',   rank: 2, tc: 101}
            ]);

            await page2.close();
            await waitForAppWorkerExit(browserCdp, proxyHost);

            // 3. Switch manifest + users.jsonl to v2 -> warm-hydrates v1, then atomically replaces with v2
            proxyState.manifest = {generatedAt: '2027-01-02T00:00:00.000Z', schemaVersion: 1, sha256: 'e2e-sha-v2', userCount: 2};
            proxyState.jsonl    = rowsV2.map(r => JSON.stringify(r)).join('\n') + '\n';

            const usersBeforeRefresh = proxyState.usersRequests;
            const page3              = await context.newPage();
            attachErrorTrackers(page3);
            await page3.goto(`${origin}/apps/devindex/`);
            await expect(page3.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/}))
                .toHaveText('Visible Rows: 2', {timeout: 30000});

            // Wait for background refresh + IndexedDB v2 commit
            await expect.poll(async () => (await readOriginCacheMeta(page3))?.digest, {timeout: 15000})
                .toBe('e2e-sha-v2');

            const refreshedRows = await evaluateInAppWorker(browserCdp, `(async () => {
                const store = Neo.manager.Store.items.find(s => s.className === 'DevIndex.store.Contributors');
                if (store?.backgroundRefreshPromise) await store.backgroundRefreshPromise;
                return {
                    hasOld: store.get('old') !== null,
                    rows  : store._items.map(item => ({
                        initialRank: item.initialRank,
                        login      : item.isRecord ? item.login : item.l,
                        rank       : item.rank,
                        tc         : item.isRecord ? item.totalContributions : item.tc
                    }))
                }
            })()`, {awaitPromise: true, urlMatch: proxyHost});

            expect(proxyState.usersRequests).toBe(usersBeforeRefresh + 1);
            expect(refreshedRows.hasOld).toBe(false);
            expect(refreshedRows.rows).toEqual([
                {initialRank: 1, login: 'new_leader', rank: 1, tc: 201},
                {initialRank: 2, login: 'alpha',      rank: 2, tc: 101}
            ]);

            // Rendered DOM reflects the replaced leader without retired rows
            await expect(page3.locator('.devindex-grid-container .neo-grid-row', {hasText: 'new_leader'})).toBeVisible({timeout: 10000});
            await expect(page3.locator('.devindex-grid-container .neo-grid-row', {hasText: 'Old'})).toHaveCount(0);

            await page3.close();
            await waitForAppWorkerExit(browserCdp, proxyHost);

            // 4. Subsequent reload with unchanged v2 digest serves v2 from IndexedDB with ZERO users.jsonl fetches
            const usersAfterV2 = proxyState.usersRequests;
            const page4        = await context.newPage();
            attachErrorTrackers(page4);
            await page4.goto(`${origin}/apps/devindex/`);
            await expect(page4.locator('.devindex-grid-container .neo-grid-row', {hasText: 'new_leader'})).toBeVisible({timeout: 30000});

            await evaluateInAppWorker(browserCdp, `(async () => {
                const store = Neo.manager.Store.items.find(s => s.className === 'DevIndex.store.Contributors');
                if (store?.backgroundRefreshPromise) await store.backgroundRefreshPromise
            })()`, {awaitPromise: true, urlMatch: proxyHost});

            expect(proxyState.usersRequests).toBe(usersAfterV2);
            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await browserCdp.detach().catch(() => {});
            await context.close();
            await new Promise(resolve => server.close(resolve))
        }
    });
});
