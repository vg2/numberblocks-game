/**
 * Canvas rendering for the play mat, mirror, characters, flying blocks,
 * hint arrow, and particles. Everything is drawn in world coordinates after
 * one camera transform; UI controls live in HTML above the canvas.
 */

import { CELL, MAX_TOTAL, MIRROR, MIRROR_BOUNDS, NUMBERLING, WORLD } from './config.js';
import { faceAnchor, layoutFor } from './layouts.js';
import { blockSize } from './placement.js';

const TAU = Math.PI * 2;
const FACE_FONT = '"Trebuchet MS", "Segoe UI", Arial, sans-serif';
const GAP = CELL * 0.07;

/* ------------------------------------------------------------------ */
/* Small maths and colour helpers                                      */
/* ------------------------------------------------------------------ */

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function hexToRgb(hex) {
  const value = hex.replace('#', '');
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16),
  };
}

function rgbToHex({ r, g, b }) {
  const part = (n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

/** amount < 0 darkens, amount > 0 lightens. */
export function shade(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  if (amount >= 0) {
    return rgbToHex({
      r: r + (255 - r) * amount,
      g: g + (255 - g) * amount,
      b: b + (255 - b) * amount,
    });
  }
  const factor = 1 + amount;
  return rgbToHex({ r: r * factor, g: g * factor, b: b * factor });
}

function rgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alpha})`;
}

function perceivedLightness(hex) {
  const { r, g, b } = hexToRgb(hex);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function inkFor(hex) {
  return perceivedLightness(hex) > 0.62 ? '#1f2937' : '#ffffff';
}

export function hashText(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(hash);
}

/* ------------------------------------------------------------------ */
/* Path helpers                                                        */
/* ------------------------------------------------------------------ */

function roundedRectPath(ctx, x, y, width, height, radius) {
  const maxR = Math.min(Math.abs(width), Math.abs(height)) / 2;
  const values = Array.isArray(radius) ? radius : [radius, radius, radius, radius];
  const [tl, tr, br, bl] = values.map((r) => Math.min(Math.max(0, r), maxR));

  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + width - tr, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + tr);
  ctx.lineTo(x + width, y + height - br);
  ctx.quadraticCurveTo(x + width, y + height, x + width - br, y + height);
  ctx.lineTo(x + bl, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - bl);
  ctx.lineTo(x, y + tl);
  ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

function starPath(ctx, x, y, outer, inner, points = 4, rotation = 0) {
  ctx.beginPath();
  const total = points * 2;
  for (let i = 0; i < total; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = rotation - Math.PI / 2 + (i * Math.PI) / points;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

/* ------------------------------------------------------------------ */
/* Background                                                          */
/* ------------------------------------------------------------------ */

function drawBackground(ctx, frame) {
  const { viewport, dpr, camera } = frame;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const bg = ctx.createLinearGradient(0, 0, ctx.canvas.width, ctx.canvas.height);
  bg.addColorStop(0, '#fbf4e4');
  bg.addColorStop(0.48, '#e8f4fb');
  bg.addColorStop(1, '#e6e9fb');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

  // World-space transform.
  ctx.setTransform(
    dpr * camera.zoom,
    0,
    0,
    dpr * camera.zoom,
    dpr * (viewport.width / 2 - camera.x * camera.zoom),
    dpr * (viewport.height / 2 - camera.y * camera.zoom),
  );
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Soft play mat.
  roundedRectPath(ctx, 14, 14, WORLD.width - 28, WORLD.height - 28, 54);
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(255,255,255,0.72)';
  ctx.stroke();

  // A subtle dot grid, clipped to the mat, so panning and zooming have scale.
  ctx.save();
  roundedRectPath(ctx, 20, 20, WORLD.width - 40, WORLD.height - 40, 48);
  ctx.clip();

  const visibleLeft = camera.x - viewport.width / (2 * camera.zoom);
  const visibleRight = camera.x + viewport.width / (2 * camera.zoom);
  const visibleTop = camera.y - viewport.height / (2 * camera.zoom);
  const visibleBottom = camera.y + viewport.height / (2 * camera.zoom);

  const firstCol = Math.max(0, Math.floor(visibleLeft / CELL) - 1);
  const lastCol = Math.min(WORLD.cols, Math.ceil(visibleRight / CELL) + 1);
  const firstRow = Math.max(0, Math.floor(visibleTop / CELL) - 1);
  const lastRow = Math.min(WORLD.rows, Math.ceil(visibleBottom / CELL) + 1);

  ctx.fillStyle = 'rgba(100,116,139,0.17)';
  for (let row = firstRow; row <= lastRow; row += 1) {
    for (let col = firstCol; col <= lastCol; col += 1) {
      const x = (col + 0.5) * CELL;
      const y = (row + 0.5) * CELL;
      ctx.beginPath();
      ctx.arc(x, y, 4.2, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Idle hint arrow                                                     */
/* ------------------------------------------------------------------ */

function drawHint(ctx, frame) {
  const alpha = frame.hintAlpha ?? 0;
  if (alpha <= 0.01) return;
  const block = frame.blocks.find((item) => item.value === 1) ?? frame.blocks[0];
  if (!block) return;

  const size = blockSize(block.value);
  const startX = block.x;
  const startY = block.y - size.height / 2 - 34;
  const endX = MIRROR.x;
  const endY = MIRROR_BOUNDS.maxY + 36;
  if (startY <= endY + 40) return;

  const bulge = clamp((startY - endY) * 0.2, 46, 110);
  const midY = (startY + endY) / 2;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#7c3aed';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.setLineDash([2, 25]);
  ctx.lineDashOffset = frame.reducedMotion ? 0 : -((frame.time * 70) % 27);
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.quadraticCurveTo(startX + bulge, midY, endX, endY + 8);
  ctx.stroke();
  ctx.setLineDash([]);

  // Arrowhead pointing up toward the mirror.
  ctx.fillStyle = '#7c3aed';
  ctx.beginPath();
  ctx.moveTo(endX, endY - 20);
  ctx.quadraticCurveTo(endX + 11, endY, endX + 17, endY + 9);
  ctx.quadraticCurveTo(endX, endY + 2, endX - 17, endY + 9);
  ctx.quadraticCurveTo(endX - 11, endY, endX, endY - 20);
  ctx.closePath();
  ctx.fill();

  // A gentle pulsing star at the start of the path.
  const pulse = frame.reducedMotion ? 1 : 0.86 + 0.14 * Math.sin(frame.time * 4);
  ctx.globalAlpha = alpha * 0.95;
  ctx.fillStyle = '#fbbf24';
  starPath(ctx, startX + bulge * 0.52, startY - 6, 18 * pulse, 6.5 * pulse, 4, frame.time * 0.5);
  ctx.fill();
  ctx.strokeStyle = '#b45309';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Mirror                                                              */
/* ------------------------------------------------------------------ */

function drawSparkle(ctx, x, y, radius, alpha, color = '#ffffff', rotation = 0) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  starPath(ctx, x, y, radius, radius * 0.3, 4, rotation);
  ctx.fill();
  ctx.restore();
}

function drawMirror(ctx, frame) {
  const time = frame.time;
  const state = frame.mirror ?? {};
  const highlight = state.highlight ?? null;
  const flash = clamp(state.flash ?? 0, 0, 1);
  const denied = clamp(state.denied ?? 0, 0, 1);
  const shake = (state.shake ?? 0) * 18;
  const reduced = frame.reducedMotion;

  const width = MIRROR.width;
  const height = MIRROR.height;
  const halfW = width / 2;

  ctx.save();
  ctx.translate(MIRROR.x + shake, MIRROR.y);

  // Floor shadow.
  ctx.fillStyle = 'rgba(49,46,129,0.10)';
  ctx.beginPath();
  ctx.ellipse(0, height / 2 - 8, halfW * 0.94, 30, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(49,46,129,0.12)';
  ctx.beginPath();
  ctx.ellipse(0, height / 2 - 6, halfW * 0.7, 21, 0, 0, TAU);
  ctx.fill();

  // Halo when this is a valid target, after a copy, or on refusal.
  const haloTarget = highlight === 'copy' ? 0.58 + 0.22 * Math.sin(time * 6) : 0;
  const haloFull = highlight === 'blocked' ? 0.55 + 0.2 * Math.sin(time * 8) : 0;
  const halo = Math.max(haloTarget, haloFull, flash * 0.9, denied * 0.8);
  if (halo > 0.01) {
    const haloColor = highlight === 'blocked' || denied > flash ? '#fb923c' : '#fde047';
    ctx.save();
    ctx.globalAlpha = halo;
    roundedRectPath(ctx, -halfW - 10, -height / 2 + 6, width + 20, height - 12, 190);
    ctx.strokeStyle = rgba(haloColor, 0.32);
    ctx.lineWidth = 28;
    ctx.stroke();
    ctx.strokeStyle = haloColor;
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.restore();

    // Orbiting sparkles while a copy is available or just made.
    const sparkleStrength = Math.max(haloTarget, flash);
    if (sparkleStrength > 0.05) {
      for (let i = 0; i < 5; i += 1) {
        const angle = (reduced ? i * 1.3 : time * 1.25 + i * 1.256);
        const sx = Math.cos(angle) * (halfW + 30);
        const sy = Math.sin(angle) * (height / 2 - 24);
        const twinkle = 0.55 + 0.45 * Math.sin(time * 5 + i * 1.7);
        drawSparkle(ctx, sx, sy, 15 + (i % 2) * 6, sparkleStrength * twinkle, i % 2 ? '#fef08a' : '#ffffff', angle);
      }
    }
  }

  // Stand neck and base.
  let standGrad = ctx.createLinearGradient(-60, 128, 60, 186);
  standGrad.addColorStop(0, '#fde68a');
  standGrad.addColorStop(0.5, '#fbbf24');
  standGrad.addColorStop(1, '#d97706');
  roundedRectPath(ctx, -44, 122, 88, 48, 18);
  ctx.fillStyle = standGrad;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#92400e';
  ctx.stroke();

  roundedRectPath(ctx, -116, 158, 232, 34, 17);
  ctx.fillStyle = standGrad;
  ctx.fill();
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#92400e';
  ctx.stroke();
  roundedRectPath(ctx, -94, 164, 188, 9, 4.5);
  ctx.fillStyle = 'rgba(255,255,255,0.42)';
  ctx.fill();

  // Frame: an arch with a flat base.
  const frameX = -166;
  const frameY = -196;
  const frameW = 332;
  const frameH = 334;
  const frameGrad = ctx.createLinearGradient(frameX, frameY, frameX + frameW, frameY + frameH);
  frameGrad.addColorStop(0, '#a78bfa');
  frameGrad.addColorStop(0.32, '#7c3aed');
  frameGrad.addColorStop(0.7, '#5b21b6');
  frameGrad.addColorStop(1, '#4338ca');
  roundedRectPath(ctx, frameX, frameY, frameW, frameH, [166, 166, 46, 46]);
  ctx.fillStyle = frameGrad;
  ctx.fill();
  ctx.lineWidth = 9;
  ctx.strokeStyle = '#312e81';
  ctx.stroke();

  // Tiny carved dots down the frame sides.
  ctx.fillStyle = 'rgba(253,230,138,0.7)';
  for (let i = 0; i < 4; i += 1) {
    const y = -66 + i * 42;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * 158, y, 5.2, 0, TAU);
      ctx.fill();
    }
  }

  // Glass.
  const glassX = -140;
  const glassY = -170;
  const glassW = 280;
  const glassH = 284;
  const glassRadii = [140, 140, 26, 26];
  const glassGrad = ctx.createLinearGradient(0, glassY, 0, glassY + glassH);
  glassGrad.addColorStop(0, '#e0f2fe');
  glassGrad.addColorStop(0.42, '#a5f3fc');
  glassGrad.addColorStop(1, '#c4b5fd');
  roundedRectPath(ctx, glassX, glassY, glassW, glassH, glassRadii);
  ctx.fillStyle = glassGrad;
  ctx.fill();

  ctx.save();
  roundedRectPath(ctx, glassX, glassY, glassW, glassH, glassRadii);
  ctx.clip();

  // Moving diagonal sheen.
  for (let i = 0; i < 3; i += 1) {
    const offset = reduced ? i * 160 : ((time * 42 + i * 170) % 560);
    const x = -320 + offset;
    ctx.beginPath();
    ctx.moveTo(x, 150);
    ctx.lineTo(x + 180, 150);
    ctx.lineTo(x + 320, -210);
    ctx.lineTo(x + 140, -210);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fill();
  }

  // Soft lower glow inside the glass.
  const innerGlow = ctx.createLinearGradient(0, 0, 0, 130);
  innerGlow.addColorStop(0, 'rgba(255,255,255,0)');
  innerGlow.addColorStop(1, 'rgba(255,255,255,0.38)');
  ctx.fillStyle = innerGlow;
  ctx.fillRect(-150, 0, 300, 130);

  // A friendly cluster of magic stars.
  const pulse = reduced ? 1 : 1 + 0.06 * Math.sin(time * 2.6);
  drawSparkle(ctx, 0, -30, 48 * pulse, 0.96, '#ffffff', reduced ? 0 : time * 0.16);
  drawSparkle(ctx, 0, -30, 34 * pulse, 0.85, '#fde047', reduced ? 0 : time * 0.16);
  const twinkles = [
    [-86, -86, 15, 0.2], [92, -64, 12, 1.7], [-70, 52, 11, 2.8], [76, 62, 17, 0.9], [0, -126, 9, 3.5],
  ];
  for (const [sx, sy, size, phase] of twinkles) {
    const twinkle = reduced ? 0.85 : 0.55 + 0.45 * Math.sin(time * 3 + phase);
    drawSparkle(ctx, sx, sy, size, twinkle, '#ffffff', phase);
  }

  // Target / refusal / flash tints over the glass.
  if (highlight === 'copy') {
    const guide = reduced ? 0 : 0.5 + 0.5 * Math.sin(time * 6);
    ctx.fillStyle = `rgba(254,240,138,${0.14 + guide * 0.1})`;
    ctx.fillRect(glassX, glassY, glassW, glassH);
    const r = 36 + (reduced ? 0 : 5 * Math.sin(time * 6));
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(0, -30, r, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(-5, -30 - 20, 10, 40);
    ctx.fillRect(-20, -30 - 5, 40, 10);
  } else if (highlight === 'blocked' || denied > 0.05) {
    ctx.fillStyle = rgba('#fb923c', 0.2 + 0.08 * Math.sin(time * 8));
    ctx.fillRect(glassX, glassY, glassW, glassH);
  }
  if (flash > 0.01) {
    ctx.fillStyle = `rgba(255,255,255,${0.9 * flash})`;
    ctx.fillRect(glassX, glassY, glassW, glassH);
  }
  ctx.restore();

  // Golden lip around the glass.
  roundedRectPath(ctx, glassX, glassY, glassW, glassH, glassRadii);
  ctx.lineWidth = 11;
  ctx.strokeStyle = '#fcd34d';
  ctx.stroke();
  roundedRectPath(ctx, glassX + 7, glassY + 7, glassW - 14, glassH - 14, [133, 133, 21, 21]);
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(146,64,14,0.38)';
  ctx.stroke();

  // Top star finial.
  const finialPulse = reduced ? 1 : 1 + 0.05 * Math.sin(time * 3.2 + 0.8);
  ctx.save();
  ctx.translate(0, -height / 2 + 2);
  ctx.fillStyle = '#fde047';
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 7;
  starPath(ctx, 0, 0, 34 * finialPulse, 13.5 * finialPulse, 4, 0);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.beginPath();
  ctx.arc(-6, -8, 5, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Small white stars on the frame shoulders.
  ctx.save();
  ctx.globalAlpha = 0.85;
  drawSparkle(ctx, -126, -112, 13, 0.85, '#fef3c7', 0.3);
  drawSparkle(ctx, 126, -112, 13, 0.85, '#fef3c7', 0.9);
  ctx.restore();

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Characters                                                          */
/* ------------------------------------------------------------------ */

function drawCell(ctx, x, y, size, fill, outline = null) {
  const edge = outline ?? shade(fill, -0.34);
  const depth = outline ? shade(outline, -0.28) : edge;
  const extrude = size * 0.065;
  const radius = size * 0.2;

  // Lower extrusion gives each cell a chunky toy-block feel.
  roundedRectPath(ctx, x, y + extrude, size, size - extrude, radius);
  ctx.fillStyle = depth;
  ctx.fill();

  // Top face.
  roundedRectPath(ctx, x, y, size, size - extrude, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(2.6, size * 0.055);
  ctx.strokeStyle = edge;
  ctx.stroke();

  // Glossy highlight near the top-left.
  roundedRectPath(ctx, x + size * 0.15, y + size * 0.1, size * 0.36, size * 0.1, size * 0.05);
  ctx.fillStyle = 'rgba(255,255,255,0.34)';
  ctx.fill();

  // A soft shade in the bottom-right corner.
  ctx.save();
  roundedRectPath(ctx, x, y, size, size - extrude, radius);
  ctx.clip();
  ctx.fillStyle = 'rgba(15,23,42,0.07)';
  ctx.beginPath();
  ctx.ellipse(x + size * 0.95, y + size * 0.95, size * 0.55, size * 0.36, -0.6, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawTargetRing(ctx, x, y, halfW, halfH, color, time) {
  const pulse = 1 + 0.025 * Math.sin(time * 7);
  const expand = 17;
  const width = (halfW + expand) * 2;
  const height = (halfH + expand) * 2;
  const radius = Math.min(40, Math.min(halfW, halfH) + 14);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(pulse, pulse);
  roundedRectPath(ctx, -(halfW + expand), -(halfH + expand), width, height, radius);
  ctx.strokeStyle = rgba(color, 0.2);
  ctx.lineWidth = 20;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.restore();
}

function drawArm(ctx, side, halfW, armY, color, growth = 0) {
  const dark = shade(color, -0.36);
  const reach = CELL * (0.29 + 0.12 * growth);
  const rise = CELL * (0.19 + 0.05 * growth);
  const endX = side * (halfW + reach);
  const endY = armY + rise;
  ctx.strokeStyle = dark;
  ctx.lineWidth = 7.5;
  ctx.beginPath();
  ctx.moveTo(side * halfW * 0.88, armY);
  ctx.quadraticCurveTo(side * (halfW + reach * 0.2), armY + CELL * 0.01, side * (halfW + reach * 0.56), armY + rise * 0.45);
  ctx.quadraticCurveTo(side * (halfW + reach * 0.76), armY + rise * 0.72, endX, endY);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(endX, endY, CELL * (0.115 + 0.02 * growth), 0, TAU);
  ctx.fillStyle = shade(color, 0.08);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = dark;
  ctx.stroke();
}

/**
 * A numberling: a black numeral hovering just above the character. It is
 * drawn in the block's local coordinate space, so it bobs gently at rest and
 * follows the character while dragging, flying or popping.
 */
function drawNumberling(ctx, value, seed, time, { reducedMotion = false, halfH = 0 } = {}) {
  const fontPx = NUMBERLING.fontSize;
  const phase = ((seed % 1000) / 1000) * TAU;
  const bob = reducedMotion ? 0 : Math.sin(time * 2.4 + phase) * NUMBERLING.bob;
  const y = -halfH - fontPx * NUMBERLING.lift + bob;
  const text = String(value);

  ctx.save();
  ctx.font = `900 ${fontPx}px ${FACE_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // A soft light halo keeps the black digits readable over blocks and shadows.
  ctx.lineWidth = fontPx * 0.16;
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.strokeText(text, 0, y);
  ctx.fillStyle = '#111111';
  ctx.fillText(text, 0, y);
  ctx.restore();
}

