import {setup} from '../../../setup.mjs';

setup({
    appConfig: {
        name: 'DevIndexOptInCursorReplayTest'
    }
});

import {test, expect} from '@playwright/test';
import fs             from 'fs';
import os             from 'os';
import path           from 'path';
import Neo            from '../../../../../node_modules/neo.mjs/src/Neo.mjs';
import * as core      from '../../../../../node_modules/neo.mjs/src/core/_export.mjs';
import config         from '../../../../../services/config.mjs';
import GitHub         from '../../../../../services/GitHub.mjs';
import OptIn          from '../../../../../services/OptIn.mjs';
import OptOut         from '../../../../../services/OptOut.mjs';
import Storage        from '../../../../../services/Storage.mjs';

const SELECTORS = ['DEVINDEX_PUBLISH_BUCKET', 'DEVINDEX_STORE_TOKEN', 'GITHUB_RUN_ATTEMPT', 'GITHUB_RUN_ID'];

/**
 * Builds a GraphQL stargazers response payload in DESC `STARRED_AT` order.
 * @param {Array<{login: String, starredAt: String}>} stars
 * @returns {Object}
 */
function stargazersPayload(stars) {
    return {
        repository: {
            stargazers: {
                pageInfo: {hasNextPage: false, endCursor: null},
                edges   : stars.map(({login, starredAt}) => ({
                    starredAt,
                    node: {login}
                }))
            }
        }
    }
}

const emptyIssuesPayload = {
    repository: {
        issues: {
            pageInfo: {hasNextPage: false, endCursor: null},
            nodes   : []
        }
    }
};

/**
 * Snapshots all nine working-set members plus the manifest from `dir` into a filename → text map.
 * @param {String} dir
 * @returns {Object<String, String>}
 */
function snapshotWorkingSet(dir) {
    const snapshot     = {},
          manifestFile = path.basename(config.paths.workingSetManifest);

    for (const {file} of Storage.workingSetMembers()) {
        snapshot[file] = fs.readFileSync(path.join(dir, file), 'utf-8')
    }

    snapshot[manifestFile] = fs.readFileSync(path.join(dir, manifestFile), 'utf-8');
    return snapshot
}

/**
 * Builds a valid nine-member store snapshot with computed SHA-256 manifest digests.
 * @param {Object} [overrides={}] Map of member key (`optinSync`, `blocklist`, …) → JSON string
 * @returns {Object<String, String>}
 */
function buildStoreSnapshot(overrides={}) {
    const defaults = {
        allowlist : '[]',
        blocklist : '[]',
        failed    : '{}',
        optinSync : '{"lastCheck":null}',
        optoutSync: '{"lastCheck":null}',
        threshold : '{"tc":1000}',
        tracker   : '{}',
        users     : '{"l":"alice","tc":1500}\n{"l":"other","tc":2000}\n',
        visited   : '[]'
    };

    const files   = {},
          digests = {};

    for (const {file, key} of Storage.workingSetMembers()) {
        const text = overrides[key] ?? defaults[key];
        files[file]  = text;
        digests[key] = Storage.digestOf(text)
    }

    const manifestFile = path.basename(config.paths.workingSetManifest);
    files[manifestFile] = JSON.stringify({digests});
    return files
}

/**
 * @summary Pins the OptIn cursor-replay contract across OptIn, OptOut, and verified Storage hydration.
 *
 * A completed opt-out must survive subsequent runs even when the user's pre-opt-out star remains
 * on `neomjs/devindex-opt-in`. That holds only while `optin-sync.json` advances and is carried
 * forward through verified working-set hydration; pinning the cursor to a stale value causes
 * `OptIn` to replay the older star and remove the user from `blocklist.json`.
 */
