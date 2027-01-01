import {test, expect}                                from '@playwright/test';
import fs                                            from 'fs';
import os                                            from 'os';
import path                                          from 'path';
import {fileURLToPath}                               from 'url';
import {CHILD_ENTRIES, ENTRIES, SHELL_ADDON, SHELL_MANIFEST, SHELL_WORKER, SITE_DATA, assembleSite, entryPage} from '../../../../buildScripts/assemblePagesSite.mjs';

const
    BUNDLED   = ['dist/development', 'dist/production'],
    ENTRY     = '<!doctype html><html><head><meta charset="UTF-8"><link rel="icon" href="./resources/images/neo_logo_favicon.svg"></head><body><script src="../../src/MicroLoader.mjs" type="module"></script></body></html>',
    REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

/**
 * @summary A minimal workspace after `build-all`, as `assembleSite` reads it.
 * @param {String|null} users The contributor index, or `null` for none
 * @returns {Object} The `assembleSite` options, pointing into a fresh temp directory
 */
function fixture(users) {
    const
        root      = fs.mkdtempSync(path.join(os.tmpdir(), 'devindex-pages-')),
        writeFile = (relPath, content) => {
            const full = path.join(root, relPath);

            fs.mkdirSync(path.dirname(full), {recursive: true});
            fs.writeFileSync(full, content)
        };

    const configs = {
        development       : {appPath: '../../apps/devindex/app.mjs', basePath: '../../', environment: 'development', mainPath: '../node_modules/neo.mjs/src/Main.mjs', workerBasePath: '../../node_modules/neo.mjs/src/worker/'},
        'dist/development': {appPath: 'apps/devindex/app.mjs', basePath: '../../../../', environment: 'dist/development', mainPath: '../main.js', workerBasePath: '../../'},
        'dist/esm'        : {appPath: 'apps/devindex/app.mjs', basePath: '../../../../', environment: 'dist/esm', mainPath: './Main.mjs', workerBasePath: '../../src/worker/'},
        'dist/production' : {appPath: 'apps/devindex/app.mjs', basePath: '../../../../', buildId: 'test-build', environment: 'dist/production', mainPath: '../main.js', mainThreadAddons: ['DragDrop', 'Stylesheet'], workerBasePath: '../../'}
    };

    const childConfigs = {
        development       : {appPath: '../../apps/devindex/childapps/inspector/app.mjs', basePath: '../../../../', environment: 'development', mainPath: '../node_modules/neo.mjs/src/Main.mjs', useSharedWorkers: true, workerBasePath: '../../../../node_modules/neo.mjs/src/worker/'},
        'dist/development': {appPath: 'apps/devindex/childapps/inspector/app.mjs', basePath: '../../../../../../', environment: 'dist/development', mainPath: '../main.js', useSharedWorkers: true, workerBasePath: '../../../../'},
        'dist/esm'        : {appPath: 'apps/devindex/childapps/inspector/app.mjs', basePath: '../../../../../../', environment: 'dist/esm', mainPath: './Main.mjs', useSharedWorkers: true, workerBasePath: '../../../../src/worker/'},
        'dist/production' : {appPath: 'apps/devindex/childapps/inspector/app.mjs', basePath: '../../../../../../', mainPath: '../main.js', useSharedWorkers: true, workerBasePath: '../../../../'}
    };

    for (const [build, entry] of Object.entries(ENTRIES)) {
        writeFile(`${entry}index.html`, ENTRY);
        writeFile(`${entry}neo-config.json`, JSON.stringify(configs[build]));

        for (const child of CHILD_ENTRIES) {
            writeFile(`${entry}${child}index.html`, '<!doctype html><html><head><meta charset="UTF-8"></head><body><script src="../../../../src/MicroLoader.mjs" type="module"></script></body></html>');
            writeFile(`${entry}${child}neo-config.json`, JSON.stringify(childConfigs[build]))
        }
    }

    writeFile('src/MicroLoader.mjs', 'export {}');
    writeFile('dist/production/serviceworker.js', 'self.oninstall = () => {}');
    writeFile('dist/production/appworker.js', 'export {}');
    writeFile('dist/production/main.js', 'export {}');
    writeFile('dist/highlight/highlight.custom.min.js', '');
    writeFile('learn/tree.json', '{"data":[]}');
    writeFile('resources/images/logo.svg', '<svg/>');
    writeFile('resources/theme-map.json', '{}');
    writeFile('node_modules/neo.mjs/src/Main.mjs', 'export {}');
    writeFile('node_modules/neo.mjs/dist/marked.mjs', 'export {}');
    writeFile('node_modules/neo.mjs/dist/mermaid.mjs', 'export default {}');
    writeFile('node_modules/@fortawesome/fontawesome-free/css/all.min.css', '');
    writeFile('node_modules/@fortawesome/fontawesome-free/webfonts/fa-solid.woff2', '');

    users !== null && fs.writeFileSync(path.join(root, 'users.jsonl'), users);

    return {
        dataFile  : path.join(root, 'users.jsonl'),
        out       : path.join(root, '_site'),
        publicBase: 'https://example.test/devindex/',
        receipt   : {commit: 'abc123'},
        root
    }
}

