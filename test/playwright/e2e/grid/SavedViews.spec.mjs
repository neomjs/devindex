import {test, expect}  from '@playwright/test';
import {readFileSync}  from 'node:fs';
import path            from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * Expected contributor rows in global rank order read directly from `users.jsonl` so assertions never derive
 * expectations from the component under test.
 * @type {Object[]}
 */
const contributorsByRank = readFileSync(
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../apps/devindex/resources/data/users.jsonl'), 'utf-8'
).trim().split('\n').map(line => JSON.parse(line));

/**
 * @summary Computes total private contributions for a raw `users.jsonl` contributor entry.
 * @param {Object} entry
 * @returns {Number}
 */
function totalPrivate(entry) {
    return Array.isArray(entry.py) ? entry.py.reduce((sum, val) => sum + val, 0) : 0
}

/**
 * @summary Finds two top-10 visible contributors whose Total DESC order is opposite to their Private DESC order.
 * @returns {{firstRank: Number, firstUser: Object, secondRank: Number, secondUser: Object}}
 */
function pickDivergentPair() {
    const top = contributorsByRank.slice(0, 10);

    for (let i = 0; i < top.length; i++) {
        for (let j = i + 1; j < top.length; j++) {
            if (top[i].tc > top[j].tc && totalPrivate(top[j]) > totalPrivate(top[i])) {
                return {
                    firstRank : i + 1,
                    firstUser : top[i],
                    secondRank: j + 1,
                    secondUser: top[j]
                }
            }
        }
    }

    return {
        firstRank : 1,
        firstUser : top[0],
        secondRank: 2,
        secondUser: top[1]
    }
}

/**
 * @summary Waits for DevIndex to render its initial grid rows and finish streaming the index.
 * @param {import('@playwright/test').Page} page
 */
async function waitForGridReady(page) {
    await page.waitForSelector('[role="grid"]', {state: 'visible', timeout: 30000});
    await expect(page.locator('.neo-grid-row').nth(5)).toBeVisible({timeout: 30000});
    await expect(page.locator('.devindex-status-toolbar .neo-progress')).toBeHidden({timeout: 30000})
}

/**
 * @summary Reads visible grid row usernames ordered by actual rendered top coordinate (ignoring hidden pooled rows).
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<String[]>}
 */
async function getVisibleRowLogins(page) {
    return page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll('.neo-grid-row'))
            .filter(row => {
                const style = getComputedStyle(row),
                      rect  = row.getBoundingClientRect();

                return style.display !== 'none' &&
                       style.visibility !== 'hidden' &&
                       rect.height > 0 &&
                       row.hasAttribute('data-record-id')
            })
            .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);

        return rows
            .map(row => row.querySelector('.neo-username')?.textContent?.trim().toLowerCase() || '')
            .filter(Boolean)
    })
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

