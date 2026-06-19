import {
  parsePhone,
  formattedNumber,
  numberSpeech,
  generateVanity,
  buildReadback,
  type VanityCandidate,
} from '../lambda/vanity/scoring';

describe('parsePhone', () => {
  it('strips formatting and splits prefix from the last 7 digits', () => {
    expect(parsePhone('+1 (800) 356-9377')).toEqual({
      raw: '18003569377',
      prefix: '1800',
      subscriber: '3569377',
    });
  });

  it('handles a 10-digit number (no country code)', () => {
    expect(parsePhone('8003569377')).toEqual({
      raw: '8003569377',
      prefix: '800',
      subscriber: '3569377',
    });
  });

  it('handles short numbers (no prefix)', () => {
    expect(parsePhone('5551234')).toEqual({
      raw: '5551234',
      prefix: '',
      subscriber: '5551234',
    });
  });
});

describe('formattedNumber (plain number)', () => {
  it('formats 11-digit US numbers as 1-800-...', () => {
    expect(formattedNumber('+18003569377')).toBe('1-800-3569377');
  });

  it('keeps a length-3 prefix (bare area code) as a single group', () => {
    // prefix "800", subscriber "5551234" -> joined with a dash.
    expect(formattedNumber('8005551234')).toBe('800-5551234');
  });

  it('keeps a length-1 prefix (bare country code) as a single group', () => {
    // prefix "1", subscriber "5551234".
    expect(formattedNumber('15551234')).toBe('1-5551234');
  });

  it('keeps a length-2 prefix (country code only) as a single group', () => {
    // prefix "44", subscriber "5551234".
    expect(formattedNumber('445551234')).toBe('44-5551234');
  });

  it('groups a length>=5 international prefix as country-code + last-3 area code', () => {
    // prefix "44020" -> "44-020", subscriber "5551234".
    expect(formattedNumber('440205551234')).toBe('44-020-5551234');
  });
});

describe('numberSpeech (plain-number readback)', () => {
  it('speaks each dash-separated group digit by digit', () => {
    expect(numberSpeech('1-800-3569377')).toBe(
      '<say-as interpret-as="digits">1</say-as> <break time="300ms"/> ' +
        '<say-as interpret-as="digits">800</say-as> <break time="300ms"/> ' +
        '<say-as interpret-as="digits">3569377</say-as>',
    );
  });
});

