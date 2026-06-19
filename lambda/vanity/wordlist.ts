/**
 * Vanity dictionary.
 *
 * The words live in a single combined plain-text file and are loaded at
 * BUILD time via esbuild's `text` loader (configured in the CDK bundling) — so
 * there is no runtime filesystem access and the list ships inside the function
 * artifact. Under test, a tiny Jest transformer (tests/txt-transform.js) loads
 * it the same way.
 *
 *   data/google-10000-english-usa-no-swears-short-medium.txt
 *
 * The file is ordered most-common-first; the array index is used as a cheap
 * frequency-rank tie-breaker in scoring (lower index = more common).
 *
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const COMBINED_RAW: string = require('./data/google-10000-english-usa-no-swears-short-medium.txt');

/** Split a raw file into trimmed, lowercased words, skipping blanks/comments. */
function parseList(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length > 0 && !w.startsWith('#'));
}

export const DEFAULT_WORDS: readonly string[] = parseList(COMBINED_RAW);
