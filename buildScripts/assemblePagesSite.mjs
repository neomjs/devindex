import fs                             from 'fs';
import path                           from 'path';
import {spawnSync}                    from 'child_process';
import {fileURLToPath, pathToFileURL} from 'url';
import {DEFAULT_MAX_USERS, buildManifest} from '../services/manifest.mjs';

// The directory the learn view's `contentPath` names, relative to the site root
const LEARN = 'learn';

/**
 * @summary Where the site serves the contributor index, relative to its root: the path the app fetches, and the
 * one a developer's `devindex:pull-data` reads from the deployed site.
 * @type {String}
 */
export const SITE_DATA = 'apps/devindex/resources/data/';

/**
 * @summary The builds whose entries sit two levels below their webpack workers and therefore rewrite `<base>` to
 * their build root so page and workers resolve `basePath: '../../'` to the site mount.
 * @type {String[]}
 */
const BUNDLED_BUILDS = Object.freeze(['dist/development', 'dist/production']);

/**
 * @summary Workspace assets copied to the site root alongside the built bundles so `dist/esm`, `development`
 * (source mode), `/learn/`, and FontAwesome resolve inside the `/devindex/` mount without a workspace checkout.
 * @type {String[]}
 */
const SITE_ASSETS = Object.freeze([
    'apps/devindex',
    'dist/esm',
    'dist/highlight',
    'learn',
    'node_modules/@fortawesome/fontawesome-free/css',
    'node_modules/@fortawesome/fontawesome-free/webfonts',
    'node_modules/neo.mjs/dist',
    'node_modules/neo.mjs/dist/mermaid.mjs',
    'node_modules/neo.mjs/src',
    'resources/images',
    'resources/theme-map.json',
    'src'
]);

/**
 * @summary All four environments the site ships, mapped from environment name to its app entry directory relative
 * to the site root. The site root's entry is production's as well.
 * @type {Object<String, String>}
 */
export const ENTRIES = Object.freeze({
    development       : 'apps/devindex/',
    'dist/development': 'dist/development/apps/devindex/',
    'dist/esm'        : 'dist/esm/apps/devindex/',
    'dist/production' : 'dist/production/apps/devindex/'
});

/**
 * @summary Child-app entries shipped beneath each environment in {@link ENTRIES} (for {@link Neo.plugin.Popout}
 * secondary windows). Every shipped child config also receives `isGitHubPages: true`.
 * @type {String[]}
 */
export const CHILD_ENTRIES = Object.freeze([
    'childapps/inspector/'
]);

/**
 * @summary The shell manifest the assembled production worker reads at `install` to precache one complete build.
 * @type {String}
 */
export const SHELL_MANIFEST = 'devindex-shell.json';

/**
 * @summary The workspace Main addon that registers DevIndex's worker for the project mount, overriding Neo's
 * build-directory registration path while keeping its lifecycle and build query.
 * @type {String}
 */
export const SHELL_ADDON = 'WS/DevIndexServiceWorker';

/**
 * @summary The built production worker the assembly copies to the mount root so its scope covers the bookmark.
 * @type {String}
 */
export const SHELL_WORKER = 'serviceworker.js';

/**
 * @summary The built worker's location inside the production build, which must exist before the site is assembled.
 * @type {String}
 */
const SHELL_WORKER_SOURCE = 'dist/production/serviceworker.js';

/**
 * @summary Lists the files the completed shell precaches: the saved root document, the production build's assets
 * except index data, and the root resource images the production theme CSS references.
 * @param {String} out The assembled site directory
 * @returns {String[]} Mount-relative URLs, each starting with `./`
 */
export function shellFiles(out) {
    const
        files = ['./'],
        walk  = (relative, include = () => true) => {
            const folder = path.join(out, relative);

            if (!fs.existsSync(folder)) {
                return
            }

            for (const entry of fs.readdirSync(folder, {recursive: true, withFileTypes: true})) {
                if (!entry.isFile()) {
                    continue
                }

                const
                    full = path.join(entry.parentPath ?? entry.path, entry.name),
                    rel  = path.relative(out, full).split(path.sep).join('/');

                include(rel) && files.push(`./${rel}`)
            }
        };

    walk('dist/production', rel => !rel.includes('/resources/data/'));
    walk('resources/images');

    return [...new Set(files)].sort()
}

const HASH_LINKS = `<script>
document.addEventListener('click', function(event) {
    let {target} = event;
    while (target && target.tagName !== 'A') target = target.parentElement;
    if (target?.getAttribute('href')?.startsWith('#')) {
        event.preventDefault();
        window.location.hash = target.getAttribute('href');
    }
});
</script>`;

