import {test, expect}  from '@playwright/test';
import {readFileSync}  from 'node:fs';
import path            from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * Expected contributor logins in rank order read directly from `users.jsonl` so assertions never derive
 * expectations from the component under test.
 * @type {String[]}
 */
const LOGIN_BY_RANK = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../apps/devindex/resources/data/users.jsonl'), 'utf-8'
).trim().split('\n').map(line => JSON.parse(line).l);

/**
 * @summary Waits for DevIndex to render its initial grid rows.
 * @param {import('@playwright/test').Page} page
 */
async function waitForGridRows(page) {
    await page.waitForSelector('[role="grid"]', {state: 'visible', timeout: 30000});
    await expect(page.locator('.neo-grid-row').nth(1)).toBeVisible({timeout: 30000})
}

/**
 * @summary Clicks the visible grid row for a given 1-based rank.
 * @param {import('@playwright/test').Page} page
 * @param {Number} rank
 */
async function selectRowByRank(page, rank) {
    const row = page.locator(`.neo-grid-row[data-row-id="${rank - 1}"]`).first();

    if (await row.count()) {
        await row.locator('.neo-grid-cell[aria-colindex="2"]').click()
    } else {
        await page.locator('.neo-grid-row').nth(rank - 1).locator('.neo-grid-cell[aria-colindex="2"]').click()
    }
}

/**
 * @summary Evaluates an expression inside every active `shared_worker` target via browser-level CDP and
 * returns the live `App.mjs` SharedWorker count plus total `users.jsonl` resource fetches across all
 * SharedWorker targets.
 * @param {import('@playwright/test').CDPSession} browserCdp
 * @returns {Promise<{appWorkers: Number, dataFetches: Number}>}
 */
async function inspectSharedWorkers(browserCdp) {
    const {targetInfos} = await browserCdp.send('Target.getTargets'),
          sharedWorkers = targetInfos.filter(t => t.type === 'shared_worker'),
          appWorkers    = sharedWorkers.filter(t => /App\.mjs(\?|$)/.test(t.url)).length;

    let dataFetches = 0;

    for (const worker of sharedWorkers) {
        const {sessionId} = await browserCdp.send('Target.attachToTarget', {
            flatten : false,
            targetId: worker.targetId
        });

        try {
            const count = await new Promise((resolve, reject) => {
                const msgId = Math.floor(Math.random() * 1e9) + 1;

                const onMessage = ({message, sessionId: incomingId}) => {
                    if (incomingId !== sessionId) return;

                    const payload = JSON.parse(message);

                    if (payload.id === msgId) {
                        browserCdp.off('Target.receivedMessageFromTarget', onMessage);

                        if (payload.error) {
                            reject(new Error(payload.error.message))
                        } else {
                            resolve(Number(payload.result?.result?.value || 0))
                        }
                    }
                };

                browserCdp.on('Target.receivedMessageFromTarget', onMessage);

                browserCdp.send('Target.sendMessageToTarget', {
                    message: JSON.stringify({
                        id    : msgId,
                        method: 'Runtime.evaluate',
                        params: {
                            expression   : "performance.getEntriesByType('resource').filter(e => /users\\.jsonl(\\?|$)/.test(e.name)).length",
                            returnByValue: true
                        }
                    }),
                    sessionId
                }).catch(err => {
                    browserCdp.off('Target.receivedMessageFromTarget', onMessage);
                    reject(err)
                })
            });

            dataFetches += count
        } finally {
            await browserCdp.send('Target.detachFromTarget', {sessionId}).catch(() => {})
        }
    }

    return {appWorkers, dataFetches}
}

