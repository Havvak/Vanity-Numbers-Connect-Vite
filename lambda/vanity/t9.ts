/** 
 * Telephone keypad letter mapping.
 * 0 and 1 excluded as they dont map to any letters.
 */
export const DIGIT_TO_LETTERS: Readonly<Record<string, string>> = {
  '2': 'ABC',
  '3': 'DEF',
  '4': 'GHI',
  '5': 'JKL',
  '6': 'MNO',
  '7': 'PQRS',
  '8': 'TUV',
  '9': 'WXYZ',
};

/** Reverse map: letter -> keypad digit. Built once from DIGIT_TO_LETTERS. */
export const LETTER_TO_DIGIT: Readonly<Record<string, string>> = Object.freeze(
  Object.entries(DIGIT_TO_LETTERS).reduce<Record<string, string>>((acc, [digit, letters]) => {
    for (const letter of letters) acc[letter] = digit;
    return acc;
  }, {}),
);

/**
 * Encode an alphabetic word into its keypad digit string.
 * Returns '' if the word contains any non a-z character.
 */
export function encodeWord(word: string): string {
  let digits = '';
  for (const char of word.toUpperCase()) {
    const digit = LETTER_TO_DIGIT[char];
    if (!digit) return '';
    digits += digit;
  }
  return digits;
}
