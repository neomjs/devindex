import Button           from '../../../../node_modules/neo.mjs/src/button/Base.mjs';
import CompareService   from '../compare/CompareService.mjs';
import Container        from '../../../../node_modules/neo.mjs/src/container/Base.mjs';
import Image            from '../../../../node_modules/neo.mjs/src/component/Image.mjs';
import PermalinkService from './PermalinkService.mjs';
import Popout           from '../../../../node_modules/neo.mjs/src/plugin/Popout.mjs';
import VDomUtil         from '../../../../node_modules/neo.mjs/src/util/VDom.mjs';

/**
 * @summary Displays the currently selected contributor's profile details and supports detaching the live profile
 * content into a secondary browser window via {@link Neo.plugin.Popout} when running inside a SharedWorker.
 * @class DevIndex.view.home.ProfileContainer
 * @extends Neo.container.Base
 */
class ProfileContainer extends Container {
    static config = {
        /**
         * @member {String} className='DevIndex.view.home.ProfileContainer'
         * @protected
         */
        className: 'DevIndex.view.home.ProfileContainer',
        /**
         * @member {Object} bind
         * @reactive
         */
        bind: {
            compareLogins  : data => data.compareLogins,
            watchlistLogins: data => data.watchlistLogins
        },
        /**
         * @member {String[]} cls=['devindex-profile-container']
         * @reactive
         */
        cls: ['devindex-profile-container'],
        /**
         * @summary Ordered list of GitHub logins currently selected for head-to-head comparison.
         * @member {String[]} compareLogins_=[]
         * @reactive
         */
        compareLogins_: [],
        /**
         * @summary Whether the profile content is currently hosted in a detached secondary window.
         * @member {Boolean} isPoppedOut_=false
         * @reactive
         */
        isPoppedOut_: false,
        /**
         * @member {Object} layout={ntype:'vbox',align:'stretch'}
         * @reactive
         */
        layout: {ntype: 'vbox', align: 'stretch'},
        /**
         * @member {Object} itemDefaults={flex:'none'}
         * @reactive
         */
        itemDefaults: {flex: 'none'},
        /**
         * @member {Object[]} items
         * @reactive
         */
        items: [{
            ntype    : 'container',
            cls      : ['profile-actions'],
            hidden   : true,
            layout   : {ntype: 'hbox', align: 'center', pack: 'end'},
            reference: 'profile-actions',
            items    : [{
                module   : Button,
                ariaLabel: 'Pop out profile into separate window',
                cls      : ['profile-popout-button'],
                iconCls  : 'fa-solid fa-up-right-from-square',
                reference: 'popout-button',
                text     : 'Pop out',
                ui       : 'ghost'
            }]
        }, {
            ntype    : 'container',
            cls      : ['profile-popup-blocked-notice'],
            hidden   : true,
            layout   : {ntype: 'hbox', align: 'center'},
            reference: 'popup-blocked-notice',
            vdom     : {'aria-live': 'polite', cn: [], role: 'status'},
            items    : [{
                ntype    : 'component',
                cls      : ['profile-popup-blocked-text'],
                flex     : 1,
                reference: 'popup-blocked-text',
                tag      : 'span',
                text     : 'Pop-out window was blocked by your browser. Allow popups for this site and try again.'
            }, {
                module   : Button,
                ariaLabel: 'Dismiss popup blocked notice',
                cls      : ['profile-popup-blocked-dismiss'],
                flex     : 'none',
                iconCls  : 'fa-solid fa-xmark',
                reference: 'popup-blocked-dismiss',
                ui       : 'ghost'
            }]
        }, {
            ntype    : 'container',
            cls      : ['profile-detached-placeholder'],
            hidden   : true,
            layout   : {ntype: 'vbox', align: 'center', pack: 'center'},
            reference: 'detached-placeholder',
            items    : [{
                ntype: 'component',
                cls  : ['profile-detached-text'],
                tag  : 'div',
                text : 'Profile is open in a separate window.'
            }, {
                module   : Button,
                ariaLabel: 'Re-attach profile to main window',
                cls      : ['profile-reattach-button'],
                iconCls  : 'fa-solid fa-down-left-and-up-right-to-center',
                reference: 'reattach-button',
                text     : 'Re-attach',
                ui       : 'secondary'
            }]
        }, {
            ntype    : 'container',
            cls      : ['profile-popout-host'],
            flex     : 1,
            layout   : {ntype: 'vbox', align: 'stretch'},
            reference: 'profile-popout-host',
            items    : [{
                ntype               : 'container',
                additionalThemeFiles: ['DevIndex.view.home.ProfileContainer'],
                cls                 : ['devindex-profile-container', 'profile-content'],
                flex                : 1,
                itemDefaults        : {flex: 'none'},
                layout              : {ntype: 'vbox', align: 'stretch'},
                reference           : 'profile-content',
                items               : [{
                    ntype    : 'container',
                    cls      : ['profile-unknown-notice'],
                    hidden   : true,
                    layout   : {ntype: 'vbox', align: 'stretch'},
                    reference: 'unknown-user-notice',
                    role     : 'status',
                    vdom     : {'aria-live': 'polite', cn: []},
                    items    : [{
                        ntype : 'container',
                        cls   : ['profile-unknown-notice-header'],
                        layout: {ntype: 'hbox', align: 'start'},
                        items : [{
                            ntype    : 'component',
                            cls      : ['profile-unknown-notice-text'],
                            flex     : 1,
                            reference: 'unknown-user-text',
                            tag      : 'p',
                            text     : ''
                        }, {
                            module   : Button,
                            ariaLabel: 'Dismiss developer not found notice',
                            cls      : ['profile-unknown-notice-dismiss'],
                            flex     : 'none',
                            iconCls  : 'fa-solid fa-xmark',
                            reference: 'unknown-user-dismiss',
                            ui       : 'ghost'
                        }]
                    }, {
                        ntype    : 'component',
                        cls      : ['profile-unknown-notice-link-wrapper'],
                        reference: 'unknown-user-link',
                        vdom     : {
                            cn: [{
                                tag   : 'a',
                                cls   : ['profile-unknown-notice-link'],
                                href  : 'https://github.com/neomjs/devindex-opt-in',
                                rel   : 'noopener noreferrer',
                                target: '_blank',
                                text  : 'Request inclusion via devindex-opt-in'
                            }]
                        }
                    }]
                }, {
                    ntype    : 'component',
                    tag      : 'div',
                    reference: 'placeholder',
                    text     : 'Select a user to view details',
                    cls      : ['profile-placeholder']
                }, {
                    ntype       : 'container',
                    reference   : 'details-wrapper',
                    cls         : ['profile-details-wrapper'],
                    hidden      : true,
                    layout      : {ntype: 'vbox', align: 'stretch'},
                    itemDefaults: {flex: 'none'},
                    items       : [{
                        ntype    : 'component',
                        reference: 'profile-header',
                        cls      : ['profile-header'],
                        vdom     : {
                            cn: [{
                                tag: 'div', cls: ['profile-avatar-wrapper'], cn: [
                                    {tag: 'img', cls: ['profile-avatar'], flag: 'avatar'}
                                ]
                            }, {
                                tag: 'div', cls: ['profile-names'], cn: [
                                    {tag: 'div', cls: ['profile-name'],  flag: 'name'},
                                    {tag: 'div', cls: ['profile-login'], flag: 'login'}
                                ]
                            }]
                        }
                    }, {
                        ntype    : 'component',
                        cls      : ['profile-hireable-badge'],
                        hidden   : true,
                        reference: 'profile-hireable-badge',
                        vdom     : {
                            tag: 'div',
                            cn : [
                                {tag: 'span', cls: ['fa-solid', 'fa-briefcase', 'profile-hireable-badge-icon'], 'aria-hidden': 'true'},
                                {tag: 'span', cls: ['profile-hireable-badge-text'], text: 'Open to Work'}
                            ]
                        }
                    }, {
                        ntype : 'container',
                        cls   : ['profile-cta-actions'],
                        layout: {ntype: 'vbox', align: 'stretch'},
                        items : [{
                            ntype    : 'component',
                            cls      : ['profile-sponsor-cta'],
                            hidden   : true,
                            reference: 'profile-sponsor-cta',
                            vdom     : {
                                tag   : 'a',
                                rel   : 'noopener noreferrer',
                                target: '_blank',
                                cn    : [
                                    {tag: 'span', cls: ['fa-regular', 'fa-heart', 'profile-sponsor-cta-icon'], 'aria-hidden': 'true'},
                                    {tag: 'span', cls: ['profile-sponsor-cta-text'], text: 'Sponsor on GitHub'}
                                ]
                            }
                        }, {
                            module   : Button,
                            ariaLabel: 'Bookmark developer to watchlist',
                            cls      : ['profile-watchlist-button'],
                            iconCls  : 'fa-regular fa-bookmark',
                            pressed  : false,
                            reference: 'profile-watchlist-button',
                            text     : 'Bookmark',
                            ui       : 'secondary'
                        }, {
                            module   : Button,
                            ariaLabel: 'Add developer to comparison',
                            cls      : ['profile-compare-button'],
                            iconCls  : 'fa-solid fa-code-compare',
                            reference: 'profile-compare-button',
                            text     : 'Add to Compare',
                            ui       : 'secondary'
                        }, {
                            module   : Button,
                            ariaLabel: 'Copy canonical profile link',
                            cls      : ['profile-copy-link-button'],
                            disabled : true,
                            iconCls  : 'fa-solid fa-link',
                            reference: 'profile-copy-link-button',
                            text     : 'Copy Profile Link',
                            ui       : 'secondary'
                        }]
                    }, {
                        ntype    : 'component',
                        cls      : ['profile-copy-status'],
                        reference: 'profile-copy-status',
                        role     : 'status',
                        tag      : 'div',
                        vdom     : {'aria-live': 'polite'}
                    }, {
                        ntype    : 'component',
                        tag      : 'div',
                        cls      : ['profile-bio'],
                        reference: 'profile-bio',
                        text     : ''
                    }, {
                        ntype: 'component',
                        tag  : 'div',
                        cls  : ['profile-details-label'],
                        text : 'Details'
                    }, {
                        ntype    : 'component',
                        tag      : 'div',
                        cls      : ['profile-detail'],
                        reference: 'profile-location',
                        text     : ''
                    }, {
                        ntype    : 'component',
                        tag      : 'div',
                        cls      : ['profile-detail'],
                        reference: 'profile-company',
                        text     : ''
                    }, {
                        ntype    : 'container',
                        reference: 'profile-orgs',
                        layout   : {ntype: 'hbox', wrap: 'wrap'},
                        cls      : ['profile-orgs'],
                        items    : []
                    }]
                }]
            }]
        }],
        /**
         * @summary Normalized lowercase GitHub logins currently bookmarked in the local watchlist.
         * @member {String[]} watchlistLogins_=[]
         * @reactive
         */
        watchlistLogins_: []
    }

