import Base         from '../../../../node_modules/neo.mjs/src/core/Base.mjs';
import CountryFlags from '../../../../node_modules/neo.mjs/src/util/CountryFlags.mjs';
import SavedViews   from '../../store/SavedViews.mjs';

const
    countryByCode     = new Map(CountryFlags.countries.map(c => [c.code.toLowerCase(), c.code.toUpperCase()])),
    countryByName     = new Map([
        ...CountryFlags.countries.map(c => [c.name.toLowerCase(), c.code.toUpperCase()]),
        ...Object.entries(CountryFlags.aliasMap).map(([alias, code]) => [alias.toLowerCase(), code.toUpperCase()])
    ]),
    dataModePrefixes  = {commits: 'c', private: 'p', public: 'pu', total: ''},
    defaultSortByMode = {commits: 'totalCommits', private: 'totalPrivateContributions', public: 'totalPublicContributions', total: 'totalContributions'},
    directSortFields  = new Set(['activity', 'company', 'followers', 'heuristics', 'id', 'login', 'rank', 'twitter', 'website']),
    homeHashRegex     = /^\/?home(?:\?|$)/i,
    regionalCodes     = new Set(['ak', 'bc', 'eu', 'hi', 'ia', 'lj', 'mb', 'ns', 'on', 'qc', 'sp', 'wi']),
    sortAliasToField  = {
        commits: 'commitRatio', hireable: 'isHireable', impact: 'heuristics', linkedin: 'linkedinUrl',
        orgs: 'organizations', private: 'privateContributionsRatio', repo: 'topRepoCount', since: 'firstYear',
        sponsors: 'hasSponsors', toprepo: 'topRepoCount', updated: 'lastUpdated', user: 'login'
    },
    sortFieldToAlias  = {
        commitRatio: 'commits', firstYear: 'since', hasSponsors: 'sponsors', isHireable: 'hireable',
        lastUpdated: 'updated', linkedinUrl: 'linkedin', organizations: 'orgs',
        privateContributionsRatio: 'private', topRepoCount: 'repo'
    },
    totalSortFields   = new Set(Object.values(defaultSortByMode)),
    truthyFlags       = new Set(['1', 'true', 'yes']),
    validSortFields   = new Set([...totalSortFields, ...directSortFields, ...Object.keys(sortFieldToAlias)]),
    yearFieldRegex    = /^(?:c|p|pu)?y\d{4}$/;

