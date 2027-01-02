import {test, expect}  from '@playwright/test';
import {readFileSync}  from 'node:fs';
import path            from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * Expected contributor logins in rank order read directly from `users.jsonl` so assertions never derive
 * expectations from the component under test.
 * @type {String[]}
 */
const loginByRank = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../apps/devindex/resources/data/users.jsonl'), 'utf-8'
).trim().split('\n').map(line => JSON.parse(line).l);

/**
 * @summary Waits for DevIndex to render its initial grid rows.
 * @param {import('@playwright/test').Page} page
 */
async function waitForGridRows(page) {
    await page.waitForSelector('[role="grid"]', {state: 'visible', timeout: 30000});
    await expect(page.locator('.neo-grid-row').nth(5)).toBeVisible({timeout: 30000})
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

test.describe('DevIndex Head-to-Head Multi-Developer Career Comparison', () => {
    test('selects up to 5 developers from Profile, enforces the cap, opens Compare, and switches timeline metrics', async ({page}) => {
        const errors = [];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                errors.push(`console.error: ${msg.text()}`)
            }
        });

        await page.setViewportSize({width: 1600, height: 960});
        await page.goto('/apps/devindex/');
        await waitForGridRows(page);

        // Open Search & Settings drawer and switch to the Profile tab
        await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
        await page.locator('.neo-tab-header-button', {hasText: 'Profile'}).click();

        const compareBtn = page.locator('.profile-compare-button');

        // Select ranks 1..5 and add each to comparison
        for (let rank = 1; rank <= 5; rank++) {
            await selectRowByRank(page, rank);
            await expect(page.locator('.profile-login')).toHaveText(`@${loginByRank[rank - 1]}`, {timeout: 10000});
            await expect(compareBtn).toBeEnabled();
            await compareBtn.click();
            await expect(compareBtn).toContainText('In Compare')
        }

        // Compare tray displays 5 chips and enforces the 5-developer cap on rank 6
        await expect(page.locator('.devindex-compare-tray')).toBeVisible();
        await expect(page.locator('.compare-tray-chip')).toHaveCount(5);

        await selectRowByRank(page, 6);
        await expect(page.locator('.profile-login')).toHaveText(`@${loginByRank[5]}`, {timeout: 10000});
        await expect(compareBtn).toBeDisabled();
        await expect(compareBtn).toContainText('Compare Full (5/5)');

        // Remove the 5th chip from the tray and verify the count drops to 4
        await page.locator('.compare-tray-chip').nth(4).locator('.compare-tray-chip-remove').click();
        await expect(page.locator('.compare-tray-chip')).toHaveCount(4);

        // Open the Head-to-Head Compare view from the tray
        await page.locator('.compare-tray-open').click();

        await expect(page.locator('.devindex-compare-container')).toBeVisible({timeout: 15000});
        await expect(page.locator('.compare-dev-card')).toHaveCount(4);
        await expect(page.locator('.compare-chart-svg')).toBeVisible();
        await expect(page.locator('.compare-chart-svg .compare-series-line')).toHaveCount(4);
        await expect(page.locator('.compare-chart-svg .compare-x-label').first()).toBeVisible();

        // URL carries ?compare= with the 4 selected logins
        await expect(page).toHaveURL(new RegExp(`compare=${loginByRank[0]},${loginByRank[1]},${loginByRank[2]},${loginByRank[3]}`, 'i'));

        // Switch timeline metrics (Public, Commits, Private, Total)
        await page.locator('.compare-metric-button', {hasText: 'Commits'}).click();
        await expect(page.locator('.compare-chart-heading')).toContainText('Commits Contributions');

        await page.locator('.compare-metric-button', {hasText: 'Private'}).click();
        await expect(page.locator('.compare-chart-heading')).toContainText('Private Contributions');

        await page.locator('.compare-metric-button', {hasText: 'Public'}).click();
        await expect(page.locator('.compare-chart-heading')).toContainText('Public Contributions');

        expect(errors).toEqual([])
    });

    test('hydrates ?compare= from URL, ignores unknown logins cleanly, survives reload, and renders in dark & light themes', async ({page}) => {
        const errors = [],
              u1     = loginByRank[0],
              u2     = loginByRank[2];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                errors.push(`console.error: ${msg.text()}`)
            }
        });

        await page.setViewportSize({width: 1440, height: 900});
        await page.goto(`/apps/devindex/?compare=${u1},${u2},__unknown_devindex_login_9999__`);

        await expect(page.locator('.devindex-compare-container')).toBeVisible({timeout: 30000});
        await expect(page.locator('.compare-dev-card')).toHaveCount(2, {timeout: 30000});
        await expect(page.locator('.compare-dev-card .compare-dev-login').nth(0)).toContainText(`@${u1}`);
        await expect(page.locator('.compare-dev-card .compare-dev-login').nth(1)).toContainText(`@${u2}`);

        // Once the dataset finishes streaming, the omitted unknown login is reported neutrally
        await expect(page.locator('.compare-missing-notice')).toBeVisible({timeout: 30000});
        await expect(page.locator('.compare-missing-notice')).toContainText('1 requested login was not present');

        // Reload preserves the comparison
        await page.reload();
        await expect(page.locator('.devindex-compare-container')).toBeVisible({timeout: 30000});
        await expect(page.locator('.compare-dev-card')).toHaveCount(2, {timeout: 30000});
        await expect(page.locator('.compare-chart-svg .compare-series-line')).toHaveCount(2);

        // Verify dark and light theme CSS tokens apply distinctly
        const darkBg = await page.locator('.devindex-compare-container').evaluate(el => getComputedStyle(el).backgroundColor);

        await page.getByRole('button', {name: 'Switch to light theme'}).click();
        await expect(page.getByRole('button', {name: 'Switch to dark theme'})).toBeVisible();

        const lightBg = await page.locator('.devindex-compare-container').evaluate(el => getComputedStyle(el).backgroundColor);

        expect(lightBg).not.toBe(darkBg);
        expect(errors).toEqual([])
    })
});
