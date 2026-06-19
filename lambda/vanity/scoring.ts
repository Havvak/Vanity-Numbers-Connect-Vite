import { encodeWord } from './t9';
import { DEFAULT_WORDS } from './wordlist';

export interface PhoneParts {
  /** All digits, non-numeric stripped. */
  raw: string;
  /** Everything before the last 7 digits (country + area code), digits only. */
  prefix: string;
  /** Last 7 digits */
  subscriber: string;
}

export interface VanityCandidate {
  /** Human-readable vanity number, e.g. "1-800-FLOWERS". */
  value: string;
  /** Word(s) that produced it, joined with "+" for multi-word results. */
  word: string;
  /** Total letters covered by the word(s). Our headline "best" metric. */
  score: number;
  /** Index in the subscriber digits where the first word begins. */
  start: number;
  /** Summed frequency rank of the word(s) (lower = more common). */
  rank: number;
  /** Number of dictionary words used (1 for single-word results). */
  wordCount: number;
  /**
   * SSML fragment for natural readback: leftover digits are spoken individually
   * (`interpret-as="digits"`), each word is pronounced normally, and segments
   * are separated by pauses. Drop straight into a `<speak>` prompt.
   */
  speech: string;
}

/** One readback segment: a run of leftover digits, or a placed word. */
interface Part {
  kind: 'word' | 'digits';
  text: string;
}

interface IndexEntry {
  word: string;
  rank: number;
}

const MIN_WORD_LEN = 2;
// A word can cover at most the whole 7-digit subscriber number; longer words dropped
const MAX_WORD_LEN = 7;
// Cap candidate words per digit-code to bound the search; the most common ones are kept.
const WORDS_PER_CODE = 6;
// Partial solutions kept per DP cell.
const BEAM_WIDTH = 24;

/**
 * Invert a word list into a digit-code -> words index, sorted by commonality.
 * Built once per list (the default list at module load). This is what lets a
 * large dictionary stay fast: matching is a handful of map lookups per call
 * instead of scanning every word.
 */
function buildIndex(words: readonly string[]): Map<string, IndexEntry[]> {
  const index = new Map<string, IndexEntry[]>();
  words.forEach((word, rank) => {
    const digits = encodeWord(word);
    if (digits.length < MIN_WORD_LEN || digits.length > MAX_WORD_LEN) return;
    const entry: IndexEntry = { word: word.toUpperCase(), rank };
    const existing = index.get(digits);
    if (existing) existing.push(entry);
    else index.set(digits, [entry]);
  });
  for (const entries of index.values()) {
    entries.sort((a, b) => a.rank - b.rank);
    if (entries.length > WORDS_PER_CODE) entries.length = WORDS_PER_CODE;
  }
  return index;
}

// Precompute the bundled list once at module load (hot-path optimization).
const DEFAULT_INDEX = buildIndex(DEFAULT_WORDS);

// Split a phone string into prefix (country+area) and the last-7 subscriber digits.
export function parsePhone(input: string): PhoneParts {
  const raw = (input ?? '').replace(/\D/g, '');
  const subscriber = raw.slice(-7);
  const prefix = raw.slice(0, Math.max(0, raw.length - 7));
  return { raw, prefix, subscriber };
}

function formatPrefix(prefix: string): string {
  if (prefix.length === 0) return '';
  // 11-digit US: "1800" -> "1-800" (country code "1" + 3-digit area code).
  if (prefix.length === 4) return `${prefix[0]}-${prefix.slice(1)}`;
  // Length 1-3: a single group — bare country code ("1", "44") or bare
  // area code ("512"). formatVanity already dashes it onto the subscriber.
  if (prefix.length <= 3) return prefix;
  // Length >= 5 (longer international: country code + area code): split off
  // the LAST 3 digits as the area-code group, everything before as the
  // country-code group, e.g. "44020" -> "44-020", "13105" -> "13-105".
  // Deterministic and keeps each emitted group a pure digit run for readback.
  return `${prefix.slice(0, -3)}-${prefix.slice(-3)}`;
}

