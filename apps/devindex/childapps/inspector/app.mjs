import Viewport from './view/Viewport.mjs';

/**
 * @summary Boots the detached DevIndex Inspector child window inside the shared App worker.
 * @returns {Neo.controller.Application}
 */
export const onStart = () => Neo.app({
    appThemeFolder: 'devindex',
    mainView      : Viewport,
    name          : 'DevIndexInspector'
});
