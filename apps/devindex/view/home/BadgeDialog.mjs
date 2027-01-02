import BadgeGenerator from './BadgeGenerator.mjs';
import Button         from '../../../../node_modules/neo.mjs/src/button/Base.mjs';
import Dialog         from '../../../../node_modules/neo.mjs/src/dialog/Base.mjs';
import Segmented      from '../../../../node_modules/neo.mjs/src/button/Segmented.mjs';
import TextArea       from '../../../../node_modules/neo.mjs/src/form/field/TextArea.mjs';
import Toolbar        from '../../../../node_modules/neo.mjs/src/toolbar/Base.mjs';
import VDomUtil       from '../../../../node_modules/neo.mjs/src/util/VDom.mjs';

/**
 * @summary Accessible modal dialog for previewing, theming, downloading, and copying GitHub README SVG badges.
 *
 * Renders the generated SVG strictly sandboxed inside an `<img>` data URI matching GitHub README presentation,
 * lets users switch Dark and Light badge themes, downloads `.svg` files through `Neo.main.addon.FileDownload`,
 * and copies the README Markdown snippet via `Neo.main.DomAccess.writeClipboardText` with readonly textarea fallback.
 *
 * @class DevIndex.view.home.BadgeDialog
 * @extends Neo.dialog.Base
 */
class BadgeDialog extends Dialog {
    /**
     * @member {String[]} badgeThemes=['dark','light']
     * @protected
     * @static
     */
    static badgeThemes = ['dark', 'light']

    static config = {
        /**
         * @member {String} className='DevIndex.view.home.BadgeDialog'
         * @protected
         */
        className: 'DevIndex.view.home.BadgeDialog',
        /**
         * @member {String} ntype='devindex-badge-dialog'
         * @protected
         */
        ntype: 'devindex-badge-dialog',
        /**
         * @member {String} badgeTheme_='dark' Active badge preview and export theme
         * @reactive
         */
        badgeTheme_: 'dark',
        /** @member {String[]} cls=['devindex-badge-dialog'] */
        cls: ['devindex-badge-dialog'],
        /** @member {Object} containerConfig Dialog body layout configuration */
        containerConfig: {cls: ['badge-dialog-body'], itemDefaults: {flex: 'none'}, layout: {ntype: 'vbox', align: 'stretch'}},
        /** @member {Number} copyFeedbackDuration=2000 Reset delay in ms for temporary copy feedback */
        copyFeedbackDuration: 2000,
        /** @member {Object} headerConfig Keep the dialog header to a single close action */
        headerConfig: {actions: ['close']},
        /** @member {Object[]} items Theme toggle bar, sandboxed SVG preview, and Markdown snippet field */
        items: [{
            ntype: 'container', cls: ['badge-dialog-toolbar'], layout: {ntype: 'hbox', align: 'center'},
            items: [{
                ntype: 'component', cls: ['badge-dialog-section-label'], flex: 1, tag: 'span', text: 'Badge Theme'
            }, {
                module: Segmented, ariaLabel: 'Badge preview theme', cls: ['badge-theme-segmented'], flex: 'none',
                choices: [{text: 'Dark', value: 'dark'}, {text: 'Light', value: 'light'}],
                listeners: {change: 'up.onThemeToggleChange'}, reference: 'badge-theme-toggle', value: 'dark'
            }]
        }, {
            ntype: 'component', cls: ['badge-preview-stage', 'is-dark-preview'], reference: 'badge-preview',
            vdom : {cn: [{
                tag: 'img', alt: 'DevIndex rank badge preview', cls: ['badge-preview-image'],
                flag: 'preview-img', height: BadgeGenerator.badgeHeight, src: '', width: BadgeGenerator.badgeWidth
            }]}
        }, {
            ntype: 'container', cls: ['badge-markdown-section'], itemDefaults: {flex: 'none'}, layout: {ntype: 'vbox', align: 'stretch'},
            items: [{
                ntype: 'component', cls: ['badge-dialog-section-label'], tag: 'span', text: 'README Markdown'
            }, {
                ntype: 'component', cls: ['badge-dialog-hint'], tag: 'p',
                text: 'Download the SVG into your repository, then paste this Markdown into README.md.'
            }, {
                module: TextArea, ariaLabel: 'GitHub README Markdown snippet', cls: ['badge-markdown-field'],
                hideLabel: true, readOnly: true, reference: 'markdown-field', resizable: false, rows: 2, wrap: 'soft'
            }]
        }],
        /** @member {Boolean} keepInBoundary=true */
        keepInBoundary: true,
        /** @member {Boolean} modal=true */
        modal: true,
        /**
         * @member {Object|null} record_=null Contributor record or POJO currently previewed
         * @reactive
         */
        record_: null,
        /** @member {Boolean} resizable=false */
        resizable: false,
        /** @member {String} title='Share GitHub README Badge' */
        title: 'Share GitHub README Badge',
        /**
         * @member {Number} totalIndexed_=BadgeGenerator.defaultTotalIndexed Total indexed developers count
         * @reactive
         */
        totalIndexed_: BadgeGenerator.defaultTotalIndexed
    }