function faceCellAt(layout, x, y) {
  for (const cell of layout.cells) {
    if (Math.abs(cell.x - x) < 1e-6 && Math.abs(cell.y - y) < 1e-6) return cell;
  }
  return null;
}

/**
 * Ink and overall lightness for the cells under the face. Using the actual
 * cell colours (not the accent) keeps features readable on white, pale and
 * rainbow characters alike.
 */
function faceAppearance(layout, anchor) {
  const offsets = anchor.width >= 1.5 ? [0, 1] : [0];
  const fills = [];
  for (const dx of offsets) {
    const cell = faceCellAt(layout, anchor.x + dx, anchor.y);
    if (cell) fills.push(cell.fill);
  }
  if (fills.length === 0) {
    const lightness = perceivedLightness(layout.color);
    return { ink: inkFor(layout.color), lightness };
  }
  const lightness = fills.reduce((sum, fill) => sum + perceivedLightness(fill), 0) / fills.length;
  return { ink: lightness > 0.58 ? '#1f2937' : '#ffffff', lightness };
}

function blinkFactor(time, seed, happy, surprised) {
  if (surprised) return 1.14;
  if (happy) return 1;
  const phase = (time * 1000 + seed) % 4300;
  if (phase > 4120) {
    const t = (phase - 4120) / 180;
    return 1 - 0.88 * Math.sin(Math.PI * t);
  }
  return 1;
}

