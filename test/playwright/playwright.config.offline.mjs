import {defineConfig} from '@playwright/test';
import path           from 'path';
import {fileURLToPath} from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * @summary The assembled offline-bookmark suite. It launches its own persistent Chromium profile per test against a
 * loopback server with `Cache-Control: no-store`, so it needs no webServer and no development app. Build the site
 * first: `npm run build-all -- -l no -p no`. Run it with `npm run test-offline`.
 */
export default defineConfig({
    testDir      : path.join(__dirname, 'e2e/offline'),
    outputDir    : path.join(__dirname, 'test-results/offline'),
    fullyParallel: false,
    workers      : 1,
    forbidOnly   : !!process.env.CI,
    retries      : 0,
    timeout      : 180000,
    reporter     : [['list']]
});
