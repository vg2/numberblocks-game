import {
  CELL,
  MAX_TOTAL,
  MIRROR,
  MIRROR_BOUNDS,
  TIMING,
  WORLD,
} from './config.js';
import { layoutFor } from './layouts.js';
import {
  blockAtPoint,
  blockRect,
  blockSize,
  clampCenterToWorld,
  contentBounds,
  findFreeSpot,
  findMergeTarget,
  isCenterOnMirror,
  isOverMirror,
} from './placement.js';
import {
  bringToFront,
  copyBlock,
  copyPreview,
  createInitialState,
  findBlock,
  knockOneOff,
  mergeBlocks,
  splitBlock,
  splitValues,
  totalValue,
  validateState,
} from './rules.js';
import {
  clampCamera,
  fitCamera,
  lerpCamera,
  panCamera,
  screenToWorld,
  worldToScreen,
} from './camera.js';
import { renderScene } from './render.js';
import {
  configureAudio,
  installAudioUnlock,
  playSfx,
} from './audio.js';
import {
  speakCelebration,
  speakNumber,
  speakSplit,
  stopVoice,
} from './voice.js';
import { numberWord } from './number-words.js';

/* ------------------------------------------------------------------ */
/* DOM references                                                      */
/* ------------------------------------------------------------------ */

const $ = (id) => document.getElementById(id);

const canvas = $('stage');
const ctx = canvas.getContext('2d');
const hud = $('hud');
const budget = $('budget');
const budgetFill = $('budgetFill');
const budgetText = $('budgetText');
const toast = $('toast');
const selectionBar = $('selectionBar');
const btnSplit = $('btnSplit');
const splitLabel = $('splitLabel');

const btnInstall = $('btnInstall');
const btnFit = $('btnFit');
const btnSettings = $('btnSettings');
const btnReset = $('btnReset');
const btnHelpClose = $('btnHelpClose');
const btnHowTo = $('btnHowTo');
const btnSettingsClose = $('btnSettingsClose');
const btnResetCancel = $('btnResetCancel');
const btnResetConfirm = $('btnResetConfirm');
const btnHundredPlay = $('btnHundredPlay');
const btnHundredReset = $('btnHundredReset');

const helpDialog = $('helpDialog');
const settingsDialog = $('settingsDialog');
const resetDialog = $('resetDialog');
const hundredDialog = $('hundredDialog');
const allDialogs = [helpDialog, settingsDialog, resetDialog, hundredDialog];

const optVoice = $('optVoice');
const optSfx = $('optSfx');
const optNumerals = $('optNumerals');
const optMotion = $('optMotion');
const recordText = $('recordText');

/* ------------------------------------------------------------------ */
/* Saved profile and runtime state                                     */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = 'magicMirror.v1';
const DEBUG = new URLSearchParams(window.location.search).has('debug');

function loadProfile() {
  const defaults = {
    exists: false,
    seenHelp: false,
    bestValue: 1,
    settings: {
      voice: true,
      sfx: true,
      numerals: true,
      reduceMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    },
  };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      exists: true,
      seenHelp: Boolean(parsed.seenHelp),
      bestValue: Number.isInteger(parsed.bestValue) && parsed.bestValue >= 1 && parsed.bestValue <= MAX_TOTAL
        ? parsed.bestValue
        : 1,
      settings: {
        voice: parsed.settings?.voice !== false,
        sfx: parsed.settings?.sfx !== false,
        numerals: parsed.settings?.numerals !== false,
        reduceMotion: typeof parsed.settings?.reduceMotion === 'boolean'
          ? parsed.settings.reduceMotion
          : defaults.settings.reduceMotion,
      },
    };
  } catch (error) {
    console.warn('[Magic Mirror] Could not read saved settings:', error);
    return defaults;
  }
}

const profile = loadProfile();
let settings = { ...profile.settings };
let seenHelp = profile.seenHelp;
let bestValue = profile.bestValue;

function saveProfile() {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
      seenHelp,
      bestValue,
      settings,
    }));
  } catch (error) {
    // Private browsing or a full quota should never stop play.
    console.warn('[Magic Mirror] Could not save settings:', error);
  }
}

let state = createInitialState();

const viewport = { width: 1280, height: 800, dpr: 1 };
let camera = null;
let cameraGoal = null;
let fitZoom = 0.8;
let userAdjustedView = false;

let selectedId = null;
let lastTap = null; // { blockId, time } for double-tap detection
let drag = null;
let gesture = null; // null | 'drag' | 'pan' | 'pinch'
let pinch = null;
const backgroundPointers = new Map();

let hiddenIds = new Set();
let fx = null;
let particles = [];
let mirrorState = {
  highlight: null,
  allowed: true,
  flash: 0,
  denied: 0,
  shake: 0,
  shakeLeft: 0,
};

let hintAlpha = 0;
let lastInteractionAt = performance.now();
let celebrateHundred = false;
let pendingHundredDialog = false;
let toastTimer = null;
let toastVisible = false;
let wakeLock = null;
let deferredInstallPrompt = null;

/* ------------------------------------------------------------------ */
/* Small UI helpers                                                    */
/* ------------------------------------------------------------------ */

function titleWord(n) {
  return numberWord(n).replace(/(^|[\s-])([a-z])/gu, (_, prefix, letter) => prefix + letter.toUpperCase());
}

function updateBudget() {
  const total = totalValue(state.blocks);
  budgetFill.style.width = `${Math.max(1, Math.min(100, total))}%`;
  budgetText.textContent = `${total} / 100`;
  budget.setAttribute('aria-valuenow', String(total));
  budget.setAttribute('aria-label', `Blocks on the mat: ${total} of 100`);
  budget.classList.toggle('is-full', total >= MAX_TOTAL);
}

function updateRecordText() {
  const extra = celebrateHundred ? ' — you made One Hundred!' : '';
  recordText.innerHTML = `Biggest block so far: <b>${titleWord(bestValue)}</b>${extra}`;
}

function maybeUpdateBest(value) {
  if (value <= bestValue) return;
  bestValue = value;
  saveProfile();
  updateRecordText();
}

function hideToast({ refit = true } = {}) {
  const wasVisible = toastVisible;
  toastVisible = false;
  window.clearTimeout(toastTimer);
  toast.classList.remove('visible');
  if (wasVisible && refit && !userAdjustedView && !fx) setFit(false);
}

function showToast(message, duration = 3000) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toastVisible = true;
  toast.classList.add('visible');
  toastTimer = window.setTimeout(() => {
    hideToast();
  }, duration);
  if (!userAdjustedView && !fx) setFit(false);
}

function anyDialogOpen() {
  return allDialogs.some((dialog) => dialog.open);
}

