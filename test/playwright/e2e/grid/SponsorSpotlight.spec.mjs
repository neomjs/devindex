import {test, expect}         from '@playwright/test';
import {mkdirSync, readFileSync} from 'node:fs';
import path                     from 'node:path';
import {fileURLToPath}          from 'node:url';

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

    const sponsorable           = records.filter(isSponsorable),
          hireable              = records.filter(isHireable),
          sponsorableAndHire    = records.filter(rec => isSponsorable(rec) && isHireable(rec)),
          sponsorableHireOrg    = records.filter(rec => isSponsorable(rec) && isHireable(rec) && isOrganic(rec)),
          sponsorableDe         = records.filter(rec => isSponsorable(rec) && rec.cc === 'DE'),
          jasperan              = records.find(rec => rec.l === 'jasperan'),
          palewire              = records.find(rec => rec.l === 'palewire'),
          firstNeither          = records.find(rec => !isSponsorable(rec) && !isHireable(rec));

    return {
        firstNeitherLogin         : firstNeither.l,
        hireableCount             : hireable.length,
        jasperanLogin             : jasperan.l,
        palewireLogin             : palewire.l,
        sponsorableAndHireCount   : sponsorableAndHire.length,
        sponsorableCount          : sponsorable.length,
        sponsorableDeCount        : sponsorableDe.length,
        sponsorableHireOrganicCnt : sponsorableHireOrg.length,
        topSponsorableLogin       : sponsorable[0].l,
        totalCount                : records.length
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
 * @summary Filters the grid by username, selects the first visible row, and waits for ProfileContainer to show it.
 * @param {import('@playwright/test').Page} page
 * @param {String} login
 */
async function filterAndSelectLogin(page, login) {
    await page.getByRole('tab', {name: 'Search'}).click();

    const usernameInput = page.locator('.devindex-controls-container input[name="login"]');
    await expect(usernameInput).toBeVisible();
    await usernameInput.fill(login);

    // Wait for the filtered row containing the target login to appear
    const row = page.locator('.devindex-grid-container .neo-grid-row').filter({
        hasText: login
    }).first();
    await expect(row).toBeVisible({timeout: 15000});

    // Click the row to select it, then switch to Profile tab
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

test.describe('DevIndex Sponsorable & Hireable Maintainer Spotlight E2E (#287)', () => {
    test('toggles Spotlight pills with exact users.jsonl counts, syncs checkboxes, composes with country/search, renders Profile CTA & badge across dark and light themes', async ({browser}) => {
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

            const sponsorablePill = page.getByRole('button', {name: 'Sponsorable Maintainers'}),
                  hireablePill    = page.getByRole('button', {name: 'Hireable Contributors'}),
                  organicPill     = page.getByRole('button', {name: 'High-Consistency Organic'}),
                  hireableCheck   = page.getByLabel('Hireable Only'),
                  organicCheck    = page.getByLabel('Hide Commit Ratio > 90%');

            await expect(sponsorablePill).toBeVisible();
            await expect(hireablePill).toBeVisible();
            await expect(organicPill).toBeVisible();
            await expect(sponsorablePill).toHaveAttribute('aria-pressed', 'false');
            await expect(hireablePill).toHaveAttribute('aria-pressed', 'false');
            await expect(organicPill).toHaveAttribute('aria-pressed', 'false');
            await expect(hireableCheck).not.toBeChecked();
            await expect(organicCheck).not.toBeChecked();

            // Verify zero horizontal overflow in Search drawer (dark theme)
            await expectNoDrawerHorizontalOverflow(page);

            // 1. Toggle Sponsorable Maintainers ON -> exact count (8,136) including 0-sponsor maintainers
            await sponsorablePill.click();
            await expect(sponsorablePill).toHaveAttribute('aria-pressed', 'true');
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableCount)}`,
                {timeout: 15000}
            );

            // Verify top-ranked sponsorable maintainer (jasperan, s: 0) is preserved at top of grid
            await expect(page.locator('.devindex-grid-container .neo-grid-row').first()).toContainText(DATASET.topSponsorableLogin);

            // 2. Combine with Hireable Contributors -> exact count (3,147) & syncs Hireable Only checkbox
            await hireablePill.click();
            await expect(hireablePill).toHaveAttribute('aria-pressed', 'true');
            await expect(hireableCheck).toBeChecked();
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableAndHireCount)}`,
                {timeout: 15000}
            );

            // Capture Dark Theme Search Spotlight screenshot with active pills & synced checkbox
            await expect(hireablePill.locator('.neo-button-text')).toHaveCSS('color', 'rgb(255, 255, 255)');
            await page.waitForTimeout(450);
            await maybeCaptureShot(page, 'dark-search-spotlight.png');

            // 3. Combine with High-Consistency Organic -> exact count & syncs Hide Commit Ratio > 90% checkbox
            await organicPill.click();
            await expect(organicPill).toHaveAttribute('aria-pressed', 'true');
            await expect(organicCheck).toBeChecked();
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableHireOrganicCnt)}`,
                {timeout: 15000}
            );

            // 4. Bidirectional sync: uncheck legacy checkboxes -> pills automatically unpress
            await page.locator('.devindex-controls-container .neo-checkbox-value-label', {hasText: 'Hireable Only'}).click();
            await expect(hireablePill).toHaveAttribute('aria-pressed', 'false');
            await expect(hireableCheck).not.toBeChecked();

            await page.locator('.devindex-controls-container .neo-checkbox-value-label', {hasText: 'Hide Commit Ratio > 90%'}).click();
            await expect(organicPill).toHaveAttribute('aria-pressed', 'false');
            await expect(organicCheck).not.toBeChecked();

            // Still have Sponsorable Maintainers active (8,136)
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableCount)}`,
                {timeout: 15000}
            );

            // 5. Compose Sponsorable Maintainers with Country filter (Germany -> DE)
            const countryInput = page.locator('.devindex-controls-container input[name="countryCode"]');
            await countryInput.click();
            await countryInput.fill('Germany');
            await page.locator('.neo-list-item', {hasText: 'Germany'}).first().click();

            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableDeCount)}`,
                {timeout: 15000}
            );

            // Clear Country filter and toggle Sponsorable Maintainers OFF -> full 50,000 restored
            await page.locator('.devindex-controls-container .neo-trigger-clear').first().click();
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableCount)}`,
                {timeout: 15000}
            );

            await sponsorablePill.click();
            await expect(sponsorablePill).toHaveAttribute('aria-pressed', 'false');
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.totalCount)}`,
                {timeout: 15000}
            );

            // 6. Profile CTA & Open-to-Work badge verification on real contributors
            const sponsorCta    = page.locator('.devindex-profile-container a.profile-sponsor-cta'),
                  hireableBadge = page.locator('.devindex-profile-container .profile-hireable-badge');

            // 6a. jasperan (s: 0, h: true) -> BOTH Sponsor CTA AND Open to Work badge visible!
            await filterAndSelectLogin(page, DATASET.jasperanLogin);
            await expect(hireableBadge).toBeVisible();
            await expect(hireableBadge).toContainText('Open to Work');
            await expect(sponsorCta).toBeVisible();
            await expect(sponsorCta).toContainText('Sponsor on GitHub');
            await expect(sponsorCta).toHaveAttribute('href', `https://github.com/sponsors/${DATASET.jasperanLogin}`);
            await expect(sponsorCta).toHaveAttribute('target', '_blank');
            await expect(sponsorCta).toHaveAttribute('rel', 'noopener noreferrer');
            await expect(sponsorCta).toHaveAttribute('aria-label', `Sponsor @${DATASET.jasperanLogin} on GitHub`);
            await expectNoDrawerHorizontalOverflow(page);

            // Capture Dark Theme Profile screenshot (jasperan: Open to Work + Sponsor CTA)
            await maybeCaptureShot(page, 'dark-profile-sponsor-hireable.png');

            // 6b. palewire (s: 2, h: false) -> Sponsor CTA visible, Open to Work badge hidden!
            await filterAndSelectLogin(page, DATASET.palewireLogin);
            await expect(hireableBadge).toBeHidden();
            await expect(sponsorCta).toBeVisible();
            await expect(sponsorCta).toHaveAttribute('href', `https://github.com/sponsors/${DATASET.palewireLogin}`);
            await expect(sponsorCta).toHaveAttribute('target', '_blank');
            await expect(sponsorCta).toHaveAttribute('rel', 'noopener noreferrer');
            await expect(sponsorCta).toHaveAttribute('aria-label', `Sponsor @${DATASET.palewireLogin} on GitHub`);

            // 6c. Non-sponsorable, non-hireable contributor -> BOTH hidden!
            await filterAndSelectLogin(page, DATASET.firstNeitherLogin);
            await expect(hireableBadge).toBeHidden();
            await expect(sponsorCta).toBeHidden();

            // 7. Light theme verification (switch theme via header toggle button)
            await filterAndSelectLogin(page, DATASET.jasperanLogin);
            await page.getByRole('button', {name: 'Switch to light theme'}).click();

            // Wait for light theme class and View Transition wipe to settle completely
            await expect(page.locator('.neo-theme-neo-light').first()).toBeVisible({timeout: 15000});
            await expect(page.getByRole('button', {name: 'Switch to dark theme'})).toBeVisible({timeout: 15000});
            await page.waitForTimeout(600);
            await expect(hireableBadge).toBeVisible();
            await expect(sponsorCta).toBeVisible();
            await expectNoDrawerHorizontalOverflow(page);

            // Capture Light Theme Profile screenshot
            await maybeCaptureShot(page, 'light-profile-sponsor-hireable.png');

            // Switch to Search tab in light theme, clear username, activate Sponsorable + Hireable pills
            await page.getByRole('tab', {name: 'Search'}).click();
            await page.locator('.devindex-controls-container input[name="login"]').fill('');
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.totalCount)}`,
                {timeout: 15000}
            );

            await sponsorablePill.click();
            await hireablePill.click();
            await expect(visibleRowsLabel).toHaveText(
                `Visible Rows: ${NUMBER_FORMATTER.format(DATASET.sponsorableAndHireCount)}`,
                {timeout: 15000}
            );
            // Pressed pill label must stay crisp white even while hovered in light theme
            await expect(hireablePill.locator('.neo-button-text')).toHaveCSS('color', 'rgb(255, 255, 255)');
            await expect(sponsorablePill.locator('.neo-button-text')).toHaveCSS('color', 'rgb(255, 255, 255)');
            await expectNoDrawerHorizontalOverflow(page);
            await page.waitForTimeout(450);

            // Capture Light Theme Search Spotlight screenshot
            await maybeCaptureShot(page, 'light-search-spotlight.png');

            expect(consoleErrors, 'zero console.error messages').toEqual([]);
            expect(pageErrors, 'zero pageerror exceptions').toEqual([])
        } finally {
            await context.close()
        }
    })
});
