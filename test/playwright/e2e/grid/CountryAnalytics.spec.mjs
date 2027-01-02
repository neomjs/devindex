import {test, expect}  from '@playwright/test';
import {readFileSync}  from 'node:fs';
import path            from 'node:path';
import {fileURLToPath} from 'node:url';

const NUMBER_FORMATTER = new Intl.NumberFormat();

/**
 * Exact contributor counts derived directly from `users.jsonl` so E2E assertions verify real data counts
 * rather than loose bounds that could pass on empty or stale state.
 */
const DATASET_STATS = (() => {
    const filePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../apps/devindex/resources/data/users.jsonl'),
          records  = readFileSync(filePath, 'utf-8').trim().split('\n').map(line => JSON.parse(line)),
          counts   = new Map();

    for (const rec of records) {
        const code = typeof rec.cc === 'string' ? rec.cc.trim().toUpperCase() : '';

        if (code) {
            counts.set(code, (counts.get(code) || 0) + 1)
        }
    }

    const regionNames = new Intl.DisplayNames(['en'], {type: 'region'});
    let isoCountries  = 0;

    for (const code of counts.keys()) {
        if (/^[A-Z]{2}$/.test(code)) {
            try {
                const name = regionNames.of(code);

                if (name && name !== code) {
                    isoCountries++
                }
            } catch {}
        }
    }

    return {
        de          : counts.get('DE') || 0,
        isoCountries,
        total       : records.length,
        us          : counts.get('US') || 0,
        wi          : counts.get('WI') || 0
    }
})();

/**
 * @summary Inspects every active SharedWorker and Dedicated Worker target via browser-level CDP to count
 * live `App.mjs` workers and `users.jsonl` resource fetches across worker threads.
 * @param {import('@playwright/test').CDPSession} browserCdp
 * @returns {Promise<{appWorkers: Number, dataFetches: Number}>}
 */
