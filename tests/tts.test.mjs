import test from 'node:test';
import assert from 'node:assert/strict';

import { englishVoices, ttsPitch, ttsRate, voiceForNumber } from '../src/tts.js';
import { VOICE_PROFILES, profileFor } from '../src/voice.js';

const voice = (name, lang, localService = true) => ({ name, lang, localService });

test('englishVoices keeps only English voices and prefers offline local ones', () => {
  const list = [
    voice('French', 'fr-FR', true),
    voice('Remote US', 'en-US', false),
    voice('Local US', 'en-US', true),
    voice('Local UK', 'en-GB', true),
    voice('Local AU', 'en-AU', true),
    null,
    { name: 'No lang' },
  ];
  const names = englishVoices(list).map((item) => item.name);
  assert.deepEqual(names, ['Local UK', 'Local US', 'Local AU', 'Remote US']);
});

test('englishVoices handles missing or malformed lists', () => {
  assert.deepEqual(englishVoices(null), []);
  assert.deepEqual(englishVoices([voice('French', 'fr-FR')]), []);
});

test('voiceForNumber returns null without an English voice and is deterministic otherwise', () => {
  assert.equal(voiceForNumber([], 1), null);
  assert.equal(voiceForNumber([voice('French', 'fr-FR')], 1), null);

  const list = [voice('A', 'en-GB'), voice('B', 'en-US')];
  const first = voiceForNumber(list, 37);
  assert.equal(first, voiceForNumber(list, 37));
  assert.ok(first.name === 'A' || first.name === 'B');
  // Numbers in the same tens family share a voice; different families cycle.
  assert.equal(voiceForNumber(list, 31), voiceForNumber(list, 39));
});

test('ttsPitch and ttsRate stay within natural SpeechSynthesis bounds', () => {
  for (let n = 1; n <= 100; n += 1) {
    const profile = profileFor(n);
    const pitch = ttsPitch(profile);
    const rate = ttsRate(profile);
    assert.ok(pitch >= 0.78 && pitch <= 1.25, `pitch for ${n}`);
    assert.ok(rate >= 0.75 && rate <= 1.25, `rate for ${n}`);
  }
  assert.equal(ttsPitch({ pitch: 9999 }), 1.25);
  assert.equal(ttsPitch({ pitch: 1 }), 0.78);
  assert.equal(ttsRate({ rate: 9 }), 1.25);
  assert.equal(ttsRate({ rate: 0.01 }), 0.75);
  // Higher-pitched characters remain higher after conversion.
  assert.ok(ttsPitch(VOICE_PROFILES[1]) > ttsPitch(VOICE_PROFILES[10]));
});
