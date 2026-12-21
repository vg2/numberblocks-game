/**
 * Cartoon voice synthesis with the Web Audio API.
 *
 * Each number gets a small voice profile (pitch, vocal-tract size, speed and
 * vibrato). Number names are built from phoneme-like tokens in
 * `number-words.js`: vowels are a sawtooth source through three formant
 * band-pass filters, consonants are short voiced or noise bursts.
 *
 * This is intentionally a characterful synthetic voice, not a clone of any
 * actor. The only public entry points are the speak* helpers and stopVoice().
 */

import { getVoiceBus, isVoiceEnabled } from './audio.js';
import {
  CONSONANTS,
  PAUSE_DURATION,
  VOWELS,
  numberTokens,
  numberWord,
  wordsTokens,
} from './number-words.js';
import { speakWithTts, stopSpeech } from './tts.js';

export const VOICE_PROFILES = Object.freeze({
  1: { pitch: 432, formant: 1.24, rate: 1.08, vibrato: 16, vibratoRate: 6.1, tilt: 0.07 },
  2: { pitch: 372, formant: 1.19, rate: 1.04, vibrato: 14, vibratoRate: 5.8, tilt: 0.07 },
  3: { pitch: 336, formant: 1.16, rate: 1.0, vibrato: 18, vibratoRate: 6.4, tilt: 0.06 },
  4: { pitch: 264, formant: 1.06, rate: 0.96, vibrato: 12, vibratoRate: 4.9, tilt: 0.06 },
  5: { pitch: 350, formant: 1.2, rate: 1.05, vibrato: 15, vibratoRate: 6.0, tilt: 0.07 },
  6: { pitch: 248, formant: 1.04, rate: 0.95, vibrato: 12, vibratoRate: 5.1, tilt: 0.05 },
  7: { pitch: 398, formant: 1.22, rate: 1.1, vibrato: 20, vibratoRate: 6.8, tilt: 0.07 },
  8: { pitch: 312, formant: 1.13, rate: 1.02, vibrato: 14, vibratoRate: 5.7, tilt: 0.06 },
  9: { pitch: 298, formant: 1.14, rate: 0.94, vibrato: 13, vibratoRate: 5.3, tilt: 0.06 },
  10: { pitch: 232, formant: 1.02, rate: 0.94, vibrato: 11, vibratoRate: 4.7, tilt: 0.05 },
});

// Larger numbers borrow a family voice so all the twenty-somethings, for
// example, share a personality while still sounding a little bigger.
const TENS_VOICE = Object.freeze({
  1: 2,
  2: 3,
  3: 5,
  4: 8,
  5: 7,
  6: 6,
  7: 9,
  8: 4,
  9: 10,
});

export function profileFor(n) {
  if (n <= 10) return VOICE_PROFILES[Math.max(1, n)];
  if (n === 100) {
    const base = VOICE_PROFILES[10];
    return {
      ...base,
      pitch: base.pitch * 0.9,
      formant: base.formant * 0.96,
      rate: base.rate * 0.94,
      vibrato: 16,
      vibratoRate: 5.4,
    };
  }
  const family = Math.floor(n / 10);
  const base = VOICE_PROFILES[TENS_VOICE[family] ?? 1];
  return {
    ...base,
    pitch: base.pitch * (1 - family * 0.015),
    formant: base.formant * (1 - family * 0.006),
    rate: base.rate * (1 - family * 0.004),
  };
}

let activeUtterance = null;
let voiceEngine = 'tts';

/** Choose the voice backend: 'tts' (device speech with synth fallback) or 'synth'. */
export function setVoiceEngine(engine) {
  const next = engine === 'synth' ? 'synth' : 'tts';
  if (next === voiceEngine) return voiceEngine;
  voiceEngine = next;
  stopVoice();
  return voiceEngine;
}

export function getVoiceEngine() {
  return voiceEngine;
}

function fadeActiveSynth() {
  const busInfo = getVoiceBus();
  if (!busInfo || !activeUtterance) return;
  const now = busInfo.ctx.currentTime;
  try {
    activeUtterance.gain.cancelScheduledValues(now);
    activeUtterance.gain.setTargetAtTime(0, now, 0.015);
  } catch {
    // The utterance may already have finished and been disconnected.
  }
  activeUtterance = null;
}

export function stopVoice() {
  stopSpeech();
  fadeActiveSynth();
}