    /**
     * @summary Monotonic token preventing overlapping copy-feedback resets when the Copy button is clicked repeatedly.
     * @member {Number} copyFeedbackToken=0
     * @protected
     */
    copyFeedbackToken = 0
    /**
     * @summary Latest contributor record applied to this profile panel.
     * @member {Object|null} currentRecord=null
     */
    currentRecord = null
    /**
     * @summary Inner container that owns the {@link Neo.plugin.Popout} plugin.
     * @member {Neo.container.Base|null} popoutHost=null
     * @protected
     */
    popoutHost = null
    /**
     * @summary Retained reference to the live profile content subtree so updates continue while detached in Window 2.
     * @member {Neo.container.Base|null} profileContent=null
     * @protected
     */
    profileContent = null

    /**
     * @summary Whether this runtime supports detaching the profile into a secondary browser window.
     * Requires both `Neo.config.useSharedWorkers` and an active `SharedWorkerGlobalScope`
     * (`Neo.currentWorker?.isSharedWorker`), keeping dedicated-worker fallbacks cleanly single-window.
     * @member {Boolean} canPopout
     * @readonly
     */
    get canPopout() {
        return Boolean(Neo.config.useSharedWorkers && Neo.currentWorker?.isSharedWorker)
    }

    /**
     * @summary Returns the attached {@link Neo.plugin.Popout} instance when SharedWorker pop-out is active.
     * @member {Neo.plugin.Popout|null} popout
     * @readonly
     */
    get popout() {
        return this.popoutHost?.getPlugin('popout') || null
    }

