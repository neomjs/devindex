import {test, expect}            from '@playwright/test';
import {mkdirSync, readFileSync} from 'node:fs';
import http                      from 'node:http';
import path                      from 'node:path';
import {fileURLToPath}           from 'node:url';

const numberFormatter = new Intl.NumberFormat();
const shotsDir        = process.env.DEVINDEX_285_SHOTS_DIR || '';
const usersJsonl      = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../apps/devindex/resources/data/users.jsonl');

/**
 * Ground-truth dataset expectations derived directly from `users.jsonl`.
 */
const dataset = (() => {
    const rawBuffer = readFileSync(usersJsonl),
          records   = rawBuffer.toString('utf-8').trim().split('\n').map(line => JSON.parse(line));

    const deOnly          = records.filter(r => String(r.cc || '').trim().toUpperCase() === 'DE'),
          usOnly          = records.filter(r => String(r.cc || '').trim().toUpperCase() === 'US'),
          deHireableSpons = deOnly.filter(r => Boolean(r.h) && r.s !== null && r.s !== undefined),
          deCSharpBio     = deOnly.filter(r => typeof r.b === 'string' && r.b.toLowerCase().includes('c#')),
          hireableOnly    = records.filter(r => Boolean(r.h)),
          narrowProfile   = records.find((r, i) => i < 200 && !r.b && !r.lc && !r.c && (!r.o || r.o.length === 0) && !r.h && r.s == null) || records[1];

    return {
        deCount                : deOnly.length,
        deCSharpCount          : deCSharpBio.length,
        deHireableSponsorsCount: deHireableSpons.length,
        deep15kLogin           : records[14999].l,
        deep25kLogin           : records[24999].l,
        deep45kLogin           : records[44999].l,
        deep49900Login         : records[49899].l,
        deep50kLogin           : records[49999].l,
        firstUserLogin         : records[0].l,
        hireableCount          : hireableOnly.length,
        narrowProfileLogin     : narrowProfile.l,
        rawBuffer,
        total                  : records.length,
        usCount                : usOnly.length
    }
})();

/**
 * @summary Local HTTP proxy streaming `users.jsonl` in timed chunks to simulate a slow progressive line.
 * @param {String} upstreamOrigin Base origin of the Playwright dev server.
 * @param {Object} [options={}]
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
                if (aborted || res.writableEnded) return;
                if (offset >= dataset.rawBuffer.length) { res.end(); return }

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
            if (!res.headersSent) res.writeHead(502);
            res.end()
        });

        req.pipe(proxyReq)
    });

    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));

    return {
        close : () => new Promise(resolve => server.close(resolve)),
        origin: `http://127.0.0.1:${server.address().port}`
    }
}

/**
 * @summary Forces a genuine cold page navigation (preventing same-origin hash-only no-ops).
 * @param {import('@playwright/test').Page} page
 * @param {String} url
 */
async function coldGoto(page, url) {
    await page.goto('about:blank');
    await page.goto(url)
}

/**
 * @summary Waits for DevIndex to render initial grid rows.
 * @param {import('@playwright/test').Page} page
 */
async function waitForGridRows(page) {
    await page.waitForSelector('.devindex-grid-container .neo-grid-row', {state: 'visible', timeout: 30000})
}

/**
 * @summary Verifies that the selected row for `login` is visibly mounted inside the grid scroll viewport.
 * @param {import('@playwright/test').Page} page
 * @param {String} login
 */
async function expectSelectedRowInViewport(page, login) {
    const selectedRow = page.locator('.devindex-grid-container .neo-grid-row.neo-selected');
    await expect(selectedRow).toBeVisible({timeout: 15000});
    await expect(selectedRow).toContainText(login);

    const inViewport = await page.evaluate(target => {
        const view = document.querySelector('.devindex-grid-container .neo-grid-view'),
              row  = Array.from(document.querySelectorAll('.devindex-grid-container .neo-grid-row.neo-selected'))
                  .find(el => el.textContent.includes(target));
        if (!view || !row) return false;
        const vr = view.getBoundingClientRect(),
              rr = row.getBoundingClientRect();
        return rr.bottom > vr.top && rr.top < vr.bottom
    }, login);

    expect(inViewport, `selected row for ${login} intersects grid viewport`).toBe(true)
}

/**
 * @summary Captures an optional visual verification screenshot when `DEVINDEX_285_SHOTS_DIR` is set.
 * @param {import('@playwright/test').Page} page
 * @param {String} name
 */
async function maybeCapture(page, name) {
    if (!shotsDir) return;
    mkdirSync(shotsDir, {recursive: true});
    await page.mouse.move(10, 10);
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.waitForTimeout(150);
    await page.screenshot({path: path.join(shotsDir, name)})
}