function openDialog(dialog) {
  cancelCanvasGesture();
  if (dialog.open) return;
  try {
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  } catch (error) {
    console.warn('[Magic Mirror] Could not open dialog:', error);
    dialog.setAttribute('open', '');
  }
}

function closeDialog(dialog) {
  if (dialog.open && typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

function maybeShowHundredDialog() {
  if (!pendingHundredDialog) return;
  if (anyDialogOpen()) return;
  if (state.blocks.length !== 1 || state.blocks[0].value !== MAX_TOTAL) {
    pendingHundredDialog = false;
    return;
  }
  pendingHundredDialog = false;
  openDialog(hundredDialog);
}

function showHelp(firstRun) {
  btnHelpClose.textContent = firstRun ? "Let's play" : 'Got it';
  openDialog(helpDialog);
}

function selectionIsActive() {
  return selectedId !== null && findBlock(state, selectedId) !== null;
}

function updateSelectionBar() {
  const active = selectionIsActive();
  selectionBar.classList.toggle('visible', active);
  selectionBar.setAttribute('aria-hidden', String(!active));

  if (!active) {
    btnSplit.disabled = true;
    return;
  }

  const block = findBlock(state, selectedId);
  if (block.value < 2) {
    btnSplit.disabled = true;
    splitLabel.textContent = "One can't split";
    btnSplit.setAttribute('aria-label', "One can't split");
    return;
  }

  const [low, high] = splitValues(block.value);
  const locked = Boolean(fx || drag);
  btnSplit.disabled = locked;
  splitLabel.textContent = `Split ${block.value} into ${low} + ${high}`;
  btnSplit.setAttribute('aria-label', `Split ${block.value} into ${low} and ${high}`);
}

function setSelection(id) {
  const block = id === null ? null : findBlock(state, id);
  const next = block ? id : null;
  if (next === selectedId) return;
  selectedId = next;
  updateSelectionBar();
  if (next !== null) playSfx('select');
  else playSfx('deselect');
}

function clearSelection() {
  if (selectedId === null) return;
  selectedId = null;
  updateSelectionBar();
}

/* ------------------------------------------------------------------ */
/* Particles                                                           */
/* ------------------------------------------------------------------ */

const PARTY_COLORS = ['#fbbf24', '#f97316', '#ef4444', '#d946ef', '#7c3aed', '#38bdf8', '#22c55e', '#ffffff'];

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function spawnSparkleBurst(x, y, color, count = 12, spread = 70) {
  const total = settings.reduceMotion ? Math.ceil(count * 0.4) : count;
  for (let i = 0; i < total; i += 1) {
    const angle = Math.random() * Math.PI * 2;
    const speed = randomBetween(70, 280);
    const star = Math.random() < 0.62;
    const life = randomBetween(0.55, 0.95);
    particles.push({
      kind: star ? 'star' : 'dot',
      x: x + randomBetween(-spread, spread),
      y: y + randomBetween(-spread, spread) * 0.65,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 90,
      g: 80,
      drag: 2.1,
      life,
      maxLife: life,
      size: star ? randomBetween(11, 22) : randomBetween(5, 10),
      color: i % 3 === 0 ? '#ffffff' : i % 3 === 1 ? '#fde047' : color,
      rot: Math.random() * Math.PI,
      vr: randomBetween(-4, 4),
    });
  }
}

function spawnConfetti(x, y, count = 160) {
  if (settings.reduceMotion) {
    spawnSparkleBurst(x, y, '#fbbf24', 18, 180);
    return;
  }
  for (let i = 0; i < count; i += 1) {
    const angle = randomBetween(-Math.PI * 0.92, -Math.PI * 0.08);
    const speed = randomBetween(220, 760);
    const life = randomBetween(1.6, 2.9);
    particles.push({
      kind: 'confetti',
      x: x + randomBetween(-160, 160),
      y: y + randomBetween(-100, 100),
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      g: 640,
      drag: 0.7,
      life,
      maxLife: life,
      size: 10,
      w: randomBetween(12, 22),
      h: randomBetween(8, 15),
      color: PARTY_COLORS[i % PARTY_COLORS.length],
      rot: Math.random() * Math.PI * 2,
      vr: randomBetween(-9, 9),
      wobble: Math.random() * Math.PI * 2,
    });
  }
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i -= 1) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0 || p.y > WORLD.height + 400) {
      particles.splice(i, 1);
      continue;
    }
    const damping = Math.exp(-(p.drag ?? 0) * dt);
    p.vx *= damping;
    p.vy = p.vy * damping + p.g * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.rot += p.vr * dt;
    if (p.kind === 'confetti') p.wobble += p.vr * dt * 0.8;
  }
}

/* ------------------------------------------------------------------ */
/* Camera and layout                                                   */
/* ------------------------------------------------------------------ */

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, rect.width || window.innerWidth);
  const height = Math.max(1, rect.height || window.innerHeight);
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  viewport.width = width;
  viewport.height = height;
  viewport.dpr = dpr;
  const pixelW = Math.max(1, Math.round(width * dpr));
  const pixelH = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== pixelW) canvas.width = pixelW;
  if (canvas.height !== pixelH) canvas.height = pixelH;
}

function currentPadding() {
  const hudRect = hud.getBoundingClientRect();
  let top = Math.max(64, hudRect.bottom + 10);
  if (toastVisible) {
    // Keep the blocks clear of a visible message so large characters are not
    // hidden behind it. The camera glides back once the message fades.
    const toastRect = toast.getBoundingClientRect();
    top = Math.max(top, toastRect.bottom + 12);
  }
  const bottom = 24;
  const side = viewport.width < 640 ? 12 : 24;
  return { top, right: side, bottom, left: side };
}

function computeFitGoal() {
  const bounds = contentBounds(state.blocks, 34);
  const goal = fitCamera(bounds, viewport, currentPadding(), { maxFitZoom: 1.35 });
  return clampCamera(goal, { world: WORLD, minZoom: goal.zoom, maxZoom: Math.max(goal.zoom, 10) });
}

function setFit(snap = false) {
  const goal = computeFitGoal();
  cameraGoal = goal;
  fitZoom = goal.zoom;
  if (!camera) {
    camera = { ...goal };
    return;
  }
  if (snap || settings.reduceMotion) camera = { ...goal };
}

function autoFit() {
  userAdjustedView = false;
  setFit(false);
}

function cameraLimits() {
  return {
    world: WORLD,
    minZoom: fitZoom,
    maxZoom: Math.min(3.2, Math.max(2, fitZoom * 3.6)),
  };
}

/* ------------------------------------------------------------------ */
/* Actions and animations                                              */
/* ------------------------------------------------------------------ */

