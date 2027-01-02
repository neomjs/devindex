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
    test('selects up to 5 developers from Profile, enforces the cap, preserves keyboard focus on chip/card removal, and switches timeline metrics', async ({page}) => {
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

        // Store-backed Neo.list.Chip tray displays 5 chips and enforces the 5-developer cap on rank 6
        await expect(page.locator('.devindex-compare-tray')).toBeVisible();
        await expect(page.locator('.devindex-compare-tray .neo-chip')).toHaveCount(5);

        await selectRowByRank(page, 6);
        await expect(page.locator('.profile-login')).toHaveText(`@${loginByRank[5]}`, {timeout: 10000});
        await expect(compareBtn).toBeDisabled();
        await expect(compareBtn).toContainText('Compare Full (5/5)');

        // Remove the 5th chip via keyboard Enter and verify focus stays inside the tray chip controls
        const fifthCloseBtn = page.locator('.devindex-compare-tray .neo-chip-close-button').nth(4);
        await fifthCloseBtn.focus();
        await page.keyboard.press('Enter');

        await expect(page.locator('.devindex-compare-tray .neo-chip')).toHaveCount(4);
        await expect.poll(async () => page.evaluate(() => ({
            ariaLabel: document.activeElement?.getAttribute('aria-label') || '',
            inTray   : Boolean(document.activeElement?.closest('.devindex-compare-tray')),
            isClose  : Boolean(document.activeElement?.classList.contains('neo-chip-close-button'))
        }))).toEqual({
            ariaLabel: `Remove @${loginByRank[3]} from comparison`,
            inTray   : true,
            isClose  : true
        });

        // Open the Head-to-Head Compare view from the tray
        await page.locator('.compare-tray-open').click();

        await expect(page.locator('.devindex-compare-container')).toBeVisible({timeout: 15000});
        await expect(page.locator('.compare-dev-card')).toHaveCount(4);
        await expect(page.locator('.compare-chart-svg')).toBeVisible();
        await expect(page.locator('.compare-chart-svg .compare-series-line')).toHaveCount(4);
        await expect(page.locator('.compare-chart-svg .compare-x-label').first()).toBeVisible();

        // URL hash carries ?compare= with the 4 selected logins
        await expect(page).toHaveURL(new RegExp(`#/compare\\?compare=${loginByRank[0]},${loginByRank[1]},${loginByRank[2]},${loginByRank[3]}`, 'i'));

        // Remove the 2nd developer card via keyboard Enter and verify surviving cards keep DOM nodes and focus lands on adjacent remove button
        const card0IdBefore = await page.locator('.compare-dev-card').nth(0).getAttribute('id'),
              card2IdBefore = await page.locator('.compare-dev-card').nth(2).getAttribute('id'),
              secondRemove  = page.locator('.compare-dev-card').nth(1).locator('.compare-dev-remove');

        await secondRemove.focus();
        await page.keyboard.press('Enter');

        await expect(page.locator('.compare-dev-card')).toHaveCount(3);
        expect(await page.locator('.compare-dev-card').nth(0).getAttribute('id')).toBe(card0IdBefore);
        expect(await page.locator('.compare-dev-card').nth(1).getAttribute('id')).toBe(card2IdBefore);

        await expect.poll(async () => page.evaluate(() => ({
            ariaLabel: document.activeElement?.getAttribute('aria-label') || '',
            inCompare: Boolean(document.activeElement?.closest('.devindex-compare-container')),
            isRemove : Boolean(document.activeElement?.classList.contains('compare-dev-remove'))
        }))).toEqual({
            ariaLabel: `Remove @${loginByRank[2]} from comparison`,
            inCompare: true,
            isRemove : true
        });

        // Switch timeline metrics (Commits, Private, Public)
        await page.locator('.compare-metric-button', {hasText: 'Commits'}).click();
        await expect(page.locator('.compare-chart-heading')).toContainText('Commits Contributions');

        await page.locator('.compare-metric-button', {hasText: 'Private'}).click();
        await expect(page.locator('.compare-chart-heading')).toContainText('Private Contributions');

        await page.locator('.compare-metric-button', {hasText: 'Public'}).click();
        await expect(page.locator('.compare-chart-heading')).toContainText('Public Contributions');

        expect(errors).toEqual([])
    });

    test('single-address reload and header link: mutating ?compare= survives reload, clicking Compare in header keeps selection, and clearing + going home stays home', async ({page}) => {
        const errors = [],
              u1     = loginByRank[0],
              u2     = loginByRank[1],
              u3     = loginByRank[2];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                errors.push(`console.error: ${msg.text()}`)
            }
        });

        await page.setViewportSize({width: 1440, height: 900});
        await page.goto(`/apps/devindex/?compare=${u1},${u2}`);

        await expect(page.locator('.devindex-compare-container')).toBeVisible({timeout: 30000});
        await expect(page.locator('.compare-dev-card')).toHaveCount(2, {timeout: 30000});

        // Mutate comparison selection BEFORE reloading by adding a 3rd developer
        const addInput = page.locator('.compare-add-field input');
        await addInput.fill(u3);
        await addInput.press('Enter');

        await expect(page.locator('.compare-dev-card')).toHaveCount(3, {timeout: 15000});
        await expect(page).toHaveURL(new RegExp(`#/compare\\?compare=${u1},${u2},${u3}`, 'i'));

        // Clicking "Compare" in the header while on #/compare?compare=... MUST preserve the selection and URL
        await page.locator('.devindex-header-toolbar').getByRole('link', {name: 'Compare'}).click();
        await expect(page).toHaveURL(new RegExp(`#/compare\\?compare=${u1},${u2},${u3}`, 'i'));
        await expect(page.locator('.compare-dev-card')).toHaveCount(3);
        await expect(page.locator('.compare-dev-card .compare-dev-login').nth(0)).toContainText(`@${u1}`);
        await expect(page.locator('.compare-dev-card .compare-dev-login').nth(1)).toContainText(`@${u2}`);
        await expect(page.locator('.compare-dev-card .compare-dev-login').nth(2)).toContainText(`@${u3}`);

        // Reload MUST preserve the mutated 3-developer hash rather than reverting to ?compare=u1,u2
        await page.reload();
        await expect(page.locator('.devindex-compare-container')).toBeVisible({timeout: 30000});
        await expect(page.locator('.compare-dev-card')).toHaveCount(3, {timeout: 30000});
        await expect(page.locator('.compare-dev-card .compare-dev-login').nth(2)).toContainText(`@${u3}`);
        await expect(page.locator('.compare-chart-svg .compare-series-line')).toHaveCount(3);

        // Verify dark and light theme CSS tokens apply distinctly
        const darkBg = await page.locator('.devindex-compare-container').evaluate(el => getComputedStyle(el).backgroundColor);

        await page.getByRole('button', {name: 'Switch to light theme'}).click();
        await expect(page.getByRole('button', {name: 'Switch to dark theme'})).toBeVisible();

        const lightBg = await page.locator('.devindex-compare-container').evaluate(el => getComputedStyle(el).backgroundColor);
        expect(lightBg).not.toBe(darkBg);

        // Clear all and return to Home grid, then reload — MUST stay on Home grid (never hijacked by stale ?compare=)
        await page.locator('.compare-clear-button').click();
        await expect(page.locator('.compare-dev-card')).toHaveCount(0);

        await page.locator('.compare-back-button').click();
        await waitForGridRows(page);
        await expect(page).toHaveURL(/#\/home$/);

        await page.reload();
        await waitForGridRows(page);
        await expect(page).toHaveURL(/#\/home$/);
        await expect(page.locator('.devindex-compare-container')).toHaveCount(0);

        expect(errors).toEqual([])
    });

    test('drops unknown logins from selection and URL hash once stream ends, frees Add control, and names dropped logins', async ({page}) => {
        const errors = [],
              u1     = loginByRank[0];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                errors.push(`console.error: ${msg.text()}`)
            }
        });

        await page.setViewportSize({width: 1280, height: 800});
        await page.goto(`/apps/devindex/?compare=${u1},__unknown_x1__,__unknown_x2__,__unknown_x3__,__unknown_x4__`);

        await expect(page.locator('.devindex-compare-container')).toBeVisible({timeout: 30000});
        await expect(page.locator('.compare-missing-notice')).toBeVisible({timeout: 30000});

        // 1 valid card shown, Add control re-enabled, URL hash cleaned of all 4 unknown logins, notice names every dropped login
        await expect(page.locator('.compare-dev-card')).toHaveCount(1);
        await expect(page.locator('.compare-dev-card .compare-dev-login').first()).toContainText(`@${u1}`);
        await expect(page.locator('.compare-add-button')).toBeEnabled();
        await expect(page.locator('.compare-add-field input')).toBeEnabled();

        const hash = await page.evaluate(() => location.hash);
        expect(hash.toLowerCase()).toBe(`#/compare?compare=${u1.toLowerCase()}`);

        const noticeText = await page.locator('.compare-missing-notice').textContent();
        expect(noticeText).toContain('@__unknown_x1__');
        expect(noticeText).toContain('@__unknown_x2__');
        expect(noticeText).toContain('@__unknown_x3__');
        expect(noticeText).toContain('@__unknown_x4__');

        // Removing the last remaining card by keyboard Enter moves focus cleanly onto the quick-add input
        const lastRemove = page.locator('.compare-dev-card .compare-dev-remove').first();
        await lastRemove.focus();
        await page.keyboard.press('Enter');

        await expect(page.locator('.compare-dev-card')).toHaveCount(0);
        await expect.poll(async () => page.evaluate(() => ({
            inAddField: Boolean(document.activeElement?.closest('.compare-add-field')),
            tagName   : document.activeElement?.tagName || ''
        }))).toEqual({
            inAddField: true,
            tagName   : 'INPUT'
        });

        expect(errors).toEqual([])
    });

    test('360px mobile layout keeps header search button inside 356px, chart legible, and long-login tray chip close buttons unclipped', async ({page}) => {
        const errors     = [],
              longLogin1 = 'hc-github-team-secure-vault-core',
              longLogin2 = 'ultimate-hosts-blacklist-bot',
              u1         = loginByRank[0];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                errors.push(`console.error: ${msg.text()}`)
            }
        });

        await page.setViewportSize({width: 360, height: 800});
        await page.goto(`/apps/devindex/?compare=${longLogin1},${longLogin2},${u1}`);

        await expect(page.locator('.devindex-compare-container')).toBeVisible({timeout: 30000});
        await expect(page.locator('.compare-dev-card')).toHaveCount(3, {timeout: 30000});
        await expect(page.locator('.compare-chart-svg')).toBeVisible();
        await expect(page.locator('.compare-chart-svg')).toHaveAttribute('viewBox', '0 0 340 200');

        // Header toolbar fits every navigation link and the full 32px Search & Settings button within 356px
        const headerControls = [
            {locator: page.getByRole('link',   {name: 'DevIndex'}),                       name: 'DevIndex'},
            {locator: page.getByRole('link',   {name: 'Compare'}),                        name: 'Compare'},
            {locator: page.getByRole('link',   {name: 'Analytics'}),                      name: 'Analytics'},
            {locator: page.getByRole('link',   {name: 'Ecosystem'}),                      name: 'Ecosystem'},
            {locator: page.getByRole('link',   {name: 'Learn'}),                          name: 'Learn'},
            {locator: page.getByRole('button', {name: 'Toggle Search & Settings panel'}), name: 'Search'}
        ];

        for (const ctrl of headerControls) {
            const box = await ctrl.locator.boundingBox();
            expect(box,               `360px ${ctrl.name}: boundingBox`).not.toBeNull();
            expect(box.x,             `360px ${ctrl.name}: left >= 0`).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width, `360px ${ctrl.name}: right <= 356`).toBeLessThanOrEqual(356.5);
            expect(box.width,         `360px ${ctrl.name}: width > 0`).toBeGreaterThan(0);

            if (ctrl.name === 'Search') {
                expect(box.width, `360px Search width >= 32`).toBeGreaterThanOrEqual(32)
            }
        }

        const metrics = await page.evaluate(() => {
            const header   = document.querySelector('.devindex-header-toolbar'),
                  svg      = document.querySelector('.compare-chart-svg'),
                  svgBox   = svg.getBoundingClientRect(),
                  xLabel   = svg.querySelector('.compare-x-label'),
                  labelBox = xLabel.getBoundingClientRect();

            return {
                docOverflow   : document.documentElement.scrollWidth - document.documentElement.clientWidth,
                headerOverflow: header.scrollWidth - header.clientWidth,
                labelHeight   : Math.round(labelBox.height * 10) / 10,
                svgHeight     : Math.round(svgBox.height * 10) / 10,
                svgWidth      : Math.round(svgBox.width * 10) / 10
            }
        });

        expect(metrics.headerOverflow).toBeLessThanOrEqual(1);
        expect(metrics.svgHeight).toBeGreaterThanOrEqual(140);
        expect(metrics.labelHeight).toBeGreaterThanOrEqual(10);
        expect(metrics.docOverflow).toBeLessThanOrEqual(1);

        // Return to Home grid at 360px and verify long-login CompareTray chips ellipsize cleanly with unclipped close buttons
        await page.locator('.compare-back-button').click();
        await waitForGridRows(page);
        await expect(page.locator('.devindex-compare-tray')).toBeVisible({timeout: 15000});
        await expect(page.locator('.devindex-compare-tray .neo-chip')).toHaveCount(3);

        const trayBox      = await page.locator('.devindex-compare-tray').boundingBox(),
              actionsBox   = await page.locator('.compare-tray-actions').boundingBox(),
              chips        = page.locator('.devindex-compare-tray .neo-chip'),
              closeButtons = page.locator('.devindex-compare-tray .neo-chip-close-button'),
              closeCount   = await closeButtons.count();

        expect(trayBox).not.toBeNull();
        expect(actionsBox).not.toBeNull();
        expect(trayBox.x + trayBox.width).toBeLessThanOrEqual(360);
        expect(closeCount).toBe(3);

        for (let i = 0; i < closeCount; i++) {
            const chipBox  = await chips.nth(i).boundingBox(),
                  textBox  = await chips.nth(i).locator('.neo-chip-text').boundingBox(),
                  closeBox = await closeButtons.nth(i).boundingBox();

            expect(chipBox,                     `360px chip[${i}] boundingBox`).not.toBeNull();
            expect(textBox,                     `360px chip[${i}] text boundingBox`).not.toBeNull();
            expect(closeBox,                    `360px chip[${i}] close boundingBox`).not.toBeNull();
            expect(chipBox.width,               `360px chip[${i}] readable width`).toBeGreaterThanOrEqual(90);
            expect(textBox.width,               `360px chip[${i}] readable text width`).toBeGreaterThanOrEqual(50);
            expect(chipBox.x,                   `360px chip[${i}] left >= tray left`).toBeGreaterThanOrEqual(trayBox.x);
            expect(chipBox.x + chipBox.width,   `360px chip[${i}] right <= tray right`).toBeLessThanOrEqual(trayBox.x + trayBox.width + 0.5);
            expect(closeBox.x,                  `360px chip[${i}] close left >= chip left`).toBeGreaterThanOrEqual(chipBox.x);
            expect(closeBox.x + closeBox.width, `360px chip[${i}] close right <= chip right`).toBeLessThanOrEqual(chipBox.x + chipBox.width + 0.5);
            expect(closeBox.x + closeBox.width, `360px chip[${i}] close right <= 360`).toBeLessThanOrEqual(360);
            expect(closeBox.width,              `360px chip[${i}] close width > 0`).toBeGreaterThan(0);

            // Chips sit cleanly on their own row below actions on narrow viewports with zero overlap
            const overlapsActions = chipBox.x < actionsBox.x + actionsBox.width &&
                                    chipBox.x + chipBox.width > actionsBox.x &&
                                    chipBox.y < actionsBox.y + actionsBox.height &&
                                    chipBox.y + chipBox.height > actionsBox.y;
            expect(overlapsActions, `360px chip[${i}] must not overlap tray actions`).toBe(false)
        }

        const trayDocOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(trayDocOverflow).toBeLessThanOrEqual(1);

        // Confirm the longest login's close button is clickable inside the 360px viewport
        await closeButtons.first().click();
        await expect(page.locator('.devindex-compare-tray .neo-chip')).toHaveCount(2);

        expect(errors).toEqual([])
    })
});