function drawMouth(ctx, faceCx, mouthY, mouthW, ink, happy, surprised, weight = 1) {
  if (happy) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(faceCx - mouthW, mouthY - 2);
    ctx.quadraticCurveTo(faceCx - mouthW * 0.92, mouthY + mouthW * 0.98, faceCx, mouthY + mouthW * 0.98);
    ctx.quadraticCurveTo(faceCx + mouthW * 0.92, mouthY + mouthW * 0.98, faceCx + mouthW, mouthY - 2);
    ctx.quadraticCurveTo(faceCx, mouthY + mouthW * 0.24, faceCx - mouthW, mouthY - 2);
    ctx.closePath();
    ctx.fillStyle = '#4a1f2b';
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.beginPath();
    ctx.ellipse(faceCx, mouthY + mouthW * 0.82, mouthW * 0.52, mouthW * 0.34, 0, 0, TAU);
    ctx.fillStyle = '#fb7185';
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 4 * weight;
    ctx.strokeStyle = '#3b1520';
    ctx.stroke();
    ctx.restore();
  } else if (surprised) {
    ctx.beginPath();
    ctx.ellipse(faceCx, mouthY + mouthW * 0.1, mouthW * 0.34, mouthW * 0.43, 0, 0, TAU);
    ctx.fillStyle = '#4a1f2b';
    ctx.fill();
    ctx.lineWidth = 4 * weight;
    ctx.strokeStyle = '#3b1520';
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(faceCx - mouthW, mouthY);
    ctx.quadraticCurveTo(faceCx, mouthY + mouthW * 0.88, faceCx + mouthW, mouthY);
    ctx.lineWidth = 5.6 * weight;
    ctx.strokeStyle = ink;
    ctx.stroke();
  }
}

