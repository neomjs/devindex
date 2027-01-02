import {test, expect}            from '@playwright/test';
import {mkdirSync, readFileSync} from 'node:fs';
import path                      from 'node:path';
import {fileURLToPath}           from 'node:url';

const NUMBER_FORMATTER = new Intl.NumberFormat();
const SHOTS_DIR        = process.env.DEVINDEX_287_SHOTS_DIR || '';

/**
 * Exact ground-truth expectations computed directly from `users.jsonl` so every E2E count and profile
 * assertion verifies live production data rather than duplicating component logic.
 */
const DATASET = (() => {
    const filePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../apps/devindex/resources/data/users.jsonl'),
          records  = readFileSync(filePath, 'utf-8').trim().split('\n').map(line => JSON.parse(line));

    const commitRatio = rec => {
        const commits = (rec.cy || []).reduce((a, b) => a + b, 0),
              priv    = (rec.py || []).reduce((a, b) => a + b, 0),
              pub     = (rec.tc || 0) - priv;

        return pub === 0 ? 0 : (commits / pub) * 100
    };

    const isSponsorable = rec => rec.s != null,
          isHireable    = rec => Boolean(rec.h),
          isOrganic     = rec => commitRatio(rec) <= 90;

    const sponsorable        = records.filter(isSponsorable),
          hireable           = records.filter(isHireable),
          sponsorableAndHire = records.filter(rec => isSponsorable(rec) && isHireable(rec)),
          sponsorableHireOrg = records.filter(rec => isSponsorable(rec) && isHireable(rec) && isOrganic(rec)),
          sponsorableDe      = records.filter(rec => isSponsorable(rec) && rec.cc === 'DE'),
          jasperan           = records.find(rec => rec.l === 'jasperan'),
          palewire           = records.find(rec => rec.l === 'palewire'),
          firstNeither       = records.find(rec => !isSponsorable(rec) && !isHireable(rec));

    return {
        firstNeitherLogin        : firstNeither.l,
        hireableCount            : hireable.length,
        jasperanLogin            : jasperan.l,
        palewireLogin            : palewire.l,
        sponsorableAndHireCount  : sponsorableAndHire.length,
        sponsorableCount         : sponsorable.length,
        sponsorableDeCount       : sponsorableDe.length,
        sponsorableHireOrganicCnt: sponsorableHireOrg.length,
        topSponsorableLogin      : sponsorable[0].l,
        totalCount               : records.length
    }
})();

/**
 * @summary Waits for the DevIndex grid to finish streaming all rows from `users.jsonl`.
 * @param {import('@playwright/test').Page} page
 */
async function waitForFullDataset(page) {
    await page.waitForSelector('.devindex-grid-container .neo-grid-row', {state: 'visible', timeout: 30000});

    const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});
    await expect(visibleRowsLabel).toHaveText(`Visible Rows: ${NUMBER_FORMATTER.format(DATASET.totalCount)}`, {timeout: 60000});

    return visibleRowsLabel
}

/**
 * @summary Reads visible grid row usernames ordered by actual rendered top coordinate (ignoring hidden pooled rows).
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<String[]>}
 */
async function getVisibleRowLogins(page) {
    return page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll('.devindex-grid-container .neo-grid-row'))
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
 * @summary Filters the grid by username, selects the first visible row, and waits for ProfileContainer to show it.
 * @param {import('@playwright/test').Page} page
 * @param {String} login
 */
async function filterAndSelectLogin(page, login) {
    await page.getByRole('tab', {name: 'Search'}).click();

    const usernameInput = page.locator('.devindex-controls-container input[name="login"]');
    await expect(usernameInput).toBeVisible();
    await usernameInput.fill(login);

    const row = page.locator('.devindex-grid-container .neo-grid-row').filter({
        hasText: login
    }).first();
    await expect(row).toBeVisible({timeout: 15000});

    await row.locator('.neo-grid-cell[aria-colindex="2"]').click();
    await page.getByRole('tab', {name: 'Profile'}).click();

    await expect(page.locator('.devindex-profile-container .profile-login')).toHaveText(`@${login}`, {timeout: 15000})
}

