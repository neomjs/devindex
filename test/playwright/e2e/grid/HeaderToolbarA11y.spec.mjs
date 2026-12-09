import {test, expect} from '@playwright/test';

/**
 * @summary The four icon-only header controls expose accessible names, and the drawer toggle exposes
 * its expanded state.
 *
 * Their hover tooltips are not projected onto `aria-label`, so without an explicit `ariaLabel` each
 * one reached the accessibility tree as an unnamed button or link.
 */
test.describe('DevIndex header toolbar accessibility', () => {
    test.beforeEach(async ({page}) => {
        await page.goto('/apps/devindex/');
        await page.waitForSelector('[role="grid"]', {state: 'visible', timeout: 30000});
    });

    test('every icon-only header control has an accessible name', async ({page}) => {
        await expect(page.getByRole('button', {name: /^Switch to (dark|light) theme$/})).toBeVisible();
        await expect(page.getByRole('link',   {name: 'GitHub repository'})).toBeVisible();
        await expect(page.getByRole('link',   {name: 'Join Discord'})).toBeVisible();
        await expect(page.getByRole('button', {name: 'Toggle Search & Settings panel'})).toBeVisible();
    });

    test('the theme button names the action it will take', async ({page}) => {
        const themeButton = page.getByRole('button', {name: /^Switch to (dark|light) theme$/}),
              before      = await themeButton.getAttribute('aria-label'),
              after       = before === 'Switch to dark theme' ? 'Switch to light theme' : 'Switch to dark theme';

        await themeButton.click();
        await expect(page.getByRole('button', {name: after})).toBeVisible();

        await page.getByRole('button', {name: after}).click();
        await expect(page.getByRole('button', {name: before})).toBeVisible();
    });

    test('the Search & Settings toggle reflects aria-expanded', async ({page}) => {
        const toggle = page.getByRole('button', {name: 'Toggle Search & Settings panel'});

        await expect(toggle).toHaveAttribute('aria-expanded', 'false');

        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true');

        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    });
});
