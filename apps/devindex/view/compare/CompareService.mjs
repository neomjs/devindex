import Base from '../../../../node_modules/neo.mjs/src/core/Base.mjs';

/**
 * @summary Aligned timeline geometry, career-span helpers, metric-leader detection, and URL query
 * parsing for DevIndex head-to-head developer career comparison.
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
         * CSS custom property tokens for up to 5 distinct developer timeline series.
         * @member {String[]} seriesColors
         */
        seriesColors: [
            'var(--devindex-compare-series-1)',
            'var(--devindex-compare-series-2)',
            'var(--devindex-compare-series-3)',
            'var(--devindex-compare-series-4)',
            'var(--devindex-compare-series-5)'
        ],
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
        let cleaned = String(login || '').trim().replace(/^@+/, ''),
            list    = Array.isArray(currentLogins) ? [...currentLogins] : [],
            lower   = cleaned.toLowerCase();

        if (!cleaned) {
            return {added: false, atCapacity: false, logins: list}
        }

        if (list.some(item => item.toLowerCase() === lower)) {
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
     * @param {Object}                     [data={}]         Timeline build options.
     * @param {String}                     [data.metric='total'] Contribution series (`'total' | 'public' | 'commits' | 'private'`).
     * @param {DevIndex.model.Contributor[]} [data.records=[]] Hydrated contributor records in display order.
     * @param {String}                     [data.size='large'] Viewport size breakpoint (`'x-small' | 'small' | 'medium' | 'large'`).
     * @returns {Object}
     */
    buildAlignedTimeline({metric='total', records=[], size='large'}={}) {
        let me          = this,
            preset      = me.chartPresets[size] || me.chartPresets.large,
            {chartHeight, chartWidth, minTickGap, padBottom, padLeft, padRight, padTop} = preset,
            plotWidth   = chartWidth  - padLeft - padRight,
            plotHeight  = chartHeight - padTop  - padBottom,
            currentYear = new Date().getFullYear();

        if (!Array.isArray(records) || records.length === 0) {
            return {
                chartHeight,
                chartWidth,
                maxValue: 0,
                padBottom,
                padLeft,
                padRight,
                padTop,
                plotHeight,
                plotWidth,
                series  : [],
                xTicks  : [],
                yTicks  : [],
                years   : []
            }
        }

        let minYear = Infinity,
            maxYear = -Infinity;

        for (let record of records) {
            let firstYear = Number(record?.firstYear) || null,
                len       = Array.isArray(record?.yearsArray) ? record.yearsArray.length : 0;

            if (firstYear && firstYear > 0) {
                if (firstYear < minYear) {
                    minYear = firstYear
                }

                let endYear = len ? firstYear + len - 1 : firstYear;

                if (endYear > maxYear) {
                    maxYear = endYear
                }
            }
        }

        if (!Number.isFinite(minYear) || !Number.isFinite(maxYear)) {
            minYear = currentYear;
            maxYear = currentYear
        }

        let years = [];

        for (let year = minYear; year <= maxYear; year++) {
            years.push(year)
        }

        let rawSeries = records.map((record, idx) => {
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

                    return Number(source[offset]) || 0
                });

            return {
                color: me.seriesColors[idx % me.seriesColors.length],
                login: record.login,
                name : record.name || record.login,
                values
            }
        });

        let maxValue = 0;

        for (let s of rawSeries) {
            for (let v of s.values) {
                if (v !== null && v > maxValue) {
                    maxValue = v
                }
            }
        }

        let scaleMax = maxValue > 0 ? maxValue : 1,
            xStep    = years.length > 1 ? plotWidth / (years.length - 1) : 0;

        let series = rawSeries.map(s => {
            let points = [];

            s.values.forEach((value, index) => {
                if (value !== null) {
                    let x = years.length > 1 ? padLeft + index * xStep : padLeft + plotWidth / 2,
                        y = padTop + plotHeight - (value / scaleMax) * plotHeight;

                    points.push({
                        value,
                        x   : Math.round(x * 10) / 10,
                        y   : Math.round(y * 10) / 10,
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
            let value = Math.round(maxValue * ratio),
                y     = Math.round((padTop + plotHeight - ratio * plotHeight) * 10) / 10;

            return {
                label: me.formatCompactNumber(value),
                value,
                y
            }
        });

        let xTicks = [];

        if (years.length === 1) {
            xTicks.push({
                x   : Math.round((padLeft + plotWidth / 2) * 10) / 10,
                year: years[0]
            })
        } else {
            let lastX  = -Infinity,
                finalX = padLeft + plotWidth;

            years.forEach((year, index) => {
                let x = padLeft + index * xStep;

                if (index === 0) {
                    xTicks.push({x: Math.round(x * 10) / 10, year});
                    lastX = x
                } else if (index === years.length - 1) {
                    xTicks.push({x: Math.round(x * 10) / 10, year})
                } else if ((x - lastX) >= minTickGap && (finalX - x) >= minTickGap) {
                    xTicks.push({x: Math.round(x * 10) / 10, year});
                    lastX = x
                }
            })
        }

        return {
            chartHeight,
            chartWidth,
            maxValue,
            padBottom,
            padLeft,
            padRight,
            padTop,
            plotHeight,
            plotWidth,
            series,
            xTicks,
            yTicks,
            years
        }
    }

    /**
     * @summary Builds an avatar URL sized to `size` pixels (matching `ProfileContainer#getAvatarUrl`).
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

        if (n >= 1000000) {
            return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`
        }

        if (n >= 1000) {
            return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
        }

        return String(Math.round(n))
    }

    /**
     * @summary Encodes compared logins into the canonical `/compare` hash route.
     * @param {String[]} logins Ordered list of GitHub logins to encode.
     * @returns {String}
     */
    formatCompareRoute(logins) {
        let normalized = this.parseCompareParam(Array.isArray(logins) ? logins.join(',') : '');

        if (!normalized.length) {
            return '/compare'
        }

        return `/compare?compare=${normalized.map(login => encodeURIComponent(login)).join(',')}`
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
                activeYears++
            }

            if (count >= peakContributions && count > 0) {
                peakContributions = count;
                peakYear          = firstYear ? firstYear + idx : null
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

        let me     = this,
            stats  = records.map(record => me.getCareerStats(record)),
            ranks  = records.map(record => record.initialRank ?? record.rank).filter(r => Number.isFinite(r) && r > 0);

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

        if (metric === 'commits') {
            return Array.isArray(record?.commitsArray) ? record.commitsArray : []
        }

        if (metric === 'private') {
            return priv
        }

        if (metric === 'public') {
            return total.map((val, idx) => Math.max(0, (Number(val) || 0) - (Number(priv[idx]) || 0)))
        }

        return total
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
                queryPart  = queryStart >= 0 ? value.slice(queryStart + 1) : value.replace(/^#/, ''),
                params     = new URLSearchParams(queryPart);

            value = params.get('compare') || ''
        }

        if (!value) {
            return []
        }

        let seen   = new Set(),
            logins = [];

        for (let token of value.split(',')) {
            let cleaned = token.trim().replace(/^@+/, ''),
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
        let lower = String(login || '').trim().replace(/^@+/, '').toLowerCase();

        if (!Array.isArray(currentLogins)) {
            return []
        }

        return currentLogins.filter(item => item.toLowerCase() !== lower)
    }
}

export default Neo.setupClass(CompareService);
