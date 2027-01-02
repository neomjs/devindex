import Base from '../../../../node_modules/neo.mjs/src/core/Base.mjs';

/**
 * @summary Pure calculation, store lookup, aligned timeline geometry, heuristics formatting, and URL
 * query parsing for DevIndex head-to-head developer career comparison.
 *
 * Operates directly on both hydrated `DevIndex.model.Contributor` records and raw Turbo-mode JSON
 * objects (`l`, `n`, `tc`, `fy`, `y`, `cy`, `py`, `fl`, `hm`, `tr`, `cc`, `i`) so comparisons never
 * force full 50,000-record instantiation.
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
     * @summary Computes shared calendar-year X-axis, aligned per-developer series values, Y-axis ticks,
     * and SVG polyline/point geometry for the requested contribution metric.
     * @param {Object[]} summaries         Normalized developer summaries from {@link #extractContributorSummary}.
     * @param {String}   [metric='total']  Contribution series (`'total' | 'public' | 'commits' | 'private'`).
     * @returns {Object}
     */
    buildAlignedTimeline(summaries, metric='total') {
        let me          = this,
            currentYear = new Date().getFullYear(),
            chartWidth  = 1120,
            chartHeight = 225,
            padLeft     = 58,
            padRight    = 20,
            padTop      = 16,
            padBottom   = 30,
            plotWidth   = chartWidth  - padLeft - padRight,
            plotHeight  = chartHeight - padTop  - padBottom;

        if (!Array.isArray(summaries) || summaries.length === 0) {
            return {
                chartHeight,
                chartWidth,
                maxValue: 0,
                series  : [],
                xTicks  : [],
                yTicks  : [],
                years   : []
            }
        }

        let minYear = Infinity,
            maxYear = -Infinity;

        for (let summary of summaries) {
            if (Number.isFinite(summary.firstYear) && summary.firstYear > 0) {
                if (summary.firstYear < minYear) {
                    minYear = summary.firstYear
                }

                let endYear = summary.lastYear || summary.firstYear;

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

        let rawSeries = summaries.map((summary, idx) => {
            let source = summary.years?.[metric] || [],
                values = years.map(year => {
                    if (!summary.firstYear || year < summary.firstYear) {
                        return null
                    }

                    let offset = year - summary.firstYear;

                    if (offset < 0 || offset >= source.length) {
                        return null
                    }

                    return Number(source[offset]) || 0
                });

            return {
                color: me.seriesColors[idx % me.seriesColors.length],
                login: summary.login,
                name : summary.name || summary.login,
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

        let maxLabelCount = 8,
            stride        = Math.max(1, Math.ceil(years.length / maxLabelCount)),
            xTicks        = [];

        years.forEach((year, index) => {
            if (index === 0 || index === years.length - 1 || index % stride === 0) {
                let x = years.length > 1 ? padLeft + index * xStep : padLeft + plotWidth / 2;

                xTicks.push({
                    x   : Math.round(x * 10) / 10,
                    year
                })
            }
        });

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
     * @summary Maps a contributor's `heuristics` object (`{v, a, c}`) onto badge descriptors matching
     * {@link DevIndex.view.home.component.Heuristics}.
     * @param {Object|null} heuristics Contributor heuristics object (`{v, a, c}`).
     * @returns {Object[]}
     */
    describeHeuristics(heuristics) {
        if (!heuristics) {
            return []
        }

        let {a, c, v} = heuristics,
            badges    = [];

        if (v > 1000) {
            badges.push({cls: 'fire', icon: '🔥', label: 'Superhuman Velocity', title: 'Velocity: Superhuman (>1k/day)'})
        } else if (v > 100) {
            badges.push({cls: 'bolt', icon: '⚡', label: 'High Velocity', title: 'Velocity: High (>100/day)'})
        }

        if (a > 10) {
            badges.push({cls: 'rocket', icon: '🚀', label: 'Explosive Growth', title: 'Acceleration: Explosive Growth (>10x)'})
        } else if (a > 2) {
            badges.push({cls: 'trend-up', icon: '📈', label: 'Rising Star', title: 'Acceleration: Rising Star (>2x)'})
        }

        if (c > 10) {
            badges.push({cls: 'pillar', icon: '🏛️', label: 'Community Pillar', title: 'Consistency: Community Pillar (>10y)'})
        } else if (c > 5) {
            badges.push({cls: 'shield', icon: '🛡️', label: 'Veteran', title: 'Consistency: Veteran (>5y)'})
        }

        if (badges.length === 0 && c <= 1) {
            badges.push({cls: 'seedling', icon: '🌱', label: 'New Contributor', title: 'New Contributor'})
        }

        return badges
    }

    /**
     * @summary Extracts normalized career, ratio, peak-year, and heuristic metrics from either a
     * `Contributor` record instance or a raw Turbo-mode POJO.
     * @param {Object} item                                   Contributor record or raw POJO.
     * @param {Number} [currentYear=new Date().getFullYear()] Fallback calendar year when `firstYear` is absent.
     * @returns {Object}
     */
    extractContributorSummary(item, currentYear=new Date().getFullYear()) {
        let login              = item.login ?? item.l ?? '',
            name               = item.name ?? item.n ?? login,
            avatarUrl          = item.avatarUrl ?? item.i ?? null,
            countryCode        = item.countryCode ?? item.cc ?? null,
            rank               = item.initialRank ?? item.rank ?? null,
            firstYear          = Number(item.firstYear ?? item.fy) || null,
            rawTotal           = Array.isArray(item.yearsArray ?? item.y) ? (item.yearsArray ?? item.y) : [],
            rawCommits         = Array.isArray(item.commitsArray ?? item.cy) ? (item.commitsArray ?? item.cy) : [],
            rawPrivate         = Array.isArray(item.privateContributions ?? item.py) ? (item.privateContributions ?? item.py) : [],
            totalContributions = Number(item.totalContributions ?? item.tc) || rawTotal.reduce((acc, n) => acc + (Number(n) || 0), 0),
            totalCommits       = rawCommits.reduce((acc, n) => acc + (Number(n) || 0), 0),
            totalPrivate       = rawPrivate.reduce((acc, n) => acc + (Number(n) || 0), 0),
            totalPublic        = Math.max(0, totalContributions - totalPrivate),
            commitRatio        = totalPublic === 0 ? 0 : (totalCommits / totalPublic) * 100,
            privateRatio       = totalContributions === 0 ? 0 : (totalPrivate / totalContributions) * 100,
            publicSeries       = rawTotal.map((val, idx) => Math.max(0, (Number(val) || 0) - (Number(rawPrivate[idx]) || 0))),
            peakContributions  = 0,
            peakYear           = null,
            activeYears        = 0,
            lastYear           = firstYear && rawTotal.length ? firstYear + rawTotal.length - 1 : firstYear,
            topRepoRaw         = item.topRepo ?? item.tr ?? null,
            heuristics         = item.heuristics ?? item.hm ?? null;

        rawTotal.forEach((val, idx) => {
            let count = Number(val) || 0;

            if (count > 0) {
                activeYears++
            }

            if (count >= peakContributions && count > 0) {
                peakContributions = count;
                peakYear          = firstYear ? firstYear + idx : currentYear
            }
        });

        return {
            activeSpan       : firstYear && lastYear ? `${firstYear}–${lastYear}` : '—',
            activeYears,
            avatarUrl,
            commitRatio      : Math.round(commitRatio * 10) / 10,
            countryCode,
            firstYear,
            followers        : Number(item.followers ?? item.fl) || 0,
            heuristicBadges  : this.describeHeuristics(heuristics),
            heuristics,
            lastYear,
            login,
            name,
            peakContributions,
            peakYear,
            privateRatio     : Math.round(privateRatio * 10) / 10,
            rank,
            topRepoCount     : Array.isArray(topRepoRaw) ? (Number(topRepoRaw[1]) || 0) : 0,
            topRepoName      : Array.isArray(topRepoRaw) ? (topRepoRaw[0] || null) : null,
            totalCommits,
            totalContributions,
            totalPrivate,
            totalPublic,
            years            : {
                commits: rawCommits.map(n => Number(n) || 0),
                private: rawPrivate.map(n => Number(n) || 0),
                public : publicSeries,
                total  : rawTotal.map(n => Number(n) || 0)
            }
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
     * @summary Computes the best value per metric across 2+ compared developers so leader badges highlight accurately.
     * @param {Object[]} summaries Normalized developer summaries.
     * @returns {Object}
     */
    getMetricLeaders(summaries) {
        if (!Array.isArray(summaries) || summaries.length < 2) {
            return {}
        }

        let ranked = summaries.filter(s => Number.isFinite(s.rank) && s.rank > 0);

        return {
            activeYears       : Math.max(...summaries.map(s => s.activeYears)),
            commitRatio       : Math.max(...summaries.map(s => s.commitRatio)),
            followers         : Math.max(...summaries.map(s => s.followers)),
            peakContributions : Math.max(...summaries.map(s => s.peakContributions)),
            rank              : ranked.length ? Math.min(...ranked.map(s => s.rank)) : null,
            totalContributions: Math.max(...summaries.map(s => s.totalContributions))
        }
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

    /**
     * @summary Resolves requested logins against the full unfiltered `Contributors` store items
     * (`allItems` when filtered, else `_items`), preserving request order and collecting unmatched logins.
     * @param {Neo.data.Store|null} store  Shared `Contributors` store instance.
     * @param {String[]}            logins Ordered GitHub logins to resolve.
     * @returns {{missing: String[], resolved: Object[]}}
     */
    resolveContributors(store, logins) {
        if (!store || !Array.isArray(logins) || logins.length === 0) {
            return {missing: [], resolved: []}
        }

        let sourceItems = store.allItems?._items || store._items || [],
            lookup      = new Map();

        for (let i = 0, len = sourceItems.length; i < len; i++) {
            let item  = sourceItems[i],
                login = item?.login ?? item?.l;

            if (login) {
                lookup.set(String(login).toLowerCase(), item)
            }
        }

        let resolved = [],
            missing  = [];

        for (let rawLogin of logins) {
            let key   = String(rawLogin).trim().toLowerCase(),
                match = lookup.get(key);

            if (match) {
                resolved.push(match)
            } else if (key) {
                missing.push(rawLogin)
            }
        }

        return {missing, resolved}
    }
}

export default Neo.setupClass(CompareService);
