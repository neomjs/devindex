import Base from '../../../../node_modules/neo.mjs/src/core/Base.mjs';

const controlCharRegex = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g,
      fontStack        = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif",
      xmlEscapeMap     = {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'},
      xmlEscapeRegex   = /[&<>"']/g;

/**
 * @summary Pure deterministic generator for self-contained, XSS-safe GitHub README SVG rank and sparkline badges.
 *
 * Produces standalone `<svg>` documents with system typography, zero external network dependencies,
 * strict XML escaping, normalized multi-year activity sparklines, and copy-pasteable GitHub README
 * Markdown snippets usable in both the App Worker and Node unit tests.
 *
 * @class DevIndex.view.home.BadgeGenerator
 * @extends Neo.core.Base
 * @singleton
 */
class BadgeGenerator extends Base {
    static config = {
        /**
         * @member {String} className='DevIndex.view.home.BadgeGenerator'
         * @protected
         */
        className: 'DevIndex.view.home.BadgeGenerator',
        /** @member {Number} badgeHeight=168 Intrinsic SVG badge height in px */
        badgeHeight: 168,
        /** @member {Number} badgeWidth=495 Intrinsic SVG badge width in px */
        badgeWidth: 495,
        /** @member {String} defaultProfileBaseUrl Canonical production DevIndex home URL */
        defaultProfileBaseUrl: 'https://neomjs.com/dist/production/apps/devindex/index.html#home',
        /** @member {Number} defaultTotalIndexed=50000 Default indexed population size */
        defaultTotalIndexed: 50000,
        /**
         * @member {Boolean} singleton=true
         * @protected
         */
        singleton: true,
        /** @member {Object} themes Self-contained dark and light SVG color palettes */
        themes: {
            dark : {accent: '#58a6ff', accentEnd: '#3e63dd', bgEnd: '#0d121b', bgStart: '#131b29', border: '#2a3548', divider: '#222d40', eyebrow: '#79c0ff', grid: '#8d9db5', panelBg: '#161f2f', panelBorder: '#25334a', peakDot: '#f5b841', textMuted: '#8d9db5', textPrimary: '#f0f4fa', textSecondary: '#c4d0e3'},
            light: {accent: '#2563eb', accentEnd: '#3e63dd', bgEnd: '#f6f8fc', bgStart: '#ffffff', border: '#d0d7de', divider: '#e2e8f0', eyebrow: '#1d4ed8', grid: '#526075', panelBg: '#f4f7fb', panelBorder: '#dce3ee', peakDot: '#d97706', textMuted: '#526075', textPrimary: '#172033', textSecondary: '#334155'}
        }
    }

    /**
     * @summary Normalizes a multi-year contribution array into deterministic SVG sparkline paths and marker points.
     * @param {Number[]|null|undefined} years       Chronological per-year contribution counts.
     * @param {Object}                  [bounds={}] Target drawing box `{height, padBottom, padTop, width, x, y}`.
     * @returns {Object}
     */
    buildSparklinePath(years, bounds={}) {
        let pick        = (v, fb, min=-Infinity) => Number.isFinite(Number(v)) && Number(v) >= min ? Number(v) : fb,
            round1      = n => Math.round(n * 10) / 10,
            b           = bounds || {},
            height      = pick(b.height, 60, 1),     width = pick(b.width, 201, 1),
            padBottom   = pick(b.padBottom, 5, 0),   padTop = pick(b.padTop, 5, 0),
            x           = pick(b.x, 260),            y = pick(b.y, 46),
            innerHeight = Math.max(1, height - padTop - padBottom),
            topY        = y + padTop,
            baselineY   = round1(topY + innerHeight),
            xStart      = round1(x),
            xEnd        = round1(x + width),
            values      = Array.isArray(years) ? years.map(v => pick(v, 0, 0)) : [],
            result      = {
                areaPath: '', baselineY, hasData: values.length > 0, isAllZero: true, latestPoint: null,
                linePath: `M${xStart},${baselineY} L${xEnd},${baselineY}`, max: 0, peakPoint: null,
                points: [], polylinePoints: `${xStart},${baselineY} ${xEnd},${baselineY}`
            };

        if (values.length === 1) {
            let val   = values[0],
                midY  = val > 0 ? round1(topY + innerHeight * 0.5) : baselineY,
                point = {index: 0, value: val, x: round1(x + width / 2), y: midY};

            Object.assign(result, {
                areaPath: val > 0 ? `M${xStart},${baselineY} L${xStart},${midY} L${xEnd},${midY} L${xEnd},${baselineY} Z` : '',
                isAllZero: val === 0, latestPoint: point, linePath: `M${xStart},${midY} L${xEnd},${midY}`, max: val,
                peakPoint: val > 0 ? point : null, points: [point], polylinePoints: `${xStart},${midY} ${xEnd},${midY}`
            })
        } else if (values.length > 1) {
            let max       = Math.max(...values),
                isAllZero = max === 0,
                step      = width / (values.length - 1),
                peakPoint = null,
                points    = values.map((val, index) => {
                    let pt = {index, value: val, x: round1(x + index * step), y: isAllZero ? baselineY : round1(topY + innerHeight - (val / max) * innerHeight)};
                    if (!isAllZero && (!peakPoint || val >= peakPoint.value)) peakPoint = pt;
                    return pt
                }),
                linePath  = points.map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x},${pt.y}`).join(' '),
                lastPoint = points[points.length - 1];

            Object.assign(result, {
                areaPath: isAllZero ? '' : `${linePath} L${lastPoint.x},${baselineY} L${points[0].x},${baselineY} Z`,
                isAllZero, latestPoint: lastPoint, linePath, max, peakPoint, points,
                polylinePoints: points.map(pt => `${pt.x},${pt.y}`).join(' ')
            })
        }

        return result
    }

    /**
     * @summary Computes a short deterministic FNV-1a hex suffix for collision-free SVG definition IDs.
     * @param {String} input Key string to hash.
     * @returns {String}
     * @protected
     */
    computeHash(input) {
        let hash = 0x811c9dc5,
            str  = String(input || '');

        for (let i = 0; i < str.length; i++) {
            hash = Math.imul(hash ^ str.charCodeAt(i), 0x01000193)
        }
        return (hash >>> 0).toString(16).padStart(8, '0')
    }

    /**
     * @summary Escapes XML characters and strips invalid XML 1.0 control characters to block SVG injection.
     * @param {*} value Raw text to escape.
     * @returns {String}
     */
    escapeXml(value) {
        return value === null || value === undefined
            ? ''
            : String(value).replace(controlCharRegex, '').replace(xmlEscapeRegex, ch => xmlEscapeMap[ch])
    }

    /**
     * @summary Formats a contribution count concisely (`12.4k`, `4.7M`) for sparkline captions.
     * @param {Number} value Numeric count to format.
     * @returns {String}
     */
    formatCompactNumber(value) {
        let n = Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0;
        if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
        if (n >= 1000)    return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
        return String(Math.round(n))
    }

    /**
     * @summary Builds a deterministic filesystem-safe SVG filename (`devindex-<login>-<theme>.svg`).
     * @param {Object} contributor    Hydrated `Contributor` record or raw POJO.
     * @param {String} [theme='dark'] Badge theme (`'dark'` or `'light'`).
     * @returns {String}
     */
    formatFilename(contributor, theme='dark') {
        let safeLogin = this.sanitizeLogin(contributor?.login ?? contributor?.l).replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'developer';
        return `devindex-${safeLogin}-${theme === 'light' ? 'light' : 'dark'}.svg`
    }

    /**
     * @summary Formats a non-negative integer with deterministic ASCII comma separators across locales.
     * @param {Number} value Integer value to format.
     * @returns {String}
     */
    formatNumber(value) {
        let n = Number.isFinite(Number(value)) ? Math.max(0, Math.round(Number(value))) : 0;
        return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    }

    /**
     * @summary Produces a copy-pasteable GitHub README Markdown badge snippet with safe URL encoding.
     * @param {Object} contributor  Hydrated `Contributor` record or raw POJO.
     * @param {Object} [options={}] Markdown options (`{profileUrl, svgFilename, theme}`).
     * @returns {String}
     */
    generateMarkdownSnippet(contributor, options={}) {
        let me        = this,
            login     = me.sanitizeLogin(contributor?.login ?? contributor?.l),
            theme     = options?.theme === 'light' ? 'light' : 'dark',
            encodeMd  = ch => ch === '(' ? '%28' : (ch === ')' ? '%29' : encodeURIComponent(ch)),
            rawFile   = options?.svgFilename ? String(options.svgFilename).trim() : me.formatFilename(contributor, theme),
            cleanFile = rawFile.replace(/^\.\/+/, '').replace(/[\s()[\]]/g, encodeMd),
            targetUrl = options?.profileUrl
                ? String(options.profileUrl).trim().replace(/[\s()]/g, encodeMd)
                : (login ? `${me.defaultProfileBaseUrl}?user=${encodeURIComponent(login)}` : me.defaultProfileBaseUrl);

        return `[![DevIndex Rank](./${cleanFile})](${targetUrl})`
    }

    /**
     * @summary Generates a deterministic, self-contained, XSS-safe SVG rank and sparkline badge.
     * @param {Object} contributor  Hydrated `Contributor` record or raw POJO.
     * @param {Object} [options={}] Rendering options (`{theme, totalIndexed}`).
     * @returns {String}
     */
    generateSvg(contributor, options={}) {
        let me        = this,
            {badgeHeight: h, badgeWidth: w} = me,
            theme     = options?.theme === 'light' ? 'light' : 'dark',
            p         = me.themes[theme],
            rawTotal  = Number(options?.totalIndexed),
            totalIdx  = Number.isFinite(rawTotal) && rawTotal > 0 ? Math.round(rawTotal) : me.defaultTotalIndexed,
            data      = me.normalizeContributor(contributor),
            key       = `${theme}-${me.computeHash(`${theme}:${data.login}`)}`,
            login     = data.login || 'developer',
            showName  = Boolean(data.name && data.name.toLowerCase() !== login.toLowerCase()),
            safeLogin = me.escapeXml(me.truncateText(login, 24)),
            safeName  = showName ? me.escapeXml(me.truncateText(data.name, 22)) : '',
            rankText  = data.rank ? `#${me.formatNumber(data.rank)}` : 'Unranked',
            totalText = data.rank ? ` / ${me.formatNumber(totalIdx)}` : '',
            lifeText  = me.formatNumber(data.totalContributions),
            rangeText = me.escapeXml(data.yearRange),
            spark     = me.buildSparklinePath(data.years, {height: 60, padBottom: 5, padTop: 5, width: 201, x: 260, y: 46}),
            ariaLabel = me.escapeXml(`DevIndex badge for @${login}: rank ${rankText}${totalText}, ${lifeText} lifetime contributions`),
            descText  = me.escapeXml(`Global DevIndex rank ${rankText}${totalText} with ${lifeText} lifetime GitHub contributions (${data.yearRange}).`),
            idMarkup  = showName
                ? `  <text x="22" y="53" fill="${p.textPrimary}" font-family="${fontStack}" font-size="17" font-weight="700">${safeName}</text>\n  <text x="22" y="71" fill="${p.textMuted}" font-family="${fontStack}" font-size="12.5" font-weight="500">@${safeLogin}</text>`
                : `  <text x="22" y="60" fill="${p.textPrimary}" font-family="${fontStack}" font-size="17" font-weight="700">@${safeLogin}</text>`,
            showPeak  = Boolean(spark.peakPoint && spark.peakPoint.value > 0 && (!spark.latestPoint || spark.peakPoint.index !== spark.latestPoint.index)),
            sparkSvg  = spark.hasData
                ? [
                    spark.areaPath ? `  <path d="${spark.areaPath}" fill="url(#di-area-${key})"/>` : '',
                    `  <path d="${spark.linePath}" fill="none" stroke="url(#di-line-${key})" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
                    showPeak ? `  <circle cx="${spark.peakPoint.x}" cy="${spark.peakPoint.y}" r="3.2" fill="${p.peakDot}" stroke="${p.panelBg}" stroke-width="1.4"/>` : '',
                    spark.latestPoint ? `  <circle cx="${spark.latestPoint.x}" cy="${spark.latestPoint.y}" r="3.6" fill="${p.accent}" stroke="${p.panelBg}" stroke-width="1.6"/>` : ''
                ].filter(Boolean).join('\n')
                : `  <path d="${spark.linePath}" fill="none" stroke="${p.grid}" stroke-opacity="0.45" stroke-width="1.5" stroke-dasharray="4 4"/>\n  <text x="360.5" y="78" text-anchor="middle" fill="${p.textMuted}" font-family="${fontStack}" font-size="10.5">No yearly activity data</text>`,
            footLeft  = me.escapeXml(spark.hasData ? (spark.isAllZero ? '0 contributions' : `Peak ${me.formatCompactNumber(spark.max)}/yr`) : 'Yearly trend unavailable'),
            footRight = spark.hasData && spark.latestPoint
                ? `\n  <text x="461" y="121" text-anchor="end" fill="${p.textSecondary}" font-family="${fontStack}" font-size="10" font-weight="600">${me.escapeXml(`Latest ${me.formatCompactNumber(spark.latestPoint.value)}`)}</text>`
                : '';

        return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${ariaLabel}">
  <title>${ariaLabel}</title><desc>${descText}</desc>
  <defs>
    <linearGradient id="di-bg-${key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${p.bgStart}"/><stop offset="100%" stop-color="${p.bgEnd}"/></linearGradient>
    <linearGradient id="di-bar-${key}" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${p.accent}"/><stop offset="100%" stop-color="${p.accentEnd}"/></linearGradient>
    <linearGradient id="di-area-${key}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${p.accent}" stop-opacity="0.30"/><stop offset="100%" stop-color="${p.accent}" stop-opacity="0.02"/></linearGradient>
    <linearGradient id="di-line-${key}" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${p.accentEnd}"/><stop offset="100%" stop-color="${p.accent}"/></linearGradient>
    <clipPath id="di-clip-${key}"><rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12"/></clipPath>
  </defs>
  <g clip-path="url(#di-clip-${key})"><rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="url(#di-bg-${key})"/><rect x="0" y="0" width="${w}" height="3.5" fill="url(#di-bar-${key})"/></g>
  <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="none" stroke="${p.border}" stroke-width="1"/>
  <circle cx="26" cy="24.5" r="3" fill="${p.accent}"/><text x="35" y="28" fill="${p.eyebrow}" font-family="${fontStack}" font-size="10" font-weight="700" letter-spacing="0.8">DEVINDEX GLOBAL RANK</text>
${idMarkup}
  <text x="22" y="102" fill="${p.accent}" font-family="${fontStack}" font-size="25" font-weight="800">${rankText}<tspan fill="${p.textMuted}" font-size="12.5" font-weight="500">${totalText}</tspan></text>
  <text x="22" y="124" fill="${p.textPrimary}" font-family="${fontStack}" font-size="13" font-weight="700">${lifeText}<tspan fill="${p.textMuted}" font-size="11.5" font-weight="400"> lifetime contributions</tspan></text>
  <rect x="248" y="20" width="225" height="110" rx="8" fill="${p.panelBg}" stroke="${p.panelBorder}" stroke-width="1"/>
  <text x="260" y="36" fill="${p.textMuted}" font-family="${fontStack}" font-size="9.5" font-weight="700" letter-spacing="0.7">ACTIVITY</text><text x="461" y="36" text-anchor="end" fill="${p.textSecondary}" font-family="${fontStack}" font-size="10" font-weight="600">${rangeText}</text>
  <path d="M260,51 H461 M260,76 H461" stroke="${p.grid}" stroke-opacity="0.16" stroke-dasharray="3 3"/><line x1="260" y1="101" x2="461" y2="101" stroke="${p.grid}" stroke-opacity="0.22"/>
${sparkSvg}
  <text x="260" y="121" fill="${p.textMuted}" font-family="${fontStack}" font-size="10" font-weight="500">${footLeft}</text>${footRight}
  <line x1="22" y1="141" x2="473" y2="141" stroke="${p.divider}" stroke-width="1"/>
  <polygon points="26,150 30,154 26,158 22,154" fill="${p.accent}"/><text x="36" y="157.5" fill="${p.textMuted}" font-family="${fontStack}" font-size="10.5" font-weight="500">Indexed by DevIndex · Built with Neo.mjs</text><text x="473" y="157.5" text-anchor="end" fill="${p.eyebrow}" font-family="${fontStack}" font-size="10.5" font-weight="600">neomjs.com</text>
</svg>`
    }

    /**
     * @summary Extracts normalized badge metrics from either a hydrated `Contributor` record or a raw POJO.
     * @param {Object|null|undefined} contributor Contributor record or POJO.
     * @returns {Object}
     * @protected
     */
    normalizeContributor(contributor) {
        let posInt    = v => Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null,
            login     = this.sanitizeLogin(contributor?.login ?? contributor?.l),
            name      = String(contributor?.name ?? contributor?.n ?? '').replace(controlCharRegex, '').trim(),
            rank      = posInt(contributor?.initialRank) ?? posInt(contributor?.rank),
            rawYears  = Array.isArray(contributor?.yearsArray) ? contributor.yearsArray : (Array.isArray(contributor?.y) ? contributor.y : []),
            years     = rawYears.map(v => Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0),
            rawTotal  = contributor?.totalContributions ?? contributor?.tc,
            total     = rawTotal !== undefined && rawTotal !== null && Number.isFinite(Number(rawTotal)) && Number(rawTotal) >= 0 ? Math.round(Number(rawTotal)) : years.reduce((a, b) => a + b, 0),
            firstYear = posInt(contributor?.firstYear ?? contributor?.fy),
            lastYear  = firstYear && years.length > 0 ? firstYear + years.length - 1 : firstYear,
            yearRange = firstYear && lastYear ? (firstYear === lastYear ? String(firstYear) : `${firstYear}–${lastYear}`) : (years.length > 0 ? `${years.length}y` : '—');

        return {firstYear, lastYear, login, name, rank, totalContributions: total, yearRange, years}
    }

    /**
     * @summary Strips control characters, whitespace, and leading `@` prefixes from a GitHub login.
     * @param {*} login Raw login input.
     * @returns {String}
     * @protected
     */
    sanitizeLogin(login) {
        return login === null || login === undefined ? '' : String(login).replace(controlCharRegex, '').trim().replace(/^@+/, '')
    }

    /**
     * @summary Truncates plain text before XML escaping so entities are never split across boundaries.
     * @param {String} value          Plain text string to clamp.
     * @param {Number} [maxLength=24] Maximum visible character count including ellipsis.
     * @returns {String}
     * @protected
     */
    truncateText(value, maxLength=24) {
        let chars = Array.from(String(value || ''));
        return chars.length <= maxLength ? chars.join('') : `${chars.slice(0, Math.max(1, maxLength - 1)).join('').trimEnd()}…`
    }
}

export default Neo.setupClass(BadgeGenerator);
