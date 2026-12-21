/**
 * Web Audio sound effects and shared audio buses. Everything here is
 * synthesised at runtime, so there are no audio assets to download or cache.
 */

const AudioCtor = typeof window !== 'undefined'
  ? (window.AudioContext || window.webkitAudioContext)
  : null;

let ctx = null;
let master = null;
let sfxBus = null;
let voiceBus = null;
let noiseBuffer = null;
let unlockBound = false;
const flags = { sfx: true, voice: true };

const SFX_VOLUME = 0.62;
const VOICE_VOLUME = 0.92;
const MASTER_VOLUME = 0.85;

function createGraph() {
  if (ctx || !AudioCtor) return ctx;
  try {
    ctx = new AudioCtor();
  } catch (error) {
    console.warn('[Magic Mirror] Web Audio is unavailable:', error);
    ctx = null;
    return null;
  }

  master = ctx.createGain();
  master.gain.value = MASTER_VOLUME;
  master.connect(ctx.destination);

  sfxBus = ctx.createGain();
  sfxBus.gain.value = flags.sfx ? SFX_VOLUME : 0;
  sfxBus.connect(master);

  voiceBus = ctx.createGain();
  voiceBus.gain.value = flags.voice ? VOICE_VOLUME : 0;
  voiceBus.connect(master);

  // One second of white noise, reused for consonant bursts and sparkles.
  noiseBuffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate), ctx.sampleRate);
  const data = noiseBuffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;

  return ctx;
}

/** Call from a user gesture (pointerdown/keydown) to satisfy autoplay rules. */
export function unlockAudio() {
  if (!AudioCtor) return null;
  if (!ctx) createGraph();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

/** Toggle buses without throwing away scheduled sounds. */
export function configureAudio({ sfx, voice } = {}) {
  if (typeof sfx === 'boolean') flags.sfx = sfx;
  if (typeof voice === 'boolean') flags.voice = voice;
  if (!ctx) return;
  const now = ctx.currentTime;
  if (sfxBus) {
    sfxBus.gain.cancelScheduledValues(now);
    sfxBus.gain.setTargetAtTime(flags.sfx ? SFX_VOLUME : 0, now, 0.012);
  }
  if (voiceBus) {
    voiceBus.gain.cancelScheduledValues(now);
    voiceBus.gain.setTargetAtTime(flags.voice ? VOICE_VOLUME : 0, now, 0.012);
  }
}

export function getNoiseBuffer() {
  return noiseBuffer;
}

/** Whether spoken number names are enabled (gates both synth and device TTS). */
export function isVoiceEnabled() {
  return flags.voice;
}

/** Returns the graph pieces for the voice synth, or null if muted/not ready. */
export function getVoiceBus() {
  if (!ctx || !voiceBus || !flags.voice) return null;
  return { ctx, bus: voiceBus, noiseBuffer };
}

function pannerFor(pan) {
  if (!pan || typeof ctx.createStereoPanner !== 'function') return null;
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  panner.connect(sfxBus);
  return panner;
}

function tone({
  freq,
  to = null,
  type = 'sine',
  dur = 0.18,
  gain = 0.15,
  delay = 0,
  attack = 0.008,
  pan = 0,
}) {
  if (!ctx || !sfxBus || !flags.sfx) return;
  const start = ctx.currentTime + Math.max(0, delay);
  const end = start + dur;
  const osc = ctx.createOscillator();
  const envelope = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, freq), start);
  if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), end);

  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + Math.min(attack, dur * 0.4));
  envelope.gain.exponentialRampToValueAtTime(0.0001, end);

  const destination = pannerFor(pan);
  osc.connect(envelope);
  envelope.connect(destination ?? sfxBus);
  osc.start(start);
  osc.stop(end + 0.03);
  osc.onended = () => {
    envelope.disconnect();
    if (destination) destination.disconnect();
  };
}