    /**
     * @summary Syncs the Profile Compare toggle button whenever the shared comparison list changes.
     * @param {String[]} value    Updated comparison login list.
     * @param {String[]} oldValue Previous comparison login list.
     * @protected
     */
    afterSetCompareLogins(value, oldValue) {
        if (oldValue !== undefined) {
            this.syncCompareButton()
        }
    }

    /**
     * @summary Toggles docked controls, detached placeholder, and popout host visibility when detached state changes.
     * @param {Boolean} value
     * @param {Boolean} oldValue
     * @protected
     */
    afterSetIsPoppedOut(value, oldValue) {
        if (oldValue !== undefined) {
            let me         = this,
                actions    = me.getReference('profile-actions'),
                detached   = me.getReference('detached-placeholder'),
                popoutHost = me.popoutHost || me.getReference('profile-popout-host');

            if (actions) {
                actions.hidden = value || !me.canPopout
            }

            if (detached) {
                detached.hidden = !value
            }

            if (popoutHost) {
                popoutHost.hidden = value
            }

            if (value) {
                me.hidePopupBlockedNotice()
            }
        }
    }

    /**
     * @summary Syncs the Profile Watchlist bookmark button whenever the shared watchlist changes.
     * @param {String[]} value    Updated watchlist login list.
     * @param {String[]} oldValue Previous watchlist login list.
     * @protected
     */
    afterSetWatchlistLogins(value, oldValue) {
        if (oldValue !== undefined) {
            this.syncWatchlistButton()
        }
    }

