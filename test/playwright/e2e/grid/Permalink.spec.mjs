import {test, expect}               from '@playwright/test';
import {mkdirSync, readFileSync}    from 'node:fs';
import http                         from 'node:http';
import path                         from 'node:path';
import {fileURLToPath}              from 'node:url';

const numberFormatter = new Intl.NumberFormat();
const SHOTS_DIR       = process.env.DEVINDEX_285_SHOTS_DIR || '';
const USERS_JSONL     = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../apps/devindex/resources/data/users.jsonl');

/**
 * Real dataset expectations derived directly from `users.jsonl` so E2E assertions verify live
 * data behavior rather than hardcoded guesses.
 */
const dataset = (() => {
    const rawBuffer = readFileSync(USERS_JSONL),
          records   = rawBuffer.toString('utf-8').trim().split('\n').map(line => JSON.parse(line));

    const deepUser         = records[14999] || records[150] || records[10],
          midUser          = records[150]   || records[10],
          deOnly           = records.filter(r => String(r.cc || '').trim().toUpperCase() === 'DE'),
          deHireableSpons  = deOnly.filter(r => Boolean(r.h) && r.s !== null && r.s !== undefined),
          deCSharpBio      = deOnly.filter(r => typeof r.b === 'string' && r.b.toLowerCase().includes('c#')),
          hireableOnly     = records.filter(r => Boolean(r.h)),
          rustBioCount     = records.filter(r => typeof r.b === 'string' && r.b.toLowerCase().includes('rust')).length;

    return {
        deCount                : deOnly.length,
        deCSharpCount          : deCSharpBio.length,
        deHireableSponsorsCount: deHireableSpons.length,
        deepRank               : 15000,
        deepUserLogin          : deepUser.l,
        firstUserLogin         : records[0].l,
        hireableCount          : hireableOnly.length,
        midUserLogin           : midUser.l,
        rawBuffer,
        rustBioCount,
        secondUserLogin        : records[1].l,
        total                  : records.length
    }
})();

/**
 * @summary Starts a local HTTP proxy forwarding to `upstreamOrigin` while streaming `users.jsonl`
 * in timed chunks so Web Worker fetches experience realistic slow progressive streaming.
 * @param {String} upstreamOrigin Base origin of the Playwright dev server (e.g. `http://localhost:8090`).
 * @param {Object} [options={}]
 * @param {Number} [options.chunkBytes=262144] Bytes written per chunk.
 * @param {Number} [options.chunkDelayMs=45]   Milliseconds waited between chunks.
 * @returns {Promise<{close: Function, origin: String}>}
 */
