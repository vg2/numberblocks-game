/**
 * Three.js rendering for the 3D prototype.
 *
 * The rule and placement layers still work on the 2D mat in world pixels.
 * Here world (x, y) becomes the floor at 3D (X = x, Z = y) with Y pointing up,
 * so each Numberblock stands upright on the mat like a toy block figure and
 * the mirror stands at the back. Everything is driven by the same frame
 * payload the 2D renderer uses, so gameplay code is shared.
 */

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  CELL,
  MAX_TOTAL,
  MIRROR,
  MIRROR_3D,
  NUMBERLING,
  SCENE3D,
  WORLD,
} from './config.js';
import { layoutFor } from './layouts.js';
import { drawFaceLayer, faceOpenness, hashText, shade } from './render.js';

const TAU = Math.PI * 2;
const FACE_FONT = '"Trebuchet MS", "Segoe UI", Arial, sans-serif';
const SLAB = 24;
const MIRROR_STAND = MIRROR_3D.standHeight;
const MIRROR_FRAME = { width: MIRROR_3D.frameWidth, height: MIRROR_3D.frameHeight, depth: MIRROR_3D.frameDepth };
const UP = new THREE.Vector3(0, 1, 0);

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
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

function rgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

function makeCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

function canvasTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function roundedRectPath2D(ctx, x, y, width, height, radius) {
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

function starPath2D(ctx, x, y, outer, inner, points = 4, rotation = 0) {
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

/** A rounded rectangle THREE.Shape. Radii are [topLeft, topRight, bottomRight, bottomLeft]. */
function roundedRectShape(x, y, width, height, radius) {
  const maxR = Math.min(Math.abs(width), Math.abs(height)) / 2;
  const values = Array.isArray(radius) ? radius : [radius, radius, radius, radius];
  const [tl, tr, br, bl] = values.map((r) => Math.min(Math.max(0, r), maxR));
  const shape = new THREE.Shape();
  shape.moveTo(x + tl, y + height);
  shape.lineTo(x + width - tr, y + height);
  shape.quadraticCurveTo(x + width, y + height, x + width, y + height - tr);
  shape.lineTo(x + width, y + br);
  shape.quadraticCurveTo(x + width, y, x + width - br, y);
  shape.lineTo(x + bl, y);
  shape.quadraticCurveTo(x, y, x, y + bl);
  shape.lineTo(x, y + height - tl);
  shape.quadraticCurveTo(x, y + height, x + tl, y + height);
  return shape;
}

function starShape(outer, inner, points = 4) {
  const shape = new THREE.Shape();
  const total = points * 2;
  for (let i = 0; i < total; i += 1) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = Math.PI / 2 + (i * Math.PI) / points;
    const px = Math.cos(angle) * radius;
    const py = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  shape.closePath();
  return shape;
}

/** A shape with a hole, both built from rounded rectangles. */
function ringShape(outer, hole) {
  const shape = roundedRectShape(outer.x, outer.y, outer.w, outer.h, outer.r);
  const path = new THREE.Path();
  const maxR = Math.min(Math.abs(hole.w), Math.abs(hole.h)) / 2;
  const [tl, tr, br, bl] = hole.r.map((r) => Math.min(Math.max(0, r), maxR));
  const hx = hole.x;
  const hy = hole.y;
  // Wound opposite to the outer contour so it cuts a hole.
  path.moveTo(hx + tl, hy + hole.h);
  path.quadraticCurveTo(hx, hy + hole.h, hx, hy + hole.h - tl);
  path.lineTo(hx, hy + bl);
  path.quadraticCurveTo(hx, hy, hx + bl, hy);
  path.lineTo(hx + hole.w - br, hy);
  path.quadraticCurveTo(hx + hole.w, hy, hx + hole.w, hy + br);
  path.lineTo(hx + hole.w, hy + hole.h - tr);
  path.quadraticCurveTo(hx + hole.w, hy + hole.h, hx + hole.w - tr, hy + hole.h);
  path.closePath();
  shape.holes.push(path);
  return shape;
}

/** Extrude a shape around the z = 0 plane and return its half depth. */
function extrudeCentered(shape, depth, { bevel = 3, curveSegments = 12 } = {}) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments,
  });
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  geometry.translate(0, 0, -(min.z + max.z) / 2);
  return { geometry, halfDepth: (max.z - min.z) / 2 };
}

function cellHeight(layout, cell) {
  return SCENE3D.feetLift + (layout.rows - 1 - cell.y + 0.5) * CELL;
}

function bodyHeight(layout) {
  return SCENE3D.feetLift + layout.rows * CELL;
}

/* ------------------------------------------------------------------ */
/* Shared white textures                                               */
/* ------------------------------------------------------------------ */

function makeStarTexture() {
  const canvas = makeCanvas(128, 128);
  const ctx = canvas.getContext('2d');
  ctx.translate(64, 64);
  starPath2D(ctx, 0, 0, 58, 21, 4, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  return canvasTexture(canvas);
}

function makeDotTexture() {
  const canvas = makeCanvas(64, 64);
  const ctx = canvas.getContext('2d');
  ctx.beginPath();
  ctx.arc(32, 32, 29, 0, TAU);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  return canvasTexture(canvas);
}

function makeConfettiTexture() {
  const canvas = makeCanvas(64, 48);
  const ctx = canvas.getContext('2d');
  roundedRectPath2D(ctx, 2, 2, 60, 44, 7);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  return canvasTexture(canvas);
}

function makeBackdropTexture() {
  const canvas = makeCanvas(32, 512);
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 512);
  gradient.addColorStop(0, '#fbf4e4');
  gradient.addColorStop(0.5, '#eaf4fb');
  gradient.addColorStop(1, '#e4e8fb');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 32, 512);
  return canvasTexture(canvas);
}