// Join a formatted prefix with a (possibly lettered) subscriber string.
export function formatVanity(prefix: string, subscriber: string): string {
  return [formatPrefix(prefix), subscriber].filter(Boolean).join('-');
}

// The plain, un-lettered number with no letter substitution.
export function formattedNumber(input: string): string {
  const { prefix, subscriber } = parsePhone(input);
  return formatVanity(prefix, subscriber);
}

const BREAK = '<break time="300ms"/>';
const digitsSsml = (digits: string) => `<say-as interpret-as="digits">${digits}</say-as>`;

// Build an SSML readback fragment from the prefix groups and subscriber parts.
function buildSpeech(prefix: string, parts: Part[]): string {
  const segments: string[] = [];
  const formattedPrefix = formatPrefix(prefix);
  if (formattedPrefix) {
    // "1-512" -> read "1", pause, "512" (each group spoken digit by digit).
    for (const group of formattedPrefix.split('-')) segments.push(digitsSsml(group));
  }
  for (const part of parts) {
    segments.push(part.kind === 'digits' ? digitsSsml(part.text) : part.text);
  }
  return segments.join(` ${BREAK} `);
}

/**
 * SSML readback for a plain (all-digit) number. Each dash-separated group is
 * spoken digit by digit.
 */
export function numberSpeech(formatted: string): string {
  return formatted
    .split('-')
    .filter(Boolean)
    .map(digitsSsml)
    .join(` ${BREAK} `);
}

// Longer pause between whole options than the within-number segment break.
const OPTION_BREAK = '<break time="500ms"/>';
const ORDINALS = ['one', 'two', 'three', 'four', 'five'];
const COUNT_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five'];

/**
 * Assemble the entire spoken script the contact flow reads back. The Lambda owns
 * the full message. Has greeting, each option, and goodbye. The flow block
 * carries no wording of its own and simply speaks this string. Grammar adapts to
 * 0, 1, 2, or 3+ options. Returns inner SSML only. The flow wraps it in <speak>.
 */
export function buildReadback(candidates: VanityCandidate[]): string {
  if (candidates.length === 0) {
    return 'Sorry, we could not find any vanity numbers for your phone number. Goodbye.';
  }
  if (candidates.length === 1) {
    return (
      'Thanks for calling. Based on your phone number, here is one vanity option. ' +
      `${candidates[0].speech} ${OPTION_BREAK} Goodbye.`
    );
  }
  const count = COUNT_WORDS[candidates.length] ?? String(candidates.length);
  const options = candidates
    .map((c, i) => `Option ${ORDINALS[i] ?? i + 1}. ${c.speech}`)
    .join(` ${OPTION_BREAK} `);
  return (
    `Thanks for calling. Based on your phone number, here are ${count} vanity options. ` +
    `${options} ${OPTION_BREAK} Goodbye.`
  );
}

/** Append a literal digit to a parts list, merging into a trailing digit run. */
function appendDigit(parts: Part[], digit: string): Part[] {
  const last = parts[parts.length - 1];
  if (last && last.kind === 'digits') {
    const copy = parts.slice();
    copy[parts.length - 1] = { kind: 'digits', text: last.text + digit };
    return copy;
  }
  return [...parts, { kind: 'digits', text: digit }];
}

/**
 * "Best" ordering. A vanity number is better when it:
 *   1. covers more letters (more of the number spelled out),
 *   2. uses fewer words (one clean word reads better than two for equal cover),
 *   3. uses more common words (lower summed rank — more recognizable),
 *   4. places its word(s) later in the number (e.g. 800-444-CARS over 800-CARS-444),
 *   5. ties broken alphabetically for deterministic output.
 */
function compare(a: VanityCandidate, b: VanityCandidate): number {
  return (
    b.score - a.score ||
    a.wordCount - b.wordCount ||
    a.rank - b.rank ||
    b.start - a.start ||
    a.value.localeCompare(b.value)
  );
}