async function startSlowUsersProxy(upstreamOrigin, {chunkBytes=262144, chunkDelayMs=45}={}) {
    const upstream = new URL(upstreamOrigin);

    const server = http.createServer((req, res) => {
        if (req.url?.includes('/apps/devindex/resources/data/users.jsonl')) {
            res.writeHead(200, {
                'Cache-Control': 'no-store',
                'Content-Type' : 'application/x-ndjson; charset=utf-8'
            });

            let offset  = 0,
                aborted = false;

            req.on('close', () => { aborted = true });

            const writeNext = () => {
                if (aborted || res.writableEnded) {
                    return
                }

                if (offset >= dataset.rawBuffer.length) {
                    res.end();
                    return
                }

                const slice = dataset.rawBuffer.subarray(offset, offset + chunkBytes);
                offset += slice.length;
                res.write(slice);

                if (offset < dataset.rawBuffer.length) {
                    setTimeout(writeNext, chunkDelayMs)
                } else {
                    res.end()
                }
            };

            writeNext();
            return
        }

        const proxyReq = http.request({
            headers : {...req.headers, host: upstream.host},
            hostname: upstream.hostname,
            method  : req.method,
            path    : req.url,
            port    : upstream.port
        }, proxyRes => {
            res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
            proxyRes.pipe(res)
        });

        proxyReq.on('error', () => {
            if (!res.headersSent) {
                res.writeHead(502)
            }
            res.end()
        });

        req.pipe(proxyReq)
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

    const {port} = server.address();

    return {
        close : () => new Promise(resolve => server.close(resolve)),
        origin: `http://127.0.0.1:${port}`
    }
}

/**
 * @summary Waits for DevIndex to finish initial grid render.
 * @param {import('@playwright/test').Page} page
 */
async function waitForGridRows(page) {
    await page.waitForSelector('.devindex-grid-container .neo-grid-row', {state: 'visible', timeout: 30000})
}

/**
 * @summary Saves a visual verification screenshot when `DEVINDEX_285_SHOTS_DIR` is set.
 * @param {import('@playwright/test').Page} page
 * @param {String} name
 */
async function maybeCapture(page, name) {
    if (!SHOTS_DIR) {
        return
    }

    mkdirSync(SHOTS_DIR, {recursive: true});
    await page.mouse.move(10, 10);
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.waitForTimeout(150);
    await page.screenshot({path: path.join(SHOTS_DIR, name)})
}

test.describe('DevIndex Canonical Profile & Filtered-View Permalinks E2E', () => {
    test('slow chunked stream keeps deep-rank row (rank 15,000) scrolled and selected after last chunk, preserves Profile panel width on Copy Profile Link, and holds unknown notice until stream finishes', async ({browser}, testInfo) => {
        const upstreamOrigin = testInfo.project.use.baseURL || 'http://localhost:8090',
              proxy          = await startSlowUsersProxy(upstreamOrigin, {chunkBytes: 327680, chunkDelayMs: 45}),
              context        = await browser.newContext({
                  permissions: ['clipboard-read', 'clipboard-write'],
                  viewport   : {width: 1440, height: 900}
              }),
              page           = await context.newPage(),
              errors         = [];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                errors.push(`console.error: ${msg.text()}`)
            }
        });

        try {
            const mixedCaseDeep = dataset.deepUserLogin.toUpperCase();

            // 1. Cold boot #home?user=<rank 15,000> over slow chunked stream
            await page.goto(`${proxy.origin}/apps/devindex/#home?user=${encodeURIComponent(mixedCaseDeep)}`);
            await waitForGridRows(page);

            const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 60000});

            await expect(page.locator('.devindex-controls-container')).toHaveClass(/neo-expanded/, {timeout: 15000});
            await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${dataset.deepUserLogin}`, {timeout: 15000});
            await expect(page).toHaveURL(new RegExp(`#/home\\?user=${encodeURIComponent(dataset.deepUserLogin)}$`));

            // After full 50,000-row stream finishes, deep rank 15,000 row is scrolled into view AND marked selected
            const selectedRow = page.locator('.devindex-grid-container .neo-grid-row.neo-selected');
            await expect(selectedRow).toBeVisible({timeout: 15000});
            await expect(selectedRow).toContainText(dataset.deepUserLogin);

            const rowInViewport = await page.evaluate(login => {
                const view = document.querySelector('.devindex-grid-container .neo-grid-view'),
                      row  = Array.from(document.querySelectorAll('.devindex-grid-container .neo-grid-row.neo-selected'))
                          .find(el => el.textContent.includes(login));
                if (!view || !row) return false;
                const vr = view.getBoundingClientRect(),
                      rr = row.getBoundingClientRect();
                return rr.bottom > vr.top && rr.top < vr.bottom
            }, dataset.deepUserLogin);
            expect(rowInViewport).toBe(true);

            // 2. Profile panel column width must NOT widen or clip after Copy Profile Link
            const widthBefore = await page.evaluate(() => {
                const content = document.querySelector('.devindex-profile-container .profile-content'),
                      wrapper = document.querySelector('.devindex-profile-container .profile-details-wrapper');
                return {
                    contentClient : content?.clientWidth || 0,
                    contentScroll : content?.scrollWidth || 0,
                    wrapperWidth  : wrapper?.getBoundingClientRect().width || 0
                }
            });

            const copyProfileBtn    = page.locator('.profile-copy-link-button'),
                  copyProfileStatus = page.locator('.profile-copy-status');

            await expect(copyProfileStatus).toHaveAttribute('aria-live', 'polite');
            await copyProfileBtn.click();
            await expect(copyProfileBtn).toContainText('Copied!');
            await expect(copyProfileStatus).toContainText('Copied!');

            const widthAfter = await page.evaluate(() => {
                const content = document.querySelector('.devindex-profile-container .profile-content'),
                      wrapper = document.querySelector('.devindex-profile-container .profile-details-wrapper');
                return {
                    contentClient : content?.clientWidth || 0,
                    contentScroll : content?.scrollWidth || 0,
                    wrapperWidth  : wrapper?.getBoundingClientRect().width || 0
                }
            });

            expect(widthAfter.wrapperWidth).toBeLessThanOrEqual(widthBefore.wrapperWidth + 1);
            expect(widthAfter.contentScroll).toBeLessThanOrEqual(widthAfter.contentClient + 1);

            await maybeCapture(page, 'dark-profile-copied.png');

            const copiedProfileUrl = await page.evaluate(() => navigator.clipboard.readText());
            expect(copiedProfileUrl).toBe(`${proxy.origin}/apps/devindex/#/home?user=${encodeURIComponent(dataset.deepUserLogin)}`);

            // 3. Unknown login over slow chunked stream waits strictly until stream finishes, with uniform notice background
            const unknownLogin = 'definitely_not_in_devindex_top50k_999';
            await page.goto(`${proxy.origin}/apps/devindex/#home?user=${unknownLogin}`);
            await waitForGridRows(page);

            // Mid-stream check: while fewer than 50,000 rows are loaded, unknown notice MUST remain hidden
            const midStreamText = await visibleRowsLabel.textContent();
            if (midStreamText && !midStreamText.includes(numberFormatter.format(dataset.total))) {
                await expect(page.locator('.profile-unknown-notice')).toBeHidden()
            }

            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 60000});

            const notice = page.locator('.profile-unknown-notice');
            await expect(notice).toBeVisible({timeout: 15000});
            await expect(page.locator('.devindex-grid-container .neo-grid-row.neo-selected')).toHaveCount(0);
            await expect(notice).toContainText(`@${unknownLogin}`);
            await expect(notice).toContainText('not currently in the top 50,000');

            const noticeText = (await notice.textContent()).toLowerCase();
            expect(noticeText).not.toContain('opted out');
            expect(noticeText).not.toContain('opt-out');
            await expect(notice.locator('a.profile-unknown-notice-link')).toHaveAttribute('href', 'https://github.com/neomjs/devindex-opt-in');

            // Uniform single background color: inner notice header must be transparent (no double color box)
            const headerBg = await page.locator('.profile-unknown-notice-header').evaluate(el => getComputedStyle(el).backgroundColor);
            expect(headerBg).toBe('rgba(0, 0, 0, 0)');

            await maybeCapture(page, 'dark-unknown-notice.png');

            // Capture light theme unknown notice too
            await page.locator('.devindex-theme-toggle-button, button[aria-label*="theme" i], .fa-sun, .fa-moon').first().click();
            await page.waitForSelector('.neo-theme-neo-light');
            await page.waitForTimeout(900);
            await maybeCapture(page, 'light-unknown-notice.png');

            // Dismissing notice hides it and cleans up URL hash
            await notice.getByRole('button', {name: 'Dismiss developer not found notice'}).click();
            await expect(notice).toBeHidden();
            await expect(page).toHaveURL(/#\/home$/);

            expect(errors).toEqual([])
        } finally {
            await context.close();
            await proxy.close()
        }
    });

    test('filter and sort round-trip on cold reload preserves country, hireable, sponsors, mode, sort, and Copy View Link includes sort=commits:desc', async ({browser}) => {
        const context = await browser.newContext({
                  permissions: ['clipboard-read', 'clipboard-write'],
                  viewport   : {width: 1440, height: 900}
              }),
              page    = await context.newPage(),
              errors  = [];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                errors.push(`console.error: ${msg.text()}`)
            }
        });

        try {
            await page.goto('/apps/devindex/');
            await waitForGridRows(page);

            const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 30000});

            // Open Search & Settings drawer
            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
            await expect(page.locator('.devindex-controls-container')).toHaveClass(/neo-expanded/);

            // Select Country = Germany, Hireable Only, Sponsorable Only, Data Mode = Total Commits
            const countryInput = page.locator('.devindex-controls-container input[name="countryCode"]');
            await countryInput.click();
            await countryInput.fill('germany');
            await page.locator('.neo-list-item', {hasText: /^germany$/i}).first().click();

            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deCount)}`, {timeout: 15000});

            await page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Hireable Only'}).click();
            await page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Sponsorable Only'}).click();
            await page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Total Commits'}).click();

            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deHireableSponsorsCount)}`, {timeout: 15000});
            await expect(page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Total Commits:/})).toBeVisible();

            // Click "Commits %" column header to change active sort order
            const commitsHeader = page.locator('.devindex-grid-container .neo-grid-header-button', {hasText: 'Commits %'});
            await commitsHeader.click();
            await expect(commitsHeader).toHaveAttribute('aria-sort', 'descending');

            // URL hash includes both active filters AND active sort order
            await expect(page).toHaveURL(/#\/home\?country=DE&hireable=1&sponsors=1&mode=commits&sort=commits%3Adesc$/);

            // Copy View Link copies exact canonical URL including sort=commits:desc
            const copyViewBtn    = page.locator('.controls-copy-view-button'),
                  copyViewStatus = page.locator('.controls-copy-status');

            await expect(copyViewStatus).toHaveAttribute('aria-live', 'polite');
            await copyViewBtn.click();

            await expect(copyViewBtn).toContainText('Copied!');
            await expect(copyViewStatus).toContainText('Copied!');

            const copiedViewUrl   = await page.evaluate(() => navigator.clipboard.readText()),
                  expectedViewUrl = `${new URL(page.url()).origin}/apps/devindex/#/home?country=DE&hireable=1&sponsors=1&mode=commits&sort=commits%3Adesc`;

            expect(copiedViewUrl).toBe(expectedViewUrl);

            // Cold reload restores exact filtered row count, StatusToolbar mode, ControlsContainer controls, AND Commits % sort header
            await page.reload();
            await waitForGridRows(page);

            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deHireableSponsorsCount)}`, {timeout: 30000});
            await expect(page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Total Commits:/})).toBeVisible({timeout: 15000});
            await expect(page.locator('.devindex-grid-container .neo-grid-header-button', {hasText: 'Commits %'})).toHaveAttribute('aria-sort', 'descending');

            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
            await expect(page.locator('.devindex-controls-container input[name="countryCode"]')).toHaveValue('germany', {timeout: 10000});
            await expect(page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Hireable Only'}).locator('input')).toBeChecked();
            await expect(page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Sponsorable Only'}).locator('input')).toBeChecked();
            await expect(page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Total Commits'}).locator('input')).toBeChecked();

            expect(errors).toEqual([])
        } finally {
            await context.close()
        }
    });

    test('handles legacy ?country=de#/home, country names & unknown countries, C# bio search, row-click ?user= write, Browser Back, and rapid Search toggle double-click', async ({browser}) => {
        const context = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page    = await context.newPage(),
              errors  = [];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                errors.push(`console.error: ${msg.text()}`)
            }
        });

        try {
            const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});

            // 1. Legacy ?country=de#/home preserves the search filter and canonicalizes to #/home?country=DE
            await page.goto('/apps/devindex/?country=de#/home');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deCount)}`, {timeout: 30000});
            await expect(page).toHaveURL(/#\/home\?country=DE$/);

            // 2. Country full name (?country=Germany) maps to DE; unknown country (?country=Narnia) is ignored instead of 0 rows
            await page.goto('/apps/devindex/#/home?country=Germany');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deCount)}`, {timeout: 30000});

            await page.goto('/apps/devindex/#/home?country=Narnia');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 30000});

            // 3. Literal '#' in query value (?country=DE&bio=C#) preserves BOTH filters
            await page.goto('/apps/devindex/#/home?country=DE&bio=C#');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deCSharpCount)}`, {timeout: 30000});

            // 4. Clean #/home -> click a row writes ?user=<login> -> navigate to #/home?hireable=1 -> Browser Back returns cleanly to #/home
            await page.goto('/apps/devindex/#/home');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 30000});

            // Click row 1 -> URL writes ?user=<firstUserLogin>
            await page.locator('.devindex-grid-container .neo-grid-row').first().locator('.neo-grid-cell[aria-colindex="2"]').click();
            await expect(page).toHaveURL(new RegExp(`#/home\\?user=${encodeURIComponent(dataset.firstUserLogin)}$`));

            // Go to clean #/home, then navigate to #/home?hireable=1, then press Back -> URL stays #/home (never overwritten back)
            await page.goto('/apps/devindex/#/home');
            await waitForGridRows(page);
            await page.evaluate(() => { window.location.hash = '#/home?hireable=1' });
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.hireableCount)}`, {timeout: 15000});

            await page.goBack();
            await expect(page).toHaveURL(/#\/home$/);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 15000});
            await page.waitForTimeout(300);
            await expect(page).toHaveURL(/#\/home$/);

            // 5. Rapid double-click on Search toggle within 250ms keeps drawer closed AND grid at full width
            const gridEl      = page.locator('.devindex-grid-container'),
                  toggleBtn   = page.getByRole('button', {name: 'Toggle Search & Settings panel'}),
                  fullWidth   = (await gridEl.boundingBox()).width;

            await toggleBtn.click();
            await page.waitForTimeout(50);
            await toggleBtn.click();
            await page.waitForTimeout(400);

            await expect(page.locator('.devindex-controls-container')).not.toHaveClass(/neo-expanded/);
            const widthAfterDoubleClick = (await gridEl.boundingBox()).width;
            expect(Math.abs(widthAfterDoubleClick - fullWidth)).toBeLessThanOrEqual(2);

            expect(errors).toEqual([])
        } finally {
            await context.close()
        }
    })
});
