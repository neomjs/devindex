import {test, expect}  from '@playwright/test';
import {readFileSync}  from 'node:fs';
import path            from 'node:path';
import {fileURLToPath} from 'node:url';

const numberFormatter = new Intl.NumberFormat();

/**
 * Exact contributor, organization, and top-repository aggregates derived directly from `users.jsonl`
 * so E2E assertions verify live data rather than loose non-empty bounds.
 */
const datasetStats = (() => {
    const filePath  = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../apps/devindex/resources/data/users.jsonl'),
          records   = readFileSync(filePath, 'utf-8').trim().split('\n').map(line => JSON.parse(line)),
          orgCounts = new Map(),
          repoCounts = new Map();

    for (const rec of records) {
        if (Array.isArray(rec.o)) {
            const seen = new Set();

            for (const entry of rec.o) {
                const login = typeof entry === 'string' ? entry.trim() : (Array.isArray(entry) && typeof entry[0] === 'string' ? entry[0].trim() : '');

                if (login) {
                    const key = login.toLowerCase();

                    if (!seen.has(key)) {
                        seen.add(key);
                        const curr = orgCounts.get(key) || {count: 0, login};
                        curr.count++;
                        orgCounts.set(key, curr)
                    }
                }
            }
        }

        const slug = Array.isArray(rec.tr) && typeof rec.tr[0] === 'string' ? rec.tr[0].trim() : '';

        if (slug) {
            const key  = slug.toLowerCase(),
                  curr = repoCounts.get(key) || {count: 0, slug};

            curr.count++;
            repoCounts.set(key, curr)
        }
    }

    const topOrg  = Array.from(orgCounts.values()).sort((a, b) => b.count - a.count)[0],
          topRepo = Array.from(repoCounts.values()).sort((a, b) => b.count - a.count)[0];

    return {
        orgCount  : orgCounts.size,
        orgCounts,
        repoCount : repoCounts.size,
        repoCounts,
        topOrg,
        topRepo,
        total     : records.length
    }
})();