    /**
     * @summary Closes the detached window so {@link Neo.plugin.Popout} restores the live profile content in Window 1.
     * @returns {Promise<Boolean>}
     */
    async closePopout() {
        let popout = this.popout;

        if (!popout) {
            return false
        }

        try {
            return Boolean(await popout.close())
        } catch {
            return false
        }
    }

    /**
     * @summary Releases popout listeners and cached subtree references before destruction.
     * @param {...*} args
     */
    destroy(...args) {
        let me = this;

        me.popoutHost?.un({
            popin : me.onPopin,
            popout: me.onPopout,
            scope : me
        });

        me.popoutHost     = null;
        me.profileContent = null;

        super.destroy(...args)
    }

    /**
     * @summary Builds an avatar URL sized to `size` pixels.
     * @param {String} src
     * @param {Number} size
     * @returns {String}
     */
    getAvatarUrl(src, size) {
        if (src) {
            try {
                let urlStr = String(src);
                if (!urlStr.startsWith('http')) {
                    return `https://avatars.githubusercontent.com/u/${src}?v=4&s=${size}`;
                }
                let url = new URL(src);
                url.searchParams.set('s', size);
                return url.toString()
            } catch (e) {
                console.error('Invalid Avatar URL', src)
            }
        }

        return src || ''
    }

