import Neo                        from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import                                 '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import MainContainerStateProvider from '../../../../../apps/devindex/view/learn/MainContainerStateProvider.mjs';
import {expect, test}             from '@playwright/test';

/**
 * @summary Verifies that DevIndex's Learn `contentPath` resolves against `Neo.config.url.base` across every
 * deployment environment (`development`, `dist/esm`, `dist/development`, `dist/production`) without escaping a
 * `/devindex/` mount or climbing into `node_modules/neo.mjs/`.
 */
test.describe('DevIndex.view.learn.MainContainerStateProvider#resolveContentPath', () => {
    for (const {base, basePath, expected, name} of [
        {
            base    : 'http://127.0.0.1:8080/apps/devindex/',
            basePath: '../../',
            expected: 'http://127.0.0.1:8080/learn/',
            name    : 'local development mode at origin root'
        },
        {
            base    : 'https://neomjs.com/devindex/apps/devindex/',
            basePath: '../../',
            expected: 'https://neomjs.com/devindex/learn/',
            name    : 'mounted development mode under /devindex/'
        },
        {
            base    : 'https://neomjs.com/devindex/dist/esm/apps/devindex/',
            basePath: '../../../../',
            expected: 'https://neomjs.com/devindex/learn/',
            name    : 'mounted dist/esm under /devindex/'
        },
        {
            base    : 'https://neomjs.com/devindex/dist/production/',
            basePath: '../../',
            expected: 'https://neomjs.com/devindex/learn/',
            name    : 'mounted bundled production build (<base> at build root)'
        },
        {
            base    : null,
            basePath: '../../',
            expected: '../../learn/',
            name    : 'fallback without Neo.config.url.base'
        }
    ]) {
        test(name, () => {
            expect(MainContainerStateProvider.resolveContentPath({
                basePath,
                url: base ? {base} : null
            })).toBe(expected)
        })
    }
});