function cellVisuals(block) {
  const layout = layoutFor(block.value);
  return layout.cells.map((cell) => ({
    x: block.x + (cell.x - layout.cols / 2 + 0.5) * CELL,
    y: block.y + (cell.y - layout.rows / 2 + 0.5) * CELL,
    fill: cell.fill,
    outline: cell.outline ?? null,
  }));
}

function spawnRevealEffects(block) {
  const layout = layoutFor(block.value);
  spawnSparkleBurst(block.x, block.y, layout.color, 10, Math.min(layout.width, layout.height) * 0.36);
}

function performCopy(blockId) {
  const block = findBlock(state, blockId);
  if (!block || fx) return;
  hideToast();
  lastTap = null;

  const size = blockSize(block.value);
  const belowTop = MIRROR_BOUNDS.maxY + 60;
  const gapX = 28;
  const desiredOriginal = {
    x: MIRROR.x - size.width / 2 - gapX,
    y: belowTop + size.height / 2,
  };
  const desiredTwin = {
    x: MIRROR.x + size.width / 2 + gapX,
    y: belowTop + size.height / 2,
  };

  const originalSpot = findFreeSpot(state.blocks, {
    width: size.width,
    height: size.height,
    desired: desiredOriginal,
    ignoreIds: [block.id],
  });
  const tempBlock = { id: '__copy_placeholder', value: block.value, x: originalSpot.x, y: originalSpot.y, z: 0 };
  const twinSpot = findFreeSpot(state.blocks, {
    width: size.width,
    height: size.height,
    desired: desiredTwin,
    ignoreIds: [block.id],
    extraRects: [blockRect(tempBlock)],
  });

  const result = copyBlock(state, block.id, { original: originalSpot, twin: twinSpot });
  if (!result.ok) return;

  const old = block;
  const [movedOriginal, twin] = result.created;
  state = result.state;
  validateState(state);

  selectedId = null;
  updateSelectionBar();
  updateBudget();

  hiddenIds = new Set([movedOriginal.id, twin.id]);
  mirrorState.highlight = null;
  mirrorState.flash = 1;
  mirrorState.denied = 0;
  autoFit();

  playSfx('copy');
  const fullMessage = result.preview.nextTotal >= MAX_TOTAL
    ? 'The mat is full — 100 blocks! Merge them all to make One Hundred.'
    : null;

  fx = {
    type: 'copy',
    elapsed: 0,
    duration: settings.reduceMotion ? 180 : TIMING.copyMs,
    t: 0,
    revealIds: [movedOriginal.id, twin.id],
    value: movedOriginal.value,
    newTotal: result.preview.nextTotal,
    completeToast: fullMessage,
    items: [
      {
        block: movedOriginal,
        from: { x: old.x, y: old.y },
        to: { x: originalSpot.x, y: originalSpot.y },
        delay: 0,
        startScale: 1,
        alpha: 1,
      },
      {
        block: twin,
        from: { x: MIRROR.x, y: MIRROR.y + 14 },
        to: { x: twinSpot.x, y: twinSpot.y },
        delay: 0.14,
        startScale: 0.3,
        alpha: 1,
      },
    ],
  };
  hintAlpha = 0;
  lastInteractionAt = performance.now();
}

function performMerge(idA, idB) {
  const a = findBlock(state, idA);
  const b = findBlock(state, idB);
  if (!a || !b || a.id === b.id || fx) return;
  hideToast();
  lastTap = null;

  const resultValue = a.value + b.value;
  if (resultValue > MAX_TOTAL) return;
  const size = blockSize(resultValue);
  const desired = {
    x: (a.x * a.value + b.x * b.value) / resultValue,
    y: (a.y * a.value + b.y * b.value) / resultValue,
  };
  const spot = findFreeSpot(state.blocks, {
    width: size.width,
    height: size.height,
    desired,
    ignoreIds: [a.id, b.id],
  });

  const sourceA = cellVisuals(a);
  const sourceB = cellVisuals(b);

  const result = mergeBlocks(state, a.id, b.id, spot);
  if (!result.ok) return;
  const merged = result.created[0];
  state = result.state;
  validateState(state);

  const targets = cellVisuals(merged);
  const sources = [...sourceA, ...sourceB];
  const cells = sources.map((source, index) => ({
    from: { x: source.x, y: source.y },
    to: { x: targets[index].x, y: targets[index].y },
    fill: source.fill,
    outline: source.outline,
  }));

  selectedId = null;
  updateSelectionBar();
  updateBudget();
  hiddenIds = new Set([merged.id]);
  mirrorState.highlight = null;
  autoFit();
  playSfx('merge');

  fx = {
    type: 'reflow',
    kind: 'merge',
    elapsed: 0,
    duration: settings.reduceMotion ? 160 : TIMING.reflowMs,
    t: 0,
    cells,
    revealIds: [merged.id],
    resultId: merged.id,
    resultValue,
    position: { x: merged.x, y: merged.y },
  };
  hintAlpha = 0;
  lastInteractionAt = performance.now();
}

function performSplit(blockId) {
  const block = findBlock(state, blockId);
  if (!block || block.value < 2 || fx) return;
  hideToast();
  lastTap = null;
  const halves = splitValues(block.value);
  if (!halves) return;
  const [lowValue, highValue] = halves;

  const lowSize = blockSize(lowValue);
  const highSize = blockSize(highValue);
  const gap = CELL * 0.42;
  const totalW = lowSize.width + gap + highSize.width;
  const desiredLow = { x: block.x - totalW / 2 + lowSize.width / 2, y: block.y };
  const desiredHigh = { x: block.x + totalW / 2 - highSize.width / 2, y: block.y };

  const lowSpot = findFreeSpot(state.blocks, {
    width: lowSize.width,
    height: lowSize.height,
    desired: desiredLow,
    ignoreIds: [block.id],
  });
  const tempBlock = { id: '__split_placeholder', value: lowValue, x: lowSpot.x, y: lowSpot.y, z: 0 };
  const highSpot = findFreeSpot(state.blocks, {
    width: highSize.width,
    height: highSize.height,
    desired: desiredHigh,
    ignoreIds: [block.id],
    extraRects: [blockRect(tempBlock)],
  });

  const sourceCenters = cellVisuals(block);
  const result = splitBlock(state, block.id, [lowSpot, highSpot]);
  if (!result.ok) return;
  const [low, high] = result.created;
  state = result.state;
  validateState(state);

  const lowTargets = cellVisuals(low);
  const highTargets = cellVisuals(high);
  const cells = [
    ...lowTargets.map((target, index) => ({
      from: { x: sourceCenters[index].x, y: sourceCenters[index].y },
      to: { x: target.x, y: target.y },
      fill: target.fill,
      outline: target.outline,
    })),
    ...highTargets.map((target, index) => ({
      from: { x: sourceCenters[lowValue + index].x, y: sourceCenters[lowValue + index].y },
      to: { x: target.x, y: target.y },
      fill: target.fill,
      outline: target.outline,
    })),
  ];

  selectedId = null;
  updateSelectionBar();
  updateBudget();
  hiddenIds = new Set([low.id, high.id]);
  mirrorState.highlight = null;
  autoFit();
  playSfx('split');

  fx = {
    type: 'reflow',
    kind: 'split',
    elapsed: 0,
    duration: settings.reduceMotion ? 160 : TIMING.splitMs,
    t: 0,
    cells,
    revealIds: [low.id, high.id],
    lowValue,
    highValue,
    lowId: low.id,
    highId: high.id,
  };
  hintAlpha = 0;
  lastInteractionAt = performance.now();
}