/**
 * The Pages site's assembly: bundled builds reach the mount via `<base>`, `dist/esm` and `development` keep their
 * built/source entries with `isGitHubPages: true` and shared runtime/FontAwesome/highlight assets, production's
 * entry also serves the site root, and a site without contributors or a required asset is refused before writing.
 */
test.describe('buildScripts/assemblePagesSite', () => {
    for (const [label, users] of [['missing', null], ['empty', ''], ['blank lines only', '\n\n']]) {
        test(`a ${label} contributor index refuses the site and writes nothing`, () => {
            const options = fixture(users);

            expect(() => assembleSite(options)).toThrow(/missing or empty/);
            expect(fs.existsSync(options.out)).toBe(false)
        })
    }

    test('every environment reaches the mount cleanly, and the receipt names all four entries and data it shipped', () => {
        const
            options = fixture('{"l":"a"}\n{"l":"b"}\n'),
            receipt = assembleSite(options),
            {out}   = options,
            page    = file => fs.readFileSync(path.join(out, file), 'utf-8'),
            root    = page('index.html');

        expect(root).toContain('<head><base href="./dist/production/">');
        expect(root).toContain('src="src/MicroLoader.mjs"');
        expect(root).toContain('href="apps/devindex/resources/images/neo_logo_favicon.svg"');
        expect(root).toContain('window.location.hash = target.getAttribute(\'href\')');

        for (const build of BUNDLED) {
            const
                entry  = ENTRIES[build],
                config = JSON.parse(page(`${build}/neo-config.json`));

            expect(page(`${entry}index.html`)).toContain('<head><base href="../../">');
            expect(config).toMatchObject({appPath: 'apps/devindex/app.mjs', basePath: '../../', isGitHubPages: true, mainPath: '../main.js', workerBasePath: './'});

            // The page's base is the build's directory, where its workers run: `basePath` names the mount from both
            expect(new URL(config.basePath, new URL(`${build}/`, receipt.publicBase)).href).toBe(receipt.publicBase);
            expect(receipt.entries[build]).toBe(new URL(entry, receipt.publicBase).href)
        }

        // dist/esm and development keep index.html as built (no <base>) and set isGitHubPages: true in their entry config
        for (const [build, expectedBasePath] of [['dist/esm', '../../../../'], ['development', '../../']]) {
            const
                entry  = ENTRIES[build],
                config = JSON.parse(page(`${entry}neo-config.json`));

            expect(page(`${entry}index.html`)).toBe(ENTRY);
            expect(config).toMatchObject({basePath: expectedBasePath, isGitHubPages: true});
            expect(new URL(config.basePath, new URL(entry, receipt.publicBase)).href).toBe(receipt.publicBase);
            expect(receipt.entries[build]).toBe(new URL(entry, receipt.publicBase).href)
        }

        // Every shipped childapp config gets isGitHubPages: true and resolves to the same mount and SharedWorker URL as its parent entry
        for (const [build, entry] of Object.entries(ENTRIES)) {
            const
                parentConfig     = JSON.parse(page(BUNDLED.includes(build) ? `${build}/neo-config.json` : `${entry}neo-config.json`)),
                parentBaseUrl    = new URL(BUNDLED.includes(build) ? `${build}/` : entry, receipt.publicBase),
                parentWorkerBase = new URL(parentConfig.workerBasePath, parentBaseUrl).href;

            for (const child of CHILD_ENTRIES) {
                const
                    childConfig     = JSON.parse(page(`${entry}${child}neo-config.json`)),
                    childBaseUrl    = new URL(`${entry}${child}`, receipt.publicBase),
                    childWorkerBase = new URL(childConfig.workerBasePath, childBaseUrl).href;

                expect(childConfig).toMatchObject({isGitHubPages: true, useSharedWorkers: true});
                expect(new URL(childConfig.basePath, childBaseUrl).href).toBe(receipt.publicBase);
                expect(childWorkerBase).toBe(parentWorkerBase)
            }
        }

        expect(page('apps/devindex/resources/data/users.jsonl')).toBe('{"l":"a"}\n{"l":"b"}\n');

        const manifest = JSON.parse(page('apps/devindex/resources/data/manifest.json'));

        expect(manifest).toMatchObject({
            schemaVersion: 1,
            sha256       : receipt.dataDigest,
            byteLength   : Buffer.byteLength('{"l":"a"}\n{"l":"b"}\n', 'utf-8'),
            userCount    : receipt.dataRecords,
            rankCutoffTc : null
        });
        expect(manifest.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        expect(fs.existsSync(path.join(out, 'learn/tree.json'))).toBe(true);
        expect(fs.existsSync(path.join(out, 'resources/images/logo.svg'))).toBe(true);
        expect(fs.existsSync(path.join(out, 'resources/theme-map.json'))).toBe(true);
        expect(fs.existsSync(path.join(out, 'src/MicroLoader.mjs'))).toBe(true);
        expect(fs.existsSync(path.join(out, 'dist/highlight/highlight.custom.min.js'))).toBe(true);
        expect(fs.existsSync(path.join(out, 'dist/mermaid.mjs'))).toBe(true);
        expect(fs.existsSync(path.join(out, 'node_modules/neo.mjs/src/Main.mjs'))).toBe(true);
        expect(fs.existsSync(path.join(out, 'node_modules/neo.mjs/dist/marked.mjs'))).toBe(true);
        expect(fs.existsSync(path.join(out, 'node_modules/@fortawesome/fontawesome-free/css/all.min.css'))).toBe(true);
        expect(fs.existsSync(path.join(out, 'node_modules/@fortawesome/fontawesome-free/webfonts/fa-solid.woff2'))).toBe(true);

        expect(receipt).toMatchObject({commit: 'abc123', contentBase: 'https://example.test/devindex/learn/', dataRecords: 2, publicBase: 'https://example.test/devindex/'});
        expect(Object.keys(receipt.entries)).toEqual(['development', 'dist/development', 'dist/esm', 'dist/production']);
        expect(receipt.dataDigest).toMatch(/^[0-9a-f]{64}$/);
        expect(JSON.parse(page('deploy-receipt.json'))).toEqual(receipt)
    });

    test('the production shell worker sits at the mount root with a build-keyed manifest of one complete build', () => {
        const
            options         = fixture('{"l":"a"}\n{"l":"b"}\n'),
            receipt         = assembleSite(options),
            {out}           = options,
            page            = file => fs.readFileSync(path.join(out, file), 'utf-8'),
            production      = JSON.parse(page('dist/production/neo-config.json')),
            manifest        = JSON.parse(page(SHELL_MANIFEST));

        // The worker the bookmark's scope needs is served from the mount root, not only under the build directory
        expect(page(SHELL_WORKER)).toBe('self.oninstall = () => {}');
        expect(page('dist/production/serviceworker.js')).toBe('self.oninstall = () => {}');

        // Only the production entry registers the shell addon, once, and keeps every other addon
        expect(production.mainThreadAddons.filter(addon => addon === SHELL_ADDON)).toHaveLength(1);
        expect(production.mainThreadAddons).toEqual(expect.arrayContaining(['DragDrop', 'WS/DevIndexServiceWorker']));
        expect(production.buildId).toBeTruthy();
        expect(manifest.buildId).toBe(production.buildId);

        // The manifest precaches the saved document and the production build, never index data or another environment
        expect(manifest.files).toContain('./');
        expect(manifest.files).toContain('./dist/production/apps/devindex/index.html');
        expect(manifest.files).toContain('./dist/production/main.js');
        expect(manifest.files).toContain('./dist/production/appworker.js');
        expect(manifest.files.some(file => file.includes('/resources/data/'))).toBe(false);
        expect(manifest.files.some(file => file.startsWith('./dist/development/') || file.startsWith('./dist/esm/'))).toBe(false);
        expect(manifest.files.every(file => file.startsWith('./') && !file.includes('..'))).toBe(true);

        for (const [file, to] of [
            ['apps/devindex/neo-config.json',          'development'],
            ['dist/esm/apps/devindex/neo-config.json', 'dist/esm'],
            ['apps/devindex/childapps/inspector/neo-config.json', 'dist/production']
        ]) {
            const config = JSON.parse(page(file));

            expect(config.mainThreadAddons ?? [], `${file} stays off the shell addon`).not.toContain(SHELL_ADDON);
            expect(config.isGitHubPages, `${file} is marked for Pages (${to})`).toBe(true)
        }

        expect(receipt.entries['dist/production']).toBe(new URL('dist/production/apps/devindex/', receipt.publicBase).href)
    });

    test('build copies of the index and the pipeline working set stay out of the site, which ships users.jsonl once', () => {
        const options = fixture('{"l":"a"}\n');

        for (const build of [...BUNDLED, 'dist/esm']) {
            fs.mkdirSync(path.join(options.root, build, SITE_DATA), {recursive: true});
            fs.writeFileSync(path.join(options.root, build, SITE_DATA, 'users.jsonl'), '{"l":"stale"}\n');
            fs.mkdirSync(path.join(options.root, build, 'apps/devindex/resources/images'), {recursive: true});
            fs.writeFileSync(path.join(options.root, build, 'apps/devindex/resources/images/logo.svg'), '<svg/>')
        }

        // Pipeline working-set files beside apps/devindex/resources/data/ must not leak into _site
        fs.mkdirSync(path.join(options.root, SITE_DATA), {recursive: true});
        fs.writeFileSync(path.join(options.root, SITE_DATA, 'visited.json'), '{}');
        fs.writeFileSync(path.join(options.root, SITE_DATA, 'allowlist.json'), '[]');
        fs.mkdirSync(path.join(options.root, 'apps/devindex/resources/images'), {recursive: true});
        fs.writeFileSync(path.join(options.root, 'apps/devindex/resources/images/logo.svg'), '<svg/>');

        assembleSite(options);

        for (const build of [...BUNDLED, 'dist/esm']) {
            expect(fs.existsSync(path.join(options.out, build, SITE_DATA))).toBe(false);
            // The rest of the build's resources still ship
            expect(fs.existsSync(path.join(options.out, build, 'apps/devindex/resources/images/logo.svg'))).toBe(true)
        }

        expect(fs.readdirSync(path.join(options.out, SITE_DATA))).toEqual(['manifest.json', 'users.jsonl']);
        expect(fs.readFileSync(path.join(options.out, SITE_DATA, 'users.jsonl'), 'utf-8')).toBe('{"l":"a"}\n');
        expect(fs.existsSync(path.join(options.out, 'apps/devindex/resources/images/logo.svg'))).toBe(true)
    });

    test('manifest.json agrees with the receipt and the published bytes, including a non-ASCII login and a rank cutoff', () => {
        const
            users    = '{"l":"José","tc":2400}\n{"l":"ada","tc":1900}\n',
            options  = {...fixture(users), maxUsers: 2, receipt: {commit: 'abc123', publishedAt: '2026-12-28T00:00:00.000Z'}},
            receipt  = assembleSite(options),
            manifest = JSON.parse(fs.readFileSync(path.join(options.out, SITE_DATA, 'manifest.json'), 'utf-8')),
            written  = fs.readFileSync(path.join(options.out, SITE_DATA, 'users.jsonl'));

        expect(manifest).toEqual({
            schemaVersion: 1,
            generatedAt  : '2026-12-28T00:00:00.000Z',
            sha256       : receipt.dataDigest,
            byteLength   : written.length,
            userCount    : receipt.dataRecords,
            rankCutoffTc : 1900
        });
        expect(manifest.byteLength).toBeGreaterThan(users.length);
        expect(receipt.dataRecords).toBe(2)
    });

    test('a workspace missing a required build or asset refuses the site before anything is written', () => {
        for (const [removePath, pattern] of [
            ['dist/development', /no dist\/development\/apps\/devindex\/index\.html/],
            ['dist/esm', /no dist\/esm\/apps\/devindex\/index\.html/],
            ['dist/production/apps/devindex/childapps/inspector/neo-config.json', /no dist\/production\/apps\/devindex\/childapps\/inspector\/neo-config\.json/],
            ['dist/production/serviceworker.js', /no dist\/production\/serviceworker\.js/],
            ['resources/theme-map.json', /no resources\/theme-map\.json/]
        ]) {
            const options = fixture('{"l":"a"}\n');

            fs.rmSync(path.join(options.root, removePath), {recursive: true});

            expect(() => assembleSite(options)).toThrow(pattern);
            expect(fs.existsSync(options.out)).toBe(false)
        }
    });

    test('a public base without its trailing slash is refused before anything is written', () => {
        const options = {...fixture('{"l":"a"}\n'), publicBase: 'https://example.test/devindex'};

        expect(() => assembleSite(options)).toThrow(/must end with a slash/);
        expect(fs.existsSync(options.out)).toBe(false)
    });

    test('a build entry of another shape fails instead of shipping a page that loads nothing', () => {
        expect(() => entryPage(ENTRY.replace('../../src/MicroLoader.mjs', '../src/MicroLoader.mjs'), '../../')).toThrow(/shape changed/)
    });

    test('workspace build config omits the retired Docs app while keeping docs/public-manifest.json intact', () => {
        const
            myApps       = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'buildScripts/myApps.json'), 'utf-8')),
            manifestPath = path.join(REPO_ROOT, 'docs/public-manifest.json');

        expect(myApps.apps).toEqual(['DevIndex']);
        expect(fs.existsSync(path.join(REPO_ROOT, 'docs/neo-config.json'))).toBe(false);
        expect(fs.existsSync(manifestPath)).toBe(true);
        expect(JSON.parse(fs.readFileSync(manifestPath, 'utf-8'))).toMatchObject({schema: 'public-manifest.v1'})
    })
});
