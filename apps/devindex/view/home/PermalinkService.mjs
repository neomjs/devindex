import Base         from '../../../../node_modules/neo.mjs/src/core/Base.mjs';
import CountryFlags from '../../../../node_modules/neo.mjs/src/util/CountryFlags.mjs';

const
    defaultDataMode = 'total',
    homeHashRegex   = /^\/?home(?:\?|$)/i,
    truthyFlags     = new Set(['1', 'true', 'yes']),
    validDataModes  = new Set(['commits', 'private', 'public', 'total']),
    yearFieldRegex  = /^(?:c|p|pu)?y\d{4}$/;

const
    modeDefaultSortField = {
        commits: 'totalCommits',
        private: 'totalPrivateContributions',
        public : 'totalPublicContributions',
        total  : 'totalContributions'
    },
    sortAliasToField = {
        commits   : 'commitRatio',
        company   : 'company',
        followers : 'followers',
        heuristics: 'heuristics',
        hireable  : 'isHireable',
        linkedin  : 'linkedinUrl',
        login     : 'login',
        orgs      : 'organizations',
        private   : 'privateContributionsRatio',
        rank      : 'rank',
        repo      : 'topRepo',
        twitter   : 'twitter',
        user      : 'login',
        website   : 'website'
    },
    sortFieldToAlias = {
        commitRatio              : 'commits',
        company                  : 'company',
        followers                : 'followers',
        heuristics               : 'heuristics',
        isHireable               : 'hireable',
        linkedinUrl              : 'linkedin',
        login                    : 'login',
        organizations            : 'orgs',
        privateContributionsRatio: 'private',
        rank                     : 'rank',
        topRepo                  : 'repo',
        twitter                  : 'twitter',
        website                  : 'website'
    },
    validSortFields = new Set([
        ...Object.values(modeDefaultSortField),
        ...Object.keys(sortFieldToAlias)
    ]);

const
    countryByCode = new Map(CountryFlags.countries.map(c => [c.code.toLowerCase(), c.code.toUpperCase()])),
    countryByName = new Map([
        ...CountryFlags.countries.map(c => [c.name.toLowerCase(), c.code.toUpperCase()]),
        ...Object.entries(CountryFlags.aliasMap).map(([alias, code]) => [alias.toLowerCase(), code.toUpperCase()])
    ]),
    regionalCodes = new Set(['ak', 'bc', 'eu', 'hi', 'ia', 'lj', 'mb', 'ns', 'on', 'qc', 'sp', 'wi']);