function drawFace(ctx, layout, options, time) {
  const anchor = faceAnchor(layout);
  const { ink, lightness } = faceAppearance(layout, anchor);
  const wide = anchor.width >= 1.5;
  const regionW = anchor.width * CELL;
  const faceCx = (anchor.x - layout.cols / 2) * CELL + (anchor.width * CELL) / 2;
  const rowCy = (anchor.y - layout.rows / 2 + 0.5) * CELL;

  const faceGrow = layout.value >= 11 ? clamp(layout.cols / 4.5, 1, 1.35) : 1;
  const eyeR = CELL * (wide ? 0.135 : 0.145) * faceGrow;
  const eyeSep = CELL * (wide ? 0.25 : 0.205) * faceGrow;
  const eyeY = rowCy - CELL * 0.085 * faceGrow;
  const mouthY = rowCy + CELL * 0.18 * faceGrow;
  const mouthW = Math.min(CELL * 0.42, regionW * 0.32) * faceGrow;

  const happy = Boolean(options.happy);
  const surprised = Boolean(options.surprised);
  const openness = blinkFactor(time, options.seed, happy, surprised);

  for (const side of [-1, 1]) {
    const ex = faceCx + side * eyeSep;
    ctx.beginPath();
    ctx.ellipse(ex, eyeY, eyeR, eyeR * openness, 0, 0, TAU);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(17,24,39,0.42)';
    ctx.stroke();

    // Pupil squashes along with a blink.
    const pupilR = eyeR * 0.46;
    const px = ex + (surprised ? 0 : eyeR * 0.04);
    const py = eyeY + eyeR * 0.07;
    ctx.beginPath();
    ctx.ellipse(px, py, pupilR, pupilR * openness, 0, 0, TAU);
    ctx.fillStyle = '#1f2937';
    ctx.fill();
    if (openness > 0.55) {
      ctx.beginPath();
      ctx.arc(px - pupilR * 0.3, py - pupilR * 0.35, pupilR * 0.32, 0, TAU);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fill();
    }
  }

  drawMouth(ctx, faceCx, mouthY, mouthW, ink, happy, surprised);

  // Tiny rosy cheeks add warmth without clashing with the block colours.
  if (lightness > 0.35) {
    ctx.save();
    ctx.globalAlpha *= 0.16;
    ctx.fillStyle = '#fb7185';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(faceCx + side * (eyeSep + eyeR * 0.7), eyeY + eyeR * 1.15, eyeR * 0.72, eyeR * 0.42, 0, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
}

/**
 * One has a single large circular eye in the middle of her block instead of
 * the usual pair of eyes.
 */
function drawOneEyeFace(ctx, layout, options, time) {
  const anchor = faceAnchor(layout);
  const cell = faceCellAt(layout, anchor.x, anchor.y) ?? { x: 0, y: 0 };
  const cx = (cell.x - layout.cols / 2 + 0.5) * CELL;
  const cy = (cell.y - layout.rows / 2 + 0.5) * CELL;

  const happy = Boolean(options.happy);
  const surprised = Boolean(options.surprised);
  const openness = blinkFactor(time, options.seed, happy, surprised);
  const eyeR = CELL * 0.3;
  const eyeY = cy - CELL * 0.035;
  const rim = '#6b1117';

  ctx.beginPath();
  ctx.ellipse(cx, eyeY, eyeR, eyeR * openness, 0, 0, TAU);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = CELL * 0.07;
  ctx.strokeStyle = rim;
  ctx.stroke();
  // Inner warm ring, echoing One's red-rimmed eye in the show.
  ctx.beginPath();
  ctx.ellipse(cx, eyeY, eyeR * 0.82, eyeR * 0.82 * openness, 0, 0, TAU);
  ctx.lineWidth = CELL * 0.028;
  ctx.strokeStyle = 'rgba(237,19,16,0.32)';
  ctx.stroke();

  const pupilR = eyeR * 0.46;
  const px = cx + (surprised ? 0 : eyeR * 0.04);
  const py = eyeY + eyeR * 0.07;
  ctx.beginPath();
  ctx.ellipse(px, py, pupilR, pupilR * openness, 0, 0, TAU);
  ctx.fillStyle = '#1f2937';
  ctx.fill();
  if (openness > 0.55) {
    ctx.beginPath();
    ctx.arc(px - pupilR * 0.3, py - pupilR * 0.35, pupilR * 0.33, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.fill();
  }

  drawMouth(ctx, cx, cy + CELL * 0.265, CELL * 0.235, '#4a1015', happy, surprised);
}

/**
 * One Hundred has one large rounded-rectangle eye with a big round pupil,
 * centred near the upper middle of the block, plus a wide smile below it.
 */
function drawHundredEyeFace(ctx, layout, options, time) {
  const happy = Boolean(options.happy);
  const surprised = Boolean(options.surprised);
  const openness = Math.min(1.1, blinkFactor(time, options.seed, happy, surprised));

  const eyeW = CELL * 3.6;
  const fullH = CELL * 2.9;
  const eyeH = fullH * openness;
  const eyeCx = 0;
  const eyeCy = -CELL * 0.82;
  const radius = Math.min(CELL * 0.62, eyeH / 2, eyeW / 2);
  const rim = '#5c1433';

  // White rounded-rectangle eye with a thick dark rim.
  roundedRectPath(ctx, eyeCx - eyeW / 2, eyeCy - eyeH / 2, eyeW, eyeH, radius);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = CELL * 0.16;
  ctx.strokeStyle = rim;
  ctx.stroke();

  // Soft inner border for a little depth on the large white eye.
  const inset = CELL * 0.12;
  if (eyeH > inset * 2.4) {
    roundedRectPath(ctx, eyeCx - eyeW / 2 + inset, eyeCy - eyeH / 2 + inset, eyeW - inset * 2, eyeH - inset * 2, Math.max(2, radius - inset));
    ctx.lineWidth = CELL * 0.035;
    ctx.strokeStyle = 'rgba(92,20,51,0.22)';
    ctx.stroke();
  }

  // Large round pupil that squashes down with the eye during a blink.
  const pupilR = CELL * 0.56;
  const pupilScaleY = Math.min(1, eyeH / fullH);
  const pupilCy = eyeCy - eyeH * 0.04;
  ctx.beginPath();
  ctx.ellipse(eyeCx, pupilCy, pupilR, pupilR * pupilScaleY, 0, 0, TAU);
  ctx.fillStyle = '#15121a';
  ctx.fill();
  if (pupilScaleY > 0.45) {
    ctx.beginPath();
    ctx.arc(eyeCx - pupilR * 0.28, pupilCy - pupilR * 0.3, pupilR * 0.28, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.93)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(eyeCx + pupilR * 0.32, pupilCy + pupilR * 0.26, pupilR * 0.11, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fill();
  }

  // Wide smile below the eye, using a fixed centre so it does not jump on blink.
  const mouthY = eyeCy + fullH / 2 + CELL * 0.5;
  drawMouth(ctx, 0, mouthY, CELL * 0.88, '#ffffff', happy, surprised, 1.65);
}

/** Current eye-openness for a face at `time` seconds; used to time redraws. */
export function faceOpenness(time, seed, happy, surprised) {
  return blinkFactor(time, seed, Boolean(happy), Boolean(surprised));
}

/**
 * Draw only a character's face (One's single eye, One Hundred's big eye, or
 * the usual pair of eyes and smile), centred on the canvas' current origin.
 * The 3D renderer paints this onto a texture plane in front of each block.
 */
export function drawFaceLayer(ctx, layout, options, time) {
  const faceOptions = {
    seed: options.seed,
    happy: Boolean(options.happy),
    surprised: Boolean(options.surprised),
  };
  ctx.save();
  ctx.translate(layout.width / 2, layout.height / 2);
  if (layout.value === 1) drawOneEyeFace(ctx, layout, faceOptions, time);
  else if (layout.value === MAX_TOTAL) drawHundredEyeFace(ctx, layout, faceOptions, time);
  else drawFace(ctx, layout, faceOptions, time);
  ctx.restore();
}

/**
 * Draw a Numberblock. `options` supports selected, mergeTarget, dragging,
 * scale, alpha, numerals, happy and surprised overrides.
 */
export function drawCharacter(ctx, block, time, options = {}) {
  const layout = layoutFor(block.value);
  const halfW = layout.width / 2;
  const halfH = layout.height / 2;
  const scale = options.scale ?? 1;
  const alpha = options.alpha ?? 1;
  if (alpha <= 0.01) return;

  const seed = hashText(block.id ?? String(block.value));
  const base = layout.color;
  const growth = Math.min(4, Math.max(0, halfW / CELL - 1));
  const cellSize = CELL - GAP;

  if (alpha > 0.95 && (options.selected || options.mergeTarget)) {
    drawTargetRing(
      ctx,
      block.x,
      block.y,
      halfW * scale,
      halfH * scale,
      options.mergeTarget ? '#0d9488' : '#f59e0b',
      time,
    );
  }

  ctx.save();
  ctx.translate(block.x, block.y);
  ctx.scale(scale, scale);
  ctx.globalAlpha *= alpha;

  // A per-cell ground shadow follows the silhouette, so irregular shapes do
  // not show a grey rectangle behind their notches. It is larger while lifted.
  const shadowX = options.dragging ? 9 : 4;
  const shadowY = options.dragging ? 24 : 12;
  ctx.fillStyle = options.dragging ? 'rgba(30,27,75,0.16)' : 'rgba(30,27,75,0.11)';
  for (const cell of layout.cells) {
    const sx = (cell.x - layout.cols / 2) * CELL + GAP / 2 + shadowX;
    const sy = (cell.y - layout.rows / 2) * CELL + GAP / 2 + shadowY;
    roundedRectPath(ctx, sx, sy, cellSize, cellSize * 0.935, cellSize * 0.2);
    ctx.fill();
  }

  // Arms and feet sit behind the body cells.
  const armY = -halfH + layout.height * 0.58;
  drawArm(ctx, -1, halfW, armY, base, growth);
  drawArm(ctx, 1, halfW, armY, base, growth);

  const footY = halfH + CELL * (0.055 + 0.006 * growth);
  const spread = Math.min(halfW * 0.56, CELL * (1.45 + 0.35 * growth));
  const footRx = CELL * (0.185 + 0.014 * growth);
  const footRy = CELL * (0.1 + 0.007 * growth);
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(side * spread, footY, footRx, footRy, 0, 0, TAU);
    ctx.fillStyle = '#3f3a52';
    ctx.fill();
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = '#2b2740';
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(side * spread - footRx * 0.25, footY - footRy * 0.25, footRx * 0.35, footRy * 0.3, -0.2, 0, TAU);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fill();
  }

  // Body cells, each with its own fill and optional outline colour.
  for (const cell of layout.cells) {
    const x = (cell.x - layout.cols / 2) * CELL + GAP / 2;
    const y = (cell.y - layout.rows / 2) * CELL + GAP / 2;
    drawCell(ctx, x, y, cellSize, cell.fill, cell.outline ?? null);
  }

  let happy = options.happy;
  let surprised = options.surprised;
  if (happy === undefined && typeof block.popStart === 'number') {
    const age = time * 1000 - block.popStart;
    happy = age >= 0 && age < 600;
  }
  if (surprised === undefined) surprised = Boolean(options.dragging);

  const faceOptions = {
    seed,
    happy: Boolean(happy),
    surprised: Boolean(surprised),
  };
  if (block.value === 1) drawOneEyeFace(ctx, layout, faceOptions, time);
  else if (block.value === MAX_TOTAL) drawHundredEyeFace(ctx, layout, faceOptions, time);
  else drawFace(ctx, layout, faceOptions, time);

  // A small "100" crown sparkle when the hundred is celebrated.
  if (block.value === MAX_TOTAL && options.celebrate) {
    const bob = Math.sin(time * 5) * 5;
    drawSparkle(ctx, -halfW + CELL * 0.7, -halfH - CELL * 0.42 + bob, 24, 0.95, '#fde047', time * 0.4);
    drawSparkle(ctx, halfW - CELL * 0.7, -halfH - CELL * 0.42 - bob, 24, 0.95, '#fde047', -time * 0.4);
  }

  // Every character gets a floating black numberling above it.
  if (options.numerals !== false) {
    drawNumberling(ctx, block.value, seed, time, {
      reducedMotion: Boolean(options.reducedMotion),
      halfH,
    });
  }

  // Selected blocks get a tiny sparkle at the bottom-right of their ring.
  if (options.selected) {
    const ax = halfW + 26;
    const ay = halfH + 24;
    drawSparkle(ctx, ax, ay, 16, 0.95, '#f59e0b', time * 0.6);
    drawSparkle(ctx, ax, ay, 16, 0.6, '#fef3c7', time * 0.6);
  }

  ctx.restore();
}

/* ------------------------------------------------------------------ */
/* Transient animations                                                */
/* ------------------------------------------------------------------ */

function drawFx(ctx, frame) {
  const fx = frame.fx;
  if (!fx) return;

  if (fx.type === 'reflow') {
    const t = clamp(fx.t, 0, 1);
    const eased = easeInOutCubic(t);
    const lift = frame.reducedMotion ? 0 : Math.sin(Math.PI * eased) * CELL * 0.42;
    const size = (CELL - GAP) * (0.88 + 0.12 * eased);
    for (const cell of fx.cells) {
      const x = cell.from.x + (cell.to.x - cell.from.x) * eased;
      const y = cell.from.y + (cell.to.y - cell.from.y) * eased - lift;
      drawCell(ctx, x - size / 2, y - size / 2, size, cell.fill, cell.outline ?? null);
    }
    return;
  }

  if (fx.type === 'copy') {
    const t = clamp(fx.t, 0, 1);
    for (const item of fx.items) {
      const span = Math.max(0.05, 1 - item.delay);
      const p = clamp((t - item.delay) / span, 0, 1);
      if (p <= 0) continue;
      const eased = easeInOutCubic(p);
      const x = item.from.x + (item.to.x - item.from.x) * eased;
      const y = item.from.y + (item.to.y - item.from.y) * eased - (frame.reducedMotion ? 0 : Math.sin(Math.PI * eased) * 28);
      const startScale = item.startScale ?? 1;
      const scale = (startScale + (1 - startScale) * easeOutCubic(p)) * (item.scaleMul ?? 1);
      const itemAlpha = Math.min(1, p * 5) * (item.alpha ?? 1);
      drawCharacter(
        ctx,
        { ...item.block, x, y },
        frame.time,
        {
          scale,
          alpha: itemAlpha,
          numerals: frame.numerals,
          reducedMotion: frame.reducedMotion,
          happy: false,
          surprised: false,
          dragging: false,
          celebrate: false,
        },
      );
    }
  }
}

/* ------------------------------------------------------------------ */
/* Particles                                                           */
/* ------------------------------------------------------------------ */

function drawParticles(ctx, frame) {
  for (const particle of frame.particles) {
    if (particle.life <= 0) continue;
    const ratio = clamp(particle.life / particle.maxLife, 0, 1);
    ctx.save();
    ctx.translate(particle.x, particle.y);
    ctx.globalAlpha = particle.kind === 'confetti'
      ? Math.min(1, ratio * 1.8)
      : Math.min(1, ratio * 2.2);

    if (particle.kind === 'star') {
      ctx.rotate(particle.rot);
      ctx.fillStyle = particle.color;
      starPath(ctx, 0, 0, particle.size * (0.55 + 0.45 * ratio), particle.size * 0.32, 4, 0);
      ctx.fill();
    } else if (particle.kind === 'dot') {
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(0, 0, particle.size * ratio, 0, TAU);
      ctx.fill();
    } else if (particle.kind === 'confetti') {
      ctx.rotate(particle.rot);
      const flutter = frame.reducedMotion ? 1 : 0.55 + 0.45 * Math.cos(particle.wobble ?? particle.rot);
      ctx.fillStyle = particle.color;
      roundedRectPath(ctx, -particle.w / 2, (-particle.h * flutter) / 2, particle.w, particle.h * flutter, 2.5);
      ctx.fill();
    }
    ctx.restore();
  }
}

/* ------------------------------------------------------------------ */
/* Frame entry point                                                   */
/* ------------------------------------------------------------------ */

export function renderScene(ctx, frame) {
  drawBackground(ctx, frame);
  drawHint(ctx, frame);
  drawMirror(ctx, frame);

  const blocks = [...frame.blocks].sort((a, b) => a.z - b.z);
  const draggedId = frame.drag?.blockId ?? null;
  const mergeTargetId = frame.drag?.mergeTargetId ?? null;

  for (const block of blocks) {
    if (frame.hiddenIds?.has(block.id)) continue;
    if (draggedId === block.id) continue; // drawn last, above everything

    let scale = 1;
    if (block.popStart != null) {
      const age = (frame.time * 1000 - block.popStart) / 1000;
      if (age >= 0 && age < 0.36 && !frame.reducedMotion) {
        const p = age / 0.36;
        scale = 1 + Math.sin(Math.PI * p) * 0.07;
      }
    }
    if (mergeTargetId === block.id) scale *= 1.035;

    drawCharacter(ctx, block, frame.time, {
      selected: frame.selectedId === block.id,
      mergeTarget: mergeTargetId === block.id,
      scale,
      numerals: frame.numerals,
      reducedMotion: frame.reducedMotion,
      celebrate: block.value === 100 && frame.celebrateHundred,
    });
  }

  drawFx(ctx, frame);
  drawParticles(ctx, frame);

  // The dragged block always sits above everything, including animations.
  if (draggedId) {
    const block = blocks.find((item) => item.id === draggedId);
    if (block && !frame.hiddenIds?.has(block.id)) {
      drawCharacter(ctx, block, frame.time, {
        dragging: true,
        scale: 1.055,
        numerals: frame.numerals,
        reducedMotion: frame.reducedMotion,
        celebrate: block.value === 100 && frame.celebrateHundred,
      });
    }
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