/**
 * Double-tap action: N becomes (N - 1) plus a separate One. The large block
 * stays near its old spot and the knocked-off One lands beside it.
 */
function performKnockOff(blockId) {
  const block = findBlock(state, blockId);
  if (!block || block.value < 2 || fx) return;
  hideToast();
  lastTap = null;

  const remainderValue = block.value - 1;
  const oneValue = 1;
  const remainderSize = blockSize(remainderValue);
  const oneSize = blockSize(oneValue);
  const gap = CELL * 0.42;
  const totalW = remainderSize.width + gap + oneSize.width;

  const remainderSpot = findFreeSpot(state.blocks, {
    width: remainderSize.width,
    height: remainderSize.height,
    desired: { x: block.x - totalW / 2 + remainderSize.width / 2, y: block.y },
    ignoreIds: [block.id],
  });
  const tempBlock = { id: '__knock_placeholder', value: remainderValue, x: remainderSpot.x, y: remainderSpot.y, z: 0 };
  const oneSpot = findFreeSpot(state.blocks, {
    width: oneSize.width,
    height: oneSize.height,
    desired: { x: block.x + totalW / 2 - oneSize.width / 2, y: block.y },
    ignoreIds: [block.id],
    extraRects: [blockRect(tempBlock)],
  });

  const sourceCenters = cellVisuals(block);
  const result = knockOneOff(state, block.id, [remainderSpot, oneSpot]);
  if (!result.ok) return;
  const [remainder, one] = result.created;
  state = result.state;
  validateState(state);

  const remainderTargets = cellVisuals(remainder);
  const oneTargets = cellVisuals(one);
  const cells = [
    ...remainderTargets.map((target, index) => ({
      from: { x: sourceCenters[index].x, y: sourceCenters[index].y },
      to: { x: target.x, y: target.y },
      fill: target.fill,
      outline: target.outline,
    })),
    ...oneTargets.map((target, index) => ({
      from: { x: sourceCenters[remainderValue + index].x, y: sourceCenters[remainderValue + index].y },
      to: { x: target.x, y: target.y },
      fill: target.fill,
      outline: target.outline,
    })),
  ];

  selectedId = null;
  updateSelectionBar();
  updateBudget();
  hiddenIds = new Set([remainder.id, one.id]);
  mirrorState.highlight = null;
  autoFit();
  playSfx('split');

  fx = {
    type: 'reflow',
    kind: 'knock',
    elapsed: 0,
    duration: settings.reduceMotion ? 160 : TIMING.knockMs,
    t: 0,
    cells,
    revealIds: [remainder.id, one.id],
    lowValue: remainderValue,
    highValue: oneValue,
    lowId: remainder.id,
    highId: one.id,
  };
  hintAlpha = 0;
  lastInteractionAt = performance.now();
}

function revealBlocks(ids, nowMs) {
  const reveal = new Set(ids);
  hiddenIds.clear();
  state = {
    ...state,
    blocks: state.blocks.map((block) => (reveal.has(block.id) ? { ...block, popStart: nowMs } : block)),
  };
}

function handleHundredMade(block) {
  celebrateHundred = true;
  updateRecordText();
  spawnConfetti(block.x, block.y, 160);
  playSfx('fanfare');
  speakCelebration();
  pendingHundredDialog = true;
  maybeShowHundredDialog();
}

function finishFx(completed) {
  const nowMs = performance.now();
  revealBlocks(completed.revealIds, nowMs);

  if (completed.type === 'copy') {
    playSfx('pop');
    for (const id of completed.revealIds) {
      const block = findBlock(state, id);
      if (block) spawnRevealEffects(block);
    }
    maybeUpdateBest(completed.value);
    speakNumber(completed.value);
    if (completed.completeToast) showToast(completed.completeToast, 3800);
    return;
  }

  if (completed.kind === 'merge') {
    const block = findBlock(state, completed.resultId);
    if (!block) return;
    playSfx('pop');
    spawnSparkleBurst(block.x, block.y, layoutFor(block.value).color, 15, Math.min(blockSize(block.value).width, blockSize(block.value).height) * 0.34);
    maybeUpdateBest(block.value);
    if (block.value === MAX_TOTAL) {
      handleHundredMade(block);
    } else {
      speakNumber(block.value);
    }
    return;
  }

  if (completed.kind === 'split' || completed.kind === 'knock') {
    playSfx('pop');
    const low = findBlock(state, completed.lowId);
    const high = findBlock(state, completed.highId);
    if (low) spawnSparkleBurst(low.x, low.y, layoutFor(low.value).color, 6, 24);
    if (high) spawnSparkleBurst(high.x, high.y, layoutFor(high.value).color, 6, 24);
    speakSplit(completed.lowValue, completed.highValue);
  }
}

function refuseCopy(block, preview) {
  // Slide the block off the mirror to the nearest free spot so it is not
  // parked on the drop target.
  parkBlock(block.id);
  mirrorState.highlight = null;
  mirrorState.denied = 1;
  if (!settings.reduceMotion) {
    mirrorState.shakeLeft = 0.4;
  }
  playSfx('deny');

  const total = preview.total;
  const n = block.value;
  let message;
  if (n >= MAX_TOTAL) {
    message = 'One Hundred is already the biggest block of all!';
  } else if (total >= MAX_TOTAL) {
    message = 'The mat is full — it already holds 100 blocks. Merge your blocks to make One Hundred, or start again.';
  } else {
    message = `Too many for the mat! ${n} + ${n} = ${preview.nextTotal}, and the mat only holds 100. Try splitting ${n} into smaller pieces.`;
  }
  showToast(message, 4200);
  lastInteractionAt = performance.now();
}