/**
 * Counts live `users.jsonl` resource fetches across SharedWorker / Dedicated Worker targets via CDP.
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
            await browserCdp.send('Target.detachToTarget', {sessionId}).catch(() => {})
        }
    }

    return {appWorkers, dataFetches}
}

test.describe('DevIndex Ecosystem Explorer E2E', () => {
    test('desktop renders side-by-side panels, sorts via grid headers, searches, toggles theme, and round-trips click-to-filter with 1 data fetch', async ({browser}) => {
        const context          = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page             = await context.newPage(),
              browserCdp       = await browser.newBrowserCDPSession(),
              consoleErrors    = [],
              pageErrors       = [],
              pageDataRequests = [];

        page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) });
        page.on('pageerror', err => pageErrors.push(err.message));
        context.on('request', req => { if (/users\.jsonl(\?|$)/.test(req.url())) pageDataRequests.push(req.url()) });

        try {
            await page.goto('/apps/devindex/#/ecosystem');

            const explorer   = page.locator('.devindex-ecosystem-explorer'),
                  orgsPanel  = explorer.locator('.devindex-ecosystem-panel').nth(0),
                  reposPanel = explorer.locator('.devindex-ecosystem-panel').nth(1),
                  orgsGrid   = orgsPanel.locator('.devindex-eco-grid'),
                  reposGrid  = reposPanel.locator('.devindex-eco-grid');

            await expect(explorer).toBeVisible({timeout: 30000});
            await expect(explorer.locator('.devindex-eco-stat-value').nth(0))
                .toHaveText(numberFormatter.format(datasetStats.total), {timeout: 30000});
            await expect(explorer.locator('.devindex-eco-stat-value').nth(1))
                .toHaveText(numberFormatter.format(datasetStats.orgCount));
            await expect(explorer.locator('.devindex-eco-stat-value').nth(2))
                .toHaveText(numberFormatter.format(datasetStats.repoCount));
            await expect(orgsGrid.locator('.neo-grid-row').first()).toBeVisible({timeout: 15000});
            await expect(reposGrid.locator('.neo-grid-row').first()).toBeVisible({timeout: 15000});

            // Visitor-facing subtitle, zero redundant sort dropdowns, side-by-side desktop layout
            await expect(explorer.locator('.devindex-ecosystem-subtitle')).not.toContainText('Live worker-side');
            await expect(explorer.locator('.devindex-eco-sort-field')).toHaveCount(0);

            const [orgsBox, reposBox] = await Promise.all([orgsPanel.boundingBox(), reposPanel.boundingBox()]);
            expect(orgsBox.x + orgsBox.width).toBeLessThanOrEqual(reposBox.x + 1);

            // Dark + light theme toggle cleanly
            const viewport    = page.locator('.devindex-viewport'),
                  themeToggle = page.getByRole('button', {name: /^Switch to (dark|light) theme$/});

            await expect(viewport).toHaveClass(/neo-theme-neo-dark/);
            await themeToggle.click();
            await expect(viewport).toHaveClass(/neo-theme-neo-light/);
            await themeToggle.click();
            await expect(viewport).toHaveClass(/neo-theme-neo-dark/);

            // Single way to sort: grid column headers
            const orgsContribsHeader = orgsGrid.getByRole('columnheader', {name: 'Contributions'});
            await orgsContribsHeader.click();
            await expect(orgsContribsHeader).toHaveAttribute('aria-sort', /descending|ascending/);

            const orgsDevsHeader = orgsGrid.getByRole('columnheader', {name: 'Devs'});
            await orgsDevsHeader.click();
            await expect(orgsDevsHeader).toHaveAttribute('aria-sort', /descending|ascending/);

            // Instant search narrows and restores
            const orgSearch = orgsPanel.locator('input');
            await orgSearch.fill(datasetStats.topOrg.login);
            await expect(orgsPanel.locator('.devindex-eco-panel-count')).toContainText('/');
            await orgSearch.fill('');
            await expect(orgsPanel.locator('.devindex-eco-panel-count'))
                .toHaveText(numberFormatter.format(datasetStats.orgCount));

            // Click first rendered org button -> filters /home, shows pill, no Clear all button
            const firstOrgBtn   = orgsGrid.locator('button.devindex-eco-filter-trigger').first(),
                  firstOrgLogin = (await firstOrgBtn.locator('.devindex-eco-org-login').textContent()).trim(),
                  expectedOrgN  = datasetStats.orgCounts.get(firstOrgLogin.toLowerCase()).count;

            await firstOrgBtn.click();
            await expect(page).toHaveURL(new RegExp(`#/home\\?org=${encodeURIComponent(firstOrgLogin)}$`, 'i'));

            const filterToolbar    = page.locator('.devindex-active-filter-toolbar'),
                  visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});

            await expect(filterToolbar).toBeVisible({timeout: 15000});
            await expect(filterToolbar.locator('.devindex-filter-clear-all')).toHaveCount(0);
            await expect(filterToolbar.getByRole('button', {name: `Clear organization filter: ${firstOrgLogin}`})).toBeVisible();
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(expectedOrgN)}`, {timeout: 15000});

            // Clear pill restores full dataset
            await filterToolbar.getByRole('button', {name: `Clear organization filter: ${firstOrgLogin}`}).click();
            await expect(filterToolbar).toBeHidden({timeout: 10000});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(datasetStats.total)}`, {timeout: 15000});

            const afterRoundTrip = await inspectWorkerDataFetches(browserCdp);
            expect(afterRoundTrip.appWorkers).toBe(1);
            expect(afterRoundTrip.dataFetches + pageDataRequests.length).toBe(1);
            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await browserCdp.detach().catch(() => {});
            await context.close()
        }
    });

    test('RA-1: mobile & tablet (390x844, 360x640, 1024x768) scroll to Top Repositories with its last rendered row reachable and visible', async ({browser}) => {
        const viewports = [
            {height: 844, name: '390x844',  width: 390},
            {height: 640, name: '360x640',  width: 360},
            {height: 768, name: '1024x768', width: 1024}
        ];

        for (const vp of viewports) {
            const context       = await browser.newContext({viewport: {height: vp.height, width: vp.width}}),
                  page          = await context.newPage(),
                  consoleErrors = [],
                  pageErrors    = [];

            page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) });
            page.on('pageerror', err => pageErrors.push(err.message));

            try {
                await page.goto('/apps/devindex/#/ecosystem');

                const explorer   = page.locator('.devindex-ecosystem-explorer'),
                      reposPanel = explorer.locator('.devindex-ecosystem-panel').nth(1),
                      reposGrid  = reposPanel.locator('.devindex-eco-grid');

                await expect(explorer.locator('.devindex-eco-stat-value').nth(0))
                    .toHaveText(numberFormatter.format(datasetStats.total), {timeout: 30000});
                await expect(reposGrid.locator('.neo-grid-row').first()).toBeVisible({timeout: 15000});

                // Panels container must NOT carry an inline flex overriding responsive CSS and explorer must scroll
                const scrollMetrics = await explorer.evaluate(el => {
                    const panels = el.querySelector('.devindex-ecosystem-panels');

                    return {
                        clientHeight    : el.clientHeight,
                        inlinePanelsFlex: panels.style.flex,
                        panelsCols      : getComputedStyle(panels).gridTemplateColumns.split(' ').length,
                        scrollHeight    : el.scrollHeight
                    }
                });

                expect(scrollMetrics.inlinePanelsFlex, `${vp.name}: panels inline flex`).toBe('');
                expect(scrollMetrics.panelsCols,       `${vp.name}: single-column stack`).toBe(1);
                expect(scrollMetrics.scrollHeight,     `${vp.name}: explorer must scroll vertically`).toBeGreaterThan(scrollMetrics.clientHeight);

                // Scroll Ecosystem Explorer to bottom so Top Repositories panel is fully in view
                await explorer.evaluate(el => { el.scrollTop = el.scrollHeight });

                const afterScrollTop = await explorer.evaluate(el => el.scrollTop);
                expect(afterScrollTop, `${vp.name}: scrollTop moved`).toBeGreaterThan(0);

                // Verify Top Repositories header and rows are visible inside viewport AND its bottom-most rendered row is reachable
                await expect(reposPanel.getByRole('heading', {name: 'Top Repositories'})).toBeVisible();

                const rowVisibility = await page.evaluate(() => {
                    const panel = document.querySelectorAll('.devindex-ecosystem-panel')[1],
                          view  = panel.querySelector('.neo-grid-view'),
                          vRect = view.getBoundingClientRect(),
                          rows  = Array.from(panel.querySelectorAll('.neo-grid-row'));

                    const visibleInView = rows
                        .map(r => {
                            const rect = r.getBoundingClientRect();
                            return {
                                bottom: rect.bottom,
                                height: rect.height,
                                text  : r.textContent.trim(),
                                top   : rect.top
                            }
                        })
                        .filter(r => r.height > 0 && r.bottom > vRect.top + 1 && r.top < vRect.bottom - 1 && r.bottom > 0 && r.top < window.innerHeight)
                        .sort((a, b) => a.top - b.top);

                    return {
                        panelRect      : panel.getBoundingClientRect().toJSON(),
                        renderedRowCnt : rows.length,
                        viewportHeight : window.innerHeight,
                        visibleInView
                    }
                });

                expect(rowVisibility.renderedRowCnt, `${vp.name}: Top Repositories rendered rows`).toBeGreaterThan(0);
                expect(rowVisibility.visibleInView.length, `${vp.name}: visible Top Repositories rows`).toBeGreaterThan(0);

                const lastVisibleRow = rowVisibility.visibleInView.at(-1);
                expect(lastVisibleRow.text.length, `${vp.name}: last visible row has text`).toBeGreaterThan(0);
                expect(lastVisibleRow.top,         `${vp.name}: last visible row top inside viewport`).toBeGreaterThanOrEqual(0);
                expect(lastVisibleRow.top,         `${vp.name}: last visible row top below viewport`).toBeLessThan(vp.height);

                // Also scroll Top Repositories grid itself to its very bottom and verify the last store row renders & is reachable
                const reposView = reposGrid.locator('.neo-grid-view');
                await reposView.evaluate(el => { el.scrollTop = el.scrollHeight });

                const expectedLastIdx = String(datasetStats.repoCount);
                await expect(reposGrid.locator('.neo-grid-row', {hasText: expectedLastIdx}).first()).toBeVisible({timeout: 10000});

                const lastRowRect = await reposGrid.locator('.neo-grid-row', {hasText: expectedLastIdx}).first().boundingBox();
                expect(lastRowRect, `${vp.name}: last store row boundingBox`).not.toBeNull();
                expect(lastRowRect.y + lastRowRect.height, `${vp.name}: last store row reachable inside viewport`).toBeLessThanOrEqual(vp.height + 2);
                expect(lastRowRect.y, `${vp.name}: last store row top non-negative`).toBeGreaterThanOrEqual(0);

                expect(pageErrors,    `${vp.name}: pageErrors`).toEqual([]);
                expect(consoleErrors, `${vp.name}: consoleErrors`).toEqual([])
            } finally {
                await context.close()
            }
        }
    });

    test('RA-3: mobile header fits all 4 nav links and full 32/32px search button with zero clipping at 360, 390, and 430px', async ({browser}) => {
        const viewports = [
            {height: 640, name: '360x640', width: 360},
            {height: 844, name: '390x844', width: 390},
            {height: 932, name: '430x932', width: 430}
        ];

        for (const vp of viewports) {
            const context       = await browser.newContext({viewport: {height: vp.height, width: vp.width}}),
                  page          = await context.newPage(),
                  consoleErrors = [],
                  pageErrors    = [];

            page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) });
            page.on('pageerror', err => pageErrors.push(err.message));

            try {
                await page.goto('/apps/devindex/#/home');
                await page.waitForSelector('.devindex-header-toolbar', {state: 'visible', timeout: 30000});
                await expect(page.getByRole('button', {name: 'Toggle Search & Settings panel'})).toBeVisible({timeout: 15000});

                const navControls = [
                    {locator: page.getByRole('link',   {name: 'DevIndex'}),                       name: 'DevIndex'},
                    {locator: page.getByRole('link',   {name: 'Analytics'}),                      name: 'Analytics'},
                    {locator: page.getByRole('link',   {name: 'Ecosystem'}),                      name: 'Ecosystem'},
                    {locator: page.getByRole('link',   {name: 'Learn'}),                          name: 'Learn'},
                    {locator: page.getByRole('button', {name: 'Toggle Search & Settings panel'}), name: 'Search'}
                ];

                for (const ctrl of navControls) {
                    const box = await ctrl.locator.boundingBox();
                    expect(box,                 `${vp.name} ${ctrl.name}: boundingBox`).not.toBeNull();
                    expect(box.x,               `${vp.name} ${ctrl.name}: left >= 0`).toBeGreaterThanOrEqual(0);
                    expect(box.x + box.width,   `${vp.name} ${ctrl.name}: right <= ${vp.width}`).toBeLessThanOrEqual(vp.width + 0.5);
                    expect(box.width,           `${vp.name} ${ctrl.name}: width > 0`).toBeGreaterThan(0);

                    if (ctrl.name === 'Search') {
                        const visibleWidth = Math.min(box.x + box.width, vp.width) - Math.max(box.x, 0);
                        expect(box.width,    `${vp.name} Search width >= 32px`).toBeGreaterThanOrEqual(32);
                        expect(visibleWidth, `${vp.name} Search fully visible (${visibleWidth}/${box.width}px)`).toBeGreaterThanOrEqual(32 - 0.5)
                    }
                }

                const headerOverflow = await page.locator('.devindex-header-toolbar').evaluate(el => ({
                    clientWidth: el.clientWidth,
                    scrollWidth: el.scrollWidth
                }));

                expect(headerOverflow.scrollWidth, `${vp.name}: header horizontal overflow`).toBeLessThanOrEqual(headerOverflow.clientWidth + 1);
                expect(pageErrors,    `${vp.name}: pageErrors`).toEqual([]);
                expect(consoleErrors, `${vp.name}: consoleErrors`).toEqual([])
            } finally {
                await context.close()
            }
        }
    });

    test('RA-6: keyboard Tab + Enter/Space activates organization and repository filters without pointer input', async ({browser}) => {
        const context       = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page          = await context.newPage(),
              consoleErrors = [],
              pageErrors    = [];

        page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) });
        page.on('pageerror', err => pageErrors.push(err.message));

        try {
            await page.goto('/apps/devindex/#/ecosystem');

            const explorer   = page.locator('.devindex-ecosystem-explorer'),
                  orgsPanel  = explorer.locator('.devindex-ecosystem-panel').nth(0),
                  reposPanel = explorer.locator('.devindex-ecosystem-panel').nth(1);

            await expect(explorer.locator('.devindex-eco-stat-value').nth(0))
                .toHaveText(numberFormatter.format(datasetStats.total), {timeout: 30000});
            await expect(orgsPanel.locator('button.devindex-eco-filter-trigger').first()).toBeVisible({timeout: 15000});

            // Tab from the Organizations search input until focus lands on an organization filter button
            await orgsPanel.locator('input').focus();

            let focusedOrgLogin = null;

            for (let step = 0; step < 25; step++) {
                await page.keyboard.press('Tab');

                focusedOrgLogin = await page.evaluate(() => {
                    const active = document.activeElement;

                    if (active?.matches('button.devindex-eco-filter-trigger.devindex-eco-org-cell')) {
                        return active.querySelector('.devindex-eco-org-login')?.textContent?.trim() || null
                    }

                    return null
                });

                if (focusedOrgLogin) {
                    break
                }
            }

            expect(focusedOrgLogin, 'Tab must reach an organization filter button').toBeTruthy();

            // Press Enter -> activates organization filter & navigates to /home
            await page.keyboard.press('Enter');
            await expect(page).toHaveURL(new RegExp(`#/home\\?org=${encodeURIComponent(focusedOrgLogin)}$`, 'i'), {timeout: 15000});

            const filterToolbar    = page.locator('.devindex-active-filter-toolbar'),
                  visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/}),
                  expectedOrgCount = datasetStats.orgCounts.get(focusedOrgLogin.toLowerCase()).count;

            await expect(filterToolbar.getByRole('button', {name: `Clear organization filter: ${focusedOrgLogin}`})).toBeVisible({timeout: 15000});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(expectedOrgCount)}`, {timeout: 15000});

            // Return to #/ecosystem and verify Tab + Space on a Top Repository filter button
            await page.getByRole('link', {exact: true, name: 'Ecosystem'}).click();
            await expect(page).toHaveURL(/#\/ecosystem$/);
            await expect(reposPanel.locator('button.devindex-eco-filter-trigger').first()).toBeVisible({timeout: 15000});

            await reposPanel.locator('input').focus();

            let focusedRepoSlug = null;

            for (let step = 0; step < 25; step++) {
                await page.keyboard.press('Tab');

                focusedRepoSlug = await page.evaluate(() => {
                    const active = document.activeElement;

                    if (active?.matches('button.devindex-eco-filter-trigger.devindex-eco-repo-cell')) {
                        const owner = active.querySelector('.devindex-eco-repo-owner')?.textContent?.trim() || '',
                              name  = active.querySelector('.devindex-eco-repo-name')?.textContent?.trim()  || '';

                        return `${owner}${name}`
                    }

                    return null
                });

                if (focusedRepoSlug) {
                    break
                }
            }

            expect(focusedRepoSlug, 'Tab must reach a repository filter button').toBeTruthy();

            // Press Space -> activates topRepo filter & navigates to /home
            await page.keyboard.press('Space');
            await expect(page).toHaveURL(new RegExp(`#/home\\?repo=${encodeURIComponent(focusedRepoSlug)}$`, 'i'), {timeout: 15000});

            const expectedRepoCount = datasetStats.repoCounts.get(focusedRepoSlug.toLowerCase()).count;
            await expect(filterToolbar.getByRole('button', {name: `Clear top repository filter: ${focusedRepoSlug}`})).toBeVisible({timeout: 15000});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(expectedRepoCount)}`, {timeout: 15000});

            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await context.close()
        }
    });

    test('keyboard-only org Enter & repo Space focus active filter pills, second press clears without opening Join Discord, and return restores row focus also after a sort', async ({browser}) => {
        const context       = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page          = await context.newPage(),
              consoleErrors = [],
              openedPages   = [],
              pageErrors    = [];

        page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) });
        page.on('pageerror', err => pageErrors.push(err.message));
        context.on('page', newPage => openedPages.push(newPage.url()));

        const tabUntil = async (predicate, maxSteps = 40) => {
            for (let step = 0; step < maxSteps; step++) {
                await page.keyboard.press('Tab');
                const matched = await page.evaluate(predicate);

                if (matched) {
                    return matched
                }
            }

            return null
        };

        try {
            await page.goto('/apps/devindex/#/ecosystem');

            const explorer   = page.locator('.devindex-ecosystem-explorer'),
                  orgsPanel  = explorer.locator('.devindex-ecosystem-panel').nth(0),
                  reposPanel = explorer.locator('.devindex-ecosystem-panel').nth(1),
                  orgsGrid   = orgsPanel.locator('.devindex-eco-grid'),
                  reposGrid  = reposPanel.locator('.devindex-eco-grid');

            await expect(explorer.locator('.devindex-eco-stat-value').nth(0))
                .toHaveText(numberFormatter.format(datasetStats.total), {timeout: 30000});
            await expect(orgsGrid.locator('button.devindex-eco-filter-trigger').first()).toBeVisible({timeout: 15000});
            await expect(reposGrid.locator('button.devindex-eco-filter-trigger').first()).toBeVisible({timeout: 15000});

            // Walk Tab through HeaderToolbar including "Join Discord" into the first organization button
            await page.getByRole('link', {exact: true, name: 'DevIndex'}).focus();

            const passedDiscord = await tabUntil(() => document.activeElement?.getAttribute('aria-label') === 'Join Discord', 20);
            expect(passedDiscord, 'Header Tab walk must pass through Join Discord').toBe(true);

            const focusedOrgLogin = await tabUntil(() => {
                const active = document.activeElement;

                if (active?.matches('button.devindex-eco-filter-trigger.devindex-eco-org-cell')) {
                    return active.querySelector('.devindex-eco-org-login')?.textContent?.trim() || null
                }

                return null
            }, 30);

            expect(focusedOrgLogin, 'Tab from Join Discord must reach an organization filter button').toBeTruthy();

            // AC-1: Press Enter -> /home opens filtered by org AND focus lands on organization-filter-pill (never Join Discord)
            await page.keyboard.press('Enter');
            await expect(page).toHaveURL(new RegExp(`#/home\\?org=${encodeURIComponent(focusedOrgLogin)}$`, 'i'), {timeout: 15000});

            const filterToolbar    = page.locator('.devindex-active-filter-toolbar'),
                  orgPill          = filterToolbar.getByRole('button', {name: `Clear organization filter: ${focusedOrgLogin}`}),
                  visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/}),
                  expectedOrgCount = datasetStats.orgCounts.get(focusedOrgLogin.toLowerCase()).count;

            await expect(orgPill).toBeVisible({timeout: 15000});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(expectedOrgCount)}`, {timeout: 15000});
            await expect(orgPill).toBeFocused({timeout: 10000});

            // Second Enter clears the filter and opens nothing else (especially not Discord)
            await page.keyboard.press('Enter');
            await expect(filterToolbar).toBeHidden({timeout: 10000});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(datasetStats.total)}`, {timeout: 15000});
            await expect(page.locator('[aria-label="Join Discord"]')).not.toBeFocused();
            expect(openedPages).toEqual([]);

            // AC-3: Return to /ecosystem via keyboard (Tab to Ecosystem nav link + Enter) -> focus stands on chosen org row
            await page.getByRole('link', {exact: true, name: 'DevIndex'}).focus();

            const onEcosystemLink = await tabUntil(() => document.activeElement?.getAttribute('href') === '#/ecosystem', 10);
            expect(onEcosystemLink, 'Tab must reach Ecosystem header link').toBe(true);

            await page.keyboard.press('Enter');
            await expect(page).toHaveURL(/#\/ecosystem$/, {timeout: 15000});
            await expect(orgsGrid.getByRole('button', {name: `Filter leaderboard by organization ${focusedOrgLogin}`}))
                .toBeFocused({timeout: 10000});

            // AC-3 after a sort: sort Organizations grid by Organization ASC via keyboard, pick the 2nd sorted org with Enter,
            // verify pill focus, then return via ActiveFilterToolbar "Ecosystem Explorer" link with Enter -> focus stands on that sorted org
            const orgColHeader = orgsGrid.getByRole('columnheader', {name: 'Organization'});
            await orgColHeader.focus();
            await page.keyboard.press('Enter');
            await expect(orgColHeader).toHaveAttribute('aria-sort', 'ascending', {timeout: 10000});
            await expect(orgsGrid.locator('.devindex-eco-org-login').first()).not.toHaveText(focusedOrgLogin, {timeout: 10000});

            // Tab past remaining headers and the 1st sorted org button to the 2nd sorted org button
            let orgButtonsSeen = 0,
                sortedOrgLogin = null;

            for (let step = 0; step < 30; step++) {
                await page.keyboard.press('Tab');

                const login = await page.evaluate(() => {
                    const active = document.activeElement;

                    if (active?.matches('button.devindex-eco-filter-trigger.devindex-eco-org-cell')) {
                        return active.querySelector('.devindex-eco-org-login')?.textContent?.trim() || null
                    }

                    return null
                });

                if (login) {
                    orgButtonsSeen++;

                    if (orgButtonsSeen === 2) {
                        sortedOrgLogin = login;
                        break
                    }
                }
            }

            expect(sortedOrgLogin, 'Tab must reach the 2nd sorted organization button').toBeTruthy();

            await page.keyboard.press('Enter');
            await expect(page).toHaveURL(new RegExp(`#/home\\?org=${encodeURIComponent(sortedOrgLogin)}$`, 'i'), {timeout: 15000});

            const sortedOrgPill = filterToolbar.getByRole('button', {name: `Clear organization filter: ${sortedOrgLogin}`});
            await expect(sortedOrgPill).toBeVisible({timeout: 15000});
            await expect(sortedOrgPill).toBeFocused({timeout: 10000});

            // Tab from active pill to "Ecosystem Explorer" button and press Enter
            const onBackToEcoBtn = await tabUntil(() => document.activeElement?.classList.contains('devindex-filter-explorer-link'), 5);
            expect(onBackToEcoBtn, 'Tab from pill must reach Ecosystem Explorer link').toBe(true);

            await page.keyboard.press('Enter');
            await expect(page).toHaveURL(/#\/ecosystem$/, {timeout: 15000});
            await expect(orgsGrid.getByRole('button', {name: `Filter leaderboard by organization ${sortedOrgLogin}`}))
                .toBeFocused({timeout: 10000});

            // AC-2 + AC-3 after a sort for Top Repositories with Space:
            const repoColHeader    = reposGrid.getByRole('columnheader', {name: 'Repository'}),
                  defaultFirstRepo = await reposGrid.locator('button.devindex-eco-filter-trigger.devindex-eco-repo-cell').first().evaluate(el => {
                      const owner = el.querySelector('.devindex-eco-repo-owner')?.textContent?.trim() || '',
                            name  = el.querySelector('.devindex-eco-repo-name')?.textContent?.trim()  || '';

                      return `${owner}${name}`
                  });

            await repoColHeader.focus();
            await page.keyboard.press('Enter');
            await expect(repoColHeader).toHaveAttribute('aria-sort', 'ascending', {timeout: 10000});
            await expect(reposGrid.locator('button.devindex-eco-filter-trigger.devindex-eco-repo-cell').first())
                .not.toHaveAttribute('aria-label', `Filter leaderboard by repository ${defaultFirstRepo}`, {timeout: 10000});

            let repoButtonsSeen = 0,
                sortedRepoSlug  = null;

            for (let step = 0; step < 30; step++) {
                await page.keyboard.press('Tab');

                const slug = await page.evaluate(() => {
                    const active = document.activeElement;

                    if (active?.matches('button.devindex-eco-filter-trigger.devindex-eco-repo-cell')) {
                        const owner = active.querySelector('.devindex-eco-repo-owner')?.textContent?.trim() || '',
                              name  = active.querySelector('.devindex-eco-repo-name')?.textContent?.trim()  || '';

                        return `${owner}${name}`
                    }

                    return null
                });

                if (slug) {
                    repoButtonsSeen++;

                    if (repoButtonsSeen === 2) {
                        sortedRepoSlug = slug;
                        break
                    }
                }
            }

            expect(sortedRepoSlug, 'Tab must reach the 2nd sorted repository button').toBeTruthy();

            // Press Space -> /home opens filtered by topRepo AND focus lands on top-repo-filter-pill
            await page.keyboard.press('Space');
            await expect(page).toHaveURL(new RegExp(`#/home\\?repo=${encodeURIComponent(sortedRepoSlug)}$`, 'i'), {timeout: 15000});

            const repoPill          = filterToolbar.getByRole('button', {name: `Clear top repository filter: ${sortedRepoSlug}`}),
                  expectedRepoCount = datasetStats.repoCounts.get(sortedRepoSlug.toLowerCase()).count;

            await expect(repoPill).toBeVisible({timeout: 15000});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(expectedRepoCount)}`, {timeout: 15000});
            await expect(repoPill).toBeFocused({timeout: 10000});

            // Second Space clears the repository filter and opens nothing else
            await page.keyboard.press('Space');
            await expect(filterToolbar).toBeHidden({timeout: 10000});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(datasetStats.total)}`, {timeout: 15000});
            await expect(page.locator('[aria-label="Join Discord"]')).not.toBeFocused();
            expect(openedPages).toEqual([]);

            // Return via browser back -> focus stands on the chosen sorted repository row
            await page.goBack();
            await expect(page).toHaveURL(/#\/ecosystem$/, {timeout: 15000});
            await expect(reposGrid.getByRole('button', {name: `Filter leaderboard by repository ${sortedRepoSlug}`}))
                .toBeFocused({timeout: 10000});

            expect(openedPages).toEqual([]);
            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await context.close()
        }
    });

    test('mouse navigation does not focus filter pills on /home or restore row focus on /ecosystem', async ({browser}) => {
        const context       = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page          = await context.newPage(),
              consoleErrors = [],
              pageErrors    = [];

        page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) });
        page.on('pageerror', err => pageErrors.push(err.message));

        try {
            await page.goto('/apps/devindex/#/ecosystem');

            const explorer = page.locator('.devindex-ecosystem-explorer'),
                  orgsGrid = explorer.locator('.devindex-ecosystem-panel').nth(0).locator('.devindex-eco-grid');

            await expect(explorer.locator('.devindex-eco-stat-value').nth(0))
                .toHaveText(numberFormatter.format(datasetStats.total), {timeout: 30000});
            await expect(orgsGrid.locator('button.devindex-eco-filter-trigger').first()).toBeVisible({timeout: 15000});

            // 1. Mouse click on an organization button -> /home opens filtered, pill is visible, but NOT focused
            const firstOrgBtn   = orgsGrid.locator('button.devindex-eco-filter-trigger').first(),
                  firstOrgLogin = (await firstOrgBtn.locator('.devindex-eco-org-login').textContent()).trim();

            await firstOrgBtn.click();
            await expect(page).toHaveURL(new RegExp(`#/home\\?org=${encodeURIComponent(firstOrgLogin)}$`, 'i'), {timeout: 15000});

            const filterToolbar = page.locator('.devindex-active-filter-toolbar'),
                  orgPill       = filterToolbar.getByRole('button', {name: `Clear organization filter: ${firstOrgLogin}`});

            await expect(orgPill).toBeVisible({timeout: 15000});
            await expect(orgPill).not.toBeFocused();

            // 2. Mouse click on "Ecosystem Explorer" button -> /ecosystem opens without restoring row focus
            await filterToolbar.locator('.devindex-filter-explorer-link').click();
            await expect(page).toHaveURL(/#\/ecosystem$/, {timeout: 15000});
            await expect(orgsGrid.locator('button.devindex-eco-filter-trigger').first()).toBeVisible({timeout: 15000});

            const activeIsFilterTriggerAfterMouse = await page.evaluate(() =>
                Boolean(document.activeElement?.matches('button.devindex-eco-filter-trigger'))
            );
            expect(activeIsFilterTriggerAfterMouse).toBe(false);

            // 3. Even after a keyboard filter activation, returning to /ecosystem via MOUSE click does NOT steal focus onto a grid row
            await orgsGrid.locator('button.devindex-eco-filter-trigger').first().focus();
            await page.keyboard.press('Enter');
            await expect(page).toHaveURL(new RegExp(`#/home\\?org=${encodeURIComponent(firstOrgLogin)}$`, 'i'), {timeout: 15000});
            await expect(orgPill).toBeFocused({timeout: 10000});

            await page.getByRole('link', {exact: true, name: 'Ecosystem'}).click();
            await expect(page).toHaveURL(/#\/ecosystem$/, {timeout: 15000});
            await expect(orgsGrid.locator('button.devindex-eco-filter-trigger').first()).toBeVisible({timeout: 15000});

            const activeIsFilterTriggerAfterMouseNav = await page.evaluate(() =>
                Boolean(document.activeElement?.matches('button.devindex-eco-filter-trigger'))
            );
            expect(activeIsFilterTriggerAfterMouseNav).toBe(false);

            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await context.close()
        }
    });

    test('scrolling a focused organization row out of view releases focus so Enter does not filter by a recycled row', async ({browser}) => {
        const context       = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page          = await context.newPage(),
              consoleErrors = [],
              pageErrors    = [];

        page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) });
        page.on('pageerror', err => pageErrors.push(err.message));

        try {
            await page.goto('/apps/devindex/#/ecosystem');

            const explorer = page.locator('.devindex-ecosystem-explorer'),
                  orgsGrid = explorer.locator('.devindex-ecosystem-panel').nth(0).locator('.devindex-eco-grid'),
                  orgsView = orgsGrid.locator('.neo-grid-view');

            await expect(explorer.locator('.devindex-eco-stat-value').nth(0))
                .toHaveText(numberFormatter.format(datasetStats.total), {timeout: 30000});
            await expect(orgsGrid.locator('button.devindex-eco-filter-trigger').first()).toBeVisible({timeout: 15000});

            // Focus the first organization trigger button and record its login
            const firstOrgBtn   = orgsGrid.locator('button.devindex-eco-filter-trigger').first(),
                  firstOrgLogin = (await firstOrgBtn.locator('.devindex-eco-org-login').textContent()).trim();

            await firstOrgBtn.focus();
            await expect(firstOrgBtn).toBeFocused();

            // Scroll the grid far enough down that pooled DOM rows recycle to completely different organizations
            await orgsView.evaluate(el => { el.scrollTop = 3000 });
            await expect(orgsGrid.locator('.devindex-eco-org-login').first()).not.toHaveText(firstOrgLogin, {timeout: 10000});

            const activeAfterScroll = await page.evaluate(() => {
                const active = document.activeElement;
                return {
                    isFilterTrigger: Boolean(active?.matches('button.devindex-eco-filter-trigger')),
                    login          : active?.querySelector?.('.devindex-eco-org-login')?.textContent?.trim() || null
                }
            });

            expect(activeAfterScroll.isFilterTrigger).toBe(false);

            // Pressing Enter must NOT activate a recycled organization row or navigate to /home
            await page.keyboard.press('Enter');
            await page.waitForTimeout(300);
            await expect(page).toHaveURL(/#\/ecosystem$/);

            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await context.close()
        }
    });

    test('moving focus away immediately after activating Ecosystem return keeps focus where the visitor moved it', async ({browser}) => {
        const context       = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page          = await context.newPage(),
              consoleErrors = [],
              pageErrors    = [];

        page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) });
        page.on('pageerror', err => pageErrors.push(err.message));

        try {
            await page.goto('/apps/devindex/#/ecosystem');

            const explorer = page.locator('.devindex-ecosystem-explorer'),
                  orgsGrid = explorer.locator('.devindex-ecosystem-panel').nth(0).locator('.devindex-eco-grid');

            await expect(explorer.locator('.devindex-eco-stat-value').nth(0))
                .toHaveText(numberFormatter.format(datasetStats.total), {timeout: 30000});
            await expect(orgsGrid.locator('button.devindex-eco-filter-trigger').first()).toBeVisible({timeout: 15000});

            // Activate the first org via keyboard Enter -> /home with pill focused
            const firstOrgBtn   = orgsGrid.locator('button.devindex-eco-filter-trigger').first(),
                  firstOrgLogin = (await firstOrgBtn.locator('.devindex-eco-org-login').textContent()).trim();

            await firstOrgBtn.focus();
            await page.keyboard.press('Enter');
            await expect(page).toHaveURL(new RegExp(`#/home\\?org=${encodeURIComponent(firstOrgLogin)}$`, 'i'), {timeout: 15000});

            const orgPill = page.locator('.devindex-active-filter-toolbar').getByRole('button', {
                name: `Clear organization filter: ${firstOrgLogin}`
            });
            await expect(orgPill).toBeFocused({timeout: 10000});

            // Focus Ecosystem header link, press Enter, and immediately Tab to the next header link
            const ecoLink = page.getByRole('link', {exact: true, name: 'Ecosystem'});
            await ecoLink.focus();
            await expect(ecoLink).toBeFocused();

            await page.keyboard.press('Enter');
            await page.keyboard.press('Tab');

            const movedTargetHref = await page.evaluate(() => document.activeElement?.getAttribute('href') || document.activeElement?.id || null);
            expect(movedTargetHref).toBeTruthy();
            expect(movedTargetHref).not.toBe('#/ecosystem');

            await expect(page).toHaveURL(/#\/ecosystem$/, {timeout: 15000});
            await expect(orgsGrid.locator('button.devindex-eco-filter-trigger').first()).toBeVisible({timeout: 15000});
            await page.waitForTimeout(500);

            // Focus must remain on the visitor's chosen header target, never stolen back to a grid row
            const settledTargetHref = await page.evaluate(() => document.activeElement?.getAttribute('href') || document.activeElement?.id || null);
            expect(settledTargetHref).toBe(movedTargetHref);

            expect(pageErrors).toEqual([]);
            expect(consoleErrors).toEqual([])
        } finally {
            await context.close()
        }
    });
});