/**
 * @summary Assembles the GitHub Pages site from a workspace after `build-all`: all four environments in
 * {@link ENTRIES} (`development`, `dist/development`, `dist/esm`, `dist/production`), with production's entry also
 * at the site root.
 *
 * A project site lives under a mount (`/devindex/`), and the origin root above it belongs to another site, so every
 * relative URL must stay inside the mount:
 * - **Bundled builds (`dist/development`, `dist/production`):** the entry sits two levels below its workers, so its
 *   `index.html` sets `<base href="../../">` to the build directory and `neo-config.json` sits there with
 *   `basePath: '../../'` and `workerBasePath: './'`. `<base>` re-targets `#` links, so a click handler keeps hash
 *   routes on the page.
 * - **`dist/esm`:** page (`dist/esm/apps/devindex/`) and workers (`dist/esm/src/worker/`) both sit four levels
 *   below the mount, so `basePath: '../../../../'` reaches the mount from both sides with `index.html` kept as built.
 * - **`development`:** mirrors the workspace source (`src/`, `apps/devindex/`, `node_modules/neo.mjs/{src,dist}`,
 *   `resources/theme-map.json`), reusing `dist/development/css` and keeping `index.html` as built while excluding
 *   the data pipeline's working-set files under {@link SITE_DATA}.
 *
 * Every shipped environment sets `isGitHubPages: true` in its `neo-config.json` so the development-only Neural Link
 * client stays off public pages.
 *
 * The contributor index and every required build/asset are verified before `out` is replaced: a green build of an
 * empty grid, or of a site missing an environment the Portal links, is not a deploy. The index ships once, at
 * {@link SITE_DATA}: neither a build's copy nor the pipeline's working set under {@link SITE_DATA} is copied.
 * @param {Object} options
 * @param {String} options.root       The workspace root, after `build-all`
 * @param {String} options.dataFile   The pulled `users.jsonl`
 * @param {String} options.out        The site directory to create; replaced when it exists
 * @param {String} options.publicBase The mount the site is served at, with its trailing slash
 * @param {Object} options.receipt    Provenance written to `deploy-receipt.json`, e.g. commit and data source
 * @returns {Object} The receipt as written, with `publicBase`, `contentBase`, `entries`, `dataRecords` and
 * `dataDigest` added
 */
export function assembleSite({root, dataFile, out, publicBase, receipt, maxUsers = DEFAULT_MAX_USERS}) {
    // Without the slash, URL resolution drops the mount's last segment and every base in the receipt leaves the site
    if (!publicBase?.endsWith('/')) {
        throw new Error(`the public base \`${publicBase}\` must end with a slash`)
    }

    const
        data    = fs.existsSync(dataFile) ? fs.readFileSync(dataFile) : null,
        manifest = data ? buildManifest(data, {
            maxUsers,
            generatedAt: receipt.publishedAt ?? receipt.dataPublishedAt ?? undefined
        }) : null,
        records = manifest?.userCount ?? 0,
        read    = (...file) => fs.readFileSync(path.join(root, ...file), 'utf-8'),
        missing = [
            ...Object.values(ENTRIES).flatMap(entry => [
                `${entry}index.html`,
                `${entry}neo-config.json`,
                ...CHILD_ENTRIES.flatMap(child => [`${entry}${child}index.html`, `${entry}${child}neo-config.json`])
            ]),
            SHELL_WORKER_SOURCE,
            ...BUNDLED_BUILDS,
            ...SITE_ASSETS
        ].filter(file => !fs.existsSync(path.join(root, file)));

    if (!records) {
        throw new Error(`${dataFile} is missing or empty: an empty contributor grid is not a deploy`)
    }

    if (missing.length) {
        throw new Error(`the workspace has no ${missing.join(', ')}: run build-all before assembling the site`)
    }

    fs.rmSync(out, {force: true, recursive: true});

    for (const file of [...BUNDLED_BUILDS, ...SITE_ASSETS]) {
        const
            source   = path.join(root, file),
            target   = path.join(out, file),
            ownIndex = file === 'apps/devindex'
                ? path.join(root, SITE_DATA)
                : path.join(root, file, SITE_DATA);

        fs.mkdirSync(path.dirname(target), {recursive: true});
        fs.cpSync(source, target, {filter: src => !`${src}${path.sep}`.startsWith(ownIndex), recursive: true})
    }

    fs.mkdirSync(path.join(out, SITE_DATA), {recursive: true});
    fs.writeFileSync(path.join(out, SITE_DATA, 'users.jsonl'), data);
    fs.writeFileSync(path.join(out, SITE_DATA, 'manifest.json'), JSON.stringify(manifest, null, 2));

    // `Neo.main.addon.Mermaid` resolves `${basePath}dist/mermaid.mjs` against the site root in every environment,
    // while `build-all` emits the UMD-free bundle under `node_modules/neo.mjs/dist/mermaid.mjs`.
    fs.copyFileSync(path.join(root, 'node_modules/neo.mjs/dist/mermaid.mjs'), path.join(out, 'dist/mermaid.mjs'));

    for (const [build, entry] of Object.entries(ENTRIES)) {
        const config = JSON.parse(read(entry, 'neo-config.json'));

        if (BUNDLED_BUILDS.includes(build)) {
            fs.writeFileSync(path.join(out, build, 'neo-config.json'), JSON.stringify({...config, basePath: '../../', isGitHubPages: true, workerBasePath: './'}));
            fs.writeFileSync(path.join(out, entry, 'index.html'), entryPage(read(entry, 'index.html'), '../../'))
        } else {
            fs.writeFileSync(path.join(out, entry, 'neo-config.json'), JSON.stringify({...config, isGitHubPages: true}))
        }

        for (const child of CHILD_ENTRIES) {
            const childConfig = JSON.parse(read(entry, child, 'neo-config.json'));

            fs.writeFileSync(path.join(out, entry, child, 'neo-config.json'), JSON.stringify({...childConfig, isGitHubPages: true}))
        }
    }

    fs.writeFileSync(path.join(out, 'index.html'), entryPage(read(ENTRIES['dist/production'], 'index.html'), './dist/production/'));

    // The bookmark lives at the mount root, so its worker must be served there too: a worker under `dist/production/`
    // cannot control `/devindex/`. The production config registers this one addon for its own mount; development,
    // dist/development and dist/esm keep their entries unchanged.
    fs.copyFileSync(path.join(out, SHELL_WORKER_SOURCE), path.join(out, SHELL_WORKER));

    const productionConfigPath = path.join(out, 'dist/production/neo-config.json'),
          productionConfig     = JSON.parse(fs.readFileSync(productionConfigPath, 'utf-8'));

    fs.writeFileSync(productionConfigPath, JSON.stringify({
        ...productionConfig,
        mainThreadAddons: [...new Set([...(productionConfig.mainThreadAddons || []), SHELL_ADDON])]
    }));

    fs.writeFileSync(path.join(out, SHELL_MANIFEST), JSON.stringify({
        buildId: productionConfig.buildId ?? null,
        files  : shellFiles(out)
    }, null, 2));

    const written = {
        ...receipt,
        contentBase: new URL(`${LEARN}/`, publicBase).href,
        dataDigest : manifest.sha256,
        dataRecords: manifest.userCount,
        entries    : Object.fromEntries(Object.entries(ENTRIES).map(([build, entry]) => [build, new URL(entry, publicBase).href])),
        publicBase
    };

    fs.writeFileSync(path.join(out, 'deploy-receipt.json'), JSON.stringify(written, null, 4));

    return written
}

