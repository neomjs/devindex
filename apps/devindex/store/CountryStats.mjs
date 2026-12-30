import CountryFlags from '../../../node_modules/neo.mjs/src/util/CountryFlags.mjs';
import CountryStat  from '../model/CountryStat.mjs';
import Store        from '../../../node_modules/neo.mjs/src/data/Store.mjs';

const UNSPECIFIED_CODE = 'UNSPECIFIED';
const UNSPECIFIED_NAME = 'Unspecified';

let regionDisplayNames = null;
let countryNameLookup  = null;
let knownFlagCodeSet   = null;

/**
 * @summary Client-side store holding per-country open-source density aggregates derived from `DevIndex.store.Contributors`.
 *
 * Performs Turbo-Mode-safe aggregation directly over raw POJOs (`cc`, `tc`, `h`, `s`, `l`) or hydrated
 * `DevIndex.model.Contributor` records without triggering extra network fetches or full record instantiation.
 *
 * @class DevIndex.store.CountryStats
 * @extends Neo.data.Store
 */
class CountryStats extends Store {
    /**
     * Sentinel code used when a contributor has no normalized country code.
     * @member {String} UNSPECIFIED_CODE='UNSPECIFIED'
     * @static
     */
    static UNSPECIFIED_CODE = UNSPECIFIED_CODE

    static config = {
        /**
         * @member {String} className='DevIndex.store.CountryStats'
         * @protected
         */
        className: 'DevIndex.store.CountryStats',
        /**
         * @member {String} keyProperty='countryCode'
         */
        keyProperty: 'countryCode',
        /**
         * @member {Neo.data.Model} model=CountryStat
         * @reactive
         */
        model: CountryStat,
        /**
         * @member {Object[]} sorters
         * @reactive
         */
        sorters: [
            {property: 'developerCount', direction: 'DESC'}
        ]
    }

    /**
     * @summary Aggregates raw Turbo-Mode contributor POJOs or hydrated Contributor records into per-country analytics rows.
     *
     * Reads both compact raw keys (`cc`, `tc`, `h`, `s`, `l`) and canonical model fields
     * (`countryCode`, `totalContributions`, `isHireable`, `hasSponsors`, `login`) in a single pass
     * without instantiating `Contributor` records.
     *
     * @param {Array<Object>|Iterable<Object>} records Source contributor items from `DevIndex.store.Contributors`.
     * @returns {Object[]} Aggregated country statistics sorted by `developerCount` descending.
     */
    static aggregateByCountry(records) {
        if (!records) {
            return []
        }

        const items   = Array.isArray(records) ? records : Array.from(records),
              buckets = new Map(),
              total   = items.length;

        if (total === 0) {
            return []
        }

        let i = 0,
            item, rawCode, code, isFilterable, bucket, contributions, sponsors, login;

        for (; i < total; i++) {
            item = items[i];

            if (!item) {
                continue
            }

            rawCode      = item.cc ?? item.countryCode;
            code         = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
            isFilterable = code.length > 0;

            if (!isFilterable) {
                code = UNSPECIFIED_CODE
            }

            bucket = buckets.get(code);

            if (!bucket) {
                bucket = {
                    contributionsList          : [],
                    countryCode                : code,
                    countryName                : isFilterable ? CountryStats.resolveCountryName(code) : UNSPECIFIED_NAME,
                    developerCount             : 0,
                    flagCode                   : isFilterable ? CountryStats.resolveFlagCode(code) : null,
                    hireableCount              : 0,
                    isFilterable,
                    sponsorableCount           : 0,
                    topContributorContributions: -1,
                    topContributorLogin        : '',
                    totalContributions         : 0
                };

                buckets.set(code, bucket)
            }

            contributions = Number(item.tc ?? item.totalContributions) || 0;
            sponsors      = item.s ?? item.hasSponsors;
            login         = String(item.l ?? item.login ?? '');

            bucket.developerCount++;
            bucket.totalContributions += contributions;
            bucket.contributionsList.push(contributions);

            // Match GridContainer's exact sponsorable predicate (`val != null`, including `0`).
            if (sponsors != null) {
                bucket.sponsorableCount++
            }

            if (Boolean(item.h ?? item.isHireable)) {
                bucket.hireableCount++
            }

            if (login) {
                if (
                    !bucket.topContributorLogin ||
                    contributions > bucket.topContributorContributions ||
                    (contributions === bucket.topContributorContributions && login.localeCompare(bucket.topContributorLogin) < 0)
                ) {
                    bucket.topContributorLogin         = login;
                    bucket.topContributorContributions = contributions
                }
            }
        }

        let maxDeveloperCount = 0;

        for (bucket of buckets.values()) {
            if (bucket.developerCount > maxDeveloperCount) {
                maxDeveloperCount = bucket.developerCount
            }
        }

        const results = [];

        for (bucket of buckets.values()) {
            const sharePercent         = (bucket.developerCount / total) * 100,
                  relativeSharePercent = maxDeveloperCount > 0
                      ? (bucket.developerCount / maxDeveloperCount) * 100
                      : 0;

            results.push({
                countryCode                : bucket.countryCode,
                countryName                : bucket.countryName,
                developerCount             : bucket.developerCount,
                flagCode                   : bucket.flagCode,
                hireableCount              : bucket.hireableCount,
                isFilterable               : bucket.isFilterable,
                medianContributions        : CountryStats.calculateMedian(bucket.contributionsList),
                relativeSharePercent,
                sharePercent,
                sponsorableCount           : bucket.sponsorableCount,
                topContributorContributions: bucket.topContributorContributions > -1 ? bucket.topContributorContributions : 0,
                topContributorLogin        : bucket.topContributorLogin,
                totalContributions         : bucket.totalContributions
            })
        }

        results.sort((a, b) =>
            b.developerCount - a.developerCount ||
            b.totalContributions - a.totalContributions ||
            a.countryCode.localeCompare(b.countryCode)
        );

        return results
    }

