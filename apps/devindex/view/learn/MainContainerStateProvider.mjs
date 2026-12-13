import ContentSectionStore from '../../store/ContentSections.mjs';
import ContentStore        from '../../store/Content.mjs';
import StateProvider       from '../../../../node_modules/neo.mjs/src/state/Provider.mjs';

/**
 * @class DevIndex.view.learn.MainContainerStateProvider
 * @extends Neo.state.Provider
 */
class MainContainerStateProvider extends StateProvider {
    static config = {
        /**
         * @member {String} className='DevIndex.view.learn.MainContainerStateProvider'
         * @protected
         */
        className: 'DevIndex.view.learn.MainContainerStateProvider',
        /**
         * @member {Object} data
         */
        data: {
            /**
             * Resolved in {@link #construct} via {@link #resolveContentPath} so App worker fetches
             * (`TreeList` `tree.json` and `Neo.app.content.Component` `.md` articles) stay inside sub-path mounts.
             * @member {String|null} data.contentPath=null
             */
            contentPath: null,
            /**
             * @member {Number|null} data.countPages=null
             */
            countPages: null,
            /**
             * @member {Number|null} data.countSections=null
             */
            countSections: null,
            /**
             * The record which gets shown as the content page
             * @member {Object} data.currentPageRecord=null
             */
            currentPageRecord: null,
            /**
             * The record which gets shown as the content page
             * @member {Object} data.nextPageRecord=null
             */
            nextPageRecord: null,
            /**
             * The record which gets shown as the content page
             * @member {Object} data.previousPageRecord=null
             */
            previousPageRecord: null
        },
        /**
         * @member {Object} stores
         */
        stores: {
            sections: {
                module: ContentSectionStore
            },
            tree: {
                module: ContentStore
            }
        }
    }

    /**
     * @summary Resolves the `learn/` base URL against the document base rather than the worker script.
     *
     * In development the App worker runs inside `node_modules/neo.mjs/src/worker/`, where a bare relative
     * `basePath` passed to `fetch()` in `Neo.app.content.Component#doFetchContent` climbs into the engine
     * package, while an origin-absolute `/learn/` escapes sub-path mounts such as `/devindex/`.
     * @param {Object} [config=Neo.config]
     * @returns {String}
     */
    static resolveContentPath(config=Neo.config) {
        let basePath = config?.basePath || '../../';

        return config?.url?.base
            ? new URL(`${basePath}learn/`, config.url.base).href
            : `${basePath}learn/`
    }

    /**
     * @param {Object} config
     */
    construct(config) {
        super.construct(config);
        this.setData('contentPath', this.constructor.resolveContentPath())
    }

    /**
     * @param {String} key
     * @param {*} value
     * @param {*} oldValue
     */
    onDataPropertyChange(key, value, oldValue) {
        super.onDataPropertyChange(key, value, oldValue);

        let me = this;

        switch (key) {
            case 'countSections': {
                if (value < 1) {
                    me.component.getReference('page-sections-container')?.toggleCls('neo-expanded', false)
                }

                break
            }

            case 'currentPageRecord': {
                let {data}             = me,
                    {countPages}       = data,
                    store              = me.getStore('tree'),
                    index              = store.indexOf(value),
                    nextPageRecord     = null,
                    nextPageText       = null,
                    previousPageRecord = null,
                    previousPageText   = null,
                    i, record;

                // the logic assumes that the tree store is sorted
                for (i=index-1; i >= 0; i--) {
                    record = store.getAt(i);

                    if (record.isLeaf && !me.recordIsHidden(record, store)) {
                        previousPageRecord = record;
                        break
                    }
                }

                me.setData({previousPageText, previousPageRecord});

                // the logic assumes that the tree store is sorted
                for (i=index+1; i < countPages; i++) {
                    record = store.getAt(i);

                    if (record.isLeaf && !me.recordIsHidden(record, store)) {
                        nextPageRecord = record;
                        break
                    }
                }

                me.setData({nextPageText, nextPageRecord});

                me.component.getReference('sidenav-container')?.toggleCls('neo-expanded', false)

                break
            }
        }
    }

    /**
     * We need to check the parent-node chain inside the tree.
     * => Any hidden parent-node results in a hidden record.
     * @param {Object} record
     * @param {Neo.data.Store} store
     * @returns {Boolean}
     */
    recordIsHidden(record, store) {
        if (record.hidden) {
            return true
        }

        if (record.parentId !== null) {
            return this.recordIsHidden(store.get(record.parentId), store)
        }

        return false
    }
}

export default Neo.setupClass(MainContainerStateProvider);
