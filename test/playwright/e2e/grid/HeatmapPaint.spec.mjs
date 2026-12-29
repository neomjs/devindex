import {test, expect} from '@playwright/test';

const colors = [
    'rgba(14, 233, 175, 0.05)',
    'rgba(14, 233, 175, 0.15)',
    'rgba(14, 233, 175, 0.35)',
    'rgba(14, 233, 175, 0.65)'
];

/**
 * The class on the cell is not evidence that the skin was built or loaded. Read the actual paint
 * in the viewport, including the text/shadow for the selected scheme, and validate the cell's
 * bucket against its displayed value after data-mode changes and row/column recycling.
 * No contributor-identifying data is retained in the assertion or its report.
 */
const readCells = page => page.locator('.neo-grid-row:not(.neo-selected) .neo-heatmap').evaluateAll(cells => cells
    .filter(cell => {
        const rect = cell.getBoundingClientRect();
        return cell.offsetParent !== null && rect.x < innerWidth && rect.right > 0 && rect.y > 100 && rect.bottom < innerHeight - 35
    })
    .map(cell => {
        const style = getComputedStyle(cell);
        return {
            field : cell.dataset.field,
            bucket: Number(cell.className.match(/heatmap-cell-(\d)/)?.[1]),
            value : Number(cell.textContent.trim().replaceAll(',', '') || '0'),
            bg    : style.backgroundColor,
            color : style.color,
            shadow: style.textShadow,
            row   : Number(cell.closest('.neo-grid-row').getAttribute('aria-rowindex'))
        }
    }));

const painted = (cells, scheme, prefix, requireAllBuckets = false) => cells.length > 4 &&
    (!requireAllBuckets || new Set(cells.map(cell => cell.bucket)).size === 4) && cells.every(cell => {
        const bucket = cell.value === 0 ? 0 : cell.value < 100 ? 1 : cell.value < 1000 ? 2 : 3,
              color  = bucket === 0 ? (scheme === 'dark' ? 'rgba(255, 255, 255, 0.5)' : 'rgba(0, 0, 0, 0.5)')
                                   : scheme === 'dark' || bucket === 3 ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)',
              shadow = bucket === 3 || (bucket === 2 && scheme === 'dark');

        return cell.field?.startsWith(prefix) && cell.bucket === bucket && cell.bg === colors[bucket] &&
            cell.color === color && (shadow ? cell.shadow !== 'none' : cell.shadow === 'none')
    });

const checkChrome = async page => {
    await expect.poll(() => page.locator('.devindex-header-toolbar').evaluate(el => getComputedStyle(el).boxShadow)).not.toBe('none');
    const toolbar = page.locator('.devindex-tab-header-toolbar');
    await expect.poll(() => toolbar.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
    await expect.poll(() => toolbar.evaluate(el => getComputedStyle(el).getPropertyValue('--devindex-tab-text-color').trim().length)).toBeGreaterThan(0)
};

const checkPaint = async (page, scheme, prefix, all = false) => {
    // Hover must not mask heatmap paint while reading it.
    await page.mouse.move(10, 30);
    await expect.poll(async () => painted(await readCells(page), scheme, prefix, all), {timeout: 20000}).toBe(true)
};

test('yearly heatmap paints and follows the current mode after grid recycling', async ({page}) => {
    await page.goto('/apps/devindex/');
    await expect(page.locator('[role="grid"]')).toBeVisible({timeout: 30000});
    await expect(page.locator('.neo-grid-row .neo-grid-cell').first()).toBeVisible({timeout: 60000});
    await expect(page.locator('.devindex-stop-stream-button')).toBeHidden({timeout: 60000});

    const body = page.locator('body'),
          themeButton = scheme => page.getByRole('button', {name: `Switch to ${scheme} theme`});

    if (!(await body.getAttribute('class')).includes('neo-theme-neo-dark')) await themeButton('dark').click();
    await expect(body).toHaveClass(/neo-theme-neo-dark/);

    // Scroll via the real DOM scroll surfaces; no App Worker/store internals are mutated.
    await page.locator('.neo-grid-horizontal-scrollbar').evaluate(el => {el.scrollLeft = el.scrollWidth});
    await checkPaint(page, 'dark', 'y', true);
    await checkChrome(page);

    await themeButton('light').click();
    await expect(body).toHaveClass(/neo-theme-neo-light/);
    await checkPaint(page, 'light', 'y', true);
    await checkChrome(page);

    const drawer = page.getByRole('button', {name: 'Toggle Search & Settings panel'});
    for (const [label, prefix] of [['Public Contributions', 'puy'], ['Private Contributions', 'py'], ['Total Commits', 'cy']]) {
        await drawer.click();
        await expect(drawer).toHaveAttribute('aria-expanded', 'true');
        await page.getByText(label, {exact: true}).click();
        await drawer.click();
        await expect(drawer).toHaveAttribute('aria-expanded', 'false');
        await checkPaint(page, 'light', prefix)
    }

    await themeButton('dark').click();
    await expect(body).toHaveClass(/neo-theme-neo-dark/);
    await checkPaint(page, 'dark', 'cy');

    await page.locator('.neo-grid-vertical-scrollbar').evaluate(el => {el.scrollTop = Math.floor(el.scrollHeight * .6)});
    await expect.poll(async () => (await readCells(page))[0]?.row ?? 0, {timeout: 20000}).toBeGreaterThan(1000);
    await checkPaint(page, 'dark', 'cy');

    const visible = await page.locator('.neo-grid-row:not(.neo-selected) .heatmap-cell-2').evaluateAll(cells => cells
        .map(cell => ({field: cell.dataset.field, row: cell.closest('.neo-grid-row').getAttribute('aria-rowindex'), rect: cell.getBoundingClientRect()}))
        .find(cell => cell.rect.x > 200 && cell.rect.right < 1800 && cell.rect.y > 250 && cell.rect.bottom < 900));
    expect(visible).toBeTruthy();
    const cell = page.locator(`.neo-grid-row[aria-rowindex="${visible.row}"] .neo-heatmap[data-field="${visible.field}"]`),
          base = await cell.evaluate(el => getComputedStyle(el).backgroundColor);
    await cell.hover();
    await expect.poll(() => cell.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(base);
    await cell.click();
    const selected = page.locator('.neo-grid-row.neo-selected .neo-heatmap').first();
    await expect(selected).toBeVisible();
    await page.mouse.move(10, 30);
    await expect.poll(async () => selected.evaluate(el => {
        const style = getComputedStyle(el);
        return style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.textShadow === 'none'
    })).toBe(true);
    expect(colors).not.toContain(await selected.evaluate(el => getComputedStyle(el).backgroundColor))
});