function parkBlock(blockId) {
  const block = findBlock(state, blockId);
  if (!block) return;
  const size = blockSize(block.value);
  const spot = findFreeSpot(state.blocks, {
    width: size.width,
    height: size.height,
    desired: { x: block.x, y: block.y },
    ignoreIds: [block.id],
  });
  state = {
    ...state,
    blocks: state.blocks.map((item) => (item.id === blockId ? { ...item, x: spot.x, y: spot.y } : item)),
  };

  selectedId = null;
  updateSelectionBar();
  autoFit();
  lastInteractionAt = performance.now();
}

function resetGame() {
  pendingHundredDialog = false;
  hideToast({ refit: false });
  for (const dialog of allDialogs) closeDialog(dialog);
  cancelCanvasGesture();

  fx = null;
  hiddenIds = new Set();
  particles = [];
  selectedId = null;
  lastTap = null;
  updateSelectionBar();
  state = createInitialState();
  mirrorState = { highlight: null, allowed: true, flash: 0, denied: 0, shake: 0, shakeLeft: 0 };
  celebrateHundred = false;
  hintAlpha = 0;
  lastInteractionAt = performance.now();
  stopVoice();
  updateBudget();
  updateRecordText();
  userAdjustedView = false;
  setFit(false);
}

/* ------------------------------------------------------------------ */
/* Pointer input                                                       */
/* ------------------------------------------------------------------ */

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

function capturePointer(pointerId) {
  try {
    if (!canvas.hasPointerCapture(pointerId)) canvas.setPointerCapture(pointerId);
  } catch {
    // Synthetic events and some embedded browsers do not support capture.
  }
}

function releasePointer(pointerId) {
  try {
    if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
  } catch {
    // Ignore pointers that were never captured.
  }
}

function updateDraggedBlock(dragInfo, screenPoint) {
  const block = findBlock(state, dragInfo.blockId);
  if (!block) return;
  const world = screenToWorld(camera, viewport, screenPoint);
  const size = blockSize(block.value);
  const clamped = clampCenterToWorld(
    world.x + dragInfo.grabScreenX / camera.zoom,
    world.y + dragInfo.grabScreenY / camera.zoom,
    size.width,
    size.height,
  );
  // The block object lives in `state.blocks`; mutating its live position keeps
  // rendering cheap during a drag. Rules operations create fresh objects.
  block.x = clamped.x;
  block.y = clamped.y;
  dragInfo.screen = { x: screenPoint.x, y: screenPoint.y };

  // Merging onto a block wins over a corner or tip of a tall block brushing
  // the mirror zone. The mirror is the target when the block's centre is over
  // it, or when the block touches the mirror zone and is not on another block.
  const mergeTarget = findMergeTarget(state.blocks, block);
  const centerOnMirror = isCenterOnMirror(block);
  const mirrorTarget = centerOnMirror || (isOverMirror(block) && !mergeTarget);

  if (mirrorTarget) {
    const preview = copyPreview(state, block.id);
    dragInfo.overMirror = true;
    dragInfo.mirrorAllowed = preview.allowed;
    dragInfo.mergeTargetId = null;
    mirrorState.highlight = preview.allowed ? 'copy' : 'blocked';
    return;
  }

  dragInfo.overMirror = false;
  dragInfo.mirrorAllowed = false;
  dragInfo.mergeTargetId = mergeTarget ? mergeTarget.id : null;
  mirrorState.highlight = null;
}

function cancelDrag(dragInfo) {
  lastTap = null;
  const block = findBlock(state, dragInfo.blockId);
  if (block) {
    state = {
      ...state,
      blocks: state.blocks.map((item) => (item.id === dragInfo.blockId
        ? { ...item, x: dragInfo.origin.x, y: dragInfo.origin.y, z: dragInfo.origin.z }
        : item)),
    };
  }
  if (drag === dragInfo) drag = null;
  if (gesture === 'drag') gesture = null;
  mirrorState.highlight = null;
  if (selectedId !== dragInfo.selectionAtDown) {
    selectedId = dragInfo.selectionAtDown;
    updateSelectionBar();
  }
}

function cancelCanvasGesture() {
  lastTap = null;
  if (drag) {
    cancelDrag(drag);
    drag = null;
  }
  gesture = null;
  pinch = null;
  backgroundPointers.clear();
  mirrorState.highlight = null;
}

function startPinch() {
  const points = [...backgroundPointers.values()].slice(0, 2);
  if (points.length < 2) return;
  const midpoint = {
    x: (points[0].x + points[1].x) / 2,
    y: (points[0].y + points[1].y) / 2,
  };
  const distance = Math.max(24, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y));
  const start = { ...cameraGoal };
  pinch = {
    startZoom: start.zoom,
    startDist: distance,
    worldMid: screenToWorld(start, viewport, midpoint),
  };
  gesture = 'pinch';
  userAdjustedView = true;
  if (selectedId !== null) clearSelection();
}

function configurePanFromRemaining() {
  const remaining = [...backgroundPointers.values()][0];
  if (!remaining) {
    gesture = null;
    pinch = null;
    return;
  }
  remaining.startX = remaining.x;
  remaining.startY = remaining.y;
  remaining.moved = true;
  gesture = 'pan';
  pinch = null;
}

function handleBackgroundDown(event, point) {
  lastTap = null;
  if (backgroundPointers.size >= 2) return;
  backgroundPointers.set(event.pointerId, {
    x: point.x,
    y: point.y,
    startX: point.x,
    startY: point.y,
    moved: false,
  });
  capturePointer(event.pointerId);
  if (backgroundPointers.size === 2) startPinch();
  else if (!gesture) gesture = 'pan';
}

function handlePointerDown(event) {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  if (fx || anyDialogOpen()) return;

  const point = canvasPoint(event);
  lastInteractionAt = performance.now();
  requestWakeLock();

  // A gesture already in progress owns the canvas, except that a second
  // background finger upgrades a one-finger pan into a pinch.
  if (gesture === 'drag') return;
  if (gesture === 'pan' || gesture === 'pinch') {
    handleBackgroundDown(event, point);
    return;
  }
  if (gesture !== null) return;

  const world = screenToWorld(camera, viewport, point);
  const hit = blockAtPoint(state.blocks, world, camera.zoom);
  if (hit) {
    drag = {
      pointerId: event.pointerId,
      blockId: hit.id,
      grabScreenX: (hit.x - world.x) * camera.zoom,
      grabScreenY: (hit.y - world.y) * camera.zoom,
      startScreen: { x: point.x, y: point.y },
      screen: { x: point.x, y: point.y },
      selectionAtDown: selectedId,
      moved: false,
      origin: { x: hit.x, y: hit.y, z: hit.z },
      overMirror: false,
      mirrorAllowed: false,
      mergeTargetId: null,
    };
    gesture = 'drag';
    capturePointer(event.pointerId);
    return;
  }

  handleBackgroundDown(event, point);
}

