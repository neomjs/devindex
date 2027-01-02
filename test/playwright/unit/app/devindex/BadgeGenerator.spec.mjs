import {setup} from '../../../setup.mjs';

setup({
    appConfig: {
        name: 'DevIndexBadgeUnitTest'
    }
});

import Neo              from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import                       '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import BadgeDialog      from '../../../../../apps/devindex/view/home/BadgeDialog.mjs';
import BadgeGenerator   from '../../../../../apps/devindex/view/home/BadgeGenerator.mjs';
import Contributors     from '../../../../../apps/devindex/store/Contributors.mjs';
import ProfileContainer from '../../../../../apps/devindex/view/home/ProfileContainer.mjs';
import VDomUtil         from '../../../../../node_modules/neo.mjs/src/util/VDom.mjs';
import {expect, test}   from '@playwright/test';

const sampleContributor = {
    firstYear         : 2020,
    initialRank       : 42,
    login             : 'octocat',
    name              : 'The Octocat',
    rank              : 7,
    totalContributions: 18450,
    y                 : [1200, 3400, 6800, 4250, 2800]
};

/**
 * Verifies basic XML well-formedness: balanced element tags, valid root `<svg>`, and no stray unescaped `<` or `&`.
 * @param {String} svg
 */
function expectWellFormedSvg(svg) {
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg.endsWith('</svg>')).toBe(true);
    expect(svg).not.toMatch(/NaN|Infinity|undefined/);

    // Scan tags and text segments in a single pass: verifies balanced XML elements,
    // no stray `<` inside tags, and no unescaped `&` in text nodes.
    const stack = [];
    let   index = 0;

    while (index < svg.length) {
        const lt = svg.indexOf('<', index);

        if (lt === -1) {
            expect(svg.slice(index)).not.toMatch(/&(?!(?:amp|lt|gt|quot|#39|#\d+|#x[0-9a-fA-F]+);)/);
            break
        }

        expect(svg.slice(index, lt)).not.toMatch(/&(?!(?:amp|lt|gt|quot|#39|#\d+|#x[0-9a-fA-F]+);)/);

        const gt = svg.indexOf('>', lt + 1);
        expect(gt, 'every < tag is closed with >').toBeGreaterThan(lt);

        const inner = svg.slice(lt + 1, gt);
        expect(inner, 'no nested unescaped < inside tag').not.toContain('<');

        const tagMatch = /^(\/?)([a-zA-Z][\w:-]*)(?:[\s\S]*?)(\/?)$/.exec(inner);
        expect(tagMatch, `valid XML tag <${inner.slice(0, 32)}>`).not.toBeNull();

        const [, closingSlash, tagName, selfClosingSlash] = tagMatch;

        if (!selfClosingSlash) {
            if (closingSlash) {
                expect(stack.pop(), `closing tag </${tagName}> matches open tag`).toBe(tagName)
            } else {
                stack.push(tagName)
            }
        }

        index = gt + 1
    }

    expect(stack, 'all XML elements are balanced').toEqual([])
}

test.describe('DevIndex.view.home.BadgeGenerator', () => {
    test('generates valid, self-contained SVG badges in both dark and light themes with zero external dependencies', () => {
        const darkSvg  = BadgeGenerator.generateSvg(sampleContributor, {theme: 'dark',  totalIndexed: 50000}),
              lightSvg = BadgeGenerator.generateSvg(sampleContributor, {theme: 'light', totalIndexed: 50000});

        for (const svg of [darkSvg, lightSvg]) {
            expectWellFormedSvg(svg);

            expect(svg).toContain('The Octocat');
            expect(svg).toContain('@octocat');
            expect(svg).toContain('#42');
            expect(svg).toContain('/ 50,000');
            expect(svg).toContain('18,450');
            expect(svg).toContain('2020–2024');
            expect(svg).toContain('Indexed by DevIndex · Built with Neo.mjs');
            expect(svg).toContain('-apple-system, BlinkMacSystemFont');

            // Strictly zero scripts, event handlers, foreignObject, or remote resources
            expect(svg).not.toMatch(/<script\b/i);
            expect(svg).not.toMatch(/<foreignObject\b/i);
            expect(svg).not.toMatch(/\son[a-z]+\s*=/i);
            expect(svg).not.toMatch(/@import|@font-face/i);

            // Only allowed http(s) URI is the mandatory SVG XML namespace
            const urls = svg.match(/https?:\/\/[^\s"'<>)]+/gi) || [];
            expect(urls).toEqual(['http://www.w3.org/2000/svg'])
        }

        // Distinct dark and light palettes
        expect(darkSvg).not.toBe(lightSvg);
        expect(darkSvg).toContain(BadgeGenerator.themes.dark.bgStart);
        expect(lightSvg).toContain(BadgeGenerator.themes.light.bgStart)
    });

    test('strictly escapes XML characters and strips control characters against adversarial payloads', () => {
        const xssPayload = '"><script>alert(1)</script><svg onload="x">& \' ]]> \u0000\u0007\u001B\u007F';

        const escaped = BadgeGenerator.escapeXml(xssPayload);
        expect(escaped).toBe('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;svg onload=&quot;x&quot;&gt;&amp; &#39; ]]&gt; ');
        expect(escaped).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/);
        expect(BadgeGenerator.escapeXml(null)).toBe('');
        expect(BadgeGenerator.escapeXml(undefined)).toBe('');

        const svg = BadgeGenerator.generateSvg({
            firstYear         : 2021,
            login             : '"><script>alert(1)</script>',
            name              : `Bob & "Alice" ' ]]> \u0000<img src=x onerror=alert(1)>`,
            rank              : 99,
            totalContributions: 5000,
            y                 : [1000, 2000, 2000]
        }, {theme: 'dark'});

        expectWellFormedSvg(svg);
        expect(svg).not.toMatch(/<script\b/i);
        expect(svg).not.toMatch(/<img\b/i);
        expect(svg).not.toMatch(/onerror\s*=/i);
        expect(svg).not.toMatch(/onload\s*=/i);
        expect(svg).not.toContain(']]>');
        expect(svg).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/);

        // Truncating a string packed with XML-special chars must never slice an entity in half
        const heavyEntitySvg = BadgeGenerator.generateSvg({
            login: '&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&&',
            name : '<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<',
            rank : 1,
            y    : [10, 20]
        });

        expectWellFormedSvg(heavyEntitySvg)
    });

    test('normalizes sparkline paths across 0-year, 1-year, all-zero, malformed, and multi-year edge cases without NaN', () => {
        const bounds = {height: 60, padBottom: 5, padTop: 5, width: 200, x: 260, y: 46};

        // Empty / null / missing years
        for (const emptyInput of [null, undefined, []]) {
            const res = BadgeGenerator.buildSparklinePath(emptyInput, bounds);

            expect(res.hasData).toBe(false);
            expect(res.isAllZero).toBe(true);
            expect(res.points).toEqual([]);
            expect(res.areaPath).toBe('');
            expect(res.linePath).toBe('M260,101 L460,101');
            expect(res.linePath).not.toMatch(/NaN|Infinity/);

            const svg = BadgeGenerator.generateSvg({login: 'empty_dev', rank: 100, y: emptyInput});
            expectWellFormedSvg(svg);
            expect(svg).toContain('No yearly activity data')
        }

        // Single non-zero year -> flat horizontal line + centered marker without division by zero
        const single = BadgeGenerator.buildSparklinePath([42], bounds);
        expect(single.hasData).toBe(true);
        expect(single.isAllZero).toBe(false);
        expect(single.points).toHaveLength(1);
        expect(single.points[0]).toEqual({index: 0, value: 42, x: 360, y: 76});
        expect(single.linePath).toBe('M260,76 L460,76');
        expect(single.areaPath).toContain('Z');
        expectWellFormedSvg(BadgeGenerator.generateSvg({firstYear: 2025, login: 'single_yr', rank: 10, y: [42]}));

        // Single zero year
        const singleZero = BadgeGenerator.buildSparklinePath([0], bounds);
        expect(singleZero.hasData).toBe(true);
        expect(singleZero.isAllZero).toBe(true);
        expect(singleZero.areaPath).toBe('');
        expect(singleZero.points[0].y).toBe(101);

        // Multi-year all zeros -> flat baseline without NaN
        const allZeros = BadgeGenerator.buildSparklinePath([0, 0, 0], bounds);
        expect(allZeros.hasData).toBe(true);
        expect(allZeros.isAllZero).toBe(true);
        expect(allZeros.areaPath).toBe('');
        expect(allZeros.peakPoint).toBeNull();
        expect(allZeros.points.map(p => p.y)).toEqual([101, 101, 101]);
        expect(allZeros.linePath).toBe('M260,101 L360,101 L460,101');
        expectWellFormedSvg(BadgeGenerator.generateSvg({firstYear: 2022, login: 'zero_dev', rank: 500, y: [0, 0, 0]}));

        // Multi-year series -> area fill, stroke path, peak and latest markers within bounds
        const multi = BadgeGenerator.buildSparklinePath([100, 500, 1000, 250], bounds);
        expect(multi.hasData).toBe(true);
        expect(multi.isAllZero).toBe(false);
        expect(multi.max).toBe(1000);
        expect(multi.points).toHaveLength(4);
        expect(multi.peakPoint.index).toBe(2);
        expect(multi.peakPoint.y).toBe(51); // topY = 46 + 5
        expect(multi.latestPoint.index).toBe(3);
        expect(multi.areaPath).toMatch(/^M.* Z$/);

        // Malformed / negative / NaN entries are clamped cleanly
        const dirty = BadgeGenerator.buildSparklinePath([-5, NaN, Infinity, '400'], bounds);
        expect(dirty.max).toBe(400);
        expect(dirty.linePath).not.toMatch(/NaN|Infinity/)
    });

    test('produces 100% deterministic byte-identical output across repeated calls and preserves global initialRank from hydrated Contributor records', () => {
        const first  = BadgeGenerator.generateSvg(sampleContributor, {theme: 'dark',  totalIndexed: 50000}),
              second = BadgeGenerator.generateSvg(sampleContributor, {theme: 'dark',  totalIndexed: 50000}),
              light1 = BadgeGenerator.generateSvg(sampleContributor, {theme: 'light', totalIndexed: 50000}),
              light2 = BadgeGenerator.generateSvg(sampleContributor, {theme: 'light', totalIndexed: 50000});

        expect(first).toBe(second);
        expect(light1).toBe(light2);

        // Verify hydrated Contributor records under a country filter still display global initialRank
        const store = Neo.create(Contributors, {autoLoad: false});

        try {
            store.add([
                {cc: 'US', fy: 2021, l: 'leader_us', n: 'Leader US', tc: 9000, y: [3000, 3000, 3000]},
                {cc: 'DE', fy: 2020, l: 'dev_de',    n: 'Dev DE',    tc: 4500, y: [1000, 1500, 2000]}
            ]);

            store.getFilter('countryCode').value = 'DE';
            const devDe = store.get('dev_de');

            expect(devDe.rank).toBe(1);        // contextual country rank
            expect(devDe.initialRank).toBe(2); // global DevIndex rank

            const svg = BadgeGenerator.generateSvg(devDe, {theme: 'dark', totalIndexed: 2});
            expectWellFormedSvg(svg);
            expect(svg).toContain('#2');
            expect(svg).toContain('/ 2');
            expect(svg).toContain('4,500');
            expect(svg).toContain('2020–2022')
        } finally {
            store.destroy()
        }
    });

    test('generates copy-pasteable README Markdown snippets with safe URL encoding', () => {
        const defaultSnippet = BadgeGenerator.generateMarkdownSnippet(sampleContributor);
        expect(defaultSnippet).toBe(
            '[![DevIndex Rank](./devindex-octocat-dark.svg)](https://neomjs.com/dist/production/apps/devindex/index.html#home?user=octocat)'
        );

        const lightSnippet = BadgeGenerator.generateMarkdownSnippet(sampleContributor, {theme: 'light'});
        expect(lightSnippet).toBe(
            '[![DevIndex Rank](./devindex-octocat-light.svg)](https://neomjs.com/dist/production/apps/devindex/index.html#home?user=octocat)'
        );

        const customSnippet = BadgeGenerator.generateMarkdownSnippet(
            {login: 'dev user+special&name'},
            {svgFilename: './assets/my badge (1).svg'}
        );
        expect(customSnippet).toBe(
            '[![DevIndex Rank](./assets/my%20badge%20%281%29.svg)](https://neomjs.com/dist/production/apps/devindex/index.html#home?user=dev%20user%2Bspecial%26name)'
        );

        expect(BadgeGenerator.formatFilename({login: '@@weird/user name!'}, 'light')).toBe('devindex-weird-user-name-light.svg')
    })
});

test.describe('DevIndex.view.home.ProfileContainer & BadgeDialog integration', () => {
    test('ProfileContainer enables Share Badge on record selection and opens BadgeDialog with live theme switching, clipboard copy, fallback, and SVG download', async () => {
        const profile = Neo.create(ProfileContainer, {appName: 'DevIndexBadgeUnitTest'}),
              domAccess = Neo.ns('Neo.main.DomAccess', true),
              prevWrite = domAccess.writeClipboardText,
              prevSelect = domAccess.selectNode,
              prevExec   = domAccess.execCommand,
              prevWorker = Neo.currentWorker;

        const clipboardCalls = [],
              selectCalls    = [],
              execCalls      = [],
              downloadCalls  = [];

        try {
            const badgeBtn = profile.profileContent.getReference('profile-badge-button');

            expect(badgeBtn).toBeTruthy();
            expect(badgeBtn.disabled).toBe(true);

            profile.updateRecord(sampleContributor);
            expect(badgeBtn.disabled).toBe(false);
            expect(badgeBtn.ariaLabel).toContain('@octocat');

            // Clicking Share Badge opens BadgeDialog with the selected contributor
            const dialog = profile.onBadgeButtonClick({component: badgeBtn});
            expect(dialog).toBeInstanceOf(BadgeDialog);
            expect(dialog.badgeTheme).toBe('dark');
            expect(dialog.currentFilename).toBe('devindex-octocat-dark.svg');
            expect(dialog.currentMarkdown).toContain('devindex-octocat-dark.svg');
            expect(dialog.getReference('markdown-field').value).toBe(dialog.currentMarkdown);

            // Preview image uses a sandboxed SVG data URI
            const preview   = dialog.getReference('badge-preview'),
                  imgNode   = VDomUtil.getByFlag(preview.vdom, 'preview-img'),
                  decoded   = decodeURIComponent(imgNode.src.replace('data:image/svg+xml;charset=utf-8,', ''));

            expect(imgNode.src.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
            expectWellFormedSvg(decoded);
            expect(decoded).toContain('#42');

            // Toggle to Light theme updates preview, filename, and Markdown live
            dialog.onThemeToggleChange({value: 'light'});
            expect(dialog.badgeTheme).toBe('light');
            expect(dialog.currentFilename).toBe('devindex-octocat-light.svg');
            expect(dialog.currentMarkdown).toContain('devindex-octocat-light.svg');
            expect(dialog.getReference('markdown-field').value).toBe(dialog.currentMarkdown);
            expect(preview.cls).toContain('is-light-preview');

            // Copy README Markdown via primary clipboard API
            domAccess.writeClipboardText = async payload => {
                clipboardCalls.push(payload);
                return true
            };

            const copied = await dialog.onCopyMarkdownClick();
            expect(copied).toBe(true);
            expect(clipboardCalls).toHaveLength(1);
            expect(clipboardCalls[0].text).toBe(dialog.currentMarkdown);
            expect(dialog.getReference('copy-markdown-button').text).toBe('Copied!');

            // Graceful fallback when clipboard API is unavailable
            domAccess.writeClipboardText = async () => false;
            domAccess.selectNode         = async payload => { selectCalls.push(payload); return payload };
            domAccess.execCommand        = async payload => { execCalls.push(payload); return payload };

            const fallbackCopied = await dialog.onCopyMarkdownClick();
            expect(fallbackCopied).toBe(false);
            expect(selectCalls).toHaveLength(1);
            expect(execCalls).toEqual([{command: 'copy', windowId: dialog.windowId}]);
            expect(dialog.getReference('badge-status').text).toContain('Ctrl/Cmd+C');

            // Download SVG uses Neo.main.addon.FileDownload on demand
            Neo.currentWorker = {
                async getAddon(name) {
                    expect(name).toBe('FileDownload');
                    return {
                        async saveText(payload) {
                            downloadCalls.push(payload);
                            return true
                        }
                    }
                }
            };

            const downloaded = await dialog.onDownloadClick();
            expect(downloaded).toBe(true);
            expect(downloadCalls).toHaveLength(1);
            expect(downloadCalls[0].fileName).toBe('devindex-octocat-light.svg');
            expect(downloadCalls[0].mimeType).toBe('image/svg+xml;charset=utf-8');
            expect(downloadCalls[0].content).toBe(dialog.currentSvg);

            dialog.close(false);
            expect(profile.badgeDialog).toBeNull();

            // Reopening after close constructs a clean second dialog with fresh per-instance headers
            const reopened = profile.onBadgeButtonClick({component: badgeBtn});
            expect(reopened).toBeInstanceOf(BadgeDialog);
            expect(reopened.headers).toHaveLength(2);
            expect(reopened.getReference('badge-theme-toggle')?.items).toHaveLength(2);
            reopened.close(false);
            expect(profile.badgeDialog).toBeNull()
        } finally {
            domAccess.writeClipboardText = prevWrite;
            domAccess.selectNode         = prevSelect;
            domAccess.execCommand        = prevExec;
            Neo.currentWorker            = prevWorker;
            profile.destroy()
        }
    })
});