    /** @member {Number} copyFeedbackToken=0 Monotonic counter guarding temporary copy confirmation resets */
    copyFeedbackToken = 0
    /** @member {String} currentFilename='' Last generated SVG filename */
    currentFilename = ''
    /** @member {String} currentMarkdown='' Last generated README Markdown snippet */
    currentMarkdown = ''
    /** @member {String} currentSvg='' Last generated standalone SVG document */
    currentSvg = ''

    /**
     * @summary Re-renders the SVG preview and Markdown snippet when `badgeTheme` changes.
     * @param {String} value    Updated theme value.
     * @param {String} oldValue Previous theme value.
     * @protected
     */
    afterSetBadgeTheme(value, oldValue) {
        oldValue !== undefined && this.syncBadgeView()
    }

    /**
     * @summary Re-renders the SVG preview and Markdown snippet when `record` changes.
     * @param {Object|null} value    Updated contributor record.
     * @param {Object|null} oldValue Previous contributor record.
     * @protected
     */
    afterSetRecord(value, oldValue) {
        oldValue !== undefined && this.syncBadgeView()
    }

    /**
     * @summary Re-renders the SVG preview when the total indexed developer count changes.
     * @param {Number} value    Updated indexed count.
     * @param {Number} oldValue Previous indexed count.
     * @protected
     */
    afterSetTotalIndexed(value, oldValue) {
        oldValue !== undefined && this.syncBadgeView()
    }

    /**
     * @summary Validates `badgeTheme` against `BadgeDialog.badgeThemes`.
     * @param {String} value    Candidate theme value.
     * @param {String} oldValue Current theme value.
     * @returns {String}
     * @protected
     */
    beforeSetBadgeTheme(value, oldValue) {
        return this.beforeSetEnumValue(value, oldValue, 'badgeTheme')
    }

    /**
     * @summary Supplies a fresh per-instance docked footer toolbar before `Neo.dialog.Base#createHeader` prepends the title bar.
     * @protected
     */
    createHeader() {
        let me = this;
        me.headers = Array.isArray(me.headers) ? [...me.headers] : [{
            module: Toolbar, cls: ['badge-dialog-footer'], dock: 'bottom', layout: {ntype: 'hbox', align: 'center', wrap: 'wrap'},
            items : [
                {ntype: 'component', cls: ['badge-dialog-status'], flex: 1, reference: 'badge-status', text: '', vdom: {'aria-live': 'polite', role: 'status'}},
                {module: Button, ariaLabel: 'Copy GitHub README Markdown snippet', cls: ['badge-copy-button'], flex: 'none', handler: 'up.onCopyMarkdownClick', iconCls: 'fa-solid fa-copy', reference: 'copy-markdown-button', text: 'Copy README Markdown', ui: 'secondary'},
                {module: Button, ariaLabel: 'Download SVG badge file', cls: ['badge-download-button'], flex: 'none', handler: 'up.onDownloadClick', iconCls: 'fa-solid fa-download', reference: 'download-svg-button', text: 'Download SVG', ui: 'primary'}
            ]
        }];
        super.createHeader()
    }

    /**
     * @summary Hydrates the live SVG preview, toggle state, and Markdown snippet once child items exist.
     */
    onConstructed() {
        super.onConstructed();
        this.syncBadgeView()
    }

    /**
     * @summary Copies the README Markdown snippet via main-thread clipboard API with readonly textarea selection fallback.
     * @returns {Promise<Boolean>}
     */
    async onCopyMarkdownClick() {
        let me       = this,
            snippet  = me.currentMarkdown,
            windowId = me.windowId,
            copied   = false;

        if (!snippet) return false;
        try {
            copied = Boolean(await Neo.main.DomAccess?.writeClipboardText?.({text: snippet, windowId}))
        } catch { copied = false }
        if (!copied && !me.isDestroyed) {
            let field   = me.getReference('markdown-field'),
                inputId = field?.getInputElId?.() || field?.getInputEl?.()?.id;

            if (inputId && Neo.main?.DomAccess?.selectNode) {
                try {
                    await Neo.main.DomAccess.selectNode({id: inputId, windowId});
                    await Neo.main.DomAccess.execCommand?.({command: 'copy', windowId})
                } catch {}
            }
        }
        !me.isDestroyed && me.showCopyFeedback(copied);
        return copied
    }

