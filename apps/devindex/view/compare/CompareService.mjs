import Base from '../../../../node_modules/neo.mjs/src/core/Base.mjs';

/**
 * @summary Aligned timeline geometry, career-span helpers, metric-leader detection, URL query
 * parsing, and shared selection/focus helpers for DevIndex head-to-head developer comparison.
 *
 * Operates directly on hydrated `DevIndex.model.Contributor` records retrieved via `store.get(login)`
 * so model calculated fields and `Heuristics` thresholds remain the single source of truth.
 *
 * @class DevIndex.view.compare.CompareService
 * @extends Neo.core.Base
 * @singleton
 */
class CompareService extends Base {
    static config = {
        /**
         * @member {String} className='DevIndex.view.compare.CompareService'
         * @protected
         */
        className: 'DevIndex.view.compare.CompareService',
        /**
         * Responsive SVG drawing geometries keyed by `Viewport#size` breakpoints so axis labels stay
         * legible down to 360px mobile viewports.
         * @member {Object} chartPresets
         */
        chartPresets: {
            'x-small': {chartHeight: 200, chartWidth: 340,  minTickGap: 52, padBottom: 28, padLeft: 46, padRight: 18, padTop: 14},
            small    : {chartHeight: 215, chartWidth: 680,  minTickGap: 58, padBottom: 30, padLeft: 54, padRight: 20, padTop: 16},
            medium   : {chartHeight: 215, chartWidth: 1120, minTickGap: 64, padBottom: 30, padLeft: 58, padRight: 22, padTop: 16},
            large    : {chartHeight: 215, chartWidth: 1120, minTickGap: 64, padBottom: 30, padLeft: 58, padRight: 22, padTop: 16}
        },
        /**
         * Maximum number of developers admitted to one head-to-head comparison.
         * @member {Number} maxContributors=5
         */
        maxContributors: 5,
        /**
         * @member {Boolean} singleton=true
         * @protected
         */
        singleton: true
    }

    /**
     * @summary Adds `login` to `currentLogins` if not already present (case-insensitive) and below `maxContributors`.
     * @param {String[]} currentLogins Currently selected comparison logins.
     * @param {String}   login         Candidate GitHub login to add.
     * @returns {{added: Boolean, atCapacity: Boolean, logins: String[]}}
     */
    addLogin(currentLogins, login) {
        let cleaned = this.normalizeLogin(login),
            list    = Array.isArray(currentLogins) ? [...currentLogins] : [],
            lower   = cleaned.toLowerCase();

        if (!cleaned || list.some(item => item.toLowerCase() === lower)) {
            return {added: false, atCapacity: false, logins: list}
        }

        if (list.length >= this.maxContributors) {
            return {added: false, atCapacity: true, logins: list}
        }

        list.push(cleaned);

        return {added: true, atCapacity: false, logins: list}
    }

