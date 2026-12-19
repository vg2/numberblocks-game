import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CONSONANTS,
  PAUSE_DURATION,
  VOWELS,
  WORD_TOKENS,
  isKnownToken,
  numberTokens,
  numberWord,
  wordsTokens,
} from '../src/number-words.js';

test('numberWord names every number from 1 to 100', () => {
  assert.equal(numberWord(1), 'one');
  assert.equal(numberWord(9), 'nine');
  assert.equal(numberWord(10), 'ten');
  assert.equal(numberWord(11), 'eleven');
  assert.equal(numberWord(13), 'thirteen');
  assert.equal(numberWord(19), 'nineteen');
  assert.equal(numberWord(20), 'twenty');
  assert.equal(numberWord(21), 'twenty-one');
  assert.equal(numberWord(37), 'thirty-seven');
  assert.equal(numberWord(40), 'forty');
  assert.equal(numberWord(42), 'forty-two');
  assert.equal(numberWord(55), 'fifty-five');
  assert.equal(numberWord(80), 'eighty');
  assert.equal(numberWord(99), 'ninety-nine');
  assert.equal(numberWord(100), 'one hundred');
  assert.equal(numberWord(0), 'zero');
  assert.throws(() => numberWord(101), RangeError);
  assert.throws(() => numberWord(-1), RangeError);
  assert.throws(() => numberWord(3.5), RangeError);
});

test('every number 1-100 has tokens made only of known phonemes and pauses', () => {
  for (let n = 1; n <= 100; n += 1) {
    const tokens = numberTokens(n);
    assert.ok(tokens.length > 0, `tokens for ${n}`);
    assert.notEqual(tokens[0], '_', `starts with a sound for ${n}`);
    assert.notEqual(tokens.at(-1), '_', `ends with a sound for ${n}`);
    assert.ok(!tokens.includes('undefined'), `no undefined token for ${n}`);
    for (const token of tokens) {
      assert.ok(isKnownToken(token), `unknown token "${token}" in ${n}`);
    }
    // Words never get two pauses in a row.
    for (let i = 1; i < tokens.length; i += 1) {
      assert.ok(!(tokens[i] === '_' && tokens[i - 1] === '_'), `double pause in ${n}`);
    }
  }
});

test('compound numbers join the tens and unit words with a pause', () => {
  assert.deepEqual(numberTokens(21), [...WORD_TOKENS.twenty, '_', ...WORD_TOKENS.one]);
  assert.deepEqual(numberTokens(37), [...WORD_TOKENS.thirty, '_', ...WORD_TOKENS.seven]);
  assert.deepEqual(numberTokens(100), [...WORD_TOKENS.one, '_', ...WORD_TOKENS.hundred]);
  assert.deepEqual(numberTokens(13), [...WORD_TOKENS.thirteen]);
});

test('wordsTokens concatenates arbitrary words for sound checks', () => {
  assert.deepEqual(wordsTokens('one', 'hundred'), [...WORD_TOKENS.one, '_', ...WORD_TOKENS.hundred]);
  assert.throws(() => wordsTokens('notaword'), /Missing phoneme tokens/u);
});

test('phoneme tables are well-formed', () => {
  for (const [name, vowel] of Object.entries(VOWELS)) {
    assert.equal(vowel.f.length, 3, `${name} has three formants`);
    assert.ok(vowel.dur > 0.05 && vowel.dur < 0.3, `${name} duration`);
    assert.ok(vowel.gain > 0 && vowel.gain <= 1, `${name} gain`);
    if (vowel.to) assert.equal(vowel.to.length, 3, `${name} glide target`);
  }
  for (const [name, consonant] of Object.entries(CONSONANTS)) {
    assert.ok(consonant.dur > 0.02 && consonant.dur < 0.15, `${name} duration`);
    assert.ok(consonant.gain > 0 && consonant.gain <= 1, `${name} gain`);
    if (consonant.kind === 'voice') {
      assert.equal(consonant.f.length, 3, `${name} formants`);
    } else {
      assert.equal(consonant.kind, 'noise');
      assert.ok(consonant.freq > 0, `${name} filter frequency`);
      assert.ok(['highpass', 'bandpass', 'lowpass'].includes(consonant.filter), `${name} filter type`);
    }
  }
  assert.ok(PAUSE_DURATION > 0);
});

test('diphthongs carry a glide target', () => {
  assert.ok(VOWELS.AY.to);
  assert.deepEqual(VOWELS.AY.to, [320, 2200, 2950]);
});