describe('generateVanity', () => {
  it('finds a full 7-letter vanity word and ranks it first', () => {
    const results = generateVanity('+18003569377');
    expect(results[0].value).toBe('1-800-FLOWERS');
    expect(results[0].word).toBe('FLOWERS');
    expect(results[0].score).toBe(7);
  });

  it('prefers more letters covered', () => {
    // subscriber 2255000: CALL=2255 (len 4) and ALL=255 (len 3) both match.
    const results = generateVanity('2255000', { words: ['ALL', 'CALL'] });
    expect(results[0].word).toBe('CALL');
    expect(results[0].value).toBe('CALL000');
    expect(results[0].score).toBe(4);
    expect(results.map((r) => r.word)).toContain('ALL');
  });

  it('tiles multiple words to cover more of the number', () => {
    // 2282270: CAT=228 at 0 and CAR=227 at 3 tile into CATCAR0 (6 letters),
    // beating either single 3-letter word.
    const results = generateVanity('2282270', { words: ['CAT', 'CAR'] });
    expect(results[0].word).toBe('CAT+CAR');
    expect(results[0].value).toBe('CATCAR0');
    expect(results[0].score).toBe(6);
    expect(results[0].wordCount).toBe(2);
  });

  it('prefers one clean word over two for equal coverage', () => {
    // 228228 can be spelled as the single word CATCAT (6 letters) or tiled as
    // CAT+CAT (also 6 letters). Same value, so the single-word producer wins.
    const results = generateVanity('228228', { words: ['CATCAT', 'CAT'] });
    expect(results[0].word).toBe('CATCAT');
    expect(results[0].wordCount).toBe(1);
  });

  it('breaks ties by frequency rank (earlier in the list wins)', () => {
    // Both CAT (228) and CAR (227) are length 3; CAT is listed first => lower
    // rank. Number has no second word to tile, so the single best word wins.
    const results = generateVanity('2280000', { words: ['CAT', 'CAR'] });
    expect(results[0].word).toBe('CAT');
  });

  it('prefers a word placed later in the number over an equal one placed earlier', () => {
    // ANA=262. In 2626200 it fits at index 0 ("ANA6200") and index 2 ("26ANA00").
    // The two placements overlap (share digit 2), so only ONE can be used at a
    // time — same word, score, and word-count, leaving position to break the tie.
    // The later placement (digits in front, word at the end) now wins.
    const results = generateVanity('2626200', { words: ['ANA'] });
    expect(results[0].value).toBe('26ANA00');
    expect(results.map((r) => r.value)).toContain('ANA6200');
  });

  it('builds an SSML readback: digits spoken individually, words pronounced', () => {
    // 1-512-TRYTENT: prefix groups "1"/"512" as digits, then words TRY, TENT.
    const results = generateVanity('15128798368', { words: ['TRY', 'TENT'] });
    expect(results[0].value).toBe('1-512-TRYTENT');
    expect(results[0].speech).toBe(
      '<say-as interpret-as="digits">1</say-as> <break time="300ms"/> ' +
        '<say-as interpret-as="digits">512</say-as> <break time="300ms"/> ' +
        'TRY <break time="300ms"/> TENT',
    );
  });

  it('leaves unmatched digits as a digit run in the readback', () => {
    // CAT at 0, then 4 leftover digits spoken individually.
    const results = generateVanity('2280000', { words: ['CAT'] });
    expect(results[0].value).toBe('CAT0000');
    expect(results[0].speech).toBe(
      'CAT <break time="300ms"/> <say-as interpret-as="digits">0000</say-as>',
    );
  });

  it('allows two-letter words (custom dictionary)', () => {
    // 6600512: 66 -> NO/ON, then 00512 are 0/1-blocked leftover digits.
    const results = generateVanity('6600512', { words: ['NO', 'ON'] });
    expect(results[0].score).toBe(2);
    expect(results[0].wordCount).toBe(1);
    expect(results[0].value).toMatch(/^(NO|ON)00512$/);
  });

  it('finds a two-letter vanity from the bundled dictionary (regression)', () => {
    // Reported bug: 15126600512 returned nothing though 66 spells NO / ON.
    const results = generateVanity('15126600512');
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].score).toBe(2);
    expect(results[0].value).toMatch(/^1-512-[A-Z]{2}00512$/);
  });

  it('respects the limit option', () => {
    const results = generateVanity('+18003569377', { limit: 2 });
    expect(results.length).toBeLessThanOrEqual(2);
  });

  it('returns nothing when digits cannot spell any word (only 0s and 1s)', () => {
    expect(generateVanity('0001110')).toEqual([]);
  });

  it('does not let a word span a 0 or 1 digit', () => {
    // CALL=2255; "22155" contains a 1 between, so no match.
    expect(generateVanity('2215500', { words: ['CALL'] })).toEqual([]);
  });
});

describe('buildReadback (full spoken script)', () => {
  const mk = (speech: string): VanityCandidate => ({
    value: 'X',
    word: 'X',
    score: 1,
    start: 0,
    rank: 0,
    wordCount: 1,
    speech,
  });

  it('apologizes when there are zero options', () => {
    expect(buildReadback([])).toBe(
      'Sorry, we could not find any vanity numbers for your phone number. Goodbye.',
    );
  });

  it('uses singular phrasing and no option label for one option', () => {
    expect(buildReadback([mk('AAA')])).toBe(
      'Thanks for calling. Based on your phone number, here is one vanity option. ' +
        'AAA <break time="500ms"/> Goodbye.',
    );
  });

  it('labels each option for two options', () => {
    expect(buildReadback([mk('AAA'), mk('BBB')])).toBe(
      'Thanks for calling. Based on your phone number, here are two vanity options. ' +
        'Option one. AAA <break time="500ms"/> Option two. BBB <break time="500ms"/> Goodbye.',
    );
  });

  it('labels three options', () => {
    expect(buildReadback([mk('AAA'), mk('BBB'), mk('CCC')])).toBe(
      'Thanks for calling. Based on your phone number, here are three vanity options. ' +
        'Option one. AAA <break time="500ms"/> Option two. BBB <break time="500ms"/> ' +
        'Option three. CCC <break time="500ms"/> Goodbye.',
    );
  });
});