/**
 * @summary Converts between {@link DevIndex.store.SavedViews} view snapshots (plus optional `user`)
 * and canonical DevIndex Home permalinks, with shared clipboard feedback.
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
     * @summary Builds an absolute canonical `#/home?...` share URL, stripping any stale query string.
     * @param {Object} [data={}] Share URL options (`baseUrl`, `state`, `user`, `windowId`).
     * @returns {String}
     * @static
     */
    static buildShareUrl({baseUrl, state={}, user=null, windowId}={}) {
        let config = (windowId && Neo.windowConfigs?.[windowId]) || Neo.config,
            origin = baseUrl ?? config?.url?.href ?? config?.url?.base ?? '',
            hash   = `#${PermalinkService.formatHomeRoute(state, user)}`;
        if (!origin || typeof origin !== 'string') return hash;
        try {
            let url = new URL(origin);
            url.search = '';
            url.hash   = hash;
            return url.toString()
        } catch {
            return hash
        }
    }

    /**
     * @summary Copies `url` via `DomAccess.writeClipboardText`, shows temporary `"Copied!"` feedback, and resets.
     * @param {Object} data Copy-feedback options (`button`, `failText`, `onReset`, `owner`, `status`, `successText`, `tokenKey`, `url`, `windowId`).
     * @returns {Promise<Boolean>}
     * @static
     */
    static async copyWithFeedback({button, failText, onReset, owner, status, successText, tokenKey, url, windowId}) {
        let token  = ++owner[tokenKey],
            copied = false;
        try { copied = Boolean(await Neo.main.DomAccess?.writeClipboardText?.({text: url, windowId})) } catch {}
        if (owner.isDestroyed || owner[tokenKey] !== token) return copied;
        if (copied) {
            button?.set({iconCls: 'fa-solid fa-check', text: 'Copied!'});
            status && (status.text = successText)
        } else if (status) {
            status.text = failText
        }
        await owner.timeout(2000);
        !owner.isDestroyed && owner[tokenKey] === token && onReset();
        return copied
    }

    /**
     * @summary Serializes a `SavedViews` view state (plus optional `user`) into `/home` or `/home?...`.
     * @param {Object}      [state={}]  View state snapshot (`{dataMode, filters, sortDirection, sortProperty, user}`).
     * @param {String|null} [user=null] Optional profile login override.
     * @returns {String}
     * @static
     */
    static formatHomeRoute(state={}, user=null) {
        let preset       = SavedViews.normalizePreset(state),
            {filters}    = preset,
            country      = PermalinkService.normalizeCountry(filters.countryCode),
            login        = PermalinkService.normalizeLogin(user ?? state?.user),
            sort         = PermalinkService.normalizeSort({direction: preset.sortDirection, property: preset.sortProperty}, preset.dataMode),
            defaultField = defaultSortByMode[preset.dataMode] || defaultSortByMode.total,
            sortToken    = sort ? `${sort.property === defaultField ? 'total' : (sortFieldToAlias[sort.property] || sort.property)}:${sort.direction.toLowerCase()}` : null,
            params       = new URLSearchParams();

        login                       && params.set('user',     login);
        country                     && params.set('country',  country);
        filters.isHireable          && params.set('hireable', '1');
        filters.hasSponsors         && params.set('sponsors', '1');
        filters.login               && params.set('login',    filters.login);
        filters.name                && params.set('name',     filters.name);
        filters.bio                 && params.set('bio',      filters.bio);
        filters.organization        && params.set('org',      filters.organization);
        filters.topRepo             && params.set('repo',     filters.topRepo);
        filters.commitRatio != null && params.set('noauto',   '1');
        preset.dataMode !== 'total' && params.set('mode',     preset.dataMode);
        sortToken                   && params.set('sort',     sortToken);

        let query = params.toString();
        return query ? `/home?${query}` : '/home'
    }

    /**
     * @summary Reports whether `state` encodes any non-default profile, filter, mode, or sort parameter.
     * @param {Object} [state={}] View state or parsed permalink object.
     * @returns {Boolean}
     * @static
     */
    static hasActiveState(state={}) {
        return PermalinkService.formatHomeRoute(state) !== '/home'
    }

    /**
     * @summary Checks whether a hash or route string targets the Home view (`#/home`, `#home`, `/home?...`, `home?...`).
     * @param {String|null|undefined} rawHash Raw hash or route string.
     * @returns {Boolean}
     * @static
     */
    static isHomeHash(rawHash) {
        if (typeof rawHash !== 'string') return false;
        let trimmed = rawHash.trim();
        return homeHashRegex.test(trimmed.startsWith('#') ? trimmed.slice(1) : trimmed)
    }

    /**
     * @summary Resolves an ISO code, country name, alias, or regional code via {@link Neo.util.CountryFlags}.
     * @param {String|null|undefined} value Raw country code or name input.
     * @returns {String|null}
     * @static
     */
    static normalizeCountry(value) {
        let cleaned = typeof value === 'string' ? value.trim().toLowerCase() : '';
        return cleaned ? (countryByCode.get(cleaned) || countryByName.get(cleaned) || (regionalCodes.has(cleaned) ? cleaned.toUpperCase() : null)) : null
    }

    /**
     * @summary Trims whitespace and leading `@` prefixes from a GitHub login, returning `null` when blank.
     * @param {String|null|undefined} login Raw GitHub login input.
     * @returns {String|null}
     * @static
     */
    static normalizeLogin(login) {
        return (login == null ? '' : String(login).trim().replace(/^@+/, '')) || null
    }

    /**
     * @summary Normalizes a URL sort token or sorter object against `dataMode`, returning `null` for invalid/default sorts.
     * @param {String|Object|null|undefined} value              Raw sort string or `{property, direction}` object.
     * @param {String}                       [dataMode='total'] Active contribution mode.
     * @returns {{direction: String, property: String}|null}
     * @static
     */
    static normalizeSort(value, dataMode='total') {
        if (!value) return null;
        let rawProperty, rawDirection;
        if (typeof value === 'string') {
            let trimmed  = value.trim(),
                colonIdx = trimmed.indexOf(':');
            if (!trimmed) return null;
            rawProperty  = colonIdx >= 0 ? trimmed.slice(0, colonIdx).trim() : trimmed;
            rawDirection = colonIdx >= 0 ? trimmed.slice(colonIdx + 1).trim() : 'DESC'
        } else if (typeof value === 'object') {
            rawProperty  = value.property;
            rawDirection = value.direction || 'DESC'
        } else {
            return null
        }
        if (typeof rawProperty !== 'string' || !rawProperty) return null;
        let defaultField = defaultSortByMode[dataMode] || defaultSortByMode.total,
            lowerProp    = rawProperty.toLowerCase(),
            property     = lowerProp === 'total' ? defaultField
                : Object.hasOwn(sortAliasToField, lowerProp) ? sortAliasToField[lowerProp]
                : validSortFields.has(rawProperty) ? rawProperty
                : yearFieldRegex.test(lowerProp) ? lowerProp : null;
        if (!property) {
            for (let field of validSortFields) {
                if (field.toLowerCase() === lowerProp) { property = field; break }
            }
        }
        if (!property) return null;
        if (yearFieldRegex.test(property)) {
            property = (dataModePrefixes[dataMode] ?? '') + 'y' + property.slice(-4)
        } else if (totalSortFields.has(property)) {
            property = defaultField
        }
        let upperDir  = typeof rawDirection === 'string' ? rawDirection.trim().toUpperCase() : 'DESC',
            direction = upperDir === 'ASC' ? 'ASC' : (upperDir === 'DESC' || upperDir === '' ? 'DESC' : null);
        return direction && !(property === defaultField && direction === 'DESC') ? {direction, property} : null
    }

    /**
     * @summary Parses a Home route or query string (preserving literal `#` values like `bio=C#`) into a
     * `SavedViews`-compatible preset object plus `user`. Non-Home hashes return clean default state.
     * @param {String|null|undefined} raw Raw hash route or query string.
     * @returns {{dataMode: String, filters: Object, sortDirection: String, sortProperty: String, user: String|null}}
     * @static
     */
    static parse(raw) {
        let empty = {...SavedViews.normalizePreset(), user: null},
            value = typeof raw === 'string' ? raw.trim() : '';
        if (!value) return empty;
        let queryPart = '';
        if (value.startsWith('#') || value.startsWith('/') || /^home(?:\?|$)/i.test(value)) {
            let routePart = value.startsWith('#') ? value.slice(1) : value,
                qIdx      = routePart.indexOf('?');
            if (!homeHashRegex.test(routePart)) return empty;
            queryPart = qIdx >= 0 ? routePart.slice(qIdx + 1) : ''
        } else {
            queryPart = value.startsWith('?') ? value.slice(1) : value
        }
        if (!queryPart) return empty;
        let rawMap = {};
        for (let [rawKey, rawVal] of new URLSearchParams(queryPart).entries()) {
            let key = rawKey.trim().toLowerCase();
            key && !Object.hasOwn(rawMap, key) && (rawMap[key] = rawVal)
        }
        let isTruthy = val => typeof val === 'string' && truthyFlags.has(val.trim().toLowerCase()),
            base     = SavedViews.normalizePreset({dataMode: rawMap.mode}),
            sort     = PermalinkService.normalizeSort(rawMap.sort, base.dataMode);
        return {
            ...SavedViews.normalizePreset({
                dataMode     : base.dataMode,
                filters      : {
                    bio         : (rawMap.bio?.trim() || rawMap.q?.trim()) || null,
                    commitRatio : isTruthy(rawMap.noauto) ? 90 : null,
                    countryCode : PermalinkService.normalizeCountry(rawMap.country),
                    hasSponsors : isTruthy(rawMap.sponsors),
                    isHireable  : isTruthy(rawMap.hireable) ? true : null,
                    login       : rawMap.login || null,
                    name        : rawMap.name  || null,
                    organization: rawMap.org   || null,
                    topRepo     : rawMap.repo  || null
                },
                sortDirection: sort?.direction,
                sortProperty : sort?.property
            }),
            user: PermalinkService.normalizeLogin(rawMap.user)
        }
    }
}

export default Neo.setupClass(PermalinkService);