/**
 * @summary Checks that neither the controls drawer nor its active body has horizontal overflow.
 * @param {import('@playwright/test').Page} page
 */
async function expectNoDrawerHorizontalOverflow(page) {
    const metrics = await page.evaluate(() => {
        const container = document.querySelector('.devindex-controls-container-content'),
              body      = container?.querySelector('.neo-tab-body-container'),
              active    = body?.querySelector('.neo-container:not(.neo-hidden)');

        return {
            activeClientWidth   : active?.clientWidth || 0,
            activeScrollWidth   : active?.scrollWidth || 0,
            containerClientWidth: container?.clientWidth || 0,
            containerScrollWidth: container?.scrollWidth || 0
        }
    });

    expect(metrics.containerScrollWidth, 'controls drawer content has no horizontal overflow')
        .toBeLessThanOrEqual(metrics.containerClientWidth + 1);
    expect(metrics.activeScrollWidth, 'active controls tab has no horizontal overflow')
        .toBeLessThanOrEqual(metrics.activeClientWidth + 1)
}

/**
 * @summary Saves a visual verification screenshot when `DEVINDEX_287_SHOTS_DIR` is provided.
 * @param {import('@playwright/test').Page} page
 * @param {String} fileName
 */
async function maybeCaptureShot(page, fileName) {
    if (!SHOTS_DIR) {
        return
    }

    mkdirSync(SHOTS_DIR, {recursive: true});
    await page.screenshot({path: path.join(SHOTS_DIR, fileName)})
}