function handlePointerMove(event) {
  const point = canvasPoint(event);

  if (gesture === 'drag' && drag && event.pointerId === drag.pointerId) {
    if (!drag.moved) {
      const distance = Math.hypot(point.x - drag.startScreen.x, point.y - drag.startScreen.y);
      if (distance < 7) return;
      drag.moved = true;
      lastTap = null;
      state = bringToFront(state, drag.blockId);
      if (drag.selectionAtDown !== null && drag.selectionAtDown !== drag.blockId) {
        // A block is already selected, so the toolbar is already on screen.
        // Point it at the block being dragged without moving the camera.
        selectedId = drag.blockId;
        updateSelectionBar();
      }
    }
    updateDraggedBlock(drag, point);
    return;
  }

  const pointer = backgroundPointers.get(event.pointerId);
  if (!pointer) return;
  const previous = { x: pointer.x, y: pointer.y };
  pointer.x = point.x;
  pointer.y = point.y;

  if (gesture === 'pinch' && pinch && backgroundPointers.size >= 2) {
    const points = [...backgroundPointers.values()].slice(0, 2);
    const midpoint = {
      x: (points[0].x + points[1].x) / 2,
      y: (points[0].y + points[1].y) / 2,
    };
    const distance = Math.max(24, Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y));
    const limits = cameraLimits();
    const zoom = Math.min(Math.max(pinch.startZoom * (distance / pinch.startDist), limits.minZoom), limits.maxZoom);
    cameraGoal = clampCamera({
      x: pinch.worldMid.x - (midpoint.x - viewport.width / 2) / zoom,
      y: pinch.worldMid.y - (midpoint.y - viewport.height / 2) / zoom,
      zoom,
    }, limits);
    userAdjustedView = true;
    lastInteractionAt = performance.now();
    return;
  }

  if (gesture === 'pan') {
    const dx = pointer.x - previous.x;
    const dy = pointer.y - previous.y;
    const movedEnough = Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY) > 7;
    if (!movedEnough && !pointer.moved) return;
    if (!pointer.moved) {
      pointer.moved = true;
      userAdjustedView = true;
      if (selectedId !== null) clearSelection();
    }
    cameraGoal = panCamera(cameraGoal, viewport, dx, dy, cameraLimits());
    lastInteractionAt = performance.now();
  }
}

/**
 * A tap either selects/deselects a block or, when it follows a tap on the
 * same block within the double-tap window, knocks one block off it.
 * Single taps act immediately so selection never feels laggy; because
 * selecting no longer moves the camera, the second tap lands on the same spot.
 */
function handleBlockTap(info) {
  const now = performance.now();
  const block = findBlock(state, info.blockId);
  if (!block) {
    lastTap = null;
    return;
  }

  const isDouble = Boolean(
    lastTap
    && lastTap.blockId === block.id
    && now - lastTap.time <= TIMING.doubleTapMs,
  );

  if (isDouble) {
    lastTap = null;
    if (block.value >= 2) {
      performKnockOff(block.id);
      return;
    }
    // A One has nothing to knock off. Keep it selected (showing why Split is
    // unavailable) and give gentle feedback rather than a failure buzz.
    if (selectedId !== block.id) setSelection(block.id);
    playSfx('deny');
    showToast("One is already a single block — there's nothing to knock off.", 2200);
    return;
  }

  lastTap = { blockId: block.id, time: now };
  const wasSelected = info.selectionAtDown === block.id;
  setSelection(wasSelected ? null : block.id);
}

function handlePointerEnd(event) {
  const point = canvasPoint(event);
  releasePointer(event.pointerId);
  const cancelled = event.type === 'pointercancel';

  if (drag && gesture === 'drag' && event.pointerId === drag.pointerId) {
    const info = drag;
    if (cancelled) {
      cancelDrag(info);
      return;
    }

    if (!info.moved) {
      drag = null;
      gesture = null;
      mirrorState.highlight = null;
      handleBlockTap(info);
      return;
    }

    updateDraggedBlock(info, point);
    drag = null;
    gesture = null;
    mirrorState.highlight = null;
    lastInteractionAt = performance.now();

    if (info.overMirror) {
      const preview = copyPreview(state, info.blockId);
      if (preview.allowed) performCopy(info.blockId);
      else {
        const block = findBlock(state, info.blockId);
        if (block) refuseCopy(block, preview);
      }
      return;
    }

    if (info.mergeTargetId && findBlock(state, info.mergeTargetId)) {
      performMerge(info.blockId, info.mergeTargetId);
      return;
    }

    parkBlock(info.blockId);
    return;
  }

  if (!backgroundPointers.has(event.pointerId)) return;
  const pointer = backgroundPointers.get(event.pointerId);

  if (cancelled) {
    backgroundPointers.delete(event.pointerId);
    if (backgroundPointers.size === 0) {
      gesture = null;
      pinch = null;
    } else if (backgroundPointers.size === 1) {
      configurePanFromRemaining();
    }
    return;
  }

  if (gesture === 'pinch') {
    backgroundPointers.delete(event.pointerId);
    if (backgroundPointers.size === 1) configurePanFromRemaining();
    else {
      gesture = null;
      pinch = null;
    }
    return;
  }

  if (gesture === 'pan') {
    backgroundPointers.delete(event.pointerId);
    if (backgroundPointers.size === 0) {
      gesture = null;
      if (!pointer.moved && selectedId !== null) {
        setSelection(null);
      }
    }
  }
}

function handleWheel(event) {
  if (fx || anyDialogOpen()) return;
  event.preventDefault();
  lastInteractionAt = performance.now();
  const point = canvasPoint(event);
  const limits = cameraLimits();
  const factor = Math.exp(-event.deltaY * 0.0015);
  cameraGoal = zoomAtGoal(point, factor, limits);
  userAdjustedView = true;
}

function zoomAtGoal(screenPoint, factor, limits) {
  // Kept separate from camera.js's pure helper because the goal camera (not
  // the still-gliding render camera) is what manual gestures should modify.
  const nextZoom = Math.min(Math.max(cameraGoal.zoom * factor, limits.minZoom), limits.maxZoom);
  const worldX = (screenPoint.x - viewport.width / 2) / cameraGoal.zoom + cameraGoal.x;
  const worldY = (screenPoint.y - viewport.height / 2) / cameraGoal.zoom + cameraGoal.y;
  return clampCamera({
    x: worldX - (screenPoint.x - viewport.width / 2) / nextZoom,
    y: worldY - (screenPoint.y - viewport.height / 2) / nextZoom,
    zoom: nextZoom,
  }, limits);
}

/* ------------------------------------------------------------------ */
/* Frame loop                                                          */
/* ------------------------------------------------------------------ */

