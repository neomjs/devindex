import {test, expect}  from '@playwright/test';
import {createDevIndexDataUrl} from '../../../../buildScripts/devIndexDataUrl.mjs';

test.describe('buildScripts/devIndexDataUrl', () => {
    test('uses only the filename from a Windows destination path', () => {
        const url = createDevIndexDataUrl(
            'https://neomjs.github.io/devindex/',
            'C:\\Dharam Files\\Open Source Contribution\\devindex-issue-197\\apps\\devindex\\resources\\data\\users.jsonl'
        );

        expect(url).toBe('https://neomjs.github.io/devindex/apps/devindex/resources/data/users.jsonl')
    });

    test('uses only the filename from a POSIX destination path', () => {
        const url = createDevIndexDataUrl(
            'https://neomjs.github.io/devindex/',
            '/workspace/devindex/apps/devindex/resources/data/users.jsonl'
        );

        expect(url).toBe('https://neomjs.github.io/devindex/apps/devindex/resources/data/users.jsonl')
    })
});
