import { encodeWord, LETTER_TO_DIGIT, DIGIT_TO_LETTERS } from '../lambda/vanity/t9';

describe('t9 keypad mapping', () => {
  it('encodes a full word to its keypad digits', () => {
    expect(encodeWord('FLOWERS')).toBe('3569377');
    expect(encodeWord('CALL')).toBe('2255');
    expect(encodeWord('HELP')).toBe('4357');
  });

  it('is case-insensitive', () => {
    expect(encodeWord('flowers')).toBe('3569377');
  });

  it('returns empty string for non-alphabetic input (not encodable)', () => {
    expect(encodeWord("o'brien")).toBe('');
    expect(encodeWord('A1B')).toBe('');
    expect(encodeWord('')).toBe('');
  });

  it('builds a consistent reverse map from the forward map', () => {
    for (const [digit, letters] of Object.entries(DIGIT_TO_LETTERS)) {
      for (const letter of letters) {
        expect(LETTER_TO_DIGIT[letter]).toBe(digit);
      }
    }
    // 0 and 1 carry no letters.
    expect(LETTER_TO_DIGIT['0']).toBeUndefined();
    expect(LETTER_TO_DIGIT['1']).toBeUndefined();
  });
});
