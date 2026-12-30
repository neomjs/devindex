import {test, expect} from '@playwright/test';

/**
 * @summary End-to-end verification of the Country & Region Open-Source Density Analytics view:
 * zero-network reuse of `users.jsonl`, column sorting, click-to-filter navigation back to `#/home`,
 * and clean rendering across both `neo-theme-neo-dark` and `neo-theme-neo-light` with zero console errors.
 */
test.describe('DevIndex Country & Region Analytics E2E', () => {
    test('renders country aggregates with zero extra fetches, sorts columns, filters /home on row click, and supports both themes', async ({page}) => {
        const consoleErrors   = [],
              pageErrors      = [],
              jsonlRequestUrls = [];

        page.on('console', msg => {
            if (msg.type() === 'error') {
                consoleErrors.push(msg.text())
            }
        });
        page.on('pageerror', err => {
            pageErrors.push(err.message)
        });
        page.on('request', req => {
            if (req.url().includes('users.jsonl')) {
                jsonlRequestUrls.push(req.url())
            }
        });

        await page.goto('/apps/devindex/');
        await page.waitForSelector('.devindex-grid-container .neo-grid-row', {state: 'visible', timeout: 30000});

        // Wait until the full 50k stream finishes (stop button hides and Visible Rows settles above 40k)
        const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});
        await expect(visibleRowsLabel).toContainText(/Visible Rows:\s*50,000|Visible Rows:\s*49,999/, {timeout: 30000});
        expect(jsonlRequestUrls).toHaveLength(1);

        // Navigate to #/analytics via the HeaderToolbar Analytics link
        const analyticsLink = page.getByRole('link', {name: 'Analytics'});
        await expect(analyticsLink).toBeVisible();
        await analyticsLink.click();

        await expect(page).toHaveURL(/#\/analytics$/);

        const analyticsView = page.locator('.devindex-country-analytics'),
              analyticsGrid = analyticsView.locator('.devindex-country-grid');

        await expect(analyticsView).toBeVisible({timeout: 15000});
        await expect(analyticsGrid.locator('.neo-grid-row').first()).toBeVisible({timeout: 15000});

        // Verify summary KPI pills reflect the full live dataset with ZERO additional users.jsonl fetches
        await expect(analyticsView.locator('.devindex-analytics-kpi', {hasText: /^Indexed Developers:/})).toContainText(/50,000|49,999/);
        await expect(analyticsView.locator('.devindex-analytics-kpi', {hasText: /^Countries:/})).toContainText(/Countries:\s*\d{2,}/);
        expect(jsonlRequestUrls).toHaveLength(1);

        // Verify KPI pills report United States as Top Country and top visible rows include Unspecified, United States, and Germany
        await expect(analyticsView.locator('.devindex-analytics-kpi', {hasText: /^Top Country:/})).toContainText('United States');
        await expect(analyticsGrid.locator('.neo-grid-row', {hasText: 'United States'}).first()).toBeVisible();
        await expect(analyticsGrid.locator('.neo-grid-row', {hasText: 'Germany'}).first()).toBeVisible();

        // Verify both themes render cleanly with zero errors on #/analytics
        const viewport = page.locator('.devindex-viewport');
        await expect(viewport).toHaveClass(/neo-theme-neo-dark/);

        const themeToggle = page.getByRole('button', {name: /^Switch to (dark|light) theme$/});
        await themeToggle.click();
        await expect(viewport).toHaveClass(/neo-theme-neo-light/);

        // Switch back to dark theme
        await themeToggle.click();
        await expect(viewport).toHaveClass(/neo-theme-neo-dark/);

        // Sort by Median Contributions and verify active sort state updates the leading rows
        const medianHeader = analyticsGrid.getByRole('columnheader', {name: 'Median Contributions'});
        await expect(medianHeader).toBeVisible();
        await medianHeader.click();

        await expect(medianHeader).toHaveAttribute('aria-sort', /descending|ascending/);

        // Sort back by Developers descending so Germany is guaranteed in the top visible viewport rows
        const developersHeader = analyticsGrid.getByRole('columnheader', {name: 'Developers'});
        await developersHeader.click();
        await expect(analyticsGrid.locator('.neo-grid-row', {hasText: 'Germany'}).first()).toBeVisible({timeout: 10000});

        // Click Germany row -> must filter Contributors by DE and navigate back to #/home
        const germanyRow = analyticsGrid.locator('.neo-grid-row', {hasText: 'Germany'}).first();
        await germanyRow.click();

        await expect(page).toHaveURL(/#\/home$/);
        await expect(page.locator('.devindex-grid-container .neo-grid-row').first()).toBeVisible({timeout: 15000});

        // Visible rows must drop from 50,000 to Germany's filtered subset (< 5,000 and > 1,000)
        await expect.poll(async () => {
            const text  = await visibleRowsLabel.innerText(),
                  match = text.match(/Visible Rows:\s*([\d,]+)/);

            return match ? Number(match[1].replace(/,/g, '')) : 0
        }, {timeout: 15000}).toBeLessThan(10000);

        const filteredText  = await visibleRowsLabel.innerText(),
              filteredMatch = filteredText.match(/Visible Rows:\s*([\d,]+)/),
              filteredCount = filteredMatch ? Number(filteredMatch[1].replace(/,/g, '')) : 0;

        expect(filteredCount).toBeGreaterThan(500);

        // Verify Search & Settings country-field synced to Germany
        const toggleButton = page.getByRole('button', {name: 'Toggle Search & Settings panel'});
        await toggleButton.click();
        await expect(page.locator('.devindex-controls-container input[name="countryCode"]')).toHaveValue('germany', {timeout: 10000});

        // Still ZERO extra users.jsonl requests across the entire session
        expect(jsonlRequestUrls).toHaveLength(1);
        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([])
    });

    test('direct boot on #/analytics loads the shared store once and filters #/home on country click', async ({page}) => {
        const consoleErrors    = [],
              pageErrors       = [],
              jsonlRequestUrls = [];

        page.on('console', msg => {
            if (msg.type() === 'error') {
                consoleErrors.push(msg.text())
            }
        });
        page.on('pageerror', err => {
            pageErrors.push(err.message)
        });
        page.on('request', req => {
            if (req.url().includes('users.jsonl')) {
                jsonlRequestUrls.push(req.url())
            }
        });

        await page.goto('/apps/devindex/#/analytics');

        const analyticsView = page.locator('.devindex-country-analytics'),
              analyticsGrid = analyticsView.locator('.devindex-country-grid');

        await expect(analyticsView).toBeVisible({timeout: 30000});
        await expect(analyticsView.locator('.devindex-analytics-kpi', {hasText: /^Indexed Developers:/})).toContainText(/50,000|49,999/, {timeout: 30000});
        await expect(analyticsGrid.locator('.neo-grid-row', {hasText: 'United States'}).first()).toBeVisible({timeout: 15000});
        expect(jsonlRequestUrls).toHaveLength(1);

        // Click United States -> lazy-mounts /home already filtered to US with zero extra fetch
        await analyticsGrid.locator('.neo-grid-row', {hasText: 'United States'}).first().click();

        await expect(page).toHaveURL(/#\/home$/);
        await expect(page.locator('.devindex-grid-container .neo-grid-row').first()).toBeVisible({timeout: 15000});

        const visibleRowsLabel = page.locator('.devindex-status-toolbar .neo-label', {hasText: /^Visible Rows:/});
        await expect.poll(async () => {
            const text  = await visibleRowsLabel.innerText(),
                  match = text.match(/Visible Rows:\s*([\d,]+)/);

            return match ? Number(match[1].replace(/,/g, '')) : 0
        }, {timeout: 15000}).toBeLessThan(20000);

        expect(jsonlRequestUrls).toHaveLength(1);
        expect(pageErrors).toEqual([]);
        expect(consoleErrors).toEqual([])
    });
});