function beginUtterance(busInfo) {
  const { ctx, bus } = busInfo;
  if (activeUtterance && activeUtterance.ctx === ctx) {
    const now = ctx.currentTime;
    try {
      activeUtterance.gain.cancelScheduledValues(now);
      activeUtterance.gain.setTargetAtTime(0, now, 0.015);
    } catch {
      // Already finished.
    }
  }
  const gain = ctx.createGain();
  gain.gain.value = 1;
  gain.connect(bus);
  activeUtterance = { ctx, gain };
  return gain;
}

function scheduleEnvelope(param, start, dur, peak, attack = 0.015, release = 0.032) {
  const safeDur = Math.max(0.03, dur);
  const a = Math.min(attack, safeDur * 0.3);
  const r = Math.min(release, safeDur * 0.45);
  const sustainStart = Math.max(start + a, start + safeDur - r);
  param.setValueAtTime(0.0001, start);
  param.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + a);
  if (sustainStart > start + a) param.setValueAtTime(Math.max(0.0002, peak), sustainStart);
  param.exponentialRampToValueAtTime(0.0001, start + safeDur);
}

function scheduleVoicedToken(ctx, destination, tokenInfo, profile, start, dur, isVowel, options) {
  const scale = profile.formant * (options.formantScale ?? 1);
  const basePitch = profile.pitch * (options.pitchScale ?? 1) * (isVowel ? 1 : 0.9);
  const level = (isVowel ? 0.44 : 0.36) * tokenInfo.gain * (options.gainScale ?? 1);

  const source = ctx.createOscillator();
  source.type = 'sawtooth';
  const attack = Math.min(0.022, dur * 0.25);
  const release = Math.min(0.04, dur * 0.35);
  const bendTime = start + Math.max(attack, dur * 0.35);

  // A small rise and fall gives each syllable a spoken, not sung, contour.
  source.frequency.setValueAtTime(basePitch * 0.955, start);
  source.frequency.linearRampToValueAtTime(basePitch * 1.035, bendTime);
  source.frequency.linearRampToValueAtTime(basePitch * 0.965, start + dur);

  const envelope = ctx.createGain();
  scheduleEnvelope(envelope.gain, start, dur, level, attack, release);
  envelope.connect(destination);

  // A little dry source mixed under the formants keeps words from sounding
  // overly muffled on tiny tablet speakers.
  const dry = ctx.createGain();
  dry.gain.value = profile.tilt;
  source.connect(dry);
  dry.connect(envelope);

  const filters = [];
  const formantGains = [1, 0.6, 0.36];
  const qs = [5.2, 7.5, 9];
  const from = tokenInfo.f ?? [0, 0, 0];
  const to = tokenInfo.to ?? null;

  for (let i = 0; i < 3; i += 1) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = qs[i];
    const startFreq = Math.max(120, from[i] * scale);
    filter.frequency.setValueAtTime(startFreq, start);
    if (to) {
      const endFreq = Math.max(120, to[i] * scale);
      filter.frequency.exponentialRampToValueAtTime(endFreq, start + dur * 0.86);
    }
    const fGain = ctx.createGain();
    fGain.gain.value = formantGains[i];
    source.connect(filter);
    filter.connect(fGain);
    fGain.connect(envelope);
    filters.push(filter, fGain);
  }

  let lfo = null;
  let lfoGain = null;
  if (isVowel && profile.vibrato > 0 && dur > 0.085) {
    lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = profile.vibratoRate;
    lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(0.0001, start);
    lfoGain.gain.linearRampToValueAtTime(profile.vibrato, start + Math.min(0.07, dur * 0.6));
    lfo.connect(lfoGain);
    lfoGain.connect(source.detune);
    lfo.start(start);
    lfo.stop(start + dur + 0.02);
  }

  source.start(start);
  source.stop(start + dur + 0.025);
  source.onended = () => {
    envelope.disconnect();
    dry.disconnect();
    filters.forEach((node) => node.disconnect());
    if (lfoGain) lfoGain.disconnect();
  };
}

function scheduleNoiseToken(ctx, destination, tokenInfo, profile, start, dur, noiseBuffer, options) {
  const source = ctx.createBufferSource();
  source.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = tokenInfo.filter;
  filter.frequency.value = tokenInfo.freq;
  filter.Q.value = tokenInfo.q ?? 0.8;

  const envelope = ctx.createGain();
  const level = tokenInfo.gain * 0.95 * (options.gainScale ?? 1);
  scheduleEnvelope(envelope.gain, start, dur, level, 0.005, Math.min(0.03, dur * 0.5));
  source.connect(filter);
  filter.connect(envelope);
  envelope.connect(destination);

  // The buffer is one second long, so a random offset gives every hiss its
  // own texture without repeating.
  const offset = Math.random() * 0.6;
  source.start(start, offset, dur + 0.02);
  source.onended = () => {
    filter.disconnect();
    envelope.disconnect();
  };
}