    /**
     * @summary Resolves the inspector child-app URL across source, `dist/esm`, local webpack builds, and
     * GitHub Pages `<base>` mounts so Window 2 always joins Window 1's SharedWorker.
     * @returns {String}
     */
    getPopoutUrl() {
        let config      = Neo.windowConfigs?.[this.windowId] || Neo.config,
            basePath    = config.basePath ?? '../../',
            environment = config.environment ?? 'dist/production',
            envPrefix   = environment === 'development' ? '' : `${environment}/`;

        return `${basePath}${envPrefix}apps/devindex/childapps/inspector/index.html`
    }

    /**
     * @summary Resolves the main DevIndex window's URL for constructing canonical profile permalinks
     * even while this panel's content is detached in a secondary pop-out window.
     * @returns {String}
     */
    getShareBaseUrl() {
        let config = Neo.windowConfigs?.[this.windowId] || Neo.config;

        return config?.url?.href || config?.url?.base || ''
    }

    /**
     * @summary Hides the inline popup-blocked notice.
     */
    hidePopupBlockedNotice() {
        let notice = this.getReference('popup-blocked-notice');

        if (notice) {
            notice.hidden = true
        }
    }

    /**
     * @summary Hides the neutral unknown-developer notice.
     */
    hideUnknownUserNotice() {
        let content = this.profileContent || this.getReference('profile-content'),
            notice  = content?.getReference('unknown-user-notice');

        if (notice) {
            notice.hidden = true
        }
    }

    /**
     * @summary Toggles the currently displayed developer in or out of the shared head-to-head comparison selection.
     * @protected
     */
    onCompareButtonClick() {
        let me    = this,
            login = me.currentRecord?.login;

        if (!login) {
            return
        }

        me.up('viewport')?.getController()?.toggleCompareLogin?.(login)
    }

    /**
     * @summary Caches the live content subtree, binds compare/share/pop-out/re-attach actions, and attaches
     * {@link Neo.plugin.Popout} when running inside a SharedWorker.
     */
    onConstructed() {
        super.onConstructed();

        let me          = this,
            actions     = me.getReference('profile-actions'),
            popoutBtn   = me.getReference('popout-button'),
            reattachBtn = me.getReference('reattach-button'),
            dismissBtn  = me.getReference('popup-blocked-dismiss'),
            compareBtn, copyBtn, unknownDismissBtn, watchlistBtn;

        me.profileContent = me.getReference('profile-content');
        me.popoutHost     = me.getReference('profile-popout-host');
        compareBtn        = me.profileContent?.getReference('profile-compare-button');
        copyBtn           = me.profileContent?.getReference('profile-copy-link-button');
        unknownDismissBtn = me.profileContent?.getReference('unknown-user-dismiss');
        watchlistBtn      = me.profileContent?.getReference('profile-watchlist-button');

        if (compareBtn) {
            compareBtn.set({
                handler     : 'onCompareButtonClick',
                handlerScope: me
            });
            me.syncCompareButton()
        }

        if (watchlistBtn) {
            watchlistBtn.set({
                handler     : 'onWatchlistButtonClick',
                handlerScope: me
            });
            me.syncWatchlistButton()
        }

        if (copyBtn) {
            copyBtn.set({
                handler     : 'onCopyProfileLinkClick',
                handlerScope: me
            });
            me.syncCopyLinkButton()
        }

        if (unknownDismissBtn) {
            unknownDismissBtn.set({
                handler     : 'onUnknownUserDismissClick',
                handlerScope: me
            })
        }

        if (popoutBtn) {
            popoutBtn.handler = me.openPopout.bind(me)
        }

        if (reattachBtn) {
            reattachBtn.handler = me.closePopout.bind(me)
        }

        if (dismissBtn) {
            dismissBtn.handler = me.hidePopupBlockedNotice.bind(me)
        }

        if (me.canPopout && me.popoutHost) {
            if (actions) {
                actions.hidden = false
            }

            me.popoutHost.plugins = [{
                module: Popout,
                url   : me.getPopoutUrl()
            }];

            me.popoutHost.on({
                popin : me.onPopin,
                popout: me.onPopout,
                scope : me
            })
        }
    }