    /**
     * @summary Calculates the exact statistical median of a numeric array without mutating the input.
     * @param {Number[]} values Numeric values to aggregate.
     * @returns {Number} Exact median (average of the two middle elements for even-length inputs).
     */
    static calculateMedian(values) {
        if (!Array.isArray(values) || values.length === 0) {
            return 0
        }

        const sorted = values.slice().sort((a, b) => a - b),
              mid    = Math.floor(sorted.length / 2);

        if (sorted.length % 2 === 1) {
            return sorted[mid]
        }

        return (sorted[mid - 1] + sorted[mid]) / 2
    }

    /**
     * @summary Lazily initializes region lookup caches backed by `Intl.DisplayNames` and `Neo.util.CountryFlags`.
     * @protected
     */
    static ensureCountryLookups() {
        if (countryNameLookup && knownFlagCodeSet) {
            return
        }

        countryNameLookup = new Map();
        knownFlagCodeSet  = new Set();

        for (const entry of CountryFlags.countries) {
            const upperCode = entry.code.toUpperCase();

            knownFlagCodeSet.add(upperCode);
            countryNameLookup.set(upperCode, CountryStats.formatTitleCase(entry.name))
        }

        if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
            try {
                regionDisplayNames = new Intl.DisplayNames(['en'], {type: 'region'})
            } catch {
                regionDisplayNames = null
            }
        }
    }

    /**
     * @summary Formats a lowercase country name string into readable title case as a fallback when `Intl.DisplayNames` is unavailable.
     * @param {String} name Lowercase country name.
     * @returns {String}
     * @protected
     */
    static formatTitleCase(name) {
        return name.replace(/\b\w/g, char => char.toUpperCase())
    }

    /**
     * @summary Resolves a human-readable English country or region name for an uppercase code.
     * @param {String} code Uppercase ISO 3166-1 alpha-2 country code.
     * @returns {String}
     */
    static resolveCountryName(code) {
        if (!code || code === UNSPECIFIED_CODE) {
            return UNSPECIFIED_NAME
        }

        CountryStats.ensureCountryLookups();

        if (/^[A-Z]{2}$/.test(code) && regionDisplayNames) {
            try {
                const displayName = regionDisplayNames.of(code);

                if (displayName && displayName !== code) {
                    return displayName
                }
            } catch {}
        }

        return countryNameLookup.get(code) || code
    }

    /**
     * @summary Returns the ISO 2-letter code eligible for circle-flag rendering, or `null` for non-ISO tokens to avoid 404 image requests.
     * @param {String} code Uppercase country code candidate.
     * @returns {String|null}
     */
    static resolveFlagCode(code) {
        if (!code || code === UNSPECIFIED_CODE || !/^[A-Z]{2}$/.test(code)) {
            return null
        }

        CountryStats.ensureCountryLookups();

        if (knownFlagCodeSet.has(code)) {
            return code
        }

        if (regionDisplayNames) {
            try {
                const displayName = regionDisplayNames.of(code);

                if (displayName && displayName !== code) {
                    return code
                }
            } catch {}
        }

        return null
    }

    /**
     * @summary Recomputes and loads aggregated country rows from the unfiltered population of a `Contributors` store.
     *
     * Counts only resolved ISO countries (`flagCode != null`) in `specifiedCountryCount` and `topCountry` while
     * retaining non-ISO regional codes as filterable table rows. Replaces rows via `clearSilent()` + `add()`
     * rather than reassigning `this.data` so repeated identical snapshots never trip `Neo.data.Store#beforeSetData`
     * leaving `isLoading` stuck at `true`.
     *
     * @param {Neo.data.Store|null} contributorsStore Live `DevIndex.store.Contributors` instance.
     * @returns {{developerCount: Number, specifiedCountryCount: Number, topCountry: Object|null, totalRowCount: Number}}
     */
    loadFromContributors(contributorsStore) {
        let me          = this,
            sourceItems = contributorsStore?.allItems?._items || contributorsStore?._items || contributorsStore?.items || [],
            rows        = CountryStats.aggregateByCountry(sourceItems),
            specified   = 0,
            topCountry  = null,
            i           = 0,
            len         = rows.length,
            row;

        for (; i < len; i++) {
            row = rows[i];

            if (row.flagCode != null) {
                specified++;

                if (!topCountry) {
                    topCountry = row
                }
            }
        }

        if (len > 0) {
            if (me.count > 0 || (me.allItems?.count ?? 0) > 0) {
                me.clearSilent()
            }

            me.isLoading = false;
            me.add(rows, me.autoInitRecords)
        } else if (me.count > 0 || (me.allItems?.count ?? 0) > 0) {
            me.isLoading = false;
            me.clear()
        }

        return {
            developerCount       : sourceItems.length,
            specifiedCountryCount: specified,
            topCountry,
            totalRowCount        : len
        }
    }
}

export default Neo.setupClass(CountryStats);
