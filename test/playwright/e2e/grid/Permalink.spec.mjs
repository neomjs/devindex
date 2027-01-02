import {test, expect}  from '@playwright/test';
import {readFileSync}  from 'node:fs';
import path            from 'node:path';
import {fileURLToPath} from 'node:url';

const numberFormatter = new Intl.NumberFormat();

/**
 * Real dataset expectations derived directly from `users.jsonl` so E2E assertions verify live
 * data behavior rather than hardcoded guesses.
 */
const dataset = (() => {
    const filePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../apps/devindex/resources/data/users.jsonl'),
          records  = readFileSync(filePath, 'utf-8').trim().split('\n').map(line => JSON.parse(line));

    const deepUser = records[150] || records[10];

    const deHireableSponsors = records.filter(r =>
        String(r.cc || '').trim().toUpperCase() === 'DE' &&
        Boolean(r.h) &&
        r.s !== null && r.s !== undefined
    );

    const deOnly = records.filter(r => String(r.cc || '').trim().toUpperCase() === 'DE');

    const withBioTerm = records.find(r => typeof r.b === 'string' && /\brust\b/i.test(r.b));
    const rustBioCount = records.filter(r => typeof r.b === 'string' && r.b.toLowerCase().includes('rust')).length;

    return {
        deCount               : deOnly.length,
        deHireableSponsorsCount: deHireableSponsors.length,
        deepRank              : 151,
        deepUserLogin         : deepUser.l,
        firstUserLogin        : records[0].l,
        hasRustBio            : Boolean(withBioTerm),
        rustBioCount,
        total                 : records.length
    }
})();

/**
 * @summary Waits for DevIndex to finish initial grid render.
 * @param {import('@playwright/test').Page} page
 */
async function waitForGridRows(page) {
    await page.waitForSelector('.devindex-grid-container .neo-grid-row', {state: 'visible', timeout: 30000})
}

