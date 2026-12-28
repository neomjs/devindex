import path          from 'node:path';
import {SITE_DATA}   from './assemblePagesSite.mjs';

/**
 * @summary Builds the published contributor-index URL from a public site and local data path.
 * @param {String} publicSite
 * @param {String} targetPath
 * @returns {String}
 */
export function createDevIndexDataUrl(publicSite, targetPath) {
    const fileName = path.basename(targetPath.replaceAll('\\', '/'));

    return `${publicSite}${SITE_DATA}${fileName}`
}