test.describe('DevIndex Sponsorable & Hireable Filters and Profile CTA E2E', () => {
    test('toggles Sponsorable Only checkbox with exact users.jsonl counts, composes with filters/country, renders Profile CTA & badge across dark and light themes', async ({browser}) => {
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
            await page.goto('/apps/devindex/');
            const visibleRowsLabel = await waitForFullDataset(page);

            // Open Controls drawer
            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();

            // Verify duplicate Spotlight quick-filter pills are absent
            await expect(page.locator('.devindex-spotlight-filters')).toHaveCount(0);

            const sponsorCheck  = page.locator('.devindex-sponsors-filter'),
                  sponsorInput  = page.getByLabel('Sponsorable Only'),
                  hireableLabel = page.locator('.devindex-controls-container .neo-checkbox-value-label', {hasText: 'Hireable Only'}),
                  hireableInput = page.getByLabel('Hireable Only'),
                  organicLabel  = page.locator('.devindex-controls-container .neo-checkbox-value-label', {hasText: 'Hide Commit Ratio > 90%'}),
                  organicInput  = page.getByLabel('Hide Commit Ratio > 90%');

            await expect(sponsorCheck).toBeVisible();
            await expect(sponsorInput).not.toBeChecked();
            await expect(hireableInput).not.toBeChecked();
            await expect(organicInput).not.toBeChecked();

            // Verify zero horizontal overflow in Search drawer (dark theme)
            await expectNoDrawerHorizontalOverflow(page);

            // 1. Toggle Sponsorable Only ON -> exact count including 0-sponsor maintainers
            await sponsorCheck.click();
            await expect(sponsorInput).toBeChecked();
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableCount)}`,
                {timeout: 15000}
            );

            // Verify top-ranked sponsorable maintainer (jasperan, s: 0) is preserved at top of grid
            await expect(page.locator('.devindex-grid-container .neo-grid-row').first()).toContainText(DATASET.topSponsorableLogin);

            // Capture Dark Theme Search Filters screenshot with Sponsorable Only active
            await page.waitForTimeout(350);
            await maybeCaptureShot(page, '01-candidate-dark-controls-and-profile.png');

            // 2. Combine with Hireable Only -> exact intersection count
            await hireableLabel.click();
            await expect(hireableInput).toBeChecked();
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableAndHireCount)}`,
                {timeout: 15000}
            );

            // 3. Combine with Hide Commit Ratio > 90% -> exact triple intersection count
            await organicLabel.click();
            await expect(organicInput).toBeChecked();
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableHireOrganicCnt)}`,
                {timeout: 15000}
            );

            // 4. Uncheck Hireable Only and Hide Commit Ratio > 90% -> returns to Sponsorable Only count
            await hireableLabel.click();
            await expect(hireableInput).not.toBeChecked();

            await organicLabel.click();
            await expect(organicInput).not.toBeChecked();

            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableCount)}`,
                {timeout: 15000}
            );

            // 5. Compose Sponsorable Only with Country filter (Germany -> DE)
            const countryInput = page.locator('.devindex-controls-container input[name="countryCode"]');
            await countryInput.click();
            await countryInput.fill('Germany');
            await page.locator('.neo-list-item', {hasText: 'Germany'}).first().click();

            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableDeCount)}`,
                {timeout: 15000}
            );

            // Clear Country filter and uncheck Sponsorable Only -> full dataset restored
            await page.locator('.devindex-controls-container .neo-trigger-clear').first().click();
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableCount)}`,
                {timeout: 15000}
            );

            await sponsorCheck.click();
            await expect(sponsorInput).not.toBeChecked();
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.totalCount)}`,
                {timeout: 15000}
            );

            // 6. Profile CTA & Open-to-Work badge verification on real contributors
            const sponsorCta    = page.locator('.devindex-profile-container a.profile-sponsor-cta'),
                  hireableBadge = page.locator('.devindex-profile-container .profile-hireable-badge'),
                  watchlistBtn  = page.locator('.devindex-profile-container .profile-watchlist-button'),
                  compareBtn    = page.locator('.devindex-profile-container .profile-compare-button');

            // 6a. jasperan (s: 0, h: true) -> Sponsor CTA, Open to Work badge, Bookmark, and Add to Compare all visible
            await filterAndSelectLogin(page, DATASET.jasperanLogin);
            await expect(hireableBadge).toBeVisible();
            await expect(hireableBadge).toContainText('Open to Work');
            await expect(sponsorCta).toBeVisible();
            await expect(sponsorCta).toContainText('Sponsor on GitHub');
            await expect(sponsorCta).toHaveAttribute('href', `https://github.com/sponsors/${DATASET.jasperanLogin}`);
            await expect(sponsorCta).toHaveAttribute('target', '_blank');
            await expect(sponsorCta).toHaveAttribute('rel', 'noopener noreferrer');
            await expect(sponsorCta).toHaveAttribute('aria-label', `Sponsor @${DATASET.jasperanLogin} on GitHub`);
            await expect(watchlistBtn).toBeVisible();
            await expect(compareBtn).toBeVisible();
            await expectNoDrawerHorizontalOverflow(page);

            // Capture Dark Theme Profile screenshot (jasperan: Open to Work + Sponsor CTA + Bookmark + Compare)
            await maybeCaptureShot(page, '01b-candidate-dark-profile.png');

            // 6b. palewire (s: 2, h: false) -> Sponsor CTA visible, Open to Work badge hidden
            await filterAndSelectLogin(page, DATASET.palewireLogin);
            await expect(hireableBadge).toBeHidden();
            await expect(sponsorCta).toBeVisible();
            await expect(sponsorCta).toHaveAttribute('href', `https://github.com/sponsors/${DATASET.palewireLogin}`);
            await expect(sponsorCta).toHaveAttribute('target', '_blank');
            await expect(sponsorCta).toHaveAttribute('rel', 'noopener noreferrer');
            await expect(sponsorCta).toHaveAttribute('aria-label', `Sponsor @${DATASET.palewireLogin} on GitHub`);

            // 6c. Non-sponsorable, non-hireable contributor -> both hidden
            await filterAndSelectLogin(page, DATASET.firstNeitherLogin);
            await expect(hireableBadge).toBeHidden();
            await expect(sponsorCta).toBeHidden();

            // 7. Light theme verification
            await filterAndSelectLogin(page, DATASET.jasperanLogin);
            await page.getByRole('button', {name: 'Switch to light theme'}).click();

            await expect(page.locator('.neo-theme-neo-light').first()).toBeVisible({timeout: 15000});
            await expect(page.getByRole('button', {name: 'Switch to dark theme'})).toBeVisible({timeout: 15000});
            await page.waitForTimeout(600);
            await expect(hireableBadge).toBeVisible();
            await expect(sponsorCta).toBeVisible();
            await expect(watchlistBtn).toBeVisible();
            await expect(compareBtn).toBeVisible();
            await expectNoDrawerHorizontalOverflow(page);

            // Capture Light Theme Profile screenshot
            await maybeCaptureShot(page, '02b-candidate-light-profile.png');

            // Switch to Search tab in light theme, clear username, activate Sponsorable Only
            await page.getByRole('tab', {name: 'Search'}).click();
            await page.locator('.devindex-controls-container input[name="login"]').fill('');
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.totalCount)}`,
                {timeout: 15000}
            );

            await sponsorCheck.click();
            await expect(sponsorInput).toBeChecked();
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableCount)}`,
                {timeout: 15000}
            );
            await expectNoDrawerHorizontalOverflow(page);
            await page.waitForTimeout(350);

            // Capture Light Theme Search Filters screenshot with Sponsorable Only active
            await maybeCaptureShot(page, '02-candidate-light-controls-and-profile.png');

            expect(consoleErrors, 'zero console.error messages').toEqual([]);
            expect(pageErrors, 'zero pageerror exceptions').toEqual([])
        } finally {
            await context.close()
        }
    });

    test('Sponsorable Only saved view survives reload and restores the exact same rows on apply', async ({browser}) => {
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
            await page.goto('/apps/devindex/');
            await waitForFullDataset(page);

            // Start from clean saved-views storage
            await page.evaluate(() => {
                window.localStorage.removeItem('devindexSavedViews')
            });
            await page.reload();
            const visibleRowsLabel = await waitForFullDataset(page);

            // 1. Open Search drawer and toggle Sponsorable Only
            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();

            const sponsorCheck = page.locator('.devindex-sponsors-filter'),
                  sponsorInput = page.getByLabel('Sponsorable Only');

            await sponsorCheck.click();
            await expect(sponsorInput).toBeChecked();
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableCount)}`,
                {timeout: 15000}
            );

            await expect.poll(async () => (await getVisibleRowLogins(page))[0], {timeout: 15000})
                .toBe(DATASET.topSponsorableLogin.toLowerCase());
            const expectedRows = await getVisibleRowLogins(page);
            expect(expectedRows.length).toBeGreaterThan(3);

            // 2. Save the current view as a named preset
            await page.locator('.devindex-preset-name-field input').fill('Sponsorable View');
            await page.locator('.devindex-save-view-button').click();

            const presetBtn = page.locator('.devindex-preset-apply-button', {hasText: /^Sponsorable View$/});
            await expect(presetBtn).toBeVisible();
            await expect(presetBtn).toHaveAttribute('aria-pressed', 'true');

            // 3. Reload the page -> dataset resets to unfiltered, saved preset persists
            await page.reload();
            const reloadedRowsLabel = await waitForFullDataset(page);

            await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
            await expect(page.getByLabel('Sponsorable Only')).not.toBeChecked();
            await expect(reloadedRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.totalCount)}`,
                {timeout: 15000}
            );

            const reloadedPresetBtn = page.locator('.devindex-preset-apply-button', {hasText: /^Sponsorable View$/});
            await expect(reloadedPresetBtn).toBeVisible({timeout: 10000});

            // 4. Apply the saved preset -> exact same sponsorable rows and count stand there
            await reloadedPresetBtn.click();

            await expect(page.getByLabel('Sponsorable Only')).toBeChecked();
            await expect(reloadedPresetBtn).toHaveAttribute('aria-pressed', 'true');
            await expect(reloadedRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableCount)}`,
                {timeout: 15000}
            );
            await expect.poll(() => getVisibleRowLogins(page), {timeout: 15000}).toEqual(expectedRows);

            expect(consoleErrors, 'zero console.error messages').toEqual([]);
            expect(pageErrors, 'zero pageerror exceptions').toEqual([])
        } finally {
            await context.close()
        }
    })
});