test.describe('DevIndex Canonical Profile & Filtered-View Permalinks E2E', () => {
    test('cold boot #home?user= selects case-insensitively, scrolls deep rank into view, expands Profile tab, and Copy Profile Link writes exact canonical URL', async ({browser}) => {
        const context = await browser.newContext({
                  permissions: ['clipboard-read', 'clipboard-write'],
                  viewport   : {width: 1600, height: 960}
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
            const mixedCaseLogin = dataset.deepUserLogin.toUpperCase();

            // Open slashless #home?user=<UPPERCASE_LOGIN> directly on cold boot
            await page.goto(`/apps/devindex/#home?user=${encodeURIComponent(mixedCaseLogin)}`);
            await waitForGridRows(page);

            // Controls drawer expands automatically and switches to the Profile tab with canonical login
            await expect(page.locator('.devindex-controls-container')).toHaveClass(/neo-expanded/, {timeout: 30000});
            await expect(page.getByRole('button', {name: 'Toggle Search & Settings panel'})).toHaveAttribute('aria-expanded', 'true');
            await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${dataset.deepUserLogin}`, {timeout: 30000});

            // URL hash canonicalizes to #/home?user=<canonicalLogin>
            await expect(page).toHaveURL(new RegExp(`#/home\\?user=${encodeURIComponent(dataset.deepUserLogin)}$`));

            // Grid scrolled down to the deep rank row and selected it
            const scrolledRow = page.locator('.devindex-grid-container .neo-grid-row.neo-selected');
            await expect(scrolledRow).toBeVisible({timeout: 15000});
            await expect(scrolledRow).toContainText(dataset.deepUserLogin);

            const scrollTop = await page.locator('.devindex-grid-container .neo-grid-view').evaluate(el => el.scrollTop);
            expect(scrollTop).toBeGreaterThan(500);

            // Click Copy Profile Link -> confirms Copied! via aria-live="polite" and copies exact canonical URL
            const copyProfileBtn    = page.locator('.profile-copy-link-button'),
                  copyProfileStatus = page.locator('.profile-copy-status');

            await expect(copyProfileStatus).toHaveAttribute('aria-live', 'polite');
            await copyProfileBtn.click();

            await expect(copyProfileBtn).toContainText('Copied!');
            await expect(copyProfileStatus).toContainText('Copied!');

            const copiedProfileUrl = await page.evaluate(() => navigator.clipboard.readText());
            const expectedProfileUrl = `${new URL(page.url()).origin}/apps/devindex/#/home?user=${encodeURIComponent(dataset.deepUserLogin)}`;

            expect(copiedProfileUrl).toBe(expectedProfileUrl);

            // Boot search fallback (?user=<login> with no hash) also resolves profile cleanly
            await page.goto(`/apps/devindex/?user=${encodeURIComponent(dataset.firstUserLogin.toUpperCase())}`);
            await waitForGridRows(page);
            await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${dataset.firstUserLogin}`, {timeout: 30000});
            await expect(page).toHaveURL(new RegExp(`#/home\\?user=${encodeURIComponent(dataset.firstUserLogin)}$`));

            expect(errors).toEqual([])
        } finally {
            await context.close()
        }
    });

    test('filter round-trip on cold reload preserves country, hireable, sponsors, mode, q alias, and Copy View Link copies exact canonical URL', async ({browser}) => {
        const context = await browser.newContext({
                  permissions: ['clipboard-read', 'clipboard-write'],
                  viewport   : {width: 1600, height: 960}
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

            // Select Country = Germany, Hireable Only, Sponsors Only, Data Mode = Total Commits
            const countryInput = page.locator('.devindex-controls-container input[name="countryCode"]');
            await countryInput.click();
            await countryInput.fill('germany');
            await page.locator('.neo-list-item', {hasText: /^germany$/i}).first().click();

            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deCount)}`, {timeout: 15000});

            await page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Hireable Only'}).click();
            await page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Sponsors Only'}).click();
            await page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Total Commits'}).click();

            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deHireableSponsorsCount)}`, {timeout: 15000});
            await expect(page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Total Commits:/})).toBeVisible();

            // URL hash serialized cleanly with all active filters
            await expect(page).toHaveURL(/#\/home\?country=DE&hireable=1&sponsors=1&mode=commits$/);

            // Copy View Link copies exact canonical URL with accessible Copied! feedback
            const copyViewBtn    = page.locator('.controls-copy-view-button'),
                  copyViewStatus = page.locator('.controls-copy-status');

            await expect(copyViewStatus).toHaveAttribute('aria-live', 'polite');
            await copyViewBtn.click();

            await expect(copyViewBtn).toContainText('Copied!');
            await expect(copyViewStatus).toContainText('Copied!');

            const copiedViewUrl   = await page.evaluate(() => navigator.clipboard.readText()),
                  expectedViewUrl = `${new URL(page.url()).origin}/apps/devindex/#/home?country=DE&hireable=1&sponsors=1&mode=commits`;

            expect(copiedViewUrl).toBe(expectedViewUrl);

            // Cold reload restores exact filtered row count, StatusToolbar mode, and all ControlsContainer controls
            await page.reload();
            await waitForGridRows(page);

            await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.deHireableSponsorsCount)}`, {timeout: 30000});
            await expect(page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Total Commits:/})).toBeVisible({timeout: 15000});

            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
            await expect(page.locator('.devindex-controls-container input[name="countryCode"]')).toHaveValue('germany', {timeout: 10000});
            await expect(page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Hireable Only'}).locator('input')).toBeChecked();
            await expect(page.locator('.devindex-controls-container .neo-checkboxfield', {hasText: 'Sponsors Only'}).locator('input')).toBeChecked();
            await expect(page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Total Commits'}).locator('input')).toBeChecked();

            // Verify ?q= alias maps cleanly to bio search on cold navigation
            if (dataset.hasRustBio) {
                await page.goto('/apps/devindex/#home?q=rust');
                await waitForGridRows(page);
                await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${numberFormatter.format(dataset.rustBioCount)}`, {timeout: 30000});
                await expect(page).toHaveURL(/#\/home\?bio=rust$/);

                await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
                await expect(page.locator('.devindex-controls-container input[name="bio"]')).toHaveValue('rust', {timeout: 10000})
            }

            expect(errors).toEqual([])
        } finally {
            await context.close()
        }
    });

    test('unknown login displays neutral top-50,000 dismissible notice with devindex-opt-in link after stream finishes and zero console errors', async ({browser}) => {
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
            const unknownLogin = 'definitely_not_in_devindex_top50k_999';

            await page.goto(`/apps/devindex/#home?user=${unknownLogin}`);
            await waitForGridRows(page);

            const notice = page.locator('.profile-unknown-notice');
            await expect(notice).toBeVisible({timeout: 60000});
            await expect(notice).toContainText(`@${unknownLogin}`);
            await expect(notice).toContainText('not currently in the top 50,000');

            // Strictly neutral copy: never leaks or infers opt-out status
            const noticeText = (await notice.textContent()).toLowerCase();
            expect(noticeText).not.toContain('opted out');
            expect(noticeText).not.toContain('opt-out');

            const optInLink = notice.locator('a.profile-unknown-notice-link');
            await expect(optInLink).toHaveAttribute('href', 'https://github.com/neomjs/devindex-opt-in');

            // Dismissing notice hides it and cleans up URL hash
            await notice.getByRole('button', {name: 'Dismiss developer not found notice'}).click();
            await expect(notice).toBeHidden();
            await expect(page).toHaveURL(/#\/home$/);

            expect(errors).toEqual([])
        } finally {
            await context.close()
        }
    })
});