function scheduleTokens(busInfo, tokens, profile, options = {}) {
  const { ctx, bus, noiseBuffer } = busInfo;
  if (!ctx || !noiseBuffer) return 0;
  const destination = beginUtterance(busInfo);
  const rate = profile.rate * (options.rateScale ?? 1);
  let cursor = ctx.currentTime + 0.035;

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (token === '_') {
      cursor += PAUSE_DURATION / rate;
      continue;
    }

    const vowel = VOWELS[token];
    if (vowel) {
      const dur = vowel.dur / rate;
      scheduleVoicedToken(ctx, destination, vowel, profile, cursor, dur, true, options);
      cursor += dur;
      continue;
    }

    const consonant = CONSONANTS[token];
    if (!consonant) continue;
    const dur = consonant.dur / rate;
    if (consonant.kind === 'voice') {
      scheduleVoicedToken(ctx, destination, consonant, profile, cursor, dur, false, options);
    } else {
      scheduleNoiseToken(ctx, destination, consonant, profile, cursor, dur, noiseBuffer, options);
    }
    // Consonants hand over to the next sound a touch early so syllables flow.
    cursor += dur * 0.88;
  }

  const tail = Math.max(0.12, cursor - ctx.currentTime + 0.12);
  const utterance = activeUtterance;
  window.setTimeout(() => {
    try {
      destination.disconnect();
    } catch {
      // already disconnected
    }
    if (utterance && activeUtterance === utterance) activeUtterance = null;
  }, tail * 1000);
  return tail;
}

function speakNumberSynth(n, options = {}) {
  const busInfo = getVoiceBus();
  if (!busInfo) return 0;
  try {
    return scheduleTokens(busInfo, numberTokens(n), profileFor(n), options);
  } catch (error) {
    console.warn('[Magic Mirror] Voice failed:', error);
    return 0;
  }
}

function speakSplitSynth(low, high) {
  const busInfo = getVoiceBus();
  if (!busInfo) return 0;
  try {
    const tokens = [...numberTokens(low), '_', ...numberTokens(high)];
    return scheduleTokens(busInfo, tokens, profileFor(low), { rateScale: 1.04 });
  } catch (error) {
    console.warn('[Magic Mirror] Voice failed:', error);
    return 0;
  }
}

function speakCelebrationSynth() {
  const busInfo = getVoiceBus();
  if (!busInfo) return 0;
  try {
    const tokens = [...numberTokens(100), '_', ...wordsTokens('yay')];
    return scheduleTokens(busInfo, tokens, profileFor(100), { rateScale: 0.98 });
  } catch (error) {
    console.warn('[Magic Mirror] Voice failed:', error);
    return 0;
  }
}

function shouldUseTts() {
  return voiceEngine === 'tts' && isVoiceEnabled();
}

/** Say a number using its character voice. */
export function speakNumber(n, options = {}) {
  if (shouldUseTts()) {
    fadeActiveSynth();
    const text = numberWord(n);
    const started = speakWithTts(text, {
      number: n,
      profile: profileFor(n),
      rateScale: options.rateScale ?? 1,
      onUnavailable: () => speakNumberSynth(n, options),
    });
    if (started) return 0;
  }
  stopSpeech();
  return speakNumberSynth(n, options);
}

/** Say two numbers, e.g. the two pieces after a split. */
export function speakSplit(low, high) {
  if (shouldUseTts()) {
    fadeActiveSynth();
    const text = `${numberWord(low)}, ${numberWord(high)}`;
    const started = speakWithTts(text, {
      number: low,
      profile: profileFor(low),
      rateScale: 1.04,
      onUnavailable: () => speakSplitSynth(low, high),
    });
    if (started) return 0;
  }
  stopSpeech();
  return speakSplitSynth(low, high);
}

/** A short celebratory line for the 100 milestone. */
export function speakCelebration() {
  if (shouldUseTts()) {
    fadeActiveSynth();
    const text = `${numberWord(100)}! Yay!`;
    const started = speakWithTts(text, {
      number: 100,
      profile: profileFor(100),
      rateScale: 0.98,
      onUnavailable: () => speakCelebrationSynth(),
    });
    if (started) return 0;
  }
  stopSpeech();
  return speakCelebrationSynth();
}