test.describe('DevIndex OptIn cursor replay', () => {
    test.describe.configure({mode: 'serial'});

    let originalEnv,
        originalFetch,
        originalPaths,
        originalQuery,
        tempDirs;

    test.beforeEach(async () => {
        await Storage.ready();

        originalEnv   = Object.fromEntries(SELECTORS.map(key => [key, process.env[key]]));
        originalFetch = globalThis.fetch;
        originalPaths = {...config.paths};
        originalQuery = GitHub.query;
        tempDirs      = [];

        SELECTORS.forEach(key => delete process.env[key]);
        delete Storage.hydration
    });

    test.afterEach(() => {
        globalThis.fetch = originalFetch;
        GitHub.query     = originalQuery;

        Object.assign(config.paths, originalPaths);
        SELECTORS.forEach(key => originalEnv[key] === undefined ? delete process.env[key] : process.env[key] = originalEnv[key]);
        delete Storage.hydration;

        for (const dir of tempDirs) {
            fs.rmSync(dir, {force: true, recursive: true})
        }
    });

    /**
     * Points `config.paths` at a fresh empty directory and initializes the 9 working-set files.
     * @returns {Promise<String>}
     */
    async function mountFreshCheckout() {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'devindex-optin-cursor-'));
        tempDirs.push(dir);

        Object.keys(originalPaths).forEach(key => {
            config.paths[key] = path.join(dir, path.basename(originalPaths[key]))
        });

        delete Storage.hydration;
        await Storage.ensureFiles();
        return dir
    }

    /**
     * Installs an authenticated store stub serving `snapshot` from `gs://test-bucket/devindex`.
     * @param {Object<String, String>} snapshot
     * @param {String}                 runId
     */
    function attachStore(snapshot, runId) {
        process.env.DEVINDEX_PUBLISH_BUCKET = 'gs://test-bucket/devindex';
        process.env.DEVINDEX_STORE_TOKEN    = 'test-store-token';
        process.env.GITHUB_RUN_ID           = runId;
        process.env.GITHUB_RUN_ATTEMPT      = '1';

        globalThis.fetch = async (url, options={}) => {
            expect(options.headers?.Authorization).toBe('Bearer test-store-token');

            const file = url.slice(url.lastIndexOf('/') + 1),
                  body = snapshot[file];

            return body === undefined
                ? {ok: false, status: 404, text: async () => ''}
                : {ok: true,  status: 200, text: async () => body}
        }
    }

    /**
     * Routes OptIn / OptOut GraphQL queries to static stargazer lists and empty issue lists.
     * @param {Object} options
     * @param {Array<{login: String, starredAt: String}>} [options.optInStars=[]]
     * @param {Array<{login: String, starredAt: String}>} [options.optOutStars=[]]
     */
    function stubGitHub({optInStars=[], optOutStars=[]}={}) {
        GitHub.query = async (query, variables, retries, label) => {
            if (label === 'OptIn Stars')  return stargazersPayload(optInStars);
            if (label === 'OptOut Stars') return stargazersPayload(optOutStars);
            return emptyIssuesPayload
        }
    }

    test('advanced cursor carried via verified hydration keeps an opted-out user blocklisted despite their older star', async () => {
        const starAt    = '2026-06-01T12:00:00Z',
              optOutAt  = '2026-07-01T12:00:00Z',
              staleAt   = '2026-03-29T09:58:10Z';

        // Run 1: hydrate from initial store, process alice's opt-in star, then alice opts out
        const run1Dir = await mountFreshCheckout();
        attachStore(buildStoreSnapshot({optinSync: JSON.stringify({lastCheck: staleAt})}), '101');
        stubGitHub({
            optInStars : [{login: 'alice', starredAt: starAt}],
            optOutStars: [{login: 'alice', starredAt: optOutAt}]
        });

        await Storage.hydrateWorkingSet();
        await OptIn.run();
        expect(await Storage.getOptInSync()).toEqual({lastCheck: starAt});
        expect((await Storage.getTracker()).map(t => t.login)).toContain('alice');

        await OptOut.run();
        expect((await Storage.getBlocklist()).has('alice')).toBe(true);
        expect((await Storage.getTracker()).map(t => t.login)).not.toContain('alice');
        expect((await Storage.getUsers()).map(u => u.l)).toEqual(['other']);

        // Snapshot Run 1's published working set (all 9 members + manifest)
        const publishedAfterRun1 = snapshotWorkingSet(run1Dir);

        // Run 2: fresh checkout hydrates Run 1's published working set; alice's old star is still present
        await mountFreshCheckout();
        attachStore(publishedAfterRun1, '102');
        stubGitHub({optInStars: [{login: 'alice', starredAt: starAt}]});

        await Storage.hydrateWorkingSet();
        expect(await Storage.getOptInSync()).toEqual({lastCheck: starAt});

        await OptIn.run();

        expect((await Storage.getBlocklist()).has('alice')).toBe(true);
        expect((await Storage.getTracker()).map(t => t.login)).not.toContain('alice');
        expect(await Storage.getOptInSync()).toEqual({lastCheck: starAt})
    });

    test('frozen-cursor control: pinning optin-sync to a stale timestamp replays the old star and reverses the blocklist', async () => {
        const starAt  = '2026-06-01T12:00:00Z',
              staleAt = '2026-03-29T09:58:10Z';

        // Same blocklisted user + same pre-opt-out star, but optin-sync is pinned to the stale March cursor
        await mountFreshCheckout();
        attachStore(buildStoreSnapshot({
            blocklist: JSON.stringify(['alice']),
            optinSync: JSON.stringify({lastCheck: staleAt})
        }), '103');
        stubGitHub({optInStars: [{login: 'alice', starredAt: starAt}]});

        await Storage.hydrateWorkingSet();
        await OptIn.run();

        // Proves the frozen-cursor failure mode directly: a stale cursor removes alice from the blocklist and re-tracks her
        expect((await Storage.getBlocklist()).has('alice')).toBe(false);
        expect((await Storage.getTracker()).map(t => t.login)).toContain('alice')
    });

    test('newer stars advance the cursor while stopping before a blocklisted user whose star predates lastCheck', async () => {
        await mountFreshCheckout();
        attachStore(buildStoreSnapshot({
            blocklist: JSON.stringify(['alice']),
            optinSync: JSON.stringify({lastCheck: '2026-08-01T00:00:00Z'})
        }), '104');
        stubGitHub({
            optInStars: [
                {login: 'bob',   starredAt: '2026-08-15T00:00:00Z'},
                {login: 'alice', starredAt: '2026-06-01T12:00:00Z'}
            ]
        });

        await Storage.hydrateWorkingSet();
        await OptIn.run();

        expect((await Storage.getBlocklist()).has('alice')).toBe(true);
        expect((await Storage.getTracker()).map(t => t.login)).toEqual(['bob']);
        expect(await Storage.getOptInSync()).toEqual({lastCheck: '2026-08-15T00:00:00Z'})
    });

    test('a strictly newer opt-in star after lastCheck still lets a blocklisted user intentionally opt back in', async () => {
        await mountFreshCheckout();
        attachStore(buildStoreSnapshot({
            blocklist: JSON.stringify(['alice']),
            optinSync: JSON.stringify({lastCheck: '2026-06-01T12:00:00Z'})
        }), '105');
        stubGitHub({
            optInStars: [{login: 'alice', starredAt: '2026-08-20T00:00:00Z'}]
        });

        await Storage.hydrateWorkingSet();
        await OptIn.run();

        expect((await Storage.getBlocklist()).has('alice')).toBe(false);
        expect((await Storage.getTracker()).map(t => t.login)).toEqual(['alice']);
        expect(await Storage.getOptInSync()).toEqual({lastCheck: '2026-08-20T00:00:00Z'})
    })
});
