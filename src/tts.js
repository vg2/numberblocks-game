/**
 * Device TTS backend using the Web Speech API.
 *
 * Uses the tablet or browser's installed speech voices when available, so
 * number names sound natural without shipping audio files. On devices with no
 * English speech voice (or if speaking fails) callers fall back to the built-in
 * formant synthesiser in `voice.js`.
 */

const PITCH_BASE = 330;
const MIN_PITCH = 0.78;
const MAX_PITCH = 1.25;
const MIN_RATE = 0.75;
const MAX_RATE = 1.25;

let voiceList = [];
let listenerBound = false;
let speakSeq = 0;

function getSynth() {
  if (typeof window === 'undefined') return null;
  const synth = window.speechSynthesis;
  const Utterance = window.SpeechSynthesisUtterance;
  if (!synth || typeof synth.speak !== 'function' || typeof Utterance !== 'function') return null;
  return { synth, Utterance };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function normaliseLang(lang) {
  return typeof lang === 'string' ? lang.replace(/_/gu, '-').toLowerCase() : '';
}

function voiceRank(voice) {
  const lang = normaliseLang(voice.lang);
  const langScore = lang === 'en-gb' ? 0 : lang === 'en-us' ? 1 : 2;
  // Local voices work offline in an installed PWA, so prefer them first.
  const localScore = voice.localService === true ? 0 : 1;
  return localScore * 3 + langScore;
}

/** English voices, best offline-first candidate first. */
export function englishVoices(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((voice) => voice && normaliseLang(voice.lang).startsWith('en'))
    .slice()
    .sort((a, b) => voiceRank(a) - voiceRank(b)
      || String(a.name || '').localeCompare(String(b.name || '')));
}

function refreshVoices(api) {
  const { synth } = api;
  if (!listenerBound) {
    listenerBound = true;
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', () => {
        const current = getSynth();
        if (current) refreshVoices(current);
      });
    } else if ('onvoiceschanged' in synth) {
      synth.onvoiceschanged = () => {
        const current = getSynth();
        if (current) refreshVoices(current);
      };
    }
  }
  try {
    const list = synth.getVoices();
    voiceList = Array.isArray(list) ? list.slice() : [];
  } catch {
    voiceList = [];
  }
  return voiceList;
}

function voiceSeed(number) {
  if (number <= 10) return Math.max(0, number - 1);
  if (number >= 100) return 9;
  return Math.floor(number / 10);
}

/** Pick a stable voice for a number, cycling families across available voices. */
export function voiceForNumber(list, number) {
  const english = englishVoices(list);
  if (!english.length) return null;
  const seed = Number.isFinite(number) ? Math.abs(Math.trunc(number)) : 1;
  return english[voiceSeed(seed) % english.length];
}

/** Convert a formant profile's pitch in Hz into a safe SpeechSynthesis pitch. */
export function ttsPitch(profile = {}) {
  const hz = Number(profile.pitch) || PITCH_BASE;
  return round2(clamp(hz / PITCH_BASE, MIN_PITCH, MAX_PITCH));
}

/** Convert a formant profile's rate into a safe SpeechSynthesis rate. */
export function ttsRate(profile = {}, rateScale = 1) {
  const rate = Number(profile.rate) || 1;
  const scale = Number(rateScale) || 1;
  return round2(clamp(rate * scale * 0.96, MIN_RATE, MAX_RATE));
}

/** Cancel any queued or speech in progress and ignore stale error callbacks. */
export function stopSpeech() {
  speakSeq += 1;
  const api = getSynth();
  if (!api) return;
  try {
    api.synth.cancel();
  } catch {
    // Cancelling an idle engine can throw on some browsers; nothing to do.
  }
}

/**
 * Speak text with the device TTS engine. Returns false when TTS cannot start
 * (unsupported, no English voice loaded, or an immediate failure) so the
 * caller can fall back synchronously. Asynchronous engine errors invoke
 * `onUnavailable` once, unless the utterance was superseded or cancelled.
 */
export function speakWithTts(text, options = {}) {
  const api = getSynth();
  if (!api) return false;

  const { number = 1, profile = {}, rateScale = 1, onUnavailable = null } = options;
  const voice = voiceForNumber(refreshVoices(api), number);
  if (!voice) return false;

  let utterance;
  try {
    utterance = new api.Utterance(String(text));
  } catch (error) {
    console.warn('[Magic Mirror] Device voice could not create an utterance:', error);
    return false;
  }

  const seq = speakSeq + 1;
  speakSeq = seq;
  utterance.voice = voice;
  utterance.lang = voice.lang || 'en-GB';
  utterance.pitch = ttsPitch(profile);
  utterance.rate = ttsRate(profile, rateScale);
  utterance.volume = 1;

  let failed = false;
  const failAsync = (reason) => {
    if (seq !== speakSeq || failed) return;
    failed = true;
    if (typeof onUnavailable === 'function') {
      try {
        onUnavailable(reason);
      } catch (error) {
        console.warn('[Magic Mirror] Voice fallback failed:', error);
      }
    }
  };
  utterance.onerror = (event) => {
    if (seq !== speakSeq) return;
    const reason = event && event.error ? event.error : '';
    if (reason === 'canceled' || reason === 'interrupted') return;
    failAsync(reason);
  };

  let wasBusy = false;
  try {
    wasBusy = Boolean(api.synth.speaking || api.synth.pending);
  } catch {
    // Some engines omit these flags; assume idle.
  }
  try {
    api.synth.cancel();
  } catch {
    // Ignore cancellation errors; speak() below will report real failures.
  }

  if (wasBusy) {
    // Chrome can drop an utterance queued in the same tick as cancel(), so let
    // the engine settle briefly before starting the replacement.
    window.setTimeout(() => {
      if (seq !== speakSeq) return;
      try {
        api.synth.speak(utterance);
      } catch (error) {
        console.warn('[Magic Mirror] Device voice failed:', error);
        failAsync('exception');
      }
    }, 40);
    return true;
  }

  try {
    api.synth.speak(utterance);
  } catch (error) {
    console.warn('[Magic Mirror] Device voice failed:', error);
    return false;
  }
  return true;
}