function noise({
  dur = 0.12,
  gain = 0.1,
  delay = 0,
  filter = 'highpass',
  freq = 5000,
  q = 0.7,
  pan = 0,
}) {
  if (!ctx || !noiseBuffer || !sfxBus || !flags.sfx) return;
  const start = ctx.currentTime + Math.max(0, delay);
  const end = start + dur;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const biquad = ctx.createBiquadFilter();
  biquad.type = filter;
  biquad.frequency.value = freq;
  biquad.Q.value = q;
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), start + 0.01);
  envelope.gain.exponentialRampToValueAtTime(0.0001, end);

  const destination = pannerFor(pan);
  src.connect(biquad);
  biquad.connect(envelope);
  envelope.connect(destination ?? sfxBus);
  src.start(start, Math.random() * 0.5, dur + 0.03);
  src.onended = () => {
    biquad.disconnect();
    envelope.disconnect();
    if (destination) destination.disconnect();
  };
}

const SFX_PLAYERS = {
  tap() {
    tone({ freq: 620, to: 760, type: 'sine', dur: 0.06, gain: 0.07 });
  },

  select() {
    tone({ freq: 720, to: 940, type: 'sine', dur: 0.075, gain: 0.1 });
  },

  deselect() {
    tone({ freq: 520, to: 400, type: 'sine', dur: 0.07, gain: 0.06 });
  },

  pop() {
    tone({ freq: 420, to: 840, type: 'sine', dur: 0.11, gain: 0.2 });
    tone({ freq: 840, to: 1180, type: 'triangle', dur: 0.08, gain: 0.055, delay: 0.04 });
  },

  copy() {
    const notes = [659.25, 783.99, 987.77, 1318.51];
    notes.forEach((freq, index) => {
      tone({
        freq,
        to: freq * 1.012,
        type: 'triangle',
        dur: 0.26,
        gain: 0.12 - index * 0.012,
        delay: index * 0.07,
        pan: (index - 1.5) * 0.22,
      });
    });
    noise({ dur: 0.4, gain: 0.045, filter: 'highpass', freq: 6200 });
  },

  merge() {
    tone({ freq: 190, to: 480, type: 'triangle', dur: 0.24, gain: 0.16 });
    tone({ freq: 480, to: 330, type: 'sine', dur: 0.16, gain: 0.11, delay: 0.2 });
    tone({ freq: 330, to: 660, type: 'sine', dur: 0.12, gain: 0.13, delay: 0.34 });
  },

  split() {
    tone({ freq: 620, to: 460, type: 'triangle', dur: 0.09, gain: 0.12 });
    tone({ freq: 500, to: 340, type: 'triangle', dur: 0.1, gain: 0.12, delay: 0.09, pan: 0.15 });
    noise({ dur: 0.08, gain: 0.025, filter: 'bandpass', freq: 2400, q: 0.8, delay: 0.02 });
  },

  deny() {
    tone({ freq: 330, to: 300, type: 'triangle', dur: 0.13, gain: 0.11 });
    tone({ freq: 255, to: 215, type: 'triangle', dur: 0.17, gain: 0.1, delay: 0.13 });
  },

  fanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    notes.forEach((freq, index) => {
      tone({
        freq,
        type: 'triangle',
        dur: 0.32,
        gain: 0.12,
        delay: index * 0.115,
        pan: ((index % 3) - 1) * 0.2,
      });
      tone({
        freq: freq / 2,
        type: 'sine',
        dur: 0.38,
        gain: 0.06,
        delay: index * 0.115,
      });
    });
    [523.25, 659.25, 783.99, 1046.5].forEach((freq) => {
      tone({ freq, type: 'triangle', dur: 0.9, gain: 0.065, delay: 0.72 });
    });
    noise({ dur: 1.3, gain: 0.035, filter: 'highpass', freq: 6200, delay: 0.55 });
  },
};

export function playSfx(name) {
  if (!ctx || !flags.sfx) return;
  const player = SFX_PLAYERS[name];
  if (!player) return;
  try {
    player();
  } catch (error) {
    console.warn('[Magic Mirror] Sound effect failed:', name, error);
  }
}

/** Keeps Safari/Chrome happy when the tab is first touched. */
export function installAudioUnlock(target = window) {
  if (unlockBound || !target) return;
  unlockBound = true;
  const unlock = () => {
    unlockAudio();
    target.removeEventListener('pointerdown', unlock, true);
    target.removeEventListener('keydown', unlock, true);
  };
  target.addEventListener('pointerdown', unlock, true);
  target.addEventListener('keydown', unlock, true);
}