test.describe('DevIndex Watchlist & Saved Filter Presets', () => {
    test('bookmarks contributors, filters grid to watchlist, survives online reload, reapplies preset offline with zero server calls, and round-trips JSON export/import', async ({context, page}) => {
        const errors                                          = [],
              {firstRank, firstUser, secondRank, secondUser}  = pickDivergentPair(),
              expectedTotalOrder                              = [firstUser.l.toLowerCase(), secondUser.l.toLowerCase()],
              expectedPrivateOrder                            = [firstUser, secondUser]
                  .sort((a, b) => totalPrivate(b) - totalPrivate(a))
                  .map(user => user.l.toLowerCase());

        let ignoreOfflineAvatarErrors = false;

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                const text = msg.text();

                if (ignoreOfflineAvatarErrors && text.includes('ERR_INTERNET_DISCONNECTED')) {
                    return
                }

                errors.push(`console.error: ${text}`)
            }
        });

        await page.setViewportSize({width: 1600, height: 960});
        await page.goto('/apps/devindex/');
        await waitForGridReady(page);

        // Start from clean persistence state so local reruns stay deterministic
        await page.evaluate(() => {
            window.localStorage.removeItem('devindexSavedViews')
        });
        await page.reload();
        await waitForGridReady(page);

        // 1. Open Search & Settings drawer and bookmark two contributors from ProfileContainer
        await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
        await page.locator('.neo-tab-header-button', {hasText: 'Profile'}).click();

        const watchlistBtn = page.locator('.profile-watchlist-button');

        await selectRowByRank(page, firstRank);
        await expect(page.locator('.profile-login')).toHaveText(`@${firstUser.l}`, {timeout: 10000});
        await expect(watchlistBtn).toBeEnabled();
        await expect(watchlistBtn).toHaveAttribute('aria-pressed', 'false');
        await watchlistBtn.click();
        await expect(watchlistBtn).toHaveAttribute('aria-pressed', 'true');
        await expect(watchlistBtn).toContainText('Bookmarked');

        await selectRowByRank(page, secondRank);
        await expect(page.locator('.profile-login')).toHaveText(`@${secondUser.l}`, {timeout: 10000});
        await expect(watchlistBtn).toHaveAttribute('aria-pressed', 'false');
        await watchlistBtn.click();
        await expect(watchlistBtn).toHaveAttribute('aria-pressed', 'true');
        await expect(watchlistBtn).toContainText('Bookmarked');

        // 2. Switch to Search tab, verify Watchlist Only count label, and filter the 50k grid
        await page.locator('.neo-tab-header-button', {hasText: 'Search'}).click();

        const watchlistFilter = page.locator('.devindex-watchlist-filter');
        await expect(watchlistFilter).toContainText('Watchlist Only (2)');
        await watchlistFilter.click();

        await expect(page.locator('.devindex-status-toolbar')).toContainText('Visible Rows: 2', {timeout: 10000});
        await expect.poll(() => getVisibleRowLogins(page)).toEqual(expectedTotalOrder);

        // 3. Switch to Private Contributions (reversing visual row order) and save as a named preset
        await page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Private Contributions'}).click();
        await expect(page.locator('.devindex-status-toolbar')).toContainText('Private Contributions:', {timeout: 10000});
        await expect.poll(() => getVisibleRowLogins(page)).toEqual(expectedPrivateOrder);

        const presetInput = page.locator('.devindex-preset-name-field input');
        await presetInput.fill('Private Watchlist');
        await page.locator('.devindex-save-view-button').click();

        const savedPresetBtn = page.locator('.devindex-preset-apply-button', {hasText: 'Private Watchlist'});
        await expect(savedPresetBtn).toBeVisible();
        await expect(savedPresetBtn).toHaveAttribute('aria-pressed', 'true');

        // 4. Online reload at clean /apps/devindex/: verify BOTH bookmarks and saved presets survive cleanly
        await page.goto('/apps/devindex/');
        await page.reload();
        await waitForGridReady(page);

        await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
        await expect(page.locator('.devindex-watchlist-filter')).toContainText('Watchlist Only (2)', {timeout: 10000});
        await expect(page.locator('.devindex-preset-apply-button', {hasText: 'Private Watchlist'})).toBeVisible({timeout: 10000});

        // Confirm Profile bookmark state also survived reload
        await page.locator('.neo-tab-header-button', {hasText: 'Profile'}).click();
        await selectRowByRank(page, firstRank);
        await expect(page.locator('.profile-login')).toHaveText(`@${firstUser.l}`, {timeout: 10000});
        await expect(page.locator('.profile-watchlist-button')).toHaveAttribute('aria-pressed', 'true');

        // Return to Search tab before warm-tab offline reapply
        await page.locator('.neo-tab-header-button', {hasText: 'Search'}).click();
        await expect(page.locator('.devindex-status-toolbar')).toContainText('Total Contributions:');

        // 5. Warm-tab offline reapply: disconnect while tab stays open, reapply preset with ZERO server calls
        const offlineServerRequests = [];
        const requestListener       = req => {
            const url = req.url();

            // Chromium speculatively revalidates <link rel="icon"> on same-document history.replaceState permalink updates
            if (url.endsWith('/neo_logo_favicon.svg')) {
                return
            }

            if (url.startsWith('http://localhost:') || url.startsWith('http://127.0.0.1:')) {
                offlineServerRequests.push(url)
            }
        };

        page.on('request', requestListener);
        ignoreOfflineAvatarErrors = true;

        try {
            await context.setOffline(true);

            await page.locator('.devindex-preset-apply-button', {hasText: 'Private Watchlist'}).click();

            await expect(page.locator('.devindex-status-toolbar')).toContainText('Private Contributions:', {timeout: 10000});
            await expect(page.locator('.devindex-status-toolbar')).toContainText('Visible Rows: 2', {timeout: 10000});
            await expect(page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Private Contributions'}).locator('input')).toBeChecked();
            await expect(page.locator('.devindex-watchlist-filter input')).toBeChecked();

            // Verify actual rendered row order matches Private Contributions DESC with zero server requests
            await expect.poll(() => getVisibleRowLogins(page)).toEqual(expectedPrivateOrder);
            expect(offlineServerRequests).toEqual([])
        } finally {
            await context.setOffline(false);
            ignoreOfflineAvatarErrors = false;
            page.off('request', requestListener)
        }

        // 6. Export JSON, reject malformed JSON without corruption, delete preset, and re-import cleanly
        await page.locator('.devindex-views-io-button', {hasText: 'Export'}).click();
        const jsonTextarea = page.locator('.devindex-views-json-field textarea');
        await expect(jsonTextarea).toBeVisible();

        const exportedJson = await jsonTextarea.inputValue();
        expect(JSON.parse(exportedJson).presets).toHaveLength(1);
        expect(JSON.parse(exportedJson).watchlist).toHaveLength(2);

        // Malformed JSON shows error feedback and leaves existing preset + watchlist intact
        await jsonTextarea.fill('{invalid json');
        await page.locator('.devindex-views-json-apply').click();
        await expect(page.locator('.devindex-saved-views-status')).toContainText('Invalid JSON');
        await expect(page.locator('.devindex-preset-apply-button', {hasText: 'Private Watchlist'})).toBeVisible();

        // Delete preset, then re-import the exported JSON and confirm full restoration
        await page.locator('.devindex-preset-delete-button').first().click();
        await expect(page.locator('.devindex-saved-presets-empty')).toBeVisible();

        await jsonTextarea.fill(exportedJson);
        await page.locator('.devindex-views-json-apply').click();
        await expect(page.locator('.devindex-preset-apply-button', {hasText: 'Private Watchlist'})).toBeVisible();

        expect(errors).toEqual([])
    });

    test('preserves colliding slug preset names across export/import and reload while keeping repeat imports and same-name updates idempotent', async ({page}) => {
        const errors = [];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                errors.push(`console.error: ${msg.text()}`)
            }
        });

        await page.setViewportSize({width: 1600, height: 960});
        await page.goto('/apps/devindex/');
        await waitForGridReady(page);

        await page.evaluate(() => {
            window.localStorage.removeItem('devindexSavedViews')
        });
        await page.reload();
        await waitForGridReady(page);

        await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();

        const presetInput  = page.locator('.devindex-preset-name-field input'),
              saveBtn      = page.locator('.devindex-save-view-button'),
              applyButtons = page.locator('.devindex-preset-apply-button');

        // 1. Save 'Jan-Feb' in Private, export unchanged JSON, then delete it
        await page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Private Contributions'}).click();
        await expect(page.locator('.devindex-status-toolbar')).toContainText('Private Contributions:', {timeout: 10000});

        await presetInput.fill('Jan-Feb');
        await saveBtn.click();
        await expect(applyButtons.filter({hasText: /^Jan-Feb$/})).toBeVisible();

        await page.locator('.devindex-views-io-button', {hasText: 'Export'}).click();
        const jsonTextarea = page.locator('.devindex-views-json-field textarea');
        await expect(jsonTextarea).toBeVisible();
        const exportedJson = await jsonTextarea.inputValue();

        await page.locator('.devindex-preset-delete-button').first().click();
        await expect(page.locator('.devindex-saved-presets-empty')).toBeVisible();
        await page.locator('.devindex-views-json-close').click();

        // 2. Switch to Total Contributions and save 'Jan Feb' (colliding slug 'jan-feb') and 'Other'
        await page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Total Contributions'}).click();
        await expect(page.locator('.devindex-status-toolbar')).toContainText('Total Contributions:', {timeout: 10000});

        await presetInput.fill('Jan Feb');
        await saveBtn.click();
        await presetInput.fill('Other');
        await saveBtn.click();

        await expect(applyButtons).toHaveCount(2);
        await expect(applyButtons.filter({hasText: /^Jan Feb$/})).toBeVisible();
        await expect(applyButtons.filter({hasText: /^Other$/})).toBeVisible();

        // 3. Import unchanged exported JSON -> all three presets survive with distinct IDs
        await page.locator('.devindex-views-io-button', {hasText: 'Import'}).click();
        await expect(jsonTextarea).toBeVisible();
        await jsonTextarea.fill(exportedJson);
        await page.locator('.devindex-views-json-apply').click();

        await expect(applyButtons).toHaveCount(3);
        await expect(applyButtons.filter({hasText: /^Jan Feb$/})).toBeVisible();
        await expect(applyButtons.filter({hasText: /^Other$/})).toBeVisible();
        await expect(applyButtons.filter({hasText: /^Jan-Feb$/})).toBeVisible();

        // 4. Control: repeating exact same JSON import twice creates zero duplicates
        await page.locator('.devindex-views-io-button', {hasText: 'Import'}).click();
        await expect(jsonTextarea).toBeVisible();
        await jsonTextarea.fill(exportedJson);
        await page.locator('.devindex-views-json-apply').click();

        await expect(applyButtons).toHaveCount(3);

        // 5. Control: same-name preset update overwrites cleanly without duplicating
        await page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Public Contributions'}).click();
        await expect(page.locator('.devindex-status-toolbar')).toContainText('Public Contributions:', {timeout: 10000});
        await presetInput.fill('Other');
        await saveBtn.click();
        await expect(applyButtons).toHaveCount(3);
        await expect(applyButtons.filter({hasText: /^Other$/})).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.devindex-saved-views-status')).toContainText('Saved "Other".');

        // 6. Reload and confirm all three presets survive in DOM and localStorage with distinct data modes
        await page.reload();
        await waitForGridReady(page);
        await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();

        await expect(applyButtons).toHaveCount(3, {timeout: 10000});
        await expect(applyButtons.filter({hasText: /^Jan Feb$/})).toBeVisible();
        await expect(applyButtons.filter({hasText: /^Other$/})).toBeVisible();
        await expect(applyButtons.filter({hasText: /^Jan-Feb$/})).toBeVisible();

        const storedPresets = await page.evaluate(() => JSON.parse(window.localStorage.getItem('devindexSavedViews') || '{}').presets || []);
        expect(storedPresets.map(p => p.name).sort()).toEqual(['Jan Feb', 'Jan-Feb', 'Other']);
        expect(new Set(storedPresets.map(p => p.id)).size).toBe(3);

        await applyButtons.filter({hasText: /^Jan-Feb$/}).click();
        await expect(page.locator('.devindex-status-toolbar')).toContainText('Private Contributions:', {timeout: 10000});

        await applyButtons.filter({hasText: /^Jan Feb$/}).click();
        await expect(page.locator('.devindex-status-toolbar')).toContainText('Total Contributions:', {timeout: 10000});

        await applyButtons.filter({hasText: /^Other$/}).click();
        await expect(page.locator('.devindex-status-toolbar')).toContainText('Public Contributions:', {timeout: 10000});

        expect(errors).toEqual([])
    });

    test('changing grid sort column or direction clears preset aria-pressed and restores cleanly on reapply or matching sort', async ({page}) => {
        const errors = [];

        page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
        page.on('console', msg => {
            if (msg.type() === 'error') {
                errors.push(`console.error: ${msg.text()}`)
            }
        });

        await page.setViewportSize({width: 1600, height: 960});
        await page.goto('/apps/devindex/');
        await waitForGridReady(page);

        await page.evaluate(() => {
            window.localStorage.removeItem('devindexSavedViews')
        });
        await page.reload();
        await waitForGridReady(page);

        await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();

        // 1. Switch to Private Contributions (descending) and save a preset
        await page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Private Contributions'}).click();
        await expect(page.locator('.devindex-status-toolbar')).toContainText('Private Contributions:', {timeout: 10000});

        await page.locator('.devindex-preset-name-field input').fill('Private Descending');
        await page.locator('.devindex-save-view-button').click();

        const presetBtn  = page.locator('.devindex-preset-apply-button', {hasText: /^Private Descending$/}),
              userHeader = page.getByRole('columnheader', {name: 'User', exact: true}),
              totalHdr   = page.getByRole('columnheader', {name: 'Total', exact: true});

        await expect(presetBtn).toHaveAttribute('aria-pressed', 'true');

        // 2. Switch away to Total then reapply Private Descending preset
        await page.locator('.devindex-controls-container .neo-radiofield', {hasText: 'Total Contributions'}).click();
        await expect(presetBtn).toHaveAttribute('aria-pressed', 'false');

        await presetBtn.click();
        await expect(page.locator('.devindex-status-toolbar')).toContainText('Private Contributions:', {timeout: 10000});
        await expect(presetBtn).toHaveAttribute('aria-pressed', 'true');

        const privateDescRows = await getVisibleRowLogins(page);
        expect(privateDescRows.length).toBeGreaterThan(2);

        // 3. Click User column twice to sort ascending -> rows reverse AND preset aria-pressed becomes false
        await userHeader.click();
        await expect(userHeader).toHaveAttribute('aria-sort', 'descending');
        await expect(presetBtn).toHaveAttribute('aria-pressed', 'false');

        const userDescRows = await getVisibleRowLogins(page);
        expect(userDescRows[0]).not.toEqual(privateDescRows[0]);

        await userHeader.click();
        await expect(userHeader).toHaveAttribute('aria-sort', 'ascending');
        await expect(presetBtn).toHaveAttribute('aria-pressed', 'false');

        await expect.poll(async () => (await getVisibleRowLogins(page))[0]).not.toEqual(userDescRows[0]);
        const userAscRows = await getVisibleRowLogins(page);
        expect(userAscRows[0].localeCompare(userAscRows[1])).toBeLessThanOrEqual(0);
        expect(userAscRows[0]).not.toEqual(privateDescRows[0]);

        // 4. Reapplying preset restores Private Descending rows AND aria-pressed="true"
        await presetBtn.click();
        await expect(presetBtn).toHaveAttribute('aria-pressed', 'true');
        await expect(totalHdr).toHaveAttribute('aria-sort', 'descending');
        await expect.poll(() => getVisibleRowLogins(page)).toEqual(privateDescRows);

        // 5. Flipping direction on the same Total column clears aria-pressed, and restoring DESC re-highlights it
        await totalHdr.click();
        await expect(totalHdr).toHaveAttribute('aria-sort', 'ascending');
        await expect(presetBtn).toHaveAttribute('aria-pressed', 'false');

        await totalHdr.click();
        await expect(totalHdr).toHaveAttribute('aria-sort', 'descending');
        await expect(presetBtn).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(() => getVisibleRowLogins(page)).toEqual(privateDescRows);

        expect(errors).toEqual([])
    })
});
