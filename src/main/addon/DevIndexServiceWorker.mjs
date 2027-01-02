import ServiceWorkerAddon from '../../../node_modules/neo.mjs/src/main/addon/ServiceWorker.mjs';
import WorkerManager      from '../../../node_modules/neo.mjs/src/worker/Manager.mjs';

/**
 * @summary Registers DevIndex's service worker for the public mount from the production entry.
 *
 * Neo's stock addon resolves `workerBasePath + 'serviceworker.js'` against the document base, which for a bundled
 * build is its own build directory: `dist/production/`. That scopes the worker below the mount, where it cannot
 * control the saved bookmark. This addon keeps Neo's registration lifecycle, build query, activation reload and
 * config handshake, but resolves the assembled mount root from `config.basePath` against the document base.
 * @class Neo.main.addon.DevIndexServiceWorker
 * @extends Neo.main.addon.ServiceWorker
 */
class DevIndexServiceWorker extends ServiceWorkerAddon {
    static config = {
        /**
         * @member {String} className='Neo.main.addon.DevIndexServiceWorker'
         * @protected
         */
        className: 'Neo.main.addon.DevIndexServiceWorker'
    }

    /**
     * @param {Object} config
     */
    construct(config) {
        super.construct(config);
        WorkerManager.on('message:devindexOfflineData', this.onOfflineData, this)
    }

    /**
     * @summary The public mount root the production entry belongs to, derived from the build's `basePath`.
     * @returns {URL}
     */
    getMountUrl() {
        return new URL(Neo.config.basePath, document.baseURI)
    }

    /**
     * @summary The mount-root worker script URL, carrying the same build query Neo's registration addon uses.
     * @returns {URL}
     */
    getServiceWorkerUrl() {
        const url = new URL('serviceworker.js', this.getMountUrl());

        if (Neo.config.buildId) {
            url.searchParams.set('buildId', Neo.config.buildId)
        }

        return url
    }

    /**
     * @summary Bridges the service worker's offline-list status and date to this window's App worker config.
     * @param {Object}      data           Message payload from the service worker.
     * @param {String|null} [data.date]    HTTP `Last-Modified` or `Date` header of the stored list.
     * @param {Boolean}     [data.offline] True when the stored list answered in place of the network.
     * @protected
     */
    onOfflineData(data) {
        let state = data?.offline ? {date: data.date || null, offline: true} : null;

        WorkerManager.setNeoConfig({
            broadcast: true,
            config   : {
                offlineDataWindows: {
                    [WorkerManager.windowId]: state
                }
            }
        })
    }

    /**
     * @summary Registers the mount-root worker for the mount scope. Failure is logged and never blocks online boot.
     * @returns {Promise<void>}
     */
    async registerServiceWorker() {
        if (!('serviceWorker' in navigator)) {
            return
        }

        try {
            const
                me                       = this,
                {config}                 = Neo,
                {serviceWorker}          = navigator,
                mountUrl                 = me.getMountUrl(),
                {href}                   = me.getServiceWorkerUrl(),
                previous                 = (await serviceWorker.getRegistration(href))?.active,
                registration             = await serviceWorker.register(href, {scope: mountUrl.href, type: 'module'});

            previous && previous.scriptURL !== href && me.reloadWhenActive(registration, href);

            window.addEventListener('beforeunload', me.onBeforeUnload.bind(me));

            await serviceWorker.ready;

            if (!WorkerManager.getWorker('service')) {
                WorkerManager.serviceWorker = registration.active
            }

            WorkerManager.sendMessage('service', {
                action: 'registerNeoConfig',
                data  : config
            })
        } catch (error) {
            console.warn('DevIndex service worker registration failed; continuing online.', error)
        }
    }
}

export default Neo.setupClass(DevIndexServiceWorker);
