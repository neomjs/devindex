import {createHash} from 'crypto';

/**
 * @summary Default cap on the published contributor index, shared by the config and the manifest builder.
 * @type {Number}
 */
export const DEFAULT_MAX_USERS = 50000;

/**
 * @summary Builds the public `manifest.json` from the exact UTF-8 bytes of `users.jsonl`.
 *
 * The digest, byte length and record count are all derived from the bytes that were written, never
 * from in-memory objects, so a client can verify the downloaded file without parsing it first.
 * `rankCutoffTc` is the `maxUsers`-th sorted record's `tc` in this snapshot, or `null` below capacity;
 * it is deliberately independent of `threshold.json`, which is the crawler's admission bar.
 * @param {Buffer|String} data The exact `users.jsonl` bytes (or their UTF-8 string form)
 * @param {Object} [options]
 * @param {Number} [options.maxUsers=DEFAULT_MAX_USERS]
 * @param {String} [options.generatedAt] ISO-8601 UTC timestamp; defaults to now
 * @returns {{schemaVersion: Number, generatedAt: String, sha256: String, byteLength: Number, userCount: Number, rankCutoffTc: (Number|null)}}
 */
export function buildManifest(data, {maxUsers = DEFAULT_MAX_USERS, generatedAt = new Date().toISOString()} = {}) {
    const
        bytes   = Buffer.isBuffer(data) ? data : Buffer.from(data, 'utf-8'),
        records = bytes.toString('utf-8')
            .split('\n')
            .filter(line => line.trim())
            .map(line => JSON.parse(line)),
        sorted  = [...records].sort((a, b) => (b.tc || 0) - (a.tc || 0)),
        cutoff  = maxUsers > 0 && records.length >= maxUsers ? sorted[maxUsers - 1]?.tc : null;

    return {
        schemaVersion: 1,
        generatedAt,
        sha256       : createHash('sha256').update(bytes).digest('hex'),
        byteLength   : bytes.length,
        userCount    : records.length,
        rankCutoffTc : Number.isFinite(cutoff) ? Math.trunc(cutoff) : null
    }
}