/** A partial lettering of the subscriber prefix [0..i) used during the DP. */
interface Partial {
  /** Lettered string built so far (letters for matched spans, digits elsewhere). */
  str: string;
  /** Letters covered so far. */
  letters: number;
  /** Summed rank of words placed so far. */
  rankSum: number;
  /** Words placed so far, in order. */
  words: string[];
  /** Readback segments (digit runs + words) in order. */
  parts: Part[];
  /** Index of the first placed word (Infinity if none yet). */
  minStart: number;
}

function partialCompare(a: Partial, b: Partial): number {
  return (
    b.letters - a.letters ||
    a.words.length - b.words.length ||
    a.rankSum - b.rankSum ||
    b.minStart - a.minStart ||
    a.str.localeCompare(b.str)
  );
}

/** Keep only the best BEAM_WIDTH partials in a DP cell. */
function prune(cell: Partial[]): Partial[] {
  if (cell.length <= BEAM_WIDTH) return cell;
  return cell.sort(partialCompare).slice(0, BEAM_WIDTH);
}

/**
 * Generate ranked vanity candidates for a phone number.
 *
 * Strategy: instead of enumerating all ~4^7 keypad combinations, we tile the
 * subscriber digits with real dictionary words. A beam-search DP walks the
 * digits left to right; at each position it either keeps the literal digit or
 * places any word whose keypad encoding matches the next run of digits. The
 * result spells as much of the number as possible with non-overlapping words
 * (e.g. multi-word "1-800-CATS-BUY") while leaving unmatched digits in place.
 * Because digits 0 and 1 map to no letters, a word can never span them.
 *
 * @returns up to `limit` candidates, best first. Empty if no word matches.
 */
export function generateVanity(
  input: string,
  options: { words?: readonly string[]; limit?: number } = {},
): VanityCandidate[] {
  const limit = options.limit ?? 5;
  const index = options.words ? buildIndex(options.words) : DEFAULT_INDEX;
  const { prefix, subscriber } = parsePhone(input);
  const n = subscriber.length;
  if (n === 0) return [];

  // dp[i] = partial letterings covering the first i digits.
  const dp: Partial[][] = Array.from({ length: n + 1 }, () => []);
  dp[0] = [{ str: '', letters: 0, rankSum: 0, words: [], parts: [], minStart: Infinity }];

  for (let i = 0; i < n; i++) {
    const cell = prune(dp[i]);
    dp[i] = cell;
    for (const p of cell) {
      // Option 1: leave digit i as a literal.
      dp[i + 1].push({
        str: p.str + subscriber[i],
        letters: p.letters,
        rankSum: p.rankSum,
        words: p.words,
        parts: appendDigit(p.parts, subscriber[i]),
        minStart: p.minStart,
      });
      // Option 2: place a word starting at i.
      const maxLen = Math.min(MAX_WORD_LEN, n - i);
      for (let len = MIN_WORD_LEN; len <= maxLen; len++) {
        const entries = index.get(subscriber.slice(i, i + len));
        if (!entries) continue;
        for (const e of entries) {
          dp[i + len].push({
            str: p.str + e.word,
            letters: p.letters + len,
            rankSum: p.rankSum + e.rank,
            words: [...p.words, e.word],
            parts: [...p.parts, { kind: 'word', text: e.word }],
            minStart: Math.min(p.minStart, i),
          });
        }
      }
    }
  }

  // Dedup by the final vanity string, keeping the best-scoring producer.
  const byValue = new Map<string, VanityCandidate>();
  for (const p of dp[n]) {
    if (p.words.length === 0) continue; // skip the all-digits (no word) lettering
    const value = formatVanity(prefix, p.str);
    const candidate: VanityCandidate = {
      value,
      word: p.words.join('+'),
      score: p.letters,
      start: p.minStart === Infinity ? 0 : p.minStart,
      rank: p.rankSum,
      wordCount: p.words.length,
      speech: buildSpeech(prefix, p.parts),
    };
    const existing = byValue.get(value);
    if (!existing || compare(candidate, existing) < 0) {
      byValue.set(value, candidate);
    }
  }

  return [...byValue.values()].sort(compare).slice(0, limit);
}