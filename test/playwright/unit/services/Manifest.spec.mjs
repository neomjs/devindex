import {setup} from '../../setup.mjs';

const appName = 'DevIndexManifestTest';

setup({
    appConfig: {
        name: appName
    }
});

import {test, expect}  from '@playwright/test';
import {createHash}    from 'crypto';
import fs              from 'fs';
import os              from 'os';
import path            from 'path';
import {spawnSync}     from 'child_process';
import {fileURLToPath} from 'url';
import Neo             from '../../../../node_modules/neo.mjs/src/Neo.mjs';
import * as core       from '../../../../node_modules/neo.mjs/src/core/_export.mjs';
import config          from '../../../../services/config.mjs';
import Storage         from '../../../../services/Storage.mjs';
import {buildManifest} from '../../../../services/manifest.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

const USERS = [
    {l: 'zoe', tc: 2400},
    {l: 'José', tc: 1900},
    {l: 'ada', tc: 2200}
];

/**
 * @summary The public manifest: exact UTF-8 bytes, snapshot-derived rank cutoff, and every writer path.
 */
test.describe('DevIndex public manifest', () => {
    test.describe.configure({mode: 'serial'});

    let scratchRoot, originals;

    test.beforeEach(() => {
        scratchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devindex-manifest-'));
        originals   = {
            hydrateWorkingSet: Storage.hydrateWorkingSet,
            paths            : {...config.paths},
            github           : {...config.github}
        };

        for (const key of ['users', 'manifest', 'allowlist', 'threshold', 'tracker', 'failed', 'visited', 'blocklist', 'optinSync', 'optoutSync']) {
            config.paths[key] = path.join(scratchRoot, path.basename(config.paths[key]))
        }

        Storage.hydrateWorkingSet = async () => {};
        process.env.DEVINDEX_ALLOW_EMPTY_INDEX = '1'
    });

    test.afterEach(() => {
        Storage.hydrateWorkingSet = originals.hydrateWorkingSet;
        Object.assign(config.paths, originals.paths);
        Object.assign(config.github, originals.github);
        delete process.env.DEVINDEX_ALLOW_EMPTY_INDEX;
        fs.rmSync(scratchRoot, {recursive: true, force: true})
    });

    test('buildManifest derives digest, UTF-8 byte length, count and cutoff from the written bytes', () => {
        const
            data     = USERS.map(u => JSON.stringify(u)).join('\n') + '\n',
            manifest = buildManifest(data, {generatedAt: '2026-12-28T00:00:00.000Z', maxUsers: 2});

        expect(manifest).toEqual({
            schemaVersion: 1,
            generatedAt  : '2026-12-28T00:00:00.000Z',
            sha256       : createHash('sha256').update(data, 'utf-8').digest('hex'),
            byteLength   : Buffer.byteLength(data, 'utf-8'),
            userCount    : 3,
            rankCutoffTc : 2200
        });

        // Non-ASCII login: UTF-8 bytes exceed JS string length, and the digest is deterministic.
        expect(manifest.byteLength).toBeGreaterThan(data.length);
        expect(buildManifest(data, {maxUsers: 2}).sha256).toBe(manifest.sha256);
        expect(buildManifest(data, {maxUsers: 2}).byteLength).toBe(manifest.byteLength)
    });

    test('rankCutoffTc is null below capacity and the maxUsers-th sorted tc at capacity', () => {
        const data = USERS.map(u => JSON.stringify(u)).join('\n') + '\n';

        expect(buildManifest(data, {maxUsers: 4}).rankCutoffTc).toBeNull();
        expect(buildManifest(data, {maxUsers: 3}).rankCutoffTc).toBe(1900);
        expect(buildManifest(data, {maxUsers: 2}).rankCutoffTc).toBe(2200);
        expect(buildManifest(data, {maxUsers: 1}).rankCutoffTc).toBe(2400)
    });

    test('updateUsers and deleteUsers atomically emit a manifest matching the written users.jsonl', async () => {
        config.github.maxUsers = 2;
        fs.writeFileSync(config.paths.allowlist, '[]');
        fs.writeFileSync(config.paths.threshold, JSON.stringify({tc: 1000}));

        await Storage.updateUsers(USERS);

        const
            written  = fs.readFileSync(config.paths.users, 'utf-8'),
            manifest = JSON.parse(fs.readFileSync(config.paths.manifest, 'utf-8'));

        expect(manifest).toMatchObject({
            schemaVersion: 1,
            sha256       : createHash('sha256').update(written, 'utf-8').digest('hex'),
            byteLength   : Buffer.byteLength(written, 'utf-8'),
            userCount    : 2,
            rankCutoffTc : 2200
        });
        expect(manifest.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

        await Storage.deleteUsers(['zoe']);

        const
            after    = fs.readFileSync(config.paths.users, 'utf-8'),
            manifest2 = JSON.parse(fs.readFileSync(config.paths.manifest, 'utf-8'));

        expect(manifest2).toMatchObject({
            sha256       : createHash('sha256').update(after, 'utf-8').digest('hex'),
            byteLength   : Buffer.byteLength(after, 'utf-8'),
            userCount    : 1,
            rankCutoffTc : null
        })
    });

    test('fetchAndAdoptWorkingSet emits the manifest from the adopted bytes, and a rejected set leaves the pair intact', async () => {
        const originalFetch = globalThis.fetch;

        try {
            const
                usersText = USERS.map(u => JSON.stringify(u)).join('\n') + '\n',
                members   = Storage.workingSetMembers(),
                bodies    = Object.fromEntries(members.map(({file}) => [file, file === 'users.jsonl' ? usersText : '{}'])),
                digests   = Object.fromEntries(members.map(({key, file}) => [key, Storage.digestOf(bodies[file])]));

            globalThis.fetch = async url => {
                const file = url.slice(url.lastIndexOf('/') + 1);

                if (file === 'working-set-manifest.json') {
                    return {ok: true, status: 200, text: async () => JSON.stringify({digests})}
                }

                return {ok: true, status: 200, text: async () => bodies[file]}
            };

            await Storage.fetchAndAdoptWorkingSet();

            const manifest = JSON.parse(fs.readFileSync(config.paths.manifest, 'utf-8'));

            expect(manifest).toMatchObject({
                sha256       : createHash('sha256').update(usersText, 'utf-8').digest('hex'),
                byteLength   : Buffer.byteLength(usersText, 'utf-8'),
                userCount    : 3,
                rankCutoffTc : null
            });

            const previousUsers = fs.readFileSync(config.paths.users, 'utf-8'),
                  previousManifest = fs.readFileSync(config.paths.manifest, 'utf-8');

            globalThis.fetch = async url => {
                const file = url.slice(url.lastIndexOf('/') + 1);

                if (file === 'working-set-manifest.json') {
                    return {ok: true, status: 200, text: async () => JSON.stringify({digests})}
                }

                return file === 'users.jsonl'
                    ? {ok: false, status: 503, text: async () => ''}
                    : {ok: true, status: 200, text: async () => bodies[file]}
            };

            await Storage.fetchAndAdoptWorkingSet();

            expect(fs.readFileSync(config.paths.users, 'utf-8')).toBe(previousUsers);
            expect(fs.readFileSync(config.paths.manifest, 'utf-8')).toBe(previousManifest)
        } finally {
            globalThis.fetch = originalFetch
        }
    });

    test('pullDevIndexData writes the pair on success and preserves it on HTTP 503', () => {
        const
            dir      = fs.mkdtempSync(path.join(os.tmpdir(), 'devindex-pull-')),
            dataDir  = path.join(dir, 'data'),
            usersText = USERS.map(u => JSON.stringify(u)).join('\n') + '\n',
            preload  = path.join(dir, 'preload.mjs');

        fs.mkdirSync(dataDir);
        fs.writeFileSync(preload, `
import Neo       from '${REPO_ROOT}/node_modules/neo.mjs/src/Neo.mjs';
import * as core from '${REPO_ROOT}/node_modules/neo.mjs/src/core/_export.mjs';
import path      from 'path';

const {default: config} = await import('${REPO_ROOT}/services/config.mjs');

Object.keys(config.paths).forEach(key => {
    config.paths[key] = path.join(process.env.DEVINDEX_TEST_DATA_DIR, path.basename(config.paths[key]))
});

globalThis.fetch = async () => {
    const status = Number(process.env.DEVINDEX_TEST_STATUS || 200);
    return {
        ok    : status >= 200 && status < 300,
        status,
        arrayBuffer: async () => new TextEncoder().encode(process.env.DEVINDEX_TEST_BODY || '').buffer
    }
};
`);

        const run = status => spawnSync(process.execPath, ['--import', preload, path.join(REPO_ROOT, 'buildScripts/pullDevIndexData.mjs')], {
            cwd     : REPO_ROOT,
            encoding: 'utf-8',
            timeout : 60_000,
            env     : {
                ...process.env,
                CI                     : '',
                DEVINDEX_SKIP_DATA_PULL: '',
                DEVINDEX_TEST_BODY     : usersText,
                DEVINDEX_TEST_DATA_DIR : dataDir,
                DEVINDEX_TEST_STATUS   : String(status)
            }
        });

        try {
            const ok = run(200);

            expect(ok.status, ok.stderr).toBe(0);

            const
                manifest = JSON.parse(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf-8')),
                written  = fs.readFileSync(path.join(dataDir, 'users.jsonl'), 'utf-8');

            expect(manifest).toMatchObject({
                schemaVersion: 1,
                sha256       : createHash('sha256').update(written, 'utf-8').digest('hex'),
                byteLength   : Buffer.byteLength(written, 'utf-8'),
                userCount    : 3,
                rankCutoffTc : null
            });

            const previousManifest = fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf-8');
            const failed = run(503);

            expect(failed.status, failed.stderr).toBe(0);
            expect(fs.readFileSync(path.join(dataDir, 'users.jsonl'), 'utf-8')).toBe(written);
            expect(fs.readFileSync(path.join(dataDir, 'manifest.json'), 'utf-8')).toBe(previousManifest)
        } finally {
            fs.rmSync(dir, {recursive: true, force: true})
        }
    })
});
