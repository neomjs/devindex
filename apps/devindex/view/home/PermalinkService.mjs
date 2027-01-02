import Base from '../../../../node_modules/neo.mjs/src/core/Base.mjs';

const
    defaultDataMode = 'total',
    homeHashRegex   = /^#?\/?home(?:\?|$)/i,
    truthyFlags     = new Set(['1', 'true', 'yes']),
    validDataModes  = new Set(['commits', 'private', 'public', 'total']);

/**
 * @summary Pure URL parsing, normalization, and canonical serialization for DevIndex Home profile
 * and filtered-view permalinks.
 *
 * Keeps URL query handling deterministic and side-effect free across `#/home?...`, `#home?...`,
 * and boot-time `?search` fallback URLs (including legacy `?country=` and `?q=` aliases).
 *
 * @class DevIndex.view.home.PermalinkService
 * @extends Neo.core.Base
 */
class PermalinkService extends Base {
    static config = {
        /**
         * @member {String} className='DevIndex.view.home.PermalinkService'
         * @protected
         */
        className: 'DevIndex.view.home.PermalinkService'
    }

    /**
     * @summary Builds an absolute canonical shareable URL (`<origin><pathname>#/home?...`) from a base URL and permalink state,
     * stripping any stale page query string so shared links always have a single address authority.
     * @param {Object} [data={}]         Share URL build options.
     * @param {String} [data.baseUrl=''] Document or window base URL (`href` or `base`).
     * @param {Object} [data.state={}]   Permalink state object to serialize.
     * @returns {String}
     * @static
     */
    static buildShareUrl({baseUrl='', state={}}={}) {
        let route = PermalinkService.formatHomeRoute(state),
            hash  = `#${route}`;

        if (!baseUrl || typeof baseUrl !== 'string') {
            return hash
        }

        try {
            let url = new URL(baseUrl);

            url.search = '';
            url.hash   = hash;
            return url.toString()
        } catch {
            return hash
        }
    }

    /**
     * @summary Extracts the live normalized permalink state from a `Contributors` store, active contribution mode,
     * and optional selected profile login.
     * @param {Object}              [data={}]               Extraction inputs.
     * @param {String}              [data.dataMode='total'] Active contribution mode.
     * @param {Neo.data.Store|null} [data.store=null]       Live `DevIndex.store.Contributors` instance.
     * @param {String|null}         [data.user=null]        Selected GitHub login, if any.
     * @returns {Object}
     * @static
     */
    static extractFromStore({dataMode=defaultDataMode, store=null, user=null}={}) {
        let getFilterValue = property => {
                let filter = store?.getFilter?.(property);

                if (!filter || filter.disabled) {
                    return null
                }

                return filter.value ?? null
            },
            commitRatio    = getFilterValue('commitRatio'),
            sponsorsFilter = store?.getFilter?.('hasSponsors');

        return PermalinkService.normalizeState({
            bio     : getFilterValue('bio'),
            country : getFilterValue('countryCode'),
            hireable: Boolean(getFilterValue('isHireable')),
            login   : getFilterValue('login'),
            mode    : dataMode,
            name    : getFilterValue('name'),
            noauto  : commitRatio !== null && commitRatio !== '',
            org     : getFilterValue('organization'),
            repo    : getFilterValue('topRepo'),
            sponsors: Boolean(sponsorsFilter && !sponsorsFilter.disabled),
            user
        })
    }

    /**
     * @summary Serializes a permalink state into the canonical `/home` or `/home?...` route string,
     * omitting empty, false, and default (`mode=total`) entries in a deterministic key order.
     * @param {Object} [state={}] Raw or normalized permalink state.
     * @returns {String}
     * @static
     */
    static formatHomeRoute(state={}) {
        let normalized = PermalinkService.normalizeState(state),
            params     = new URLSearchParams();

        if (normalized.user)                       params.set('user',     normalized.user);
        if (normalized.country)                    params.set('country',  normalized.country);
        if (normalized.hireable)                   params.set('hireable', '1');
        if (normalized.sponsors)                   params.set('sponsors', '1');
        if (normalized.login)                      params.set('login',    normalized.login);
        if (normalized.name)                       params.set('name',     normalized.name);
        if (normalized.bio)                        params.set('bio',      normalized.bio);
        if (normalized.org)                        params.set('org',      normalized.org);
        if (normalized.repo)                       params.set('repo',     normalized.repo);
        if (normalized.noauto)                     params.set('noauto',   '1');
        if (normalized.mode !== defaultDataMode)   params.set('mode',     normalized.mode);

        let query = params.toString();

        return query ? `/home?${query}` : '/home'
    }

    /**
     * @summary Formats a canonical single-developer profile route (`/home?user=<login>` or `/home`).
     * @param {String|null|undefined} login GitHub login to encode.
     * @returns {String}
     * @static
     */
    static formatProfileRoute(login) {
        return PermalinkService.formatHomeRoute({user: login})
    }

    /**
     * @summary Returns `true` when at least one non-default profile, filter, or mode value is present.
     * @param {Object} [state={}] Raw or normalized permalink state.
     * @returns {Boolean}
     * @static
     */
    static hasActiveState(state={}) {
        let normalized = PermalinkService.normalizeState(state);

        return Boolean(
            normalized.user     ||
            normalized.country  ||
            normalized.hireable ||
            normalized.sponsors ||
            normalized.login    ||
            normalized.name     ||
            normalized.bio      ||
            normalized.org      ||
            normalized.repo     ||
            normalized.noauto   ||
            normalized.mode !== defaultDataMode
        )
    }