    /**
     * @summary Copies the canonical `#/home?user=<login>` permalink for `currentRecord` via the main-thread
     * Clipboard API bridge and announces accessible confirmation feedback.
     * @returns {Promise<Boolean>}
     */
    async onCopyProfileLinkClick() {
        let me    = this,
            login = me.currentRecord?.login;

        if (!login) {
            return false
        }

        let content        = me.profileContent || me.getReference('profile-content'),
            btn            = content?.getReference('profile-copy-link-button'),
            status         = content?.getReference('profile-copy-status'),
            url            = PermalinkService.buildShareUrl({baseUrl: me.getShareBaseUrl(), state: {user: login}}),
            targetWindowId = me.isPoppedOut ? (content?.windowId || me.windowId) : me.windowId,
            token          = ++me.copyFeedbackToken,
            copied         = false;

        try {
            copied = Boolean(await Neo.main.DomAccess?.writeClipboardText?.({
                text    : url,
                windowId: targetWindowId
            }))
        } catch {
            copied = false
        }

        if (me.isDestroyed || me.copyFeedbackToken !== token) {
            return copied
        }

        if (copied) {
            btn?.set({
                iconCls: 'fa-solid fa-check',
                text   : 'Copied!'
            });

            if (status) {
                status.text = 'Copied! Profile link copied to clipboard.'
            }
        } else if (status) {
            status.text = 'Could not copy profile link.'
        }

        await me.timeout(2000);

        if (!me.isDestroyed && me.copyFeedbackToken === token) {
            me.syncCopyLinkButton()
        }

        return copied
    }

    /**
     * @summary Marks the profile docked again once {@link Neo.plugin.Popout} restores its items to Window 1.
     * @protected
     */
    onPopin() {
        this.isPoppedOut = false
    }

    /**
     * @summary Marks the profile detached once {@link Neo.plugin.Popout} moves its items into Window 2.
     * @protected
     */
    onPopout() {
        this.isPoppedOut = true
    }

    /**
     * @summary Dismisses the neutral unknown-developer notice and clears any stale `user` permalink state.
     * @protected
     */
    onUnknownUserDismissClick() {
        let me = this;

        me.hideUnknownUserNotice();
        me.getController?.()?.onUnknownUserNoticeDismissed?.()
    }

    /**
     * @summary Toggles the currently displayed developer in or out of the persistent local watchlist.
     * @protected
     */
    onWatchlistButtonClick() {
        let me    = this,
            login = me.currentRecord?.login;

        if (!login) {
            return
        }

        let viewportController = me.up('viewport')?.getController?.();

        if (viewportController?.toggleWatchlistLogin) {
            viewportController.toggleWatchlistLogin(login);
            return
        }

        me.getStateProvider?.()?.getStore?.('savedViews')?.toggleBookmark?.(login)
    }

    /**
     * @summary Opens the detached profile window via {@link Neo.plugin.Popout}, showing a non-intrusive inline
     * notice and preserving docked state when the browser blocks the popup or the call rejects.
     * @returns {Promise<Boolean>}
     */
    async openPopout() {
        let me     = this,
            popout = me.popout;

        if (!me.canPopout || !popout) {
            return false
        }

        me.hidePopupBlockedNotice();
        popout.url = me.getPopoutUrl();

        let opened = false;

        try {
            opened = Boolean(await popout.open())
        } catch {
            opened = false
        }

        if (!me.isDestroyed && !opened) {
            me.showPopupBlockedNotice()
        }

        return opened
    }

    /**
     * @summary Displays the inline popup-blocked notice inside the docked profile panel.
     */
    showPopupBlockedNotice() {
        let notice = this.getReference('popup-blocked-notice');

        if (notice) {
            notice.hidden = false
        }
    }