function shouldShowHint(nowMs) {
  return state.blocks.length === 1
    && state.blocks[0].value === 1
    && !drag
    && !fx
    && selectedId === null
    && !anyDialogOpen()
    && !celebrateHundred
    && nowMs - lastInteractionAt >= TIMING.hintDelayMs;
}

function update(dt, nowMs) {
  // Camera glide.
  if (cameraGoal) {
    if (!camera) {
      camera = { ...cameraGoal };
    } else if (settings.reduceMotion) {
      camera = { ...cameraGoal };
    } else {
      const factor = 1 - Math.exp(-dt * 9.5);
      camera = lerpCamera(camera, cameraGoal, factor);
      const close = Math.abs(camera.x - cameraGoal.x) < 0.25
        && Math.abs(camera.y - cameraGoal.y) < 0.25
        && Math.abs(camera.zoom - cameraGoal.zoom) < 0.0004;
      if (close) camera = { ...cameraGoal };
    }
  }

  // Edge auto-pan while carrying a block in a zoomed-in view.
  if (drag && drag.moved && gesture === 'drag' && camera.zoom > fitZoom * 1.03) {
    const edge = 58;
    const speed = 600 * dt;
    let dx = 0;
    let dy = 0;
    if (drag.screen.x < edge) dx += speed * (1 - drag.screen.x / edge);
    else if (drag.screen.x > viewport.width - edge) dx -= speed * (1 - (viewport.width - drag.screen.x) / edge);
    if (drag.screen.y < edge) dy += speed * (1 - drag.screen.y / edge);
    else if (drag.screen.y > viewport.height - edge) dy -= speed * (1 - (viewport.height - drag.screen.y) / edge);
    if (dx !== 0 || dy !== 0) {
      cameraGoal = panCamera(cameraGoal, viewport, dx, dy, cameraLimits());
    }
  }

  // Active block animation.
  if (fx) {
    fx.elapsed += dt * 1000;
    fx.t = Math.min(1, fx.elapsed / fx.duration);
    if (fx.t >= 1) {
      const completed = fx;
      fx = null;
      finishFx(completed);
    }
  }

  updateParticles(dt);

  // Mirror effects decay.
  mirrorState.flash = Math.max(0, mirrorState.flash - dt * 2.8);
  mirrorState.denied = Math.max(0, mirrorState.denied - dt * 2);
  if (mirrorState.shakeLeft > 0) {
    mirrorState.shakeLeft = Math.max(0, mirrorState.shakeLeft - dt);
    mirrorState.shake = Math.sin((0.4 - mirrorState.shakeLeft) * 78) * (mirrorState.shakeLeft / 0.4) * 0.9;
  } else {
    mirrorState.shake = 0;
  }

  // Idle hint fade.
  const hintTarget = shouldShowHint(nowMs) ? 1 : 0;
  if (settings.reduceMotion) {
    hintAlpha = hintTarget;
  } else {
    hintAlpha += (hintTarget - hintAlpha) * (1 - Math.exp(-dt * (hintTarget > hintAlpha ? 4.2 : 9)));
  }
  if (hintAlpha < 0.002 && hintTarget === 0) hintAlpha = 0;
}

function draw(nowMs) {
  if (!camera) return;
  renderScene(ctx, {
    time: nowMs / 1000,
    viewport,
    dpr: viewport.dpr,
    camera,
    blocks: state.blocks,
    hiddenIds,
    selectedId,
    drag: drag ? {
      blockId: drag.blockId,
      mergeTargetId: drag.moved ? drag.mergeTargetId : null,
    } : null,
    mirror: mirrorState,
    fx,
    particles,
    hintAlpha,
    numerals: settings.numerals,
    reducedMotion: settings.reduceMotion,
    celebrateHundred,
  });
}

let lastFrame = performance.now();

function frame(nowMs) {
  const dt = Math.min(0.05, Math.max(0, (nowMs - lastFrame) / 1000));
  lastFrame = nowMs;
  update(dt, nowMs);
  draw(nowMs);
  window.requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------ */
/* Settings, dialogs, and startup                                      */
/* ------------------------------------------------------------------ */

function syncSettingsUI() {
  optVoice.checked = settings.voice;
  optSfx.checked = settings.sfx;
  optNumerals.checked = settings.numerals;
  optMotion.checked = settings.reduceMotion;
  updateRecordText();
}

function openSettings() {
  cancelCanvasGesture();
  syncSettingsUI();
  openDialog(settingsDialog);
}

async function requestWakeLock() {
  try {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible' || wakeLock) return;
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
    });
  } catch {
    // Wake Lock is a convenience only; ignore unsupported or denied cases.
  }
}

function cancelForResize() {
  cancelCanvasGesture();
  resizeCanvas();
  userAdjustedView = false;
  setFit(true);
}

function bindUI() {
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('button');
    if (button && !button.disabled) playSfx('tap');
  });

  btnFit.addEventListener('click', () => {
    lastInteractionAt = performance.now();
    userAdjustedView = false;
    setFit(false);
  });

  btnSettings.addEventListener('click', openSettings);
  btnSettingsClose.addEventListener('click', () => closeDialog(settingsDialog));

  btnHowTo.addEventListener('click', () => {
    closeDialog(settingsDialog);
    if (!hundredDialog.open) showHelp(false);
  });

  btnReset.addEventListener('click', () => openDialog(resetDialog));
  btnResetCancel.addEventListener('click', () => closeDialog(resetDialog));
  btnResetConfirm.addEventListener('click', () => {
    closeDialog(resetDialog);
    resetGame();
  });

  btnHundredPlay.addEventListener('click', () => closeDialog(hundredDialog));
  btnHundredReset.addEventListener('click', () => {
    closeDialog(hundredDialog);
    resetGame();
  });

  btnHelpClose.addEventListener('click', () => closeDialog(helpDialog));

  btnSplit.addEventListener('click', () => {
    if (fx || drag || gesture !== null) return;
    if (selectedId === null) return;
    const block = findBlock(state, selectedId);
    if (!block || block.value < 2) return;
    performSplit(block.id);
  });

  optVoice.addEventListener('change', () => {
    settings.voice = optVoice.checked;
    if (!settings.voice) stopVoice();
    configureAudio({ voice: settings.voice });
    saveProfile();
  });

  optSfx.addEventListener('change', () => {
    settings.sfx = optSfx.checked;
    configureAudio({ sfx: settings.sfx });
    if (settings.sfx) playSfx('select');
    saveProfile();
  });

  optNumerals.addEventListener('change', () => {
    settings.numerals = optNumerals.checked;
    saveProfile();
  });

  optMotion.addEventListener('change', () => {
    settings.reduceMotion = optMotion.checked;
    if (settings.reduceMotion && cameraGoal) camera = { ...cameraGoal };
    saveProfile();
  });

  for (const dialog of allDialogs) {
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) closeDialog(dialog);
    });
    dialog.addEventListener('close', () => {
      if (dialog === helpDialog) {
        if (!seenHelp) {
          seenHelp = true;
          saveProfile();
        }
        btnHelpClose.textContent = 'Got it';
        lastInteractionAt = performance.now();
      }
      maybeShowHundredDialog();
    });
  }

  window.addEventListener('resize', cancelForResize);
  window.addEventListener('orientationchange', cancelForResize);
  window.visualViewport?.addEventListener('resize', cancelForResize);

  canvas.addEventListener('pointerdown', handlePointerDown);
  canvas.addEventListener('pointermove', handlePointerMove);
  canvas.addEventListener('pointerup', handlePointerEnd);
  canvas.addEventListener('pointercancel', handlePointerEnd);
  canvas.addEventListener('wheel', handleWheel, { passive: false });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  window.addEventListener('blur', cancelCanvasGesture);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      cancelCanvasGesture();
    } else {
      lastFrame = performance.now();
      requestWakeLock();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !anyDialogOpen()) {
      if (drag) cancelDrag(drag);
      else if (selectedId !== null) setSelection(null);
    }
  });
}