test.describe('DevIndex Canonical Profile & Filtered-View Permalinks E2E', () => {
    test('fast-line deep ranks (45,000, 49,900, and 50,000) land on exact row and mark it selected', async ({browser}) => {
        const context = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page    = await context.newPage(),
              errors  = [];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`) });

        try {
            const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});

            for (const login of [dataset.deep45kLogin, dataset.deep49900Login, dataset.deep50kLogin]) {
                await coldGoto(page, `/apps/devindex/#/home?user=${encodeURIComponent(login)}`);
                await waitForGridRows(page);
                await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 30000});
                await expect(page.locator('.devindex-controls-container')).toHaveClass(/neo-expanded/, {timeout: 15000});
                await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${login}`, {timeout: 15000});
                await expectSelectedRowInViewport(page, login)
            }

            expect(errors).toEqual([])
        } finally {
            await context.close()
        }
    });

    test('slow chunked stream: sideways scroll preserves rank 15,000 arrival, vertical user scroll cancels auto-scroll, narrow profile Copy Profile Link has 0px width jump, and unknown notice holds until settled', async ({browser}, testInfo) => {
        const upstreamOrigin = testInfo.project.use.baseURL || 'http://localhost:8090',
              proxy          = await startSlowUsersProxy(upstreamOrigin, {chunkBytes: 262144, chunkDelayMs: 45}),
              context        = await browser.newContext({
                  permissions: ['clipboard-read', 'clipboard-write'],
                  viewport   : {width: 1440, height: 900}
              }),
              page           = await context.newPage(),
              errors         = [];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`) });

        try {
            const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});

            // 1. Slow stream rank 15,000 + sideways scroll mid-stream -> STILL arrives at rank 15,000 & selected
            await page.goto(`${proxy.origin}/apps/devindex/#home?user=${encodeURIComponent(dataset.deep15kLogin.toUpperCase())}`);
            await waitForGridRows(page);

            await page.evaluate(() => {
                const hScroll = document.querySelector('.devindex-grid-container .neo-grid-horizontal-scrollbar');
                if (hScroll) hScroll.scrollLeft = 300
            });

            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 60000});
            await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${dataset.deep15kLogin}`, {timeout: 15000});
            await expectSelectedRowInViewport(page, dataset.deep15kLogin);

            const copiedDeepProfileUrl = await (async () => {
                const copyProfileBtn = page.locator('.profile-copy-link-button');
                await copyProfileBtn.click();
                await expect(copyProfileBtn).toContainText('Copied!');
                return page.evaluate(() => navigator.clipboard.readText())
            })();
            expect(copiedDeepProfileUrl).toBe(`${proxy.origin}/apps/devindex/#/home?user=${encodeURIComponent(dataset.deep15kLogin)}`);

            // 2. Slow stream rank 25,000 + user vertical scroll to ~1,500px mid-stream -> NEVER yanked!
            await coldGoto(page, `${proxy.origin}/apps/devindex/#/home?user=${encodeURIComponent(dataset.deep25kLogin)}`);
            await waitForGridRows(page);

            const gridBox = await page.locator('.devindex-grid-container .neo-grid-view').boundingBox();
            await page.mouse.move(gridBox.x + 200, gridBox.y + 200);
            await page.mouse.wheel(0, 1500);
            await expect.poll(() => page.evaluate(() => document.querySelector('.devindex-grid-container .neo-grid-view')?.scrollTop || 0), {timeout: 5000})
                .toBeGreaterThan(500);

            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 60000});
            await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${dataset.deep25kLogin}`, {timeout: 15000});
            await page.waitForTimeout(300);

            const finalScrollTop = await page.evaluate(() => document.querySelector('.devindex-grid-container .neo-grid-view')?.scrollTop || 0);
            expect(finalScrollTop, 'user vertical scroll is never yanked to deep rank').toBeLessThan(10000);

            // 3. Narrow profile (RA-8): Copy Profile Link -> Copied! -> reset has 0px profile panel width jump
            await coldGoto(page, `/apps/devindex/#/home?user=${encodeURIComponent(dataset.narrowProfileLogin)}`);
            await waitForGridRows(page);
            await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${dataset.narrowProfileLogin}`, {timeout: 15000});

            const measureProfile = () => page.evaluate(() => {
                const container = document.querySelector('.devindex-profile-container'),
                      content   = document.querySelector('.devindex-profile-container .profile-content'),
                      wrapper   = document.querySelector('.devindex-profile-container .profile-details-wrapper');
                return {
                    containerWidth: container?.getBoundingClientRect().width || 0,
                    contentClient : content?.clientWidth || 0,
                    contentScroll : content?.scrollWidth || 0,
                    wrapperWidth  : wrapper?.getBoundingClientRect().width || 0
                }
            });

            const beforeCopy        = await measureProfile(),
                  copyProfileBtn    = page.locator('.profile-copy-link-button'),
                  copyProfileStatus = page.locator('.profile-copy-status');

            await expect(copyProfileStatus).toHaveAttribute('aria-live', 'polite');
            await copyProfileBtn.click();
            await expect(copyProfileBtn).toContainText('Copied!');
            await expect(copyProfileStatus).toContainText('Copied!');

            const duringCopy = await measureProfile();
            expect(Math.abs(duringCopy.containerWidth - beforeCopy.containerWidth)).toBeLessThanOrEqual(0.5);
            expect(Math.abs(duringCopy.wrapperWidth - beforeCopy.wrapperWidth)).toBeLessThanOrEqual(0.5);
            expect(duringCopy.contentScroll).toBeLessThanOrEqual(duringCopy.contentClient + 1);

            await maybeCapture(page, 'dark-profile-copied.png');

            await expect(copyProfileBtn).toContainText('Copy Profile Link', {timeout: 5000});
            const afterReset = await measureProfile();
            expect(Math.abs(afterReset.containerWidth - beforeCopy.containerWidth)).toBeLessThanOrEqual(0.5);
            expect(Math.abs(afterReset.wrapperWidth - beforeCopy.wrapperWidth)).toBeLessThanOrEqual(0.5);

            // 4. Unknown login over slow stream waits strictly until stream finishes
            const unknownLogin = 'definitely_not_in_devindex_top50k_999';
            await coldGoto(page, `${proxy.origin}/apps/devindex/#home?user=${unknownLogin}`);
            await waitForGridRows(page);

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

            const headerBg = await page.locator('.profile-unknown-notice-header').evaluate(el => getComputedStyle(el).backgroundColor);
            expect(headerBg).toBe('rgba(0, 0, 0, 0)');

            await notice.getByRole('button', {name: 'Dismiss developer not found notice'}).click();
            await expect(notice).toBeHidden();

            expect(errors).toEqual([])
        } finally {
            await context.close();
            await proxy.close()
        }
    });

    test('all 4 previously broken sort columns (Since, Updated, Sponsors, Top Repo) plus combined filters/mode/sort round-trip via Copy View Link on cold reload (RA-2)', async ({browser}) => {
        const context = await browser.newContext({
                  permissions: ['clipboard-read', 'clipboard-write'],
                  viewport   : {width: 1440, height: 900}
              }),
              page    = await context.newPage(),
              errors  = [];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`) });

        try {
            await page.goto('/apps/devindex/');
            await waitForGridRows(page);

            const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 30000});

            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
            await expect(page.locator('.devindex-controls-container')).toHaveClass(/neo-expanded/);

            const copyViewBtn = page.locator('.controls-copy-view-button');

            // 1. Verify Since, Updated, Sponsors, and Top Repo ALL copy a non-empty sort=... URL and restore on cold reload
            const sortColumns = [
                {expectedParam: 'sort=repo%3Adesc',     header: 'Top Repo'},
                {expectedParam: 'sort=sponsors%3Adesc', header: 'Sponsors'},
                {expectedParam: 'sort=since%3Adesc',    header: 'Since'},
                {expectedParam: 'sort=updated%3Adesc',  header: 'Updated'}
            ];

            for (const {expectedParam, header} of sortColumns) {
                const headerBtn = page.locator('.devindex-grid-container .neo-grid-header-button', {hasText: new RegExp(`^${header}$`)});
                await headerBtn.scrollIntoViewIfNeeded();
                await headerBtn.click();
                await expect(headerBtn).toHaveAttribute('aria-sort', 'descending');

                await copyViewBtn.click();
                await expect(copyViewBtn).toContainText('Copied!');
                const copiedUrl = await page.evaluate(() => navigator.clipboard.readText());
                expect(copiedUrl, `${header} Copy View Link URL`).toContain(expectedParam);

                // Cold-load the copied URL in a fresh page navigation and verify aria-sort restores!
                await coldGoto(page, copiedUrl);
                await waitForGridRows(page);
                await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 30000});

                const restoredHeader = page.locator('.devindex-grid-container .neo-grid-header-button', {hasText: new RegExp(`^${header}$`)});
                await restoredHeader.scrollIntoViewIfNeeded();
                await expect(restoredHeader).toHaveAttribute('aria-sort', 'descending');

                await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
                await expect(page.locator('.devindex-controls-container')).toHaveClass(/neo-expanded/)
            }

            // 2. Combined filters + mode + Commits % sort round-trip via Copy View Link
            await coldGoto(page, '/apps/devindex/');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 30000});

            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();

            const countryInput = page.locator('.devindex-controls-container input[name="countryCode"]');
            await countryInput.click();
            await countryInput.fill('germany');
            await page.locator('.neo-list-item', {hasText: /^germany$/i}).first().click();

            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deCount)}`, {timeout: 15000});
            await page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Hireable Only'}).click();
            await page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Sponsorable Only'}).click();
            await page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Total Commits'}).click();

            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deHireableSponsorsCount)}`, {timeout: 15000});

            const commitsHeader = page.locator('.devindex-grid-container .neo-grid-header-button', {hasText: 'Commits %'});
            await commitsHeader.click();
            await expect(commitsHeader).toHaveAttribute('aria-sort', 'descending');

            await copyViewBtn.click();
            await expect(copyViewBtn).toContainText('Copied!');

            const copiedViewUrl   = await page.evaluate(() => navigator.clipboard.readText()),
                  expectedViewUrl = `${new URL(page.url()).origin}/apps/devindex/#/home?country=DE&hireable=1&sponsors=1&mode=commits&sort=commits%3Adesc`;

            expect(copiedViewUrl).toBe(expectedViewUrl);

            // Cold load the copied share URL and confirm full restoration
            await coldGoto(page, copiedViewUrl);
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

    test('handles RA-3 legacy ?country=de#/home, RA-4 country names & invalid drop, RA-5 C# bio, RA-6 DevIndex header click & Back/Forward, and RA-7 rapid toggle double-click', async ({browser}) => {
        const context = await browser.newContext({viewport: {width: 1440, height: 900}}),
              page    = await context.newPage(),
              errors  = [];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`) });

        try {
            const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});

            // RA-3: Legacy ?country=de#/home preserves the search filter and canonicalizes to #/home?country=DE
            await page.goto('/apps/devindex/?country=de#/home');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deCount)}`, {timeout: 30000});
            await expect(page).toHaveURL(/#\/home\?country=DE$/);

            // RA-4: Full country names resolve; unknown countries drop cleanly instead of showing 0 rows
            await coldGoto(page, '/apps/devindex/#/home?country=Germany');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deCount)}`, {timeout: 30000});

            await coldGoto(page, '/apps/devindex/#/home?country=United%20States');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.usCount)}`, {timeout: 30000});

            await coldGoto(page, '/apps/devindex/#/home?country=Narnia');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 30000});

            // RA-5: Literal '#' in query value (?country=DE&bio=C#) preserves BOTH filters
            await coldGoto(page, '/apps/devindex/#/home?country=DE&bio=C#');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deCSharpCount)}`, {timeout: 30000});

            // RA-6: Clicking "DevIndex" in the header while "Hireable Only" is active keeps the filtered view intact!
            await coldGoto(page, '/apps/devindex/#/home');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 30000});

            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
            await page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Hireable Only'}).click();
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.hireableCount)}`, {timeout: 15000});
            await expect(page).toHaveURL(/#\/home$/);

            // Click "DevIndex" logo button in the header -> filtered view MUST remain intact
            await page.locator('.devindex-header-toolbar .logo').click();
            await page.waitForTimeout(250);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.hireableCount)}`);
            await expect(page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Hireable Only'}).locator('input')).toBeChecked();

            // Clicking a row updates Profile panel without rewriting URL
            await page.getByRole('tab', {name: 'Profile'}).click();
            await page.locator('.devindex-grid-container .neo-grid-row').first().locator('.neo-grid-cell[aria-colindex="2"]').click();
            await expect(page.locator('.devindex-profile-container .profile-login')).not.toHaveText('');
            await expect(page).toHaveURL(/#\/home$/);

            // Browser Back/Forward between permalink routes navigates cleanly without overwriting URL
            await coldGoto(page, '/apps/devindex/#/home');
            await waitForGridRows(page);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 30000});

            await page.evaluate(() => { window.location.hash = '#/home?hireable=1' });
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.hireableCount)}`, {timeout: 15000});

            await page.goBack();
            await expect(page).toHaveURL(/#\/home$/);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.total)}`, {timeout: 15000});
            await page.waitForTimeout(250);
            await expect(page).toHaveURL(/#\/home$/);

            await page.goForward();
            await expect(page).toHaveURL(/#\/home\?hireable=1$/);
            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.hireableCount)}`, {timeout: 15000});

            // RA-7: Rapid double-click on Search toggle within 50ms keeps drawer closed AND grid at full width
            await coldGoto(page, '/apps/devindex/#/home');
            await waitForGridRows(page);

            const gridEl    = page.locator('.devindex-grid-container'),
                  toggleBtn = page.getByRole('button', {name: 'Toggle Search & Settings panel'}),
                  fullWidth = (await gridEl.boundingBox()).width;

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