async function inspectWorkerDataFetches(browserCdp) {
    const {targetInfos} = await browserCdp.send('Target.getTargets'),
          workers       = targetInfos.filter(t => t.type === 'shared_worker' || t.type === 'worker'),
          appWorkers    = workers.filter(t => /App\.mjs(\?|$)/.test(t.url)).length;

    let dataFetches = 0;

    for (const worker of workers) {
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

/**
 * @summary Scrolls the Country Analytics grid until the row whose Country cell exactly matches `countryLabel`
 * enters the virtual window, then returns its locator.
 * @param {import('@playwright/test').Locator} analyticsGrid
 * @param {String} countryLabel
 * @returns {Promise<import('@playwright/test').Locator>}
 */
async function scrollToCountryRow(analyticsGrid, countryLabel) {
    const page         = analyticsGrid.page(),
          view         = analyticsGrid.locator('.neo-grid-view'),
          escapedLabel = countryLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
          exactPattern = new RegExp(`^\\s*${escapedLabel}\\s*$`),
          row          = analyticsGrid.locator('.neo-grid-row').filter({
              has: page.locator('.devindex-country-cell', {hasText: exactPattern})
          }).first();

    await view.evaluate(el => { el.scrollTop = 0 });
    await page.waitForTimeout(100);

    for (let step = 0; step < 30; step++) {
        if (await row.count() && await row.isVisible()) {
            return row
        }

        await view.evaluate(el => { el.scrollTop += 320 });
        await page.waitForTimeout(120)
    }

    await expect(row).toBeVisible({timeout: 5000});
    return row
}

/**
 * @summary End-to-end verification of the Country & Region Open-Source Density Analytics view under SharedWorker:
 * zero-network reuse of `users.jsonl`, lazy loading (zero fetches on `#/learn`), StatusToolbar sync on lazy `/home`
 * mounts, unknown country code (`WI`) clearing stale ComboBox state, URL `?country=de#/analytics` override prevention,
 * true ISO country KPI count, and transparent nested header containers in dark theme.
 */
test.describe('DevIndex Country & Region Analytics E2E', () => {
    test('renders country aggregates with zero extra fetches, sorts columns, handles Germany -> WI cleanly, and paints dark header cleanly', async ({browser}) => {
        const context          = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page             = await context.newPage(),
              browserCdp       = await browser.newBrowserCDPSession(),
              consoleErrors    = [],
              pageErrors       = [],
              pageDataRequests = [];

        page.on('console', msg => {
            if (msg.type() === 'error') {
                consoleErrors.push(msg.text())
            }
        });
        page.on('pageerror', err => {
            pageErrors.push(err.message)
        });
        context.on('request', req => {
            if (/users\.jsonl(\?|$)/.test(req.url())) {
                pageDataRequests.push(req.url())
            }
        });

        try {
            await page.goto('/apps/devindex/');
            await page.waitForSelector('.devindex-grid-container .neo-grid-row', {state: 'visible', timeout: 30000});

            const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${NUMBER_FORMATTER.format(DATASET_STATS.total)}`, {timeout: 30000});

            const afterHomeBoot = await inspectWorkerDataFetches(browserCdp);
            expect(afterHomeBoot.appWorkers).toBe(1);
            expect(afterHomeBoot.dataFetches + pageDataRequests.length).toBe(1);

            // Navigate to #/analytics via the HeaderToolbar Analytics link
            const analyticsLink = page.getByRole('link', {name: 'Analytics'});
            await expect(analyticsLink).toBeVisible();
            await analyticsLink.click();

            await expect(page).toHaveURL(/#\/analytics$/);

            const analyticsView = page.locator('.devindex-country-analytics'),
                  analyticsGrid = analyticsView.locator('.devindex-country-grid');

            await expect(analyticsView).toBeVisible({timeout: 15000});
            await expect(analyticsGrid.locator('.neo-grid-row').first()).toBeVisible({timeout: 15000});

            // Verify summary KPI pills count only true ISO countries (excluding non-ISO tokens like WI/BC/ON)
            await expect(analyticsView.locator('.devindex-analytics-kpi', {hasText: /^Indexed Developers:/}))
                .toHaveText(`Indexed Developers: ${NUMBER_FORMATTER.format(DATASET_STATS.total)}`);
            await expect(analyticsView.locator('.devindex-analytics-kpi', {hasText: /^Countries:/}))
                .toHaveText(`Countries: ${NUMBER_FORMATTER.format(DATASET_STATS.isoCountries)}`);
            await expect(analyticsView.locator('.devindex-analytics-kpi', {hasText: /^Top Country:/})).toContainText('United States');

            const afterAnalytics = await inspectWorkerDataFetches(browserCdp);
            expect(afterAnalytics.dataFetches + pageDataRequests.length).toBe(1);

            // Verify dark theme header nested containers are transparent (no page-ground boxes painted over header)
            const viewport = page.locator('.devindex-viewport');
            await expect(viewport).toHaveClass(/neo-theme-neo-dark/);

            const headerContainerBgs = await page.evaluate(() => ({
                headingBg: getComputedStyle(document.querySelector('.devindex-analytics-heading')).backgroundColor,
                kpisBg   : getComputedStyle(document.querySelector('.devindex-analytics-kpis')).backgroundColor
            }));
            expect(headerContainerBgs.headingBg).toBe('rgba(0, 0, 0, 0)');
            expect(headerContainerBgs.kpisBg).toBe('rgba(0, 0, 0, 0)');

            // Verify theme toggle works cleanly on #/analytics
            const themeToggle = page.getByRole('button', {name: /^Switch to (dark|light) theme$/});
            await themeToggle.click();
            await expect(viewport).toHaveClass(/neo-theme-neo-light/);
            await themeToggle.click();
            await expect(viewport).toHaveClass(/neo-theme-neo-dark/);

            // Sort by Median Contributions, then back to Developers DESC
            const medianHeader = analyticsGrid.getByRole('columnheader', {name: 'Median Contributions'});
            await medianHeader.click();
            await expect(medianHeader).toHaveAttribute('aria-sort', /descending|ascending/);

            const developersHeader = analyticsGrid.getByRole('columnheader', {name: 'Developers'});
            await developersHeader.click();
            await expect(analyticsGrid.locator('.neo-grid-row', {hasText: 'Germany'}).first()).toBeVisible({timeout: 10000});

            // Click Germany -> filters /home to DE and syncs country-field to 'germany'
            await analyticsGrid.locator('.neo-grid-row', {hasText: 'Germany'}).first().click();
            await expect(page).toHaveURL(/#\/home\?country=DE$/);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${NUMBER_FORMATTER.format(DATASET_STATS.de)}`, {timeout: 15000});

            const toggleButton = page.getByRole('button', {name: 'Toggle Search & Settings panel'});
            await toggleButton.click();

            const countryInput = page.locator('.devindex-controls-container input[name="countryCode"]');
            await expect(countryInput).toHaveValue('germany', {timeout: 10000});

            // Navigate back to #/analytics and click non-ISO region code WI -> must filter to WI and NEVER leave 'germany'
            await analyticsLink.click();
            await expect(page).toHaveURL(/#\/analytics$/);
            await expect(analyticsGrid.locator('.neo-grid-row').first()).toBeVisible({timeout: 15000});

            const wiRow = await scrollToCountryRow(analyticsGrid, 'WI');
            await wiRow.click();

            await expect(page).toHaveURL(/#\/home\?country=WI$/);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${NUMBER_FORMATTER.format(DATASET_STATS.wi)}`, {timeout: 15000});
            await expect(countryInput).toHaveValue('', {timeout: 10000});

            // Still exactly ONE users.jsonl fetch across the entire session
            const afterWi = await inspectWorkerDataFetches(browserCdp);
            expect(afterWi.dataFetches + pageDataRequests.length).toBe(1);
            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await browserCdp.detach().catch(() => {});
            await context.close()
        }
    });

    test('direct boot on #/analytics loads once, clicks United States, and syncs StatusToolbar real count with hidden streaming chrome', async ({browser}) => {
        const context          = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page             = await context.newPage(),
              browserCdp       = await browser.newBrowserCDPSession(),
              consoleErrors    = [],
              pageErrors       = [],
              pageDataRequests = [];

        page.on('console', msg => {
            if (msg.type() === 'error') {
                consoleErrors.push(msg.text())
            }
        });
        page.on('pageerror', err => {
            pageErrors.push(err.message)
        });
        context.on('request', req => {
            if (/users\.jsonl(\?|$)/.test(req.url())) {
                pageDataRequests.push(req.url())
            }
        });

        try {
            await page.goto('/apps/devindex/#/analytics');

            const analyticsView = page.locator('.devindex-country-analytics'),
                  analyticsGrid = analyticsView.locator('.devindex-country-grid');

            await expect(analyticsView).toBeVisible({timeout: 30000});
            await expect(analyticsView.locator('.devindex-analytics-kpi', {hasText: /^Indexed Developers:/}))
                .toHaveText(`Indexed Developers: ${NUMBER_FORMATTER.format(DATASET_STATS.total)}`, {timeout: 30000});
            await expect(analyticsGrid.locator('.neo-grid-row', {hasText: 'United States'}).first()).toBeVisible({timeout: 15000});

            const afterBoot = await inspectWorkerDataFetches(browserCdp);
            expect(afterBoot.appWorkers).toBe(1);
            expect(afterBoot.dataFetches + pageDataRequests.length).toBe(1);

            // Click United States -> lazy-mounts /home already filtered to US with real StatusToolbar count and no stuck streaming UI
            await analyticsGrid.locator('.neo-grid-row', {hasText: 'United States'}).first().click();

            await expect(page).toHaveURL(/#\/home\?country=US$/);
            await expect(page.locator('.devindex-grid-container .neo-grid-row').first()).toBeVisible({timeout: 15000});

            const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${NUMBER_FORMATTER.format(DATASET_STATS.us)}`, {timeout: 15000});

            // Streaming progress UI must NOT be stuck visible after lazy mount
            await expect(page.locator('.devindex-status-toolbar .devindex-stop-stream-button')).toBeHidden();
            await expect(page.locator('.devindex-status-toolbar .neo-progress')).toBeHidden();
            await expect(page.locator('.devindex-status-toolbar .neo-label', {hasText: 'Streaming Users:'})).toBeHidden();

            const afterHome = await inspectWorkerDataFetches(browserCdp);
            expect(afterHome.dataFetches + pageDataRequests.length).toBe(1);
            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await browserCdp.detach().catch(() => {});
            await context.close()
        }
    });

    test('direct boot on #/learn downloads ZERO users.jsonl until a data view activates', async ({browser}) => {
        const context          = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page             = await context.newPage(),
              browserCdp       = await browser.newBrowserCDPSession(),
              consoleErrors    = [],
              pageErrors       = [],
              pageDataRequests = [];

        page.on('console', msg => {
            if (msg.type() === 'error') {
                consoleErrors.push(msg.text())
            }
        });
        page.on('pageerror', err => {
            pageErrors.push(err.message)
        });
        context.on('request', req => {
            if (/users\.jsonl(\?|$)/.test(req.url())) {
                pageDataRequests.push(req.url())
            }
        });

        try {
            await page.goto('/apps/devindex/#/learn');
            await expect(page.locator('.devindex-learn-container')).toBeVisible({timeout: 30000});
            await page.waitForTimeout(1500);

            // ZERO users.jsonl requests across SharedWorker, DedicatedWorker, and Page while on #/learn
            const onLearn = await inspectWorkerDataFetches(browserCdp);
            expect(onLearn.appWorkers).toBe(1);
            expect(onLearn.dataFetches + pageDataRequests.length).toBe(0);

            // Navigating to Analytics lazily loads users.jsonl exactly once
            await page.getByRole('link', {name: 'Analytics'}).click();
            await expect(page).toHaveURL(/#\/analytics$/);

            const analyticsView = page.locator('.devindex-country-analytics');
            await expect(analyticsView.locator('.devindex-analytics-kpi', {hasText: /^Indexed Developers:/}))
                .toHaveText(`Indexed Developers: ${NUMBER_FORMATTER.format(DATASET_STATS.total)}`, {timeout: 30000});
            await expect(analyticsView.locator('.devindex-country-grid .neo-grid-row').first()).toBeVisible({timeout: 15000});

            const afterAnalytics = await inspectWorkerDataFetches(browserCdp);
            expect(afterAnalytics.dataFetches + pageDataRequests.length).toBe(1);
            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await browserCdp.detach().catch(() => {});
            await context.close()
        }
    });

    test('?country=de#/analytics does NOT override clicking United States', async ({browser}) => {
        const context       = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page          = await context.newPage(),
              consoleErrors = [],
              pageErrors    = [];

        page.on('console', msg => {
            if (msg.type() === 'error') {
                consoleErrors.push(msg.text())
            }
        });
        page.on('pageerror', err => {
            pageErrors.push(err.message)
        });

        try {
            await page.goto('/apps/devindex/?country=de#/analytics');

            const analyticsView = page.locator('.devindex-country-analytics'),
                  analyticsGrid = analyticsView.locator('.devindex-country-grid');

            await expect(analyticsView).toBeVisible({timeout: 30000});
            await expect(analyticsView.locator('.devindex-analytics-kpi', {hasText: /^Indexed Developers:/}))
                .toHaveText(`Indexed Developers: ${NUMBER_FORMATTER.format(DATASET_STATS.total)}`, {timeout: 30000});
            await expect(analyticsGrid.locator('.neo-grid-row', {hasText: 'United States'}).first()).toBeVisible({timeout: 15000});

            // Click United States -> Home must show US (not Germany's ?country=de from URL)
            await analyticsGrid.locator('.neo-grid-row', {hasText: 'United States'}).first().click();

            await expect(page).toHaveURL(/#\/home\?country=US$/);
            await expect(page.locator('.devindex-grid-container .neo-grid-row').first()).toBeVisible({timeout: 15000});

            const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${NUMBER_FORMATTER.format(DATASET_STATS.us)}`, {timeout: 15000});

            // Give any async getByPath('location.search') plenty of time to settle and confirm US still holds
            await page.waitForTimeout(500);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${NUMBER_FORMATTER.format(DATASET_STATS.us)}`);

            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
            await expect(page.locator('.devindex-controls-container input[name="countryCode"]')).toHaveValue('united states', {timeout: 10000});
            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await context.close()
        }
    });
});
