import BaseViewport from '../../../../../node_modules/neo.mjs/src/container/Viewport.mjs';

/**
 * @summary Empty viewport shell of the detached DevIndex Inspector window which hosts popped-out panels
 * moved via {@link Neo.plugin.Popout}.
 * @class DevIndexInspector.view.Viewport
 * @extends Neo.container.Viewport
 */
class Viewport extends BaseViewport {
    static config = {
        /**
         * @member {String} className='DevIndexInspector.view.Viewport'
         * @protected
         */
        className: 'DevIndexInspector.view.Viewport',
        /**
         * @member {String[]} cls=['devindex-inspector-viewport','neo-viewport']
         * @reactive
         */
        cls: ['devindex-inspector-viewport', 'neo-viewport'],
        /**
         * @member {Object} layout={ntype:'fit'}
         * @reactive
         */
        layout: {ntype: 'fit'}
    }
}

export default Neo.setupClass(Viewport);