test.describe('DevIndex SharedWorker multi-window Profile pop-out', () => {
    test('loads users.jsonl once, syncs row selection across windows while detached, and re-attaches cleanly on close', async ({browser}) => {
        const context          = await browser.newContext({viewport: {width: 1920, height: 1080}}),
              page             = await context.newPage(),
              browserCdp       = await browser.newBrowserCDPSession(),
              pageDataRequests = [],
              errors           = [];

        const attachErrorListeners = (targetPage, label) => {
            targetPage.on('pageerror', err => errors.push(`${label} pageerror: ${err.message}`));
            targetPage.on('console', msg => {
                if (msg.type() === 'error') {
                    errors.push(`${label} console.error: ${msg.text()}`)
                }
            })
        };

        attachErrorListeners(page, 'window1');

        context.on('request', req => {
            if (/users\.jsonl(\?|$)/.test(req.url())) {
                pageDataRequests.push(req.url())
            }
        });

        try {
            await page.goto('/apps/devindex/');
            await waitForGridRows(page);

            // Wait for streaming to finish so the initial users.jsonl request has fully landed
            const stopButton = page.locator('.devindex-stop-stream-button');
            await expect(stopButton).toBeHidden({timeout: 60000});

            const afterBoot = await inspectSharedWorkers(browserCdp);
            expect(afterBoot.appWorkers, 'exactly one App SharedWorker is active').toBe(1);
            expect(afterBoot.dataFetches + pageDataRequests.length, 'initial boot fetches users.jsonl once').toBe(1);

            // Open Controls drawer and switch to the Profile tab
            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
            await page.getByRole('tab', {name: 'Profile'}).click();

            // Select Row 1 (rank 1) in Window 1 and verify inline profile shows LOGIN_BY_RANK[0]
            await selectRowByRank(page, 1);
            await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${LOGIN_BY_RANK[0]}`);

            // Pop out into Window 2
            const popoutButton = page.getByRole('button', {name: 'Pop out profile into separate window'});
            await expect(popoutButton).toBeVisible();

            const [popup] = await Promise.all([
                context.waitForEvent('page'),
                popoutButton.click()
            ]);

            attachErrorListeners(popup, 'window2');

            // Window 2 renders the live contributor profile directly from the shared App worker
            await expect(popup.locator('.devindex-inspector-viewport')).toBeVisible({timeout: 30000});
            await expect(popup.locator('.profile-login')).toHaveText(`@${LOGIN_BY_RANK[0]}`, {timeout: 30000});

            // Window 1 shows detached placeholder and Re-attach button
            await expect(page.locator('.profile-detached-placeholder')).toBeVisible();
            await expect(page.getByRole('button', {name: 'Re-attach profile to main window'})).toBeVisible();

            // Opening Window 2 must join the existing SharedWorker and NOT trigger a second users.jsonl fetch
            const afterPopout = await inspectSharedWorkers(browserCdp);
            expect(afterPopout.appWorkers, 'Window 2 shares the single App SharedWorker').toBe(1);
            expect(afterPopout.dataFetches + pageDataRequests.length, 'Window 2 does not re-fetch users.jsonl').toBe(1);

            // Switch Window 1 sidebar away from Profile tab (activeIndex !== 1) and select Row 2 in the Grid
            await page.getByRole('tab', {name: 'Search'}).click();
            await selectRowByRank(page, 2);

            // Window 2 must update immediately to LOGIN_BY_RANK[1]
            await expect(popup.locator('.profile-login')).toHaveText(`@${LOGIN_BY_RANK[1]}`, {timeout: 15000});

            // Close Window 2 and verify clean re-attachment inside Window 1 with latest contributor intact
            await popup.close();
            await page.getByRole('tab', {name: 'Profile'}).click();

            await expect(page.locator('.profile-detached-placeholder')).toBeHidden({timeout: 15000});
            await expect(page.getByRole('button', {name: 'Pop out profile into separate window'})).toBeVisible();
            await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${LOGIN_BY_RANK[1]}`);

            // Pop out a second time and verify the Re-attach button closes Window 2 and restores Window 1
            const [popup2] = await Promise.all([
                context.waitForEvent('page'),
                popoutButton.click()
            ]);

            attachErrorListeners(popup2, 'window2-reopen');
            await expect(popup2.locator('.profile-login')).toHaveText(`@${LOGIN_BY_RANK[1]}`, {timeout: 30000});

            const closePromise = popup2.waitForEvent('close');
            await page.getByRole('button', {name: 'Re-attach profile to main window'}).click();
            await closePromise;

            await expect(page.locator('.profile-detached-placeholder')).toBeHidden({timeout: 15000});
            await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${LOGIN_BY_RANK[1]}`);

            const afterReattach = await inspectSharedWorkers(browserCdp);
            expect(afterReattach.appWorkers, 'still one App SharedWorker after re-attach').toBe(1);
            expect(afterReattach.dataFetches + pageDataRequests.length, 'still exactly one users.jsonl fetch across full multi-window lifecycle').toBe(1);
            expect(errors, 'zero page or console errors across Window 1 and Window 2').toEqual([])
        } finally {
            await browserCdp.detach().catch(() => {});
            await context.close()
        }
    });

    test('falls back cleanly to single-window mode when SharedWorker is unavailable', async ({browser}) => {
        const context = await browser.newContext({viewport: {width: 1920, height: 1080}}),
              page    = await context.newPage(),
              errors  = [];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                errors.push(`console.error: ${msg.text()}`)
            }
        });

        // Simulate a browser without SharedWorker (e.g. Mobile Safari) before the app boots
        await page.addInitScript(() => {
            Object.defineProperty(window, 'SharedWorker', {
                configurable: true,
                value       : undefined,
                writable    : true
            })
        });

        try {
            await page.goto('/apps/devindex/');
            await waitForGridRows(page);

            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
            await page.getByRole('tab', {name: 'Profile'}).click();

            await selectRowByRank(page, 1);
            await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${LOGIN_BY_RANK[0]}`);

            // Pop-out action must stay hidden in dedicated-worker fallback mode
            await expect(page.locator('.profile-actions')).toBeHidden();
            await expect(page.getByRole('button', {name: 'Pop out profile into separate window'})).toBeHidden();

            // Switching rows continues working in single-window mode
            await selectRowByRank(page, 2);
            await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${LOGIN_BY_RANK[1]}`);
            expect(errors, 'zero page or console errors in single-window fallback mode').toEqual([])
        } finally {
            await context.close()
        }
    })
});