/* ------------------------------------------------------------------ */
/* Renderer factory                                                    */
/* ------------------------------------------------------------------ */

export function createRenderer3D(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.04;

  const scene = new THREE.Scene();
  scene.background = makeBackdropTexture();

  const camera = new THREE.PerspectiveCamera(32, 1, 60, 40000);
  let lastWidth = 0;
  let lastHeight = 0;
  let lastDpr = 0;

  /* ---------------------------- caches ---------------------------- */

  const solidMaterials = new Map();
  function solid(color) {
    let material = solidMaterials.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness: 0.58, metalness: 0 });
      solidMaterials.set(color, material);
    }
    return material;
  }

  const unitBox = new RoundedBoxGeometry(1, 1, 1, 3, 0.17);
  const sphereGeometry = new THREE.SphereGeometry(1, 20, 14);
  const armGeometry = new THREE.CapsuleGeometry(1, 2, 5, 10);
  const starTexture = makeStarTexture();
  const dotTexture = makeDotTexture();
  const confettiTexture = makeConfettiTexture();

  /* ---------------------------- lights ---------------------------- */

  scene.add(new THREE.HemisphereLight(0xffffff, 0xb9c3e8, 1.6));

  const sun = new THREE.DirectionalLight(0xfff4e0, 2.3);
  sun.position.set(WORLD.width / 2 - 900, 3000, WORLD.height / 2 + 1700);
  sun.target.position.set(WORLD.width / 2, 0, WORLD.height / 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  // Cover the whole mat and standing blocks as the play mat grows.
  const shadowSpan = Math.ceil(Math.hypot(WORLD.width, WORLD.height) * 0.7);
  sun.shadow.camera.left = -shadowSpan;
  sun.shadow.camera.right = shadowSpan;
  sun.shadow.camera.top = shadowSpan;
  sun.shadow.camera.bottom = -shadowSpan;
  sun.shadow.camera.near = 100;
  sun.shadow.camera.far = 9000;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 16;
  scene.add(sun, sun.target);

  /* --------------------------- the mat ---------------------------- */

  function makeMatTexture() {
    // One logical pixel is one world pixel; the canvas is stored at half size.
    const scale = 0.5;
    const canvas = makeCanvas(WORLD.width * scale, WORLD.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#fffdf8';
    ctx.fillRect(0, 0, WORLD.width, WORLD.height);

    // Soft inner wash and border.
    roundedRectPath2D(ctx, 34, 34, WORLD.width - 68, WORLD.height - 68, 42);
    ctx.fillStyle = '#fdf9f0';
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.stroke();

    // Dot grid.
    ctx.fillStyle = 'rgba(100,116,139,0.26)';
    for (let row = 0; row < WORLD.rows; row += 1) {
      for (let col = 0; col < WORLD.cols; col += 1) {
        ctx.beginPath();
        ctx.arc((col + 0.5) * CELL, (row + 0.5) * CELL, 4.6, 0, TAU);
        ctx.fill();
      }
    }

    const texture = canvasTexture(canvas);
    texture.anisotropy = 8;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    // ExtrudeGeometry cap UVs are raw shape coordinates.
    texture.repeat.set(1 / WORLD.width, 1 / WORLD.height);
    texture.offset.set(0.5, 0.5);
    return texture;
  }

  const matTopMaterial = new THREE.MeshStandardMaterial({
    map: makeMatTexture(),
    roughness: 0.93,
    metalness: 0,
  });
  const matSideMaterial = new THREE.MeshStandardMaterial({ color: '#ece4d3', roughness: 0.9, metalness: 0 });
  {
    const shape = roundedRectShape(
      -(WORLD.width - 28) / 2,
      -(WORLD.height - 28) / 2,
      WORLD.width - 28,
      WORLD.height - 28,
      [54, 54, 54, 54],
    );
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: SLAB,
      bevelEnabled: true,
      bevelThickness: 5,
      bevelSize: 5,
      bevelSegments: 2,
      curveSegments: 12,
    });
    geometry.computeBoundingBox();
    geometry.translate(0, 0, -geometry.boundingBox.max.z);
    geometry.rotateX(-Math.PI / 2);
    const mat = new THREE.Mesh(geometry, [matTopMaterial, matSideMaterial]);
    mat.position.set(WORLD.width / 2, 0, WORLD.height / 2);
    mat.castShadow = true;
    mat.receiveShadow = true;
    scene.add(mat);
  }

  {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(9000, 8000),
      new THREE.ShadowMaterial({ opacity: 0.17, color: 0x2e2a66 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(WORLD.width / 2, -(SLAB + 22), WORLD.height / 2);
    ground.receiveShadow = true;
    scene.add(ground);
  }

  /* --------------------------- mirror ----------------------------- */

  const mirror = buildMirror();
  scene.add(mirror.group);

  function buildMirror() {
    const group = new THREE.Group();
    group.position.set(MIRROR.x, 0, MIRROR.y);

    const frameShape = roundedRectShape(
      -MIRROR_FRAME.width / 2,
      0,
      MIRROR_FRAME.width,
      MIRROR_FRAME.height,
      [166, 166, 46, 46],
    );
    const frame = extrudeCentered(frameShape, MIRROR_FRAME.depth, { bevel: 3 });
    const frameFront = frame.halfDepth;
    const frameMaterial = new THREE.MeshStandardMaterial({ color: '#6d28d9', roughness: 0.42, metalness: 0.05 });
    const frameMesh = new THREE.Mesh(frame.geometry, frameMaterial);
    frameMesh.position.y = MIRROR_STAND;
    frameMesh.castShadow = true;
    frameMesh.receiveShadow = true;
    group.add(frameMesh);

    // Stand: a gold base and neck with a dark outline block behind each.
    const standDark = solid('#92400e');
    const standGold = new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.38, metalness: 0.2 });
    // The gold pieces sit slightly in front of their dark trim so the outline
    // reads as a rim around the gold from the fixed camera.
    const baseTrim = new THREE.Mesh(unitBox, standDark);
    baseTrim.scale.set(244, 40, 62);
    baseTrim.position.set(0, 20, 0);
    const base = new THREE.Mesh(unitBox, standGold);
    base.scale.set(230, 30, 68);
    base.position.set(0, 20, 0);
    const neckTrim = new THREE.Mesh(unitBox, standDark);
    neckTrim.scale.set(100, 54, 46);
    neckTrim.position.set(0, 56, 0);
    const neck = new THREE.Mesh(unitBox, standGold);
    neck.scale.set(84, 42, 52);
    neck.position.set(0, 56, 0);
    for (const part of [baseTrim, base, neckTrim, neck]) {
      part.castShadow = true;
      part.receiveShadow = true;
      group.add(part);
    }

    // Glass: an arch-topped canvas texture on a shape that fills the frame front.
    const glassSpec = { x: -140, y: 24, w: 280, h: 286, r: [140, 140, 26, 26] };
    const glassShape = roundedRectShape(glassSpec.x, glassSpec.y, glassSpec.w, glassSpec.h, glassSpec.r);
    const glassTexture = makeGlassTexture();
    glassTexture.repeat.set(1 / glassSpec.w, 1 / glassSpec.h);
    glassTexture.offset.set(-glassSpec.x / glassSpec.w, -glassSpec.y / glassSpec.h);
    const glass = new THREE.Mesh(
      new THREE.ShapeGeometry(glassShape, 16),
      new THREE.MeshBasicMaterial({ map: glassTexture }),
    );
    glass.position.set(0, MIRROR_STAND, frameFront + 1.2);
    group.add(glass);

    // Golden lip around the glass.
    const lipShape = ringShape(
      { x: glassSpec.x - 5.5, y: glassSpec.y - 5.5, w: glassSpec.w + 11, h: glassSpec.h + 11, r: [146, 146, 31, 31] },
      { x: glassSpec.x, y: glassSpec.y, w: glassSpec.w, h: glassSpec.h, r: glassSpec.r },
    );
    const lip = new THREE.Mesh(
      new THREE.ShapeGeometry(lipShape, 16),
      new THREE.MeshStandardMaterial({ color: '#fcd34d', roughness: 0.35, metalness: 0.25, emissive: '#78350f', emissiveIntensity: 0.12 }),
    );
    lip.position.set(0, MIRROR_STAND, frameFront + 2.2);
    group.add(lip);

    // Tint + flash overlays over the glass.
    const innerShape = roundedRectShape(glassSpec.x + 3, glassSpec.y + 3, glassSpec.w - 6, glassSpec.h - 6, [136, 136, 23, 23]);
    const overlayGeometry = new THREE.ShapeGeometry(innerShape, 16);
    const tintMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    const tint = new THREE.Mesh(overlayGeometry, tintMaterial);
    tint.position.set(0, MIRROR_STAND, frameFront + 2.8);
    tint.renderOrder = 3;
    group.add(tint);

    const flashMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false });
    const flash = new THREE.Mesh(overlayGeometry, flashMaterial);
    flash.position.set(0, MIRROR_STAND, frameFront + 3.2);
    flash.renderOrder = 4;
    group.add(flash);

    const plusMaterial = new THREE.SpriteMaterial({
      map: makePlusTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    const plus = new THREE.Sprite(plusMaterial);
    plus.scale.set(96, 96, 1);
    plus.position.set(0, MIRROR_STAND + 197, frameFront + 8);
    plus.renderOrder = 5;
    group.add(plus);

    // Halo ring behind the frame edge, lit when the mirror is a target.
    const haloShape = ringShape(
      { x: -180, y: -14, w: 360, h: 362, r: [180, 180, 60, 60] },
      { x: -170, y: -4, w: 340, h: 342, r: [170, 170, 46, 46] },
    );
    const haloMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    const halo = new THREE.Mesh(new THREE.ShapeGeometry(haloShape, 16), haloMaterial);
    halo.position.set(0, MIRROR_STAND, frameFront + 0.4);
    halo.renderOrder = 2;
    group.add(halo);

    // Star finial and shoulder stars.
    const finialGroup = new THREE.Group();
    finialGroup.position.set(0, MIRROR_STAND + MIRROR_FRAME.height + 6, frameFront * 0.3);
    const finialOutline = new THREE.Mesh(
      extrudeCentered(starShape(41, 16), 10, { bevel: 2 }).geometry,
      solid('#92400e'),
    );
    const finialStar = new THREE.Mesh(
      extrudeCentered(starShape(34, 13.5), 16, { bevel: 3 }).geometry,
      new THREE.MeshStandardMaterial({ color: '#fde047', roughness: 0.35, emissive: '#f59e0b', emissiveIntensity: 0.22 }),
    );
    finialGroup.add(finialOutline, finialStar);
    group.add(finialGroup);

    for (const [x, y, rotation] of [[-126, 279, 0.3], [126, 279, 0.9]]) {
      const material = new THREE.SpriteMaterial({ map: starTexture, color: '#fef3c7', transparent: true, opacity: 0.85, depthWrite: false });
      material.rotation = rotation;
      const sparkle = new THREE.Sprite(material);
      sparkle.position.set(x, MIRROR_STAND + y, frameFront + 4);
      sparkle.scale.set(27, 27, 1);
      group.add(sparkle);
    }

    // Carved gold dots down both sides of the frame.
    const dotMaterial = new THREE.MeshBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.75 });
    for (let i = 0; i < 4; i += 1) {
      for (const side of [-1, 1]) {
        const dot = new THREE.Mesh(new THREE.CircleGeometry(5.4, 16), dotMaterial);
        dot.position.set(side * 158, MIRROR_STAND + 233 - i * 42, frameFront + 1);
        group.add(dot);
      }
    }

    // Orbiting sparkles shown while a copy is available or just made.
    const orbitSparkles = [];
    for (let i = 0; i < 5; i += 1) {
      const material = new THREE.SpriteMaterial({ map: starTexture, transparent: true, opacity: 0, depthWrite: false });
      const sparkle = new THREE.Sprite(material);
      sparkle.renderOrder = 6;
      group.add(sparkle);
      orbitSparkles.push(sparkle);
    }

    return {
      group,
      frameFront,
      halo,
      haloMaterial,
      tint,
      tintMaterial,
      flash,
      flashMaterial,
      plus,
      plusMaterial,
      finialGroup,
      orbitSparkles,
    };
  }

  function makeGlassTexture() {
    const scale = 2;
    const W = 280;
    const H = 286;
    const canvas = makeCanvas(W * scale, H * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);

    ctx.save();
    roundedRectPath2D(ctx, 0, 0, W, H, [140, 140, 26, 26]);
    ctx.clip();

    const gradient = ctx.createLinearGradient(0, 0, 0, H);
    gradient.addColorStop(0, '#e0f2fe');
    gradient.addColorStop(0.42, '#a5f3fc');
    gradient.addColorStop(1, '#c4b5fd');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, W, H);

    // Diagonal sheen.
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    for (let i = 0; i < 3; i += 1) {
      const x = -60 + i * 110;
      ctx.beginPath();
      ctx.moveTo(x, H + 10);
      ctx.lineTo(x + 62, H + 10);
      ctx.lineTo(x + 134, -10);
      ctx.lineTo(x + 72, -10);
      ctx.closePath();
      ctx.fill();
    }

    // Soft lower glow.
    const glow = ctx.createLinearGradient(0, H - 130, 0, H);
    glow.addColorStop(0, 'rgba(255,255,255,0)');
    glow.addColorStop(1, 'rgba(255,255,255,0.38)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, H - 130, W, 130);

    // Friendly cluster of magic stars (the glass centre sits at y = 167).
    ctx.save();
    ctx.translate(0, 167 - 30);
    starPath2D(ctx, 0, 0, 48, 18, 4, 0.1);
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    ctx.fill();
    starPath2D(ctx, 0, 0, 34, 12, 4, 0.1);
    ctx.fillStyle = 'rgba(253,224,71,0.9)';
    ctx.fill();
    ctx.restore();

    const twinkles = [
      [-86, -86, 15, 0.2], [92, -64, 12, 1.7], [-70, 52, 11, 2.8], [76, 62, 17, 0.9], [0, -126, 9, 3.5],
    ];
    for (const [sx, sy, size, phase] of twinkles) {
      starPath2D(ctx, sx, sy, size, size * 0.3, 4, phase);
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fill();
    }
    ctx.restore();

    const texture = canvasTexture(canvas);
    texture.anisotropy = 8;
    return texture;
  }

  function makePlusTexture() {
    const canvas = makeCanvas(256, 256);
    const ctx = canvas.getContext('2d');
    ctx.scale(2, 2);
    ctx.translate(64, 64);
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.arc(0, 0, 36, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#fef9c3';
    ctx.fillRect(-5, -20, 10, 40);
    ctx.fillRect(-20, -5, 40, 10);
    return canvasTexture(canvas);
  }

  function updateMirror(frame) {
    const state = frame.mirror ?? {};
    const time = frame.time;
    const reduced = Boolean(frame.reducedMotion);
    const highlight = state.highlight ?? null;
    const flash = clamp(state.flash ?? 0, 0, 1);
    const denied = clamp(state.denied ?? 0, 0, 1);
    const shake = (state.shake ?? 0) * 18;

    mirror.group.position.x = MIRROR.x + shake;

    const haloTarget = highlight === 'copy' ? 0.58 + 0.22 * Math.sin(time * 6) : 0;
    const haloFull = highlight === 'blocked' ? 0.55 + 0.2 * Math.sin(time * 8) : 0;
    const halo = Math.max(haloTarget, haloFull, flash * 0.9, denied * 0.8);
    const haloColor = highlight === 'blocked' || denied > flash ? '#fb923c' : '#fde047';
    mirror.halo.visible = halo > 0.01;
    if (mirror.halo.visible) {
      mirror.haloMaterial.opacity = clamp(halo, 0, 1);
      mirror.haloMaterial.color.set(haloColor);
      const pulse = reduced ? 1 : 1 + 0.014 * Math.sin(time * 6);
      mirror.halo.scale.set(pulse, pulse, 1);
    }

    if (highlight === 'copy') {
      mirror.tint.visible = true;
      mirror.tintMaterial.color.set('#fef08a');
      mirror.tintMaterial.opacity = reduced ? 0.19 : 0.19 + 0.05 * Math.sin(time * 6);
    } else if (highlight === 'blocked' || denied > 0.05) {
      mirror.tint.visible = true;
      mirror.tintMaterial.color.set('#fb923c');
      mirror.tintMaterial.opacity = 0.2 + 0.08 * Math.sin(time * 8);
    } else {
      mirror.tint.visible = false;
    }

    mirror.flash.visible = flash > 0.01;
    if (mirror.flash.visible) mirror.flashMaterial.opacity = 0.9 * flash;

    mirror.plus.visible = highlight === 'copy';
    if (mirror.plus.visible) {
      const pulse = reduced ? 1 : 1 + 0.07 * Math.sin(time * 6);
      mirror.plus.scale.set(96 * pulse, 96 * pulse, 1);
      mirror.plusMaterial.opacity = 0.92;
    }

    mirror.finialGroup.scale.setScalar(reduced ? 1 : 1 + 0.05 * Math.sin(time * 3.2 + 0.8));

    const strength = Math.max(haloTarget, flash);
    const centerY = MIRROR_STAND + 167;
    mirror.orbitSparkles.forEach((sparkle, i) => {
      const show = strength > 0.05;
      sparkle.visible = show;
      if (!show) return;
      const angle = reduced ? i * 1.3 : time * 1.25 + i * 1.256;
      const twinkle = 0.55 + 0.45 * Math.sin(time * 5 + i * 1.7);
      sparkle.position.set(
        Math.cos(angle) * (MIRROR.width / 2 + 30),
        centerY + Math.sin(angle) * (MIRROR.height / 2 - 24),
        mirror.frameFront + 44,
      );
      const size = 30 + (i % 2) * 12;
      sparkle.scale.set(size, size, 1);
      sparkle.material.opacity = clamp(strength * twinkle, 0, 1);
      sparkle.material.color.set(i % 2 ? '#fef08a' : '#ffffff');
      sparkle.material.rotation = angle;
    });
  }

  /* ------------------------- numberlings -------------------------- */

  const numberlingTextures = new Map();
  function numberlingTexture(value) {
    let texture = numberlingTextures.get(value);
    if (texture) return texture;
    const scale = 2;
    const canvas = makeCanvas(128 * scale, 80 * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    const fontPx = NUMBERLING.fontSize;
    ctx.font = `900 ${fontPx}px ${FACE_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = fontPx * 0.16;
    ctx.strokeStyle = 'rgba(255,255,255,0.82)';
    ctx.strokeText(String(value), 64, 41);
    ctx.fillStyle = '#111111';
    ctx.fillText(String(value), 64, 41);
    texture = canvasTexture(canvas);
    texture.anisotropy = 8;
    numberlingTextures.set(value, texture);
    return texture;
  }

  /* ------------------------ selection rings ----------------------- */

  const ringCache = new Map();
  function ringResource(value, color) {
    const key = `${value}:${color}`;
    let resource = ringCache.get(key);
    if (resource) return resource;
    const layout = layoutFor(value);
    const hw = layout.width / 2;
    const hh = layout.height / 2;
    const expand = 17;
    const pad = 40;
    const canvas = makeCanvas(layout.width + pad * 2, layout.height + pad * 2);
    const ctx = canvas.getContext('2d');
    ctx.translate(layout.width / 2 + pad, layout.height / 2 + pad);
    ctx.lineJoin = 'round';
    const radius = Math.min(40, Math.min(hw, hh) + 14);
    roundedRectPath2D(ctx, -(hw + expand), -(hh + expand), (hw + expand) * 2, (hh + expand) * 2, radius);
    ctx.strokeStyle = rgba(color, 0.2);
    ctx.lineWidth = 20;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 7;
    ctx.stroke();
    resource = {
      geometry: new THREE.PlaneGeometry(layout.width + pad * 2, layout.height + pad * 2),
      material: new THREE.MeshBasicMaterial({ map: canvasTexture(canvas), transparent: true, depthWrite: false }),
    };
    ringCache.set(key, resource);
    return resource;
  }

  /* --------------------------- blocks ----------------------------- */

  const views = new Map();

  function createBlockView(block) {
    const layout = layoutFor(block.value);
    const group = new THREE.Group();
    const halfW = layout.width / 2;
    const base = layout.color;
    const growth = Math.min(4, Math.max(0, halfW / CELL - 1));
    const S = SCENE3D.cellSize;
    const T = SCENE3D.thickness;
    const topY = bodyHeight(layout);
    const seed = hashText(block.id ?? String(block.value));

    // Feet: two little dark oval shoes poking out in front of the bottom row.
    const footRx = CELL * (0.185 + 0.014 * growth);
    const footRy = CELL * (0.1 + 0.007 * growth);
    const footSpread = Math.min(halfW * 0.56, CELL * (1.45 + 0.35 * growth));
    for (const side of [-1, 1]) {
      const foot = new THREE.Mesh(sphereGeometry, solid('#3f3a52'));
      foot.scale.set(footRx, footRy, footRx * 0.95);
      foot.position.set(side * footSpread, footRy * 0.9, T / 2 + footRx * 0.2);
      foot.castShadow = true;
      group.add(foot);
    }

    // Arms: a tilted capsule per side with a round hand at the tip.
    const armY = SCENE3D.feetLift + layout.height * (1 - 0.58);
    const reach = CELL * (0.29 + 0.12 * growth);
    const rise = CELL * (0.19 + 0.05 * growth) * 0.7;
    const armThickness = CELL * 0.07;
    for (const side of [-1, 1]) {
      const sx = side * halfW * 0.9;
      const sy = armY;
      const ex = side * (halfW + reach);
      const ey = armY - rise;
      const dx = ex - sx;
      const dy = ey - sy;
      const length = Math.hypot(dx, dy) || 1;
      const arm = new THREE.Mesh(armGeometry, solid(shade(base, -0.36)));
      arm.position.set((sx + ex) / 2, (sy + ey) / 2, 0);
      arm.scale.set(armThickness, (length + armThickness * 2) / 4, armThickness);
      arm.quaternion.setFromUnitVectors(UP, new THREE.Vector3(dx / length, dy / length, 0));
      arm.castShadow = true;
      group.add(arm);

      const handRadius = CELL * (0.115 + 0.02 * growth);
      const hand = new THREE.Mesh(sphereGeometry, solid(shade(base, 0.08)));
      hand.scale.set(handRadius, handRadius, handRadius * 0.8);
      hand.position.set(ex, ey, 0);
      hand.castShadow = true;
      group.add(hand);
    }

    // Body: one rounded cube per cell, with a slightly larger outline cube
    // behind the fill when the cell has an outline colour.
    for (const cell of layout.cells) {
      const x = (cell.x - layout.cols / 2 + 0.5) * CELL;
      const y = cellHeight(layout, cell);
      if (cell.outline) {
        const outer = new THREE.Mesh(unitBox, solid(cell.outline));
        outer.scale.set(S, S, T);
        outer.position.set(x, y, 0);
        outer.castShadow = true;
        outer.receiveShadow = true;
        const inner = new THREE.Mesh(unitBox, solid(cell.fill));
        const edge = S * 0.055;
        inner.scale.set(S - edge * 2, S - edge * 2, T + 8);
        inner.position.set(x, y, 0);
        inner.castShadow = true;
        group.add(outer, inner);
      } else {
        const cube = new THREE.Mesh(unitBox, solid(cell.fill));
        cube.scale.set(S, S, T);
        cube.position.set(x, y, 0);
        cube.castShadow = true;
        cube.receiveShadow = true;
        group.add(cube);
      }
    }

    // Face: drawn by the shared 2D face artwork onto a transparent texture plane.
    const faceCanvas = makeCanvas(layout.width, layout.height);
    const faceCtx = faceCanvas.getContext('2d');
    const faceTexture = canvasTexture(faceCanvas);
    const faceMaterial = new THREE.MeshBasicMaterial({
      map: faceTexture,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    // Outlined cells have their fill cube protruding 4 units past the body
    // front, so the face plane floats just in front of that.
    const faceZ = T / 2 + 5;
    const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(layout.width, layout.height), faceMaterial);
    facePlane.position.set(0, SCENE3D.feetLift + layout.height / 2, faceZ);
    facePlane.renderOrder = 2;
    group.add(facePlane);

    // Floating black numberling.
    const numberMaterial = new THREE.SpriteMaterial({
      map: numberlingTexture(block.value),
      transparent: true,
      depthWrite: false,
      toneMapped: false,
    });
    const numSprite = new THREE.Sprite(numberMaterial);
    numSprite.scale.set(128, 80, 1);
    numSprite.position.set(0, topY + NUMBERLING.fontSize * NUMBERLING.lift + 4, 0);
    numSprite.renderOrder = 4;
    group.add(numSprite);

    // Selection / merge-target frame, shown on demand. Its geometry and
    // material are swapped to the shared cached ring for this value/colour.
    const ringBaseGeometry = new THREE.PlaneGeometry(1, 1);
    const ringHiddenMaterial = new THREE.MeshBasicMaterial({ visible: false });
    const ring = new THREE.Mesh(ringBaseGeometry, ringHiddenMaterial);
    ring.position.set(0, SCENE3D.feetLift + layout.height / 2, faceZ + 1.2);
    ring.renderOrder = 3;
    ring.visible = false;
    group.add(ring);

    // Celebration sparkles for One Hundred.
    let celebrate = null;
    if (block.value === MAX_TOTAL) {
      const makeSparkle = (side) => {
        const material = new THREE.SpriteMaterial({ map: starTexture, color: '#fde047', transparent: true, depthWrite: false, opacity: 0.95 });
        const sprite = new THREE.Sprite(material);
        sprite.scale.set(54, 54, 1);
        sprite.position.set(side * (halfW - CELL * 0.7), topY + CELL * 0.5, T / 2 + 8);
        sprite.visible = false;
        sprite.renderOrder = 5;
        group.add(sprite);
        return sprite;
      };
      const left = makeSparkle(-1);
      const right = makeSparkle(1);
      celebrate = { left, right, baseY: topY + CELL * 0.5 };
    }

    scene.add(group);
    return {
      id: block.id,
      value: block.value,
      layout,
      seed,
      group,
      topY,
      faceCanvas,
      faceCtx,
      faceTexture,
      faceMaterial,
      faceKey: '',
      numSprite,
      numberMaterial,
      ring,
      ringBaseGeometry,
      ringHiddenMaterial,
      celebrate,
    };
  }

  function disposeBlockView(view) {
    scene.remove(view.group);
    view.faceTexture.dispose();
    view.faceMaterial.dispose();
    view.numberMaterial.dispose();
    view.ringBaseGeometry.dispose();
    view.ringHiddenMaterial.dispose();
    if (view.celebrate) {
      view.celebrate.left.material.dispose();
      view.celebrate.right.material.dispose();
    }
  }

  function updateBlocks(frame) {
    const time = frame.time;
    const reducedMotion = Boolean(frame.reducedMotion);
    const draggedId = frame.drag?.blockId ?? null;
    const mergeTargetId = frame.drag?.mergeTargetId ?? null;

    const copyOverrides = new Map();
    if (frame.fx?.type === 'copy') {
      const t = clamp(frame.fx.t, 0, 1);
      for (const item of frame.fx.items) {
        const span = Math.max(0.05, 1 - item.delay);
        const p = clamp((t - item.delay) / span, 0, 1);
        if (p <= 0) continue;
        const eased = easeInOutCubic(p);
        const startScale = item.startScale ?? 1;
        copyOverrides.set(item.block.id, {
          x: item.from.x + (item.to.x - item.from.x) * eased,
          y: item.from.y + (item.to.y - item.from.y) * eased,
          lift: reducedMotion ? 0 : Math.sin(Math.PI * eased) * CELL * 0.95,
          scale: (startScale + (1 - startScale) * easeOutCubic(p)) * (item.scaleMul ?? 1),
          alpha: Math.min(1, p * 5) * (item.alpha ?? 1),
        });
      }
    }

    const seen = new Set();

    for (const block of frame.blocks) {
      seen.add(block.id);
      let view = views.get(block.id);
      if (!view || view.value !== block.value) {
        if (view) disposeBlockView(view);
        view = createBlockView(block);
        views.set(block.id, view);
      }

      const override = copyOverrides.get(block.id) ?? null;
      const hidden = frame.hiddenIds?.has(block.id) ?? false;
      if (hidden && !override) {
        view.group.visible = false;
        continue;
      }
      if (override && override.alpha <= 0.05) {
        view.group.visible = false;
        continue;
      }
      view.group.visible = true;

      const isDragged = draggedId === block.id && !override;
      const isTarget = mergeTargetId === block.id && !override && !isDragged;
      let happy = false;
      let surprised = false;

      if (override) {
        view.group.position.set(override.x, override.lift, override.y);
        view.group.scale.setScalar(override.scale);
      } else {
        let scale = 1;
        if (block.popStart != null) {
          const age = (time * 1000 - block.popStart) / 1000;
          if (age >= 0 && age < 0.36 && !reducedMotion) {
            scale *= 1 + Math.sin(Math.PI * (age / 0.36)) * 0.07;
          }
          happy = age >= 0 && age < 0.6;
        }
        if (isTarget) scale *= 1.035;
        if (isDragged) scale *= 1.055;
        view.group.position.set(block.x, isDragged ? SCENE3D.dragLift : 0, block.y);
        view.group.scale.setScalar(scale);
        surprised = isDragged;
      }

      // Redraw the face texture only when its expression changed or a blink
      // frame is due.
      const openness = faceOpenness(time, view.seed, happy, surprised);
      const faceKey = `${happy ? 1 : 0}${surprised ? 1 : 0}:${openness.toFixed(3)}`;
      if (faceKey !== view.faceKey) {
        view.faceKey = faceKey;
        const ctx = view.faceCtx;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, view.faceCanvas.width, view.faceCanvas.height);
        drawFaceLayer(ctx, view.layout, { seed: view.seed, happy, surprised }, time);
        view.faceTexture.needsUpdate = true;
      }

      const showNumerals = frame.numerals !== false;
      view.numSprite.visible = showNumerals;
      if (showNumerals) {
        const phase = ((view.seed % 1000) / 1000) * TAU;
        const bob = reducedMotion ? 0 : Math.sin(time * 2.4 + phase) * NUMBERLING.bob;
        view.numSprite.position.y = view.topY + NUMBERLING.fontSize * NUMBERLING.lift + 4 + bob;
      }

      const showRing = !override && (frame.selectedId === block.id || isTarget);
      view.ring.visible = showRing;
      if (showRing) {
        const resource = ringResource(block.value, isTarget ? '#0d9488' : '#f59e0b');
        view.ring.geometry = resource.geometry;
        view.ring.material = resource.material;
        const pulse = 1 + 0.025 * Math.sin(time * 7);
        view.ring.scale.set(pulse, pulse, 1);
      }

      if (view.celebrate) {
        const show = Boolean(frame.celebrateHundred) && !override && block.value === MAX_TOTAL;
        view.celebrate.left.visible = show;
        view.celebrate.right.visible = show;
        if (show) {
          const bob = Math.sin(time * 5) * 6;
          view.celebrate.left.position.y = view.celebrate.baseY + bob;
          view.celebrate.right.position.y = view.celebrate.baseY - bob;
        }
      }
    }

    for (const [id, view] of views) {
      if (!seen.has(id)) {
        disposeBlockView(view);
        views.delete(id);
      }
    }
  }

  /* ----------------------- reflow animations ---------------------- */

  const fxPool = [];
  function fxSlot(index) {
    let slot = fxPool[index];
    if (!slot) {
      const group = new THREE.Group();
      const outer = new THREE.Mesh(unitBox, solid('#ffffff'));
      const inner = new THREE.Mesh(unitBox, solid('#ffffff'));
      outer.castShadow = true;
      inner.castShadow = true;
      group.add(outer, inner);
      scene.add(group);
      slot = { group, outer, inner };
      fxPool[index] = slot;
    }
    return slot;
  }

  function updateFx(frame) {
    const cells = frame.fx?.type === 'reflow' ? frame.fx.cells : [];
    for (let i = 0; i < fxPool.length; i += 1) {
      if (i >= cells.length) fxPool[i].group.visible = false;
    }
    if (cells.length === 0) return;

    const t = clamp(frame.fx.t, 0, 1);
    const eased = easeInOutCubic(t);
    const lift = frame.reducedMotion ? 0 : Math.sin(Math.PI * eased) * CELL * 0.42;
    const size = SCENE3D.cellSize * (0.88 + 0.12 * eased);
    const T = SCENE3D.thickness;

    cells.forEach((cell, index) => {
      const slot = fxSlot(index);
      slot.group.visible = true;
      const from = cell.from;
      const to = cell.to;
      slot.group.position.set(
        from.x + (to.x - from.x) * eased,
        (from.h ?? 0) + ((to.h ?? 0) - (from.h ?? 0)) * eased + lift,
        from.y + (to.y - from.y) * eased,
      );
      slot.outer.scale.set(size, size, T);
      if (cell.outline) {
        slot.outer.material = solid(cell.outline);
        slot.inner.visible = true;
        slot.inner.material = solid(cell.fill);
        slot.inner.scale.set(size * 0.89, size * 0.89, T + 8);
      } else {
        slot.outer.material = solid(cell.fill);
        slot.inner.visible = false;
      }
    });
  }

  /* --------------------------- particles -------------------------- */

  const particlePool = [];
  function particleSprite(index) {
    let sprite = particlePool[index];
    if (!sprite) {
      const material = new THREE.SpriteMaterial({ map: dotTexture, transparent: true, depthWrite: false, toneMapped: false });
      sprite = new THREE.Sprite(material);
      sprite.renderOrder = 7;
      scene.add(sprite);
      particlePool[index] = sprite;
    }
    return sprite;
  }

  function updateParticles(frame) {
    const list = frame.particles;
    for (let i = 0; i < particlePool.length; i += 1) {
      if (i >= list.length || list[i].life <= 0) particlePool[i].visible = false;
    }
    if (list.length === 0) return;

    list.forEach((particle, index) => {
      if (particle.life <= 0) return;
      const sprite = particleSprite(index);
      sprite.visible = true;
      const ratio = clamp(particle.life / particle.maxLife, 0, 1);
      const material = sprite.material;
      material.color.set(particle.color);
      material.opacity = particle.kind === 'confetti'
        ? Math.min(1, ratio * 1.8)
        : Math.min(1, ratio * 2.2);
      sprite.position.set(particle.x, particle.h ?? 160, particle.y);

      if (particle.kind === 'star') {
        material.map = starTexture;
        material.rotation = particle.rot;
        const radius = particle.size * (0.55 + 0.45 * ratio);
        sprite.scale.set(radius * 2, radius * 2, 1);
      } else if (particle.kind === 'dot') {
        material.map = dotTexture;
        material.rotation = 0;
        const radius = Math.max(0.2, particle.size * ratio);
        sprite.scale.set(radius * 2, radius * 2, 1);
      } else {
        material.map = confettiTexture;
        material.rotation = particle.rot;
        const flutter = frame.reducedMotion ? 1 : 0.55 + 0.45 * Math.cos(particle.wobble ?? particle.rot);
        sprite.scale.set(particle.w, Math.max(0.5, particle.h * flutter), 1);
      }
    });
  }

  /* ---------------------------- hint ------------------------------ */

  const hint = buildHint();
  scene.add(hint.group);

  function buildHint() {
    const group = new THREE.Group();
    const dotMaterial = new THREE.MeshBasicMaterial({ color: '#7c3aed', transparent: true, opacity: 0, depthWrite: false });
    const dotGeometry = new THREE.SphereGeometry(7.5, 12, 10);
    const dots = [];
    for (let i = 0; i < 10; i += 1) {
      const dot = new THREE.Mesh(dotGeometry, dotMaterial);
      group.add(dot);
      dots.push(dot);
    }
    const arrowMaterial = new THREE.MeshBasicMaterial({ color: '#7c3aed', transparent: true, opacity: 0, depthWrite: false });
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(15, 28, 14), arrowMaterial);
    group.add(arrow);
    const starMaterial = new THREE.SpriteMaterial({ map: starTexture, color: '#fbbf24', transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const star = new THREE.Sprite(starMaterial);
    star.scale.set(46, 46, 1);
    group.add(star);
    group.visible = false;
    return { group, dots, dotMaterial, arrow, arrowMaterial, star, starMaterial };
  }

  function updateHint(frame) {
    const alpha = clamp(frame.hintAlpha ?? 0, 0, 1);
    const show = alpha > 0.01;
    hint.group.visible = show;
    if (!show) return;
    const block = frame.blocks.find((item) => item.value === 1) ?? frame.blocks[0];
    if (!block) {
      hint.group.visible = false;
      return;
    }
    const layout = layoutFor(block.value);
    const reduced = Boolean(frame.reducedMotion);
    const time = frame.time;

    const start = new THREE.Vector3(block.x, bodyHeight(layout) + 66, block.y);
    const end = new THREE.Vector3(MIRROR.x, MIRROR_STAND + 58, MIRROR.y + 56);
    const control = new THREE.Vector3(
      start.x + Math.sign(end.x - start.x || 1) * 130,
      Math.max(start.y, 420) + 110,
      (start.z + end.z) / 2 - 40,
    );
    const at = (t) => new THREE.Vector3()
      .copy(start).multiplyScalar((1 - t) * (1 - t))
      .addScaledVector(control, 2 * (1 - t) * t)
      .addScaledVector(end, t * t);
    const tangent = (t) => new THREE.Vector3()
      .copy(control).sub(start).multiplyScalar(2 * (1 - t))
      .addScaledVector(new THREE.Vector3().copy(end).sub(control), 2 * t)
      .normalize();

    const phase = reduced ? 0 : (time * 0.22) % 1;
    hint.dots.forEach((dot, i) => {
      const t = 0.1 + ((i + phase) / hint.dots.length) * 0.74;
      dot.position.copy(at(t));
    });
    hint.arrow.position.copy(at(0.93));
    hint.arrow.quaternion.setFromUnitVectors(UP, tangent(0.93));

    const pulse = reduced ? 1 : 0.86 + 0.14 * Math.sin(time * 4);
    hint.star.position.copy(at(0.16));
    hint.star.position.y += 34;
    hint.star.scale.set(46 * pulse, 46 * pulse, 1);
    hint.starMaterial.rotation = reduced ? 0 : time * 0.5;

    hint.dotMaterial.opacity = alpha;
    hint.arrowMaterial.opacity = alpha;
    hint.starMaterial.opacity = alpha * 0.95;
  }

  /* ------------------------- frame entry -------------------------- */

  function syncViewport(viewport, cam3d) {
    const width = Math.max(1, viewport.width);
    const height = Math.max(1, viewport.height);
    const dpr = Math.min(2, Math.max(1, viewport.dpr || 1));
    if (width !== lastWidth || height !== lastHeight || dpr !== lastDpr) {
      lastWidth = width;
      lastHeight = height;
      lastDpr = dpr;
      renderer.setPixelRatio(dpr);
      renderer.setSize(width, height, false);
    }
    camera.fov = cam3d.fovDeg;
    camera.aspect = width / height;
    camera.near = cam3d.near;
    camera.far = cam3d.far;
    camera.position.set(cam3d.position.x, cam3d.position.y, cam3d.position.z);
    camera.up.set(0, 1, 0);
    camera.lookAt(cam3d.target.x, cam3d.target.y, cam3d.target.z);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  function render(frame) {
    if (!frame.camera) return;
    syncViewport(frame.viewport, frame.camera);
    updateMirror(frame);
    updateHint(frame);
    updateBlocks(frame);
    updateFx(frame);
    updateParticles(frame);
    renderer.render(scene, camera);
  }

  function dispose() {
    for (const view of views.values()) disposeBlockView(view);
    views.clear();
    renderer.dispose();
  }

  return { render, dispose };
}