    /**
     * @summary Downloads the currently previewed SVG file via `Neo.main.addon.FileDownload`.
     * @returns {Promise<Boolean>}
     */
    async onDownloadClick() {
        let me         = this,
            {windowId} = me;

        if (!me.currentSvg || !me.currentFilename) return false;
        try {
            let addon = await Neo.currentWorker?.getAddon?.('FileDownload', windowId);
            if (!addon || me.isDestroyed) return false;

            let saved = Boolean(await addon.saveText({content: me.currentSvg, fileName: me.currentFilename, mimeType: 'image/svg+xml;charset=utf-8', windowId}));
            !me.isDestroyed && saved && me.showStatus(`Downloaded ${me.currentFilename}`);
            return saved
        } catch {
            !me.isDestroyed && me.showStatus('Could not start SVG download');
            return false
        }
    }

    /**
     * @summary Updates `badgeTheme` when the user switches the Dark / Light segmented control.
     * @param {Object} data Segmented change payload carrying `value`.
     */
    onThemeToggleChange(data) {
        if (data?.value === 'dark' || data?.value === 'light') this.badgeTheme = data.value
    }

    /**
     * @summary Displays temporary copy confirmation on the Copy button and announces status text.
     * @param {Boolean} copied True when the clipboard API accepted the write.
     * @protected
     */
    showCopyFeedback(copied) {
        let me      = this,
            copyBtn = me.getReference('copy-markdown-button'),
            token   = ++me.copyFeedbackToken;

        copyBtn?.set(copied ? {iconCls: 'fa-solid fa-check', text: 'Copied!'} : {iconCls: 'fa-solid fa-copy', text: 'Snippet Selected'});
        me.showStatus(copied ? 'Markdown copied to clipboard' : 'Clipboard unavailable — snippet selected, press Ctrl/Cmd+C');
        me.timeout(me.copyFeedbackDuration).then(() => {
            if (!me.isDestroyed && me.copyFeedbackToken === token) {
                copyBtn?.set({iconCls: 'fa-solid fa-copy', text: 'Copy README Markdown'})
            }
        })
    }

    /**
     * @summary Updates the polite live-region status message inside the dialog footer.
     * @param {String} message Status text to present.
     * @protected
     */
    showStatus(message) {
        let status = this.getReference('badge-status');
        status && (status.text = message || '')
    }

    /**
     * @summary Rebuilds the SVG, data URI preview image, filename, Markdown snippet, and dialog title from active configs.
     * @protected
     */
    syncBadgeView() {
        let me      = this,
            preview = me.getReference('badge-preview');

        if (!preview) return;

        let record      = me.record,
            theme       = me.badgeTheme === 'light' ? 'light' : 'dark',
            filename    = BadgeGenerator.formatFilename(record, theme),
            svg         = BadgeGenerator.generateSvg(record, {theme, totalIndexed: me.totalIndexed}),
            markdown    = BadgeGenerator.generateMarkdownSnippet(record, {svgFilename: filename, theme}),
            login       = BadgeGenerator.sanitizeLogin(record?.login ?? record?.l),
            toggle      = me.getReference('badge-theme-toggle'),
            field       = me.getReference('markdown-field'),
            downloadBtn = me.getReference('download-svg-button'),
            imgNode     = VDomUtil.getByFlag(preview.vdom, 'preview-img');

        me.set({currentFilename: filename, currentMarkdown: markdown, currentSvg: svg, title: login ? `Share Badge · @${login}` : 'Share GitHub README Badge'});
        toggle && toggle.value !== theme && (toggle.value = theme);
        preview.toggleCls('is-light-preview', theme === 'light');
        preview.toggleCls('is-dark-preview', theme !== 'light');
        if (imgNode) Object.assign(imgNode, {alt: `DevIndex rank badge for @${login || 'developer'} (${theme} theme)`, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`});
        preview.update();
        field && (field.value = markdown);
        downloadBtn && (downloadBtn.ariaLabel = `Download ${filename}`)
    }
}

export default Neo.setupClass(BadgeDialog);