function isStandaloneDisplay() {
  return window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches
    || window.navigator.standalone === true;
}

function isIOSDevice() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent)
    || (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
}

function bindInstallPrompt() {
  if (isStandaloneDisplay()) return;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredInstallPrompt = event;
    btnInstall.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    btnInstall.hidden = true;
    showToast('Magic Mirror is installed. Open it any time from your home screen.', 4200);
  });

  // iOS never fires beforeinstallprompt, so show the button with Share sheet guidance.
  if (isIOSDevice()) btnInstall.hidden = false;

  btnInstall.addEventListener('click', async () => {
    lastInteractionAt = performance.now();
    if (deferredInstallPrompt) {
      const promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      btnInstall.hidden = true;
      promptEvent.prompt();
      await promptEvent.userChoice.catch(() => null);
      return;
    }
    if (isIOSDevice()) {
      showToast('To install: tap the Share button, then choose Add to Home Screen.', 5200);
    } else {
      btnInstall.hidden = true;
    }
  });
}

function registerServiceWorker() {
  const params = new URLSearchParams(window.location.search);
  if (DEBUG || params.has('nosw')) return;
  if (!('serviceWorker' in navigator)) return;
  if (!['https:', 'http:'].includes(window.location.protocol)) return;
  if (window.location.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(window.location.hostname)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((error) => {
      console.warn('[Magic Mirror] Offline cache could not be installed:', error);
    });
  });
}

function installDebugApi() {
  if (!DEBUG) return;
  window.__magicMirror = {
    snapshot() {
      const blocks = state.blocks
        .filter((block) => !hiddenIds.has(block.id))
        .map((block) => {
          const size = blockSize(block.value);
          return {
            id: block.id,
            value: block.value,
            x: block.x,
            y: block.y,
            z: block.z,
            screen: worldToScreen(camera, viewport, { x: block.x, y: block.y }),
            screenWidth: size.width * camera.zoom,
            screenHeight: size.height * camera.zoom,
          };
        });
      return {
        blocks,
        total: totalValue(state.blocks),
        allValues: state.blocks.map((block) => block.value),
        hiddenIds: [...hiddenIds],
        mirror: {
          world: { x: MIRROR.x, y: MIRROR.y },
          screen: worldToScreen(camera, viewport, { x: MIRROR.x, y: MIRROR.y }),
          bottomScreen: worldToScreen(camera, viewport, { x: MIRROR.x, y: MIRROR_BOUNDS.maxY }),
        },
        camera: { ...camera },
        goal: { ...cameraGoal },
        fitZoom,
        zoom: camera.zoom,
        viewport: { ...viewport },
        fx: fx ? { type: fx.type, kind: fx.kind ?? null, t: fx.t } : null,
        selectedId,
        dialogsOpen: allDialogs.filter((dialog) => dialog.open).map((dialog) => dialog.id),
        bestValue,
        celebrateHundred,
        settings: { ...settings },
        hintAlpha,
        gesture,
        backgroundPointers: backgroundPointers.size,
        pinching: Boolean(pinch),
        drag: drag ? { blockId: drag.blockId, moved: drag.moved } : null,
        particles: particles.length,
        splitButton: { visible: selectionBar.classList.contains('visible'), disabled: btnSplit.disabled, label: splitLabel.textContent },
      };
    },

    /** Test helper: replace the mat with the given values, laid out tidily. */
    setValues(values) {
      if (!Array.isArray(values) || values.length === 0) throw new Error('setValues needs a non-empty array.');
      const total = values.reduce((sum, value) => sum + value, 0);
      if (values.some((value) => !Number.isInteger(value) || value < 1 || value > MAX_TOTAL)) {
        throw new Error('Every value must be an integer from 1 to 100.');
      }
      if (total > MAX_TOTAL) throw new Error(`Total ${total} exceeds ${MAX_TOTAL}.`);

      cancelCanvasGesture();
      stopVoice();
      hideToast({ refit: false });
      fx = null;
      hiddenIds = new Set();
      particles = [];
      selectedId = null;
      pendingHundredDialog = false;
      celebrateHundred = false;
      for (const dialog of allDialogs) closeDialog(dialog);
      state = { blocks: [], nextId: 1, nextZ: 1 };

      values.forEach((value, index) => {
        const size = blockSize(value);
        const col = index % 4;
        const row = Math.floor(index / 4);
        const desired = { x: 360 + col * 480, y: 760 + row * 310 };
        const spot = findFreeSpot(state.blocks, {
          width: size.width,
          height: size.height,
          desired,
          ignoreIds: [],
        });
        const id = `d${state.nextId}`;
        state.blocks.push({ id, value, x: spot.x, y: spot.y, z: state.nextZ });
        state.nextId += 1;
        state.nextZ += 1;
      });

      updateSelectionBar();
      updateBudget();
      userAdjustedView = false;
      setFit(true);
      camera = { ...cameraGoal };
      lastInteractionAt = performance.now();
      return this.snapshot();
    },
  };
}

function start() {
  installAudioUnlock(window);
  configureAudio({ sfx: settings.sfx, voice: settings.voice });

  resizeCanvas();
  syncSettingsUI();
  updateBudget();
  setFit(true);

  bindUI();
  installDebugApi();
  registerServiceWorker();
  bindInstallPrompt();

  if (!seenHelp) {
    showHelp(true);
  } else {
    btnHelpClose.textContent = 'Got it';
  }

  lastFrame = performance.now();
  lastInteractionAt = performance.now();
  requestWakeLock();
  window.requestAnimationFrame(frame);
}

start();