    /**
     * @summary Checks whether a hash or route string targets the Home view (`#/home`, `#home`, `/home?...`, `home?...`).
     * @param {String|null|undefined} rawHash Raw hash or route string.
     * @returns {Boolean}
     * @static
     */
    static isHomeHash(rawHash) {
        return typeof rawHash === 'string' && homeHashRegex.test(rawHash.trim())
    }

    /**
     * @summary Normalizes a URL flag value (`'1'`, `'true'`, `'yes'`, `true`, `1`) into a boolean.
     * @param {*} value Raw flag input.
     * @returns {Boolean}
     * @static
     */
    static normalizeBoolean(value) {
        if (value === true || value === 1) {
            return true
        }

        return typeof value === 'string' && truthyFlags.has(value.trim().toLowerCase())
    }

    /**
     * @summary Trims and uppercases a country/region filter code, returning `null` when blank.
     * @param {String|null|undefined} value Raw country code input.
     * @returns {String|null}
     * @static
     */
    static normalizeCountry(value) {
        let cleaned = typeof value === 'string' ? value.trim().toUpperCase() : '';

        return cleaned || null
    }

    /**
     * @summary Normalizes a contribution data mode (`'total'`, `'public'`, `'private'`, `'commits'`),
     * falling back to `'total'` for empty or unrecognized inputs.
     * @param {String|null|undefined} value Raw mode input.
     * @returns {String}
     * @static
     */
    static normalizeDataMode(value) {
        let cleaned = typeof value === 'string' ? value.trim().toLowerCase() : '';

        return validDataModes.has(cleaned) ? cleaned : defaultDataMode
    }

    /**
     * @summary Trims whitespace and leading `@` prefixes from a GitHub login, returning `null` when blank.
     * @param {String|null|undefined} login Raw GitHub login input.
     * @returns {String|null}
     * @static
     */
    static normalizeLogin(login) {
        let cleaned = login == null ? '' : String(login).trim().replace(/^@+/, '');

        return cleaned || null
    }

    /**
     * @summary Produces a complete normalized Home permalink state object, mapping `q` into `bio` when `bio` is unset.
     * @param {Object} [raw={}] Partial raw state object.
     * @returns {Object}
     * @static
     */
    static normalizeState(raw={}) {
        let bio = PermalinkService.normalizeText(raw?.bio) || PermalinkService.normalizeText(raw?.q);

        return {
            bio,
            country : PermalinkService.normalizeCountry(raw?.country),
            hireable: PermalinkService.normalizeBoolean(raw?.hireable),
            login   : PermalinkService.normalizeText(raw?.login),
            mode    : PermalinkService.normalizeDataMode(raw?.mode),
            name    : PermalinkService.normalizeText(raw?.name),
            noauto  : PermalinkService.normalizeBoolean(raw?.noauto),
            org     : PermalinkService.normalizeText(raw?.org),
            repo    : PermalinkService.normalizeText(raw?.repo),
            sponsors: PermalinkService.normalizeBoolean(raw?.sponsors),
            user    : PermalinkService.normalizeLogin(raw?.user)
        }
    }

    /**
     * @summary Trims a free-text filter string, returning `null` when blank.
     * @param {*} value Raw text input.
     * @returns {String|null}
     * @static
     */
    static normalizeText(value) {
        let cleaned = value == null ? '' : String(value).trim();

        return cleaned || null
    }

    /**
     * @summary Parses a full URL, hash route (`#/home?...`, `#home?...`, `/home?...`, `home?...`),
     * or bare search query (`?user=...&country=...`) into a normalized Home permalink state.
     * Non-Home hash routes (such as `#/compare?compare=...`) return an empty default state.
     * @param {String|null|undefined} raw Raw URL, hash string, or query string.
     * @returns {Object}
     * @static
     */
    static parse(raw) {
        if (!raw || typeof raw !== 'string') {
            return PermalinkService.normalizeState()
        }

        let value     = raw.trim(),
            queryPart = '';

        if (!value) {
            return PermalinkService.normalizeState()
        }

        if (/^https?:\/\//i.test(value)) {
            try {
                let url = new URL(value);

                if (url.hash) {
                    if (!PermalinkService.isHomeHash(url.hash)) {
                        return PermalinkService.normalizeState()
                    }

                    let qIdx = url.hash.indexOf('?');

                    queryPart = qIdx >= 0 ? url.hash.slice(qIdx + 1) : ''
                } else {
                    queryPart = url.search.startsWith('?') ? url.search.slice(1) : url.search
                }
            } catch {
                return PermalinkService.normalizeState()
            }
        } else if (value.includes('#')) {
            let hashPart = value.slice(value.indexOf('#'));

            if (!PermalinkService.isHomeHash(hashPart)) {
                return PermalinkService.normalizeState()
            }

            let qIdx = hashPart.indexOf('?');

            queryPart = qIdx >= 0 ? hashPart.slice(qIdx + 1) : ''
        } else if (value.startsWith('/') || /^home(?:\?|$)/i.test(value)) {
            if (!PermalinkService.isHomeHash(value)) {
                return PermalinkService.normalizeState()
            }

            let qIdx = value.indexOf('?');

            queryPart = qIdx >= 0 ? value.slice(qIdx + 1) : ''
        } else {
            queryPart = value.startsWith('?') ? value.slice(1) : value
        }

        if (!queryPart) {
            return PermalinkService.normalizeState()
        }

        let params = new URLSearchParams(queryPart),
            parsed = {};

        for (let [rawKey, rawVal] of params.entries()) {
            let key = rawKey.trim().toLowerCase();

            if (key && !Object.hasOwn(parsed, key)) {
                parsed[key] = rawVal
            }
        }

        return PermalinkService.normalizeState(parsed)
    }
}

export default Neo.setupClass(PermalinkService);