/**
 * @summary Pure URL parsing, normalization, and canonical serialization for DevIndex Home profile
 * and filtered-view permalinks (including active filters, contribution mode, and sort order).
 *
 * Keeps URL query handling deterministic and side-effect free across `#/home?...`, `#home?...`,
 * `/home?...`, and boot-time `?search` fallback URLs (including legacy `?country=de#/home` and `?q=`).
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
     * @summary Returns the default primary sort field for the given contribution data mode.
     * @param {String} [mode='total'] Contribution mode (`total`, `public`, `private`, `commits`).
     * @returns {String}
     * @static
     */
    static getDefaultSortField(mode=defaultDataMode) {
        return modeDefaultSortField[PermalinkService.normalizeDataMode(mode)] || modeDefaultSortField.total
    }

    /**
     * @summary Resolves the active window base URL used to build absolute shareable links.
     * @param {String} [windowId] Target Neo window id.
     * @returns {String}
     * @static
     */
    static getShareBaseUrl(windowId) {
        let config = (windowId && Neo.windowConfigs?.[windowId]) || Neo.config;

        return config?.url?.href || config?.url?.base || ''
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
                let filter = store?.getFilter(property);

                if (!filter || filter.disabled) {
                    return null
                }

                return filter.value ?? null
            },
            activeSorter   = store?.sorters?.[0] || null,
            commitRatio    = getFilterValue('commitRatio'),
            sponsorsFilter = store?.getFilter('hasSponsors');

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
            sort    : activeSorter ? {direction: activeSorter.direction, property: activeSorter.property} : null,
            sponsors: Boolean(sponsorsFilter && !sponsorsFilter.disabled),
            user
        })
    }

    /**
     * @summary Serializes a permalink state into the canonical `/home` or `/home?...` route string,
     * omitting empty, false, and default (`mode=total`, mode-default sort) entries in a deterministic key order.
     * @param {Object} [state={}] Raw or normalized permalink state.
     * @returns {String}
     * @static
     */
    static formatHomeRoute(state={}) {
        let normalized = PermalinkService.normalizeState(state),
            params     = new URLSearchParams(),
            sortParam  = PermalinkService.formatSortParam(normalized.sort, normalized.mode);

        if (normalized.user)                     params.set('user',     normalized.user);
        if (normalized.country)                  params.set('country',  normalized.country);
        if (normalized.hireable)                 params.set('hireable', '1');
        if (normalized.sponsors)                 params.set('sponsors', '1');
        if (normalized.login)                    params.set('login',    normalized.login);
        if (normalized.name)                     params.set('name',     normalized.name);
        if (normalized.bio)                      params.set('bio',      normalized.bio);
        if (normalized.org)                      params.set('org',      normalized.org);
        if (normalized.repo)                     params.set('repo',     normalized.repo);
        if (normalized.noauto)                   params.set('noauto',   '1');
        if (normalized.mode !== defaultDataMode) params.set('mode',     normalized.mode);
        if (sortParam)                           params.set('sort',     sortParam);

        let query = params.toString();

        return query ? `/home?${query}` : '/home'
    }

    /**
     * @summary Formats a normalized sort descriptor into its compact canonical URL token (`<alias>:<asc|desc>`),
     * returning `null` when it matches the active mode's default descending total sort.
     * @param {Object|null} sort           Normalized sort `{property, direction}` or `null`.
     * @param {String}      [mode='total'] Active contribution mode.
     * @returns {String|null}
     * @static
     */
    static formatSortParam(sort, mode=defaultDataMode) {
        let normalized = PermalinkService.normalizeSort(sort, mode);

        if (!normalized) {
            return null
        }

        let defaultField = PermalinkService.getDefaultSortField(mode),
            token        = normalized.property === defaultField
                ? 'total'
                : (sortFieldToAlias[normalized.property] || normalized.property);

        return `${token}:${normalized.direction.toLowerCase()}`
    }

    /**
     * @summary Returns `true` when at least one non-default profile, filter, mode, or sort value is present.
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
            normalized.sort     ||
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
        if (typeof rawHash !== 'string') {
            return false
        }

        let trimmed = rawHash.trim();

        return homeHashRegex.test(trimmed.startsWith('#') ? trimmed.slice(1) : trimmed)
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
     * @summary Resolves an ISO 2-letter country code, full country name, or known alias into its canonical uppercase
     * ISO code via {@link Neo.util.CountryFlags}, returning `null` for blank or unrecognized values.
     * @param {String|null|undefined} value Raw country code or name input.
     * @returns {String|null}
     * @static
     */
    static normalizeCountry(value) {
        if (typeof value !== 'string') {
            return null
        }

        let cleaned = value.trim().toLowerCase();

        if (!cleaned) {
            return null
        }

        return countryByCode.get(cleaned) || countryByName.get(cleaned) || (regionalCodes.has(cleaned) ? cleaned.toUpperCase() : null)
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
     * @summary Normalizes a URL sort token (`'commits:desc'`, `'rank:asc'`, `'commitRatio:desc'`) or sorter object
     * against the active contribution mode, returning `null` for invalid fields or the mode's default sort.
     * @param {String|Object|null|undefined} value          Raw sort string or `{property, direction}` object.
     * @param {String}                       [mode='total'] Active contribution mode.
     * @returns {{direction: String, property: String}|null}
     * @static
     */
    static normalizeSort(value, mode=defaultDataMode) {
        if (!value) {
            return null
        }

        let rawProperty, rawDirection;

        if (typeof value === 'string') {
            let trimmed = value.trim();

            if (!trimmed) {
                return null
            }

            let colonIdx = trimmed.indexOf(':');

            if (colonIdx >= 0) {
                rawProperty  = trimmed.slice(0, colonIdx).trim();
                rawDirection = trimmed.slice(colonIdx + 1).trim()
            } else {
                rawProperty  = trimmed;
                rawDirection = 'DESC'
            }
        } else if (typeof value === 'object') {
            rawProperty  = value.property;
            rawDirection = value.direction || 'DESC'
        } else {
            return null
        }

        if (typeof rawProperty !== 'string' || !rawProperty) {
            return null
        }

        let defaultField = PermalinkService.getDefaultSortField(mode),
            lowerProp    = rawProperty.toLowerCase(),
            property     = null;

        if (lowerProp === 'total') {
            property = defaultField
        } else if (Object.hasOwn(sortAliasToField, lowerProp)) {
            property = sortAliasToField[lowerProp]
        } else if (validSortFields.has(rawProperty)) {
            property = rawProperty
        } else if (yearFieldRegex.test(lowerProp)) {
            property = lowerProp
        } else {
            for (let field of validSortFields) {
                if (field.toLowerCase() === lowerProp) {
                    property = field;
                    break
                }
            }
        }

        if (!property) {
            return null
        }

        let upperDir  = typeof rawDirection === 'string' ? rawDirection.trim().toUpperCase() : 'DESC',
            direction = upperDir === 'ASC' ? 'ASC' : (upperDir === 'DESC' || upperDir === '' ? 'DESC' : null);

        if (!direction) {
            return null
        }

        if (property === defaultField && direction === 'DESC') {
            return null
        }

        return {direction, property}
    }

    /**
     * @summary Produces a complete normalized Home permalink state object, mapping `q` into `bio` when `bio` is unset.
     * @param {Object} [raw={}] Partial raw state object.
     * @returns {Object}
     * @static
     */
    static normalizeState(raw={}) {
        let mode = PermalinkService.normalizeDataMode(raw?.mode),
            bio  = PermalinkService.normalizeText(raw?.bio) || PermalinkService.normalizeText(raw?.q);

        return {
            bio,
            country : PermalinkService.normalizeCountry(raw?.country),
            hireable: PermalinkService.normalizeBoolean(raw?.hireable),
            login   : PermalinkService.normalizeText(raw?.login),
            mode,
            name    : PermalinkService.normalizeText(raw?.name),
            noauto  : PermalinkService.normalizeBoolean(raw?.noauto),
            org     : PermalinkService.normalizeText(raw?.org),
            repo    : PermalinkService.normalizeText(raw?.repo),
            sort    : PermalinkService.normalizeSort(raw?.sort, mode),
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
     * @summary Parses a Home hash route (`#/home?...`, `#home?...`, `/home?...`, `home?...`)
     * or bare search query (`?user=...&country=...&bio=C#`) into a normalized Home permalink state.
     * Preserves literal `#` characters inside query values such as `bio=C#`.
     * Non-Home hash routes (such as `#/compare?compare=...`) return an empty default state.
     * @param {String|null|undefined} raw Raw hash route or query string.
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

        if (value.startsWith('#')) {
            let routePart = value.slice(1);

            if (!homeHashRegex.test(routePart)) {
                return PermalinkService.normalizeState()
            }

            let qIdx = routePart.indexOf('?');

            queryPart = qIdx >= 0 ? routePart.slice(qIdx + 1) : ''
        } else if (value.startsWith('/') || /^home(?:\?|$)/i.test(value)) {
            if (!homeHashRegex.test(value)) {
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