    /**
     * @summary Computes the shared calendar-year X-axis, aligned per-developer series values, Y-axis ticks,
     * and responsive SVG polyline/point geometry directly from hydrated `Contributor` records.
     * @param {Object}                       [data={}]         Timeline build options.
     * @param {String}                       [data.metric='total'] Contribution series (`'total' | 'public' | 'commits' | 'private'`).
     * @param {DevIndex.model.Contributor[]} [data.records=[]] Hydrated contributor records in display order.
     * @param {String}                       [data.size='large'] Viewport size breakpoint (`'x-small' | 'small' | 'medium' | 'large'`).
     * @returns {Object}
     */
    buildAlignedTimeline({metric='total', records=[], size='large'}={}) {
        let me         = this,
            preset     = me.chartPresets[size] || me.chartPresets.large,
            {chartHeight, chartWidth, minTickGap, padBottom, padLeft, padRight, padTop} = preset,
            plotWidth  = chartWidth  - padLeft - padRight,
            plotHeight = chartHeight - padTop  - padBottom,
            round1     = n => Math.round(n * 10) / 10,
            base       = {chartHeight, chartWidth, maxValue: 0, padBottom, padLeft, padRight, padTop, plotHeight, plotWidth};

        if (!Array.isArray(records) || records.length === 0) {
            return {...base, series: [], xTicks: [], yTicks: [], years: []}
        }

        let minYear = Infinity,
            maxYear = -Infinity;

        for (let record of records) {
            let firstYear = Number(record?.firstYear) || null,
                len       = Array.isArray(record?.yearsArray) ? record.yearsArray.length : 0;

            if (firstYear > 0) {
                minYear = Math.min(minYear, firstYear);
                maxYear = Math.max(maxYear, len ? firstYear + len - 1 : firstYear)
            }
        }

        if (!Number.isFinite(minYear) || !Number.isFinite(maxYear)) {
            minYear = maxYear = new Date().getFullYear()
        }

        let years    = Array.from({length: maxYear - minYear + 1}, (_, i) => minYear + i),
            maxValue = 0;

        let rawSeries = records.map(record => {
            let firstYear = Number(record?.firstYear) || null,
                source    = me.getMetricSeries(record, metric),
                values    = years.map(year => {
                    if (!firstYear || year < firstYear) {
                        return null
                    }

                    let offset = year - firstYear;

                    if (offset < 0 || offset >= source.length) {
                        return null
                    }

                    let val = Number(source[offset]) || 0;

                    if (val > maxValue) {
                        maxValue = val
                    }

                    return val
                });

            return {login: record.login, name: record.name || record.login, values}
        });

        let scaleMax = maxValue > 0 ? maxValue : 1,
            xStep    = years.length > 1 ? plotWidth / (years.length - 1) : 0;

        let series = rawSeries.map(s => {
            let points = [];

            s.values.forEach((value, index) => {
                if (value !== null) {
                    points.push({
                        value,
                        x   : round1(years.length > 1 ? padLeft + index * xStep : padLeft + plotWidth / 2),
                        y   : round1(padTop + plotHeight - (value / scaleMax) * plotHeight),
                        year: years[index]
                    })
                }
            });

            return {
                ...s,
                pathD: points.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x},${pt.y}`).join(' '),
                points
            }
        });

        let yTicks = [0, 0.25, 0.5, 0.75, 1].map(ratio => {
            let value = Math.round(maxValue * ratio);

            return {
                label: me.formatCompactNumber(value),
                value,
                y    : round1(padTop + plotHeight - ratio * plotHeight)
            }
        });

        let xTicks = [];

        if (years.length === 1) {
            xTicks.push({x: round1(padLeft + plotWidth / 2), year: years[0]})
        } else {
            let lastX  = -Infinity,
                finalX = padLeft + plotWidth;

            years.forEach((year, index) => {
                let x = padLeft + index * xStep;

                if (index === 0 || index === years.length - 1 || ((x - lastX) >= minTickGap && (finalX - x) >= minTickGap)) {
                    xTicks.push({x: round1(x), year});

                    if (index !== years.length - 1) {
                        lastX = x
                    }
                }
            })
        }

        return {...base, maxValue, series, xTicks, yTicks, years}
    }

    /**
     * @summary Builds an avatar URL sized to `size` pixels.
     * @param {String|null} src       GitHub numeric avatar ID or full URL.
     * @param {Number}      [size=96] Requested pixel dimension.
     * @returns {String}
     */
    formatAvatarUrl(src, size=96) {
        if (!src) {
            return ''
        }

        let str = String(src);

        if (!str.startsWith('http')) {
            return `https://avatars.githubusercontent.com/u/${str}?v=4&s=${size}`
        }

        try {
            let url = new URL(str);
            url.searchParams.set('s', size);
            return url.toString()
        } catch {
            return str
        }
    }

    /**
     * @summary Formats a count concisely for chart axes (`12.4k`, `1.2M`).
     * @param {Number} value Numeric contribution count to format.
     * @returns {String}
     */
    formatCompactNumber(value) {
        let n = Number(value) || 0;

        if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
        if (n >= 1000)    return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
        return String(Math.round(n))
    }

    /**
     * @summary Encodes compared logins into the canonical `/compare` hash route.
     * @param {String[]} logins Ordered list of GitHub logins to encode.
     * @returns {String}
     */
    formatCompareRoute(logins) {
        let normalized = this.parseCompareParam(Array.isArray(logins) ? logins.join(',') : '');

        return normalized.length
            ? `/compare?compare=${normalized.map(login => encodeURIComponent(login)).join(',')}`
            : '/compare'
    }

    /**
     * @summary Derives peak-year and active-span statistics directly from a hydrated `Contributor` record.
     * @param {DevIndex.model.Contributor} record Hydrated contributor record.
     * @returns {{activeSpan: String, activeYears: Number, lastYear: Number|null, peakContributions: Number, peakYear: Number|null}}
     */
    getCareerStats(record) {
        let firstYear         = Number(record?.firstYear) || null,
            yearsArray        = Array.isArray(record?.yearsArray) ? record.yearsArray : [],
            lastYear          = firstYear && yearsArray.length ? firstYear + yearsArray.length - 1 : firstYear,
            activeYears       = 0,
            peakContributions = 0,
            peakYear          = null;

        yearsArray.forEach((val, idx) => {
            let count = Number(val) || 0;

            if (count > 0) {
                activeYears++;

                if (count >= peakContributions) {
                    peakContributions = count;
                    peakYear          = firstYear ? firstYear + idx : null
                }
            }
        });

        return {
            activeSpan: firstYear && lastYear ? `${firstYear}–${lastYear}` : '—',
            activeYears,
            lastYear,
            peakContributions,
            peakYear
        }
    }

    /**
     * @summary Computes the best value per metric across 2+ hydrated `Contributor` records so leader badges highlight accurately.
     * @param {DevIndex.model.Contributor[]} records Hydrated contributor records.
     * @returns {Object}
     */
    getMetricLeaders(records) {
        if (!Array.isArray(records) || records.length < 2) {
            return {}
        }

        let stats = records.map(record => this.getCareerStats(record)),
            ranks = records.map(record => record.initialRank ?? record.rank).filter(r => Number.isFinite(r) && r > 0);

        return {
            activeYears       : Math.max(...stats.map(s => s.activeYears)),
            commitRatio       : Math.max(...records.map(r => Number((r.commitRatio || 0).toFixed(1)))),
            followers         : Math.max(...records.map(r => Number(r.followers) || 0)),
            peakContributions : Math.max(...stats.map(s => s.peakContributions)),
            rank              : ranks.length ? Math.min(...ranks) : null,
            totalContributions: Math.max(...records.map(r => Number(r.totalContributions) || 0))
        }
    }

    /**
     * @summary Reads the per-year series array for `metric` directly from a hydrated `Contributor` record.
     * @param {DevIndex.model.Contributor} record Hydrated contributor record.
     * @param {String}                     metric Series key (`'total' | 'public' | 'commits' | 'private'`).
     * @returns {Number[]}
     */
    getMetricSeries(record, metric) {
        let total = Array.isArray(record?.yearsArray) ? record.yearsArray : [],
            priv  = Array.isArray(record?.privateContributions) ? record.privateContributions : [];

        if (metric === 'commits') return Array.isArray(record?.commitsArray) ? record.commitsArray : [];
        if (metric === 'private') return priv;
        if (metric === 'public')  return total.map((val, idx) => Math.max(0, (Number(val) || 0) - (Number(priv[idx]) || 0)));
        return total
    }

    /**
     * @summary Mutates the comparison login selection through the enclosing `ViewportController` when mounted
     * inside a viewport, falling back to updating `component.compareLogins` directly in standalone usage.
     * @param {Neo.component.Base}           component Component owning a `compareLogins` config.
     * @param {'add'|'clear'|'remove'|'set'} action    Mutation operation to execute.
     * @param {String|String[]}              [payload] Login or login list for `add`, `remove`, or `set`.
     * @returns {*}
     */
    mutateLogins(component, action, payload) {
        let me         = this,
            controller = component?.up?.('viewport')?.getController?.();

        if (action === 'add') {
            if (controller?.addCompareLogin) return controller.addCompareLogin(payload);

            let result = me.addLogin(component.compareLogins, payload);
            if (result.added) component.compareLogins = result.logins;
            return result
        }

        if (action === 'remove') {
            return controller?.removeCompareLogin
                ? controller.removeCompareLogin(payload)
                : (component.compareLogins = me.removeLogin(component.compareLogins, payload))
        }

        if (action === 'clear') {
            return controller?.onClearCompare ? controller.onClearCompare() : (component.compareLogins = [])
        }

        if (action === 'set') {
            let next = me.parseCompareParam(Array.isArray(payload) ? payload.join(',') : '');

            controller?.setCompareLogins?.(next);

            if ((component.compareLogins?.length || 0) !== next.length) {
                component.compareLogins = next
            }

            return next
        }
    }

    /**
     * @summary Trims whitespace and leading `@` prefixes from a GitHub login string.
     * @param {String|null|undefined} login Raw GitHub login input.
     * @returns {String}
     */
    normalizeLogin(login) {
        return String(login || '').trim().replace(/^@+/, '')
    }

    /**
     * @summary Parses a `?compare=login1,login2` query string, hash fragment query, or raw comma list into
     * case-insensitively deduplicated logins capped at `maxContributors`.
     * @param {String|null|undefined} raw Raw query string, hash fragment, or comma-delimited login list.
     * @returns {String[]}
     */
    parseCompareParam(raw) {
        if (!raw || typeof raw !== 'string') {
            return []
        }

        let value = raw.trim();

        if (!value) {
            return []
        }

        if (value.includes('?') || value.includes('=') || value.startsWith('#')) {
            let queryStart = value.indexOf('?'),
                queryPart  = queryStart >= 0 ? value.slice(queryStart + 1) : value.replace(/^#/, '');

            value = new URLSearchParams(queryPart).get('compare') || ''
        }

        if (!value) {
            return []
        }

        let seen   = new Set(),
            logins = [];

        for (let token of value.split(',')) {
            let cleaned = this.normalizeLogin(token),
                lower   = cleaned.toLowerCase();

            if (!cleaned || seen.has(lower)) {
                continue
            }

            seen.add(lower);
            logins.push(cleaned);

            if (logins.length >= this.maxContributors) {
                break
            }
        }

        return logins
    }

    /**
     * @summary Removes `login` (case-insensitive) from `currentLogins`.
     * @param {String[]} currentLogins Currently selected comparison logins.
     * @param {String}   login         GitHub login to remove.
     * @returns {String[]}
     */
    removeLogin(currentLogins, login) {
        let lower = this.normalizeLogin(login).toLowerCase();

        return Array.isArray(currentLogins)
            ? currentLogins.filter(item => item.toLowerCase() !== lower)
            : []
    }

    /**
     * @summary Restores focus to the adjacent surviving control after a removal, or to `resolveFallback()`
     * when zero items remain, optionally awaiting an async VDOM update promise first.
     * @param {Object}                                 options
     * @param {Promise<*>|null}                        [options.after=null]    Optional promise to await before focusing.
     * @param {Number}                                 options.count           Surviving item count after removal.
     * @param {Function}                               options.focusItem       `(index, modality) => void` focusing the clamped survivor.
     * @param {{index: Number, modality: String}|null} options.focusRequest    Captured removal slot and input modality.
     * @param {Neo.core.Base}                          options.owner           Owning component checked for `isDestroyed`.
     * @param {Function}                               options.resolveFallback `() => Neo.component.Base|null` invoked when `count === 0`.
     */
    restoreFocusAfterRemoval({after=null, count, focusItem, focusRequest, owner, resolveFallback}) {
        if (!focusRequest) {
            return
        }

        let apply = () => {
            if (owner?.isDestroyed) {
                return
            }

            if (count > 0) {
                focusItem(Math.min(focusRequest.index, count - 1), focusRequest.modality)
            } else {
                resolveFallback?.()?.focus?.({modality: focusRequest.modality})
            }
        };

        after ? after.then(apply, () => {}) : apply()
    }
}

export default Neo.setupClass(CompareService);