    /**
     * @summary Displays a neutral, dismissible notice when a deep-linked login is not present in the top 50,000 index,
     * without inferring or exposing opt-out status.
     * @param {String} login Requested GitHub login.
     */
    showUnknownUserNotice(login) {
        let me      = this,
            content = me.profileContent || me.getReference('profile-content'),
            notice  = content?.getReference('unknown-user-notice'),
            text    = content?.getReference('unknown-user-text'),
            cleaned = PermalinkService.normalizeLogin(login);

        if (!notice || !cleaned) {
            return
        }

        if (text) {
            text.text = `@${cleaned} is not currently in the top 50,000 indexed developers.`
        }

        notice.hidden = false
    }

    /**
     * @summary Updates the "Add to Compare" button label, icon, pressed state, and capacity lock for `currentRecord`.
     * @protected
     */
    syncCompareButton() {
        let me      = this,
            content = me.profileContent || me.getReference('profile-content'),
            btn     = content?.getReference('profile-compare-button'),
            login   = me.currentRecord?.login || '',
            logins  = Array.isArray(me.compareLogins) ? me.compareLogins : [];

        if (!btn) {
            return
        }

        if (!login) {
            btn.set({
                ariaLabel: 'Add developer to comparison',
                disabled : true,
                iconCls  : 'fa-solid fa-code-compare',
                pressed  : false,
                text     : 'Add to Compare'
            });
            return
        }

        let lower      = login.toLowerCase(),
            inCompare  = logins.some(item => item.toLowerCase() === lower),
            atCapacity = !inCompare && logins.length >= CompareService.maxContributors;

        if (inCompare) {
            btn.set({
                ariaLabel: `Remove @${login} from comparison`,
                disabled : false,
                iconCls  : 'fa-solid fa-check',
                pressed  : true,
                text     : 'In Compare'
            })
        } else if (atCapacity) {
            btn.set({
                ariaLabel: `Comparison limit of ${CompareService.maxContributors} developers reached`,
                disabled : true,
                iconCls  : 'fa-solid fa-code-compare',
                pressed  : false,
                text     : `Compare Full (${CompareService.maxContributors}/${CompareService.maxContributors})`
            })
        } else {
            btn.set({
                ariaLabel: `Add @${login} to comparison`,
                disabled : false,
                iconCls  : 'fa-solid fa-code-compare',
                pressed  : false,
                text     : 'Add to Compare'
            })
        }
    }

    /**
     * @summary Updates the "Copy Profile Link" button enabled state, accessible label, and default caption for `currentRecord`.
     * @protected
     */
    syncCopyLinkButton() {
        let me      = this,
            content = me.profileContent || me.getReference('profile-content'),
            btn     = content?.getReference('profile-copy-link-button'),
            status  = content?.getReference('profile-copy-status'),
            login   = me.currentRecord?.login || '';

        if (btn) {
            btn.set({
                ariaLabel: login ? `Copy canonical profile link for @${login}` : 'Copy canonical profile link',
                disabled : !login,
                iconCls  : 'fa-solid fa-link',
                text     : 'Copy Profile Link'
            })
        }

        if (status) {
            status.text = ''
        }
    }

    /**
     * @summary Updates the Watchlist bookmark button label, icon, and `aria-pressed` state for `currentRecord`.
     * @protected
     */
    syncWatchlistButton() {
        let me      = this,
            content = me.profileContent || me.getReference('profile-content'),
            btn     = content?.getReference('profile-watchlist-button'),
            login   = me.currentRecord?.login || '',
            logins  = Array.isArray(me.watchlistLogins) ? me.watchlistLogins : [];

        if (!btn) {
            return
        }

        if (!login) {
            btn.set({
                ariaLabel: 'Bookmark developer to watchlist',
                disabled : true,
                iconCls  : 'fa-regular fa-bookmark',
                pressed  : false,
                text     : 'Bookmark'
            });
            return
        }

        let lower       = login.toLowerCase(),
            inWatchlist = logins.some(item => String(item).toLowerCase() === lower);

        if (inWatchlist) {
            btn.set({
                ariaLabel: `Remove @${login} from watchlist`,
                disabled : false,
                iconCls  : 'fa-solid fa-bookmark',
                pressed  : true,
                text     : 'Bookmarked'
            })
        } else {
            btn.set({
                ariaLabel: `Bookmark @${login} to watchlist`,
                disabled : false,
                iconCls  : 'fa-regular fa-bookmark',
                pressed  : false,
                text     : 'Bookmark'
            })
        }
    }

