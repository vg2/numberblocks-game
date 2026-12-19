/**
 * Pure number-name and phoneme data shared by the voice synthesiser and the
 * tests. No Web Audio in this file.
 *
 * Tokens are space-separated strings:
 *   - UPPERCASE = vowel / diphthong, e.g. "EE", "AY"
 *   - lowercase = consonant, e.g. "t", "th", "n"
 *   - "_"       = short pause
 */

export const VOWELS = Object.freeze({
  EE: { f: [280, 2300, 3000], dur: 0.12, gain: 1 },
  IH: { f: [380, 2000, 2600], dur: 0.1, gain: 0.95 },
  EH: { f: [530, 1800, 2500], dur: 0.115, gain: 1 },
  AE: { f: [650, 1700, 2500], dur: 0.12, gain: 1 },
  AH: { f: [620, 1200, 2450], dur: 0.1, gain: 0.95 },
  UH: { f: [600, 1100, 2400], dur: 0.09, gain: 0.9 },
  OR: { f: [520, 880, 2400], dur: 0.13, gain: 1 },
  OO: { f: [310, 900, 2300], dur: 0.125, gain: 1 },
  ER: { f: [480, 1380, 1750], dur: 0.115, gain: 0.95 },
  // Diphthong: starts at `f` and glides to `to`.
  AY: { f: [620, 1200, 2450], to: [320, 2200, 2950], dur: 0.175, gain: 1 },
});

export const CONSONANTS = Object.freeze({
  // Voiced sonorants and approximants, built like short vowels.
  w: { kind: 'voice', f: [320, 700, 2200], dur: 0.06, gain: 0.55 },
  y: { kind: 'voice', f: [280, 2200, 3000], dur: 0.055, gain: 0.5 },
  l: { kind: 'voice', f: [360, 1100, 2700], dur: 0.06, gain: 0.62 },
  r: { kind: 'voice', f: [420, 1250, 1600], dur: 0.065, gain: 0.62 },
  m: { kind: 'voice', f: [280, 1000, 2200], dur: 0.07, gain: 0.55 },
  n: { kind: 'voice', f: [300, 1500, 2500], dur: 0.065, gain: 0.55 },
  v: { kind: 'voice', f: [300, 1000, 2200], dur: 0.055, gain: 0.36 },
  z: { kind: 'voice', f: [300, 1600, 2600], dur: 0.06, gain: 0.36 },
  d: { kind: 'voice', f: [300, 1700, 2600], dur: 0.04, gain: 0.42 },
  b: { kind: 'voice', f: [280, 900, 2300], dur: 0.04, gain: 0.42 },
  g: { kind: 'voice', f: [300, 2000, 2500], dur: 0.04, gain: 0.42 },

  // Unvoiced noise bursts and hisses.
  t: { kind: 'noise', filter: 'bandpass', freq: 3600, q: 1.3, dur: 0.038, gain: 0.42 },
  k: { kind: 'noise', filter: 'bandpass', freq: 2100, q: 1.5, dur: 0.042, gain: 0.4 },
  p: { kind: 'noise', filter: 'bandpass', freq: 900, q: 1.1, dur: 0.038, gain: 0.38 },
  f: { kind: 'noise', filter: 'bandpass', freq: 4500, q: 0.7, dur: 0.06, gain: 0.15 },
  th: { kind: 'noise', filter: 'highpass', freq: 3500, q: 0.7, dur: 0.068, gain: 0.15 },
  s: { kind: 'noise', filter: 'highpass', freq: 5000, q: 0.7, dur: 0.078, gain: 0.2 },
  h: { kind: 'noise', filter: 'bandpass', freq: 1600, q: 0.6, dur: 0.052, gain: 0.17 },
});

/** Pause duration in seconds for the "_" token. */
export const PAUSE_DURATION = 0.055;

function phrase(text) {
  return Object.freeze(text.split(/\s+/u).filter(Boolean));
}

/** Phoneme tokens for every word used in numbers 1-100. */
export const WORD_TOKENS = Object.freeze({
  one: phrase('w AH n'),
  two: phrase('t OO'),
  three: phrase('th r EE'),
  four: phrase('f OR'),
  five: phrase('f AY v'),
  six: phrase('s IH k s'),
  seven: phrase('s EH v AH n'),
  eight: phrase('AY t'),
  nine: phrase('n AY n'),

  ten: phrase('t EH n'),
  eleven: phrase('IH l EH v AH n'),
  twelve: phrase('t w EH l v'),
  thirteen: phrase('th ER t EE n'),
  fourteen: phrase('f OR t EE n'),
  fifteen: phrase('f IH f t EE n'),
  sixteen: phrase('s IH k s t EE n'),
  seventeen: phrase('s EH v AH n t EE n'),
  eighteen: phrase('AY t EE n'),
  nineteen: phrase('n AY n t EE n'),

  twenty: phrase('t w EH n t EE'),
  thirty: phrase('th ER t EE'),
  forty: phrase('f OR t EE'),
  fifty: phrase('f IH f t EE'),
  sixty: phrase('s IH k s t EE'),
  seventy: phrase('s EH v AH n t EE'),
  eighty: phrase('AY t EE'),
  ninety: phrase('n AY n t EE'),

  hundred: phrase('h AH n d r AH d'),
  yay: phrase('y AY'),
  yes: phrase('y EH s'),
});

const UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = [
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** Lowercase English name, e.g. 37 -> "thirty-seven", 100 -> "one hundred". */
export function numberWord(n) {
  if (!Number.isInteger(n) || n < 0 || n > 100) {
    throw new RangeError(`numberWord expects an integer from 0 to 100, got ${n}`);
  }
  if (n < 10) return UNITS[n];
  if (n < 20) return TEENS[n - 10];
  if (n === 100) return 'one hundred';
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return ones === 0 ? TENS[tens] : `${TENS[tens]}-${UNITS[ones]}`;
}

/** Joined phoneme tokens for a number, with `_` pauses between words. */
export function numberTokens(n) {
  const name = numberWord(n);
  const words = name.split(/[\s-]+/u);
  const tokens = [];
  words.forEach((word, index) => {
    const wordTokens = WORD_TOKENS[word];
    if (!wordTokens) throw new Error(`Missing phoneme tokens for "${word}".`);
    if (index > 0) tokens.push('_');
    tokens.push(...wordTokens);
  });
  return tokens;
}

/** Tokens for one or more words, separated by short pauses. */
export function wordsTokens(...words) {
  const tokens = [];
  words.forEach((word, index) => {
    const wordTokens = WORD_TOKENS[word];
    if (!wordTokens) throw new Error(`Missing phoneme tokens for "${word}".`);
    if (index > 0) tokens.push('_');
    tokens.push(...wordTokens);
  });
  return tokens;
}

export function isKnownToken(token) {
  return token === '_'
    || Object.prototype.hasOwnProperty.call(VOWELS, token)
    || Object.prototype.hasOwnProperty.call(CONSONANTS, token);
}
