import {test, expect} from '@playwright/test';

test.describe('DevIndex search filter reset', () => {
    test.beforeEach(async ({page}) => {
        const users = [{
            b : 'Open source contributor',
            cc: 'US',
            cy: [90],
            fy: 2024,
            h : true,
            l : 'fixture-alice',
            n : 'Alice Example',
            py: [10],
            tc: 100,
            y : [100]
        }, {
            b : 'Software maintainer',
            cc: 'CA',
            cy: [35],
            fy: 2024,
            h : false,
            l : 'fixture-bob',
            n : 'Bob Example',
            py: [5],
            tc: 50,
            y : [50]
        }];

        // Keep this interaction test independent of the full 50k-record dataset and its stream time.
        await page.route('**/apps/devindex/resources/data/users.jsonl', route => route.fulfill({
            body       : users.map(user => JSON.stringify(user)).join('\n') + '\n',
            contentType: 'application/x-ndjson'
        }));

        await page.goto('/apps/devindex/');
        await page.waitForSelector('[role="grid"]', {state: 'visible', timeout: 30000});

        const rowCount = page.getByText(/^Visible Rows:/);

        await expect(rowCount).toHaveText('Visible Rows: 2', {timeout: 30000});
        await page.getByRole('button', {name: 'Toggle Search & Settings panel'}).click();
    });

    test('reset clears all Search filters, preserves Data Mode and restores focus', async ({page}) => {
        const resetButton  = page.getByRole('button', {name: 'Reset filters'}),
              countryField = page.getByRole('combobox', {name: 'Country'}),
              loginField   = page.getByRole('textbox', {name: 'Username'}),
              nameField    = page.getByRole('textbox', {name: 'Fullname'}),
              bioField     = page.getByRole('textbox', {name: 'Bio Search'}),
              hireable     = page.getByRole('checkbox', {name: 'Hireable Only'}),
              automation   = page.getByRole('checkbox', {name: 'Hide Commit Ratio > 90%'}),
              hireableField = page.locator('.neo-checkboxfield').filter({hasText: 'Hireable Only'}),
              automationField = page.locator('.neo-checkboxfield').filter({hasText: 'Hide Commit Ratio > 90%'}),
              publicMode   = page.getByRole('radio', {name: 'Public Contributions'}),
              publicModeField = page.locator('.neo-radiofield').filter({hasText: 'Public Contributions'}),
              rowCount     = page.getByText(/^Visible Rows:/);

        await expect(resetButton).toBeDisabled();
        await expect(rowCount).toHaveAttribute('role', 'status');
        await expect(rowCount).toHaveAttribute('aria-live', 'polite');

        const initialRowCount = await rowCount.innerText();

        const activationSteps = [
            async () => {
                await countryField.fill('United States');
                await page.getByRole('option', {name: 'united states', exact: true}).click()
            },
            () => loginField.fill('no-such-devindex-user'),
            () => nameField.fill('no-such-fullname'),
            () => bioField.fill('no-such-bio'),
            () => hireableField.click(),
            () => automationField.click()
        ];

        for (const activate of activationSteps) {
            await activate();
            await expect(resetButton).toBeEnabled();
            await resetButton.click();
            await expect(resetButton).toBeDisabled();
            await expect(rowCount).toHaveText(initialRowCount)
        }

        await loginField.fill('no-such-devindex-user');
        await nameField.fill('no-such-fullname');
        await bioField.fill('no-such-bio');
        await countryField.fill('United States');
        await page.getByRole('option', {name: 'united states', exact: true}).click();
        await hireableField.click();
        await automationField.click();
        await publicModeField.click();

        await expect(resetButton).toBeEnabled();
        await resetButton.click();

        await expect(loginField).toHaveValue('');
        await expect(nameField).toHaveValue('');
        await expect(bioField).toHaveValue('');
        await expect(countryField).toHaveValue('');
        await expect(hireable).not.toBeChecked();
        await expect(automation).not.toBeChecked();
        await expect(publicMode).toBeChecked();
        await expect(resetButton).toBeDisabled();
        await expect(countryField).toBeFocused();
        await expect(rowCount).toHaveText(initialRowCount);
    });
});