/**
 * @summary Turns a build's app entry, which expects to sit in `dist/<env>/apps/devindex/`, into a page whose base is
 * that build's directory. Every rewrite must match: a changed build shape fails the assembly instead of shipping a
 * page that loads nothing.
 * @param {String} html
 * @param {String} base The build's directory, relative to where the page is served
 * @returns {String}
 */
export function entryPage(html, base) {
    return [
        ['<head>',                               `<head><base href="${base}">`],
        ['src="../../src/MicroLoader.mjs"',      'src="src/MicroLoader.mjs"'],
        ['href="./resources/images/',            'href="apps/devindex/resources/images/'],
        ['</body>',                              `${HASH_LINKS}</body>`]
    ].reduce((page, [from, to]) => {
        if (!page.includes(from)) {
            throw new Error(`the build's app entry has no \`${from}\`: its shape changed`)
        }

        return page.replace(from, to)
    }, html)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
    // The config module is a Neo class, so the class system loads first — and only here, not for importers
    await import('../node_modules/neo.mjs/src/Neo.mjs');
    await import('../node_modules/neo.mjs/src/core/_export.mjs');

    const
        root              = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'),
        {default: config} = await import('../services/config.mjs'),
        dataFile          = config.paths.users,
        receipt           = assembleSite({
            dataFile,
            out       : path.resolve(root, process.argv[2] || '_site'),
            publicBase: config.publicSite,
            root,
            receipt   : {
                commit         : process.env.GITHUB_SHA || spawnSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf-8'}).stdout.trim(),
                // The workflow's data job names the publish it verified; a local assembly has no such record
                dataPublishedAt: process.env.DEVINDEX_DATA_PUBLISHED_AT || null,
                dataSource     : process.env.DEVINDEX_DATA_SOURCE || 'local',
                neoVersion     : JSON.parse(fs.readFileSync(path.join(root, 'node_modules/neo.mjs/package.json'), 'utf-8')).version
            }
        });

    console.log(`[pages] Site assembled: ${receipt.dataRecords.toLocaleString('en-US')} contributor records, ${Object.keys(receipt.entries).join(', ')}, neo.mjs ${receipt.neoVersion}, commit ${receipt.commit.slice(0, 10)}.`)
}