    /**
     * @summary Renders `record` into the live profile subtree whether docked in Window 1 or detached in Window 2.
     * @param {Object|null} record
     */
    updateRecord(record) {
        let me            = this,
            content       = me.profileContent || me.getReference('profile-content'),
            wrapper       = content?.getReference('details-wrapper'),
            holder        = content?.getReference('placeholder'),
            header        = content?.getReference('profile-header'),
            hireableBadge = content?.getReference('profile-hireable-badge'),
            sponsorCta    = content?.getReference('profile-sponsor-cta'),
            bio           = content?.getReference('profile-bio'),
            loc           = content?.getReference('profile-location'),
            comp          = content?.getReference('profile-company'),
            orgs          = content?.getReference('profile-orgs'),
            vdom, avatar, name, login;

        me.currentRecord = record || null;
        me.copyFeedbackToken++;
        me.syncCompareButton();
        me.syncWatchlistButton();
        me.syncCopyLinkButton();

        if (record) {
            me.hideUnknownUserNotice()
        }

        if (!content || !wrapper || !holder || !header) {
            return
        }

        if (!record) {
            if (hireableBadge) {
                hireableBadge.hidden = true
            }

            if (sponsorCta) {
                delete sponsorCta.vdom.href;
                delete sponsorCta.vdom['aria-label'];
                sponsorCta.hidden = true;
                sponsorCta.update()
            }

            wrapper.hidden = true;
            holder.hidden  = false;
            return
        }

        wrapper.hidden = false;
        holder.hidden  = true;

        vdom   = header.vdom;
        avatar = VDomUtil.getByFlag(vdom, 'avatar');
        name   = VDomUtil.getByFlag(vdom, 'name');
        login  = VDomUtil.getByFlag(vdom, 'login');

        if (avatar) {
            avatar.src = me.getAvatarUrl(record.avatarUrl, 128)
        }
        if (name) {
            name.text = record.name || ''
        }
        if (login) {
            login.text = `@${record.login}`
        }

        header.update();

        if (hireableBadge) {
            hireableBadge.hidden = !Boolean(record.isHireable)
        }

        if (sponsorCta) {
            if (record.login && record.hasSponsors != null) {
                sponsorCta.vdom.href          = `https://github.com/sponsors/${encodeURIComponent(record.login)}`;
                sponsorCta.vdom['aria-label'] = `Sponsor @${record.login} on GitHub`;
                sponsorCta.hidden             = false;
                sponsorCta.update()
            } else {
                delete sponsorCta.vdom.href;
                delete sponsorCta.vdom['aria-label'];
                sponsorCta.hidden = true;
                sponsorCta.update()
            }
        }

        bio.text  = record.bio || 'No bio available.';
        loc.text  = record.location ? `📍 ${record.location}` : '';
        comp.text = record.company ? `🏢 ${record.company}` : '';

        // Update Orgs
        orgs.removeAll();

        if (record.organizations && Array.isArray(record.organizations) && record.organizations.length > 0) {
            orgs.add({ntype: 'component', tag: 'div', cls: ['org-label'], text: 'Organizations:'});

            record.organizations.forEach(org => {
                orgs.add({
                    module: Image,
                    alt   : org.login,
                    height: 32,
                    src   : me.getAvatarUrl(org.avatarUrl, 64),
                    title : org.login,
                    width : 32
                })
            })
        }
    }
}

export default Neo.setupClass(ProfileContainer);
