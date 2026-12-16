// ============================================================================
// A2 Experiment 3 — ECHO OF ERASURE (Official Mode 1 · Framework v1.0)
// ============================================================================
// SCENE HANDOFF (DUALITY_Animation_Framework_v1.md — Section 14):
//   SCENE NAME: Echo of Erasure (Creation & Displacement · SDG 8)
//   OWNER: Doan Nguyen Ngoc Khanh (s4135658) — Group HelloWorld
//   CONCEPT / USER TAKEAWAY:
//     Pulling a slice out of the monolith = DISPLACEMENT (carves a dark void).
//     Bringing displaced pieces together (or to an empty void) = CREATION
//     (triggers synthesis ripples, return pulse, and blooming concentric cores).
//   ASSETS INTEGRATED (14 native lossless vector-exported Figma Orbs):
//     - Procedural 2048x2048 Generative Monolith dynamically assembled from all
//       14 Figma Orbs on every load / [R] reset (unique every generation).
//     - Real circular cutouts via img.get() + shuffled Figma Orb rebirth cores.
//   INPUT: hover / drag (pull out = Displacement; bring together = Creation) /
//          touch / key [R] (generate new Mode 1 variation)
//   SHARED TOKENS USED:
//     entry 720ms / reveal 480ms / morph 960ms / feedback 160ms / state 240ms
//     stagger 80ms (max 240ms) / ease-enter / ease-standard / ease-exit
//     mouse tau 110ms / background tau 180ms / speed tau 160ms (cap 2 norm/s)
//     breathing 12s (+-1.5%) / ambient rotation 15 deg/s / drift 8..12 px/s
//     noise 160px/unit @ 0.12 units/s (seed 2026, detail 3, 0.5)
//     background #080808 / palette #202020-#3A3A3A-#707070-#B8B8B8-#D6D6D6
//     grain static 256x256 CSS px (512px HiDPI) opacity 0.03 (1 layer) /
//     stroke 1px (whisper-thin ripples 0.4-0.62px) / shadow none / shake 0px /
//     total secondary displacement budget <= 32 CSS px
//   DR. RENICK BELL (12-week-p5js) TECHNIQUES:
//     loadImage() async, createGraphics() offscreen buffer, img.get() real
//     circular cutout carving, Point[] smoothed hand traces, 20-frame Moving
//     Average (processArray/sum/mean), filter/map/forEach/buildArray/pick,
//     Golden-Ratio stochastic sampling, % periodic pulses along traces.
// ============================================================================

const DU = {
  PRESS_MS: 120,
  FEEDBACK_MS: 160,
  STATE_MS: 240,
  REVEAL_MS: 480,
  ARTWORK_MS: 720,
  MORPH_MS: 960,
  STAGGER_MS: 80,
  MAX_STAGGER_MS: 240,

  TAU_FG_MS: 110,
  TAU_BG_MS: 180,
  TAU_SPEED_MS: 160,

  FLOW_IDLE_PX_S: 8,
  FLOW_TENSION_PX_S: 12,
  ROT_DEG_S: 15,
  BREATH_CYCLE_S: 12,
  BREATH_SCALE_AMP: 0.015, // +-1.5% max

  SPEED_CAP_NORM_S: 2.0,
  PARALLAX_FG_MAX: 24,
  PARALLAX_BG_MAX: 8,
  TILT_MAX_RAD: (2 * Math.PI) / 180, // +-2 deg max
  NOISE_SCALE_PX: 160,
  NOISE_TIME_RATE: 0.12,
  NOISE_AMP_IDLE: 3,
  NOISE_AMP_ACTIVE: 6,
  NOISE_SEED: 2026,
  SECONDARY_BUDGET_PX: 32,

  STROKE_PX: 1.0,
  STROKE_ACTIVE_PX: 1.5,
  BG_RGB: [8, 8, 8],      // #080808
  DARK: 0x20 / 255,       // #202020
  SHADE: 0x3a / 255,      // #3A3A3A
  MID: 0x70 / 255,        // #707070
  LIGHT: 0xb8 / 255,      // #B8B8B8
  HIGHLIGHT: 0xd6 / 255,  // #D6D6D6
  LIGHT_ANGLE_TOP_LEFT: (-3 * Math.PI) / 4,
};

const PHI = 1.61803398875;
const INV_PHI_2 = 1 / (PHI * PHI); // 0.382
const SPEED_WINDOW = 20;
const MAX_PIECES = 8;
const MONOLITH_RADIUS_RATIO = 0.83; // Fixed size — never changes across reloads or breathing!
const INTRO_CARVE_DELAY_MS = 2200;
const AUTO_DISPLACE_SEC = 14.0;

const UNIT_RING_64 = Array.from({ length: 65 }, (_, i) => {
  let a = (i / 64) * Math.PI * 2;
  return [Math.cos(a), Math.sin(a)];
});

let rScale = 300;
let canHover = window.matchMedia("(hover: hover)").matches;
const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion = reducedMotionQuery.matches;
reducedMotionQuery.addEventListener("change", (ev) => {
  reducedMotion = ev.matches;
});

function getNarrowScale() {
  return windowWidth < 768 ? 0.6 : 1.0;
}

function updateDesignScale() {
  let minDim = Math.min(windowWidth, windowHeight);
  rScale = Math.max(80, (minDim - 96) * 0.44);
}

// ----------------------------------------------------------------------------
// Framework Math & Functional Helpers (12-week-p5js + Framework Section 12)
// ----------------------------------------------------------------------------
function clampRange(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function clamp01(x) {
  return clampRange(x, 0, 1);
}

function damp(current, target, dtSeconds, tauMs = DU.TAU_FG_MS) {
  let dt = Math.max(0, dtSeconds);
  let tau = Math.max(tauMs / 1000, 0.000001);
  return target + (current - target) * Math.exp(-dt / tau);
}

function clampVector(x, y, maxLength) {
  let len = Math.hypot(x, y);
  if (len === 0 || len <= maxLength) return { x, y };
  let s = maxLength / len;
  return { x: x * s, y: y * s };
}

function cubicBezierProgress(progress, x1, y1, x2, y2) {
  let p = clamp01(progress);
  if (p === 0 || p === 1) return p;

  function axis(t, a, b) {
    let r = 1 - t;
    return 3 * r * r * t * a + 3 * r * t * t * b + t * t * t;
  }

  let low = 0;
  let high = 1;
  for (let i = 0; i < 24; i += 1) {
    let mid = (low + high) * 0.5;
    if (axis(mid, x1, x2) < p) low = mid;
    else high = mid;
  }
  return axis((low + high) * 0.5, y1, y2);
}

function easeEnter(p) {
  return cubicBezierProgress(p, 0.22, 1, 0.36, 1);
}

function easeStandard(p) {
  return cubicBezierProgress(p, 0.4, 0, 0.2, 1);
}

function easeExit(p) {
  return cubicBezierProgress(p, 0.4, 0, 1, 1);
}

function buildArray(count, builderFn) {
  let arr = [];
  for (let i = 0; i < count; i++) arr.push(builderFn(i));
  return arr;
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function randRange(a, b) {
  return a + Math.random() * (b - a);
}

function processArray(arr, newVal, maxLen) {
  arr.push(newVal);
  while (arr.length > maxLen) arr.shift();
  return arr;
}

function sum(arr) {
  return arr.reduce((acc, v) => acc + v, 0);
}

function mean(arr) {
  return arr.length > 0 ? sum(arr) / arr.length : 0;
}

function organicOffset(xCssPx, yCssPx, activeSec, amplitudePx, sceneOffset = 200) {
  if (reducedMotion || amplitudePx <= 0.01) return { x: 0, y: 0 };
  let sx = xCssPx / DU.NOISE_SCALE_PX + sceneOffset;
  let sy = yCssPx / DU.NOISE_SCALE_PX;
  let nt = activeSec * DU.NOISE_TIME_RATE;

  let nx = 2 * noise(sx, sy, nt) - 1;
  let ny = 2 * noise(sx + 37, sy + 61, nt) - 1;
  let unit = clampVector(nx, ny, 1);
  return { x: unit.x * amplitudePx, y: unit.y * amplitudePx };
}

function initStaticGrainLayer() {
  let el = document.getElementById("du-grain");
  if (!el) return;
  // Synchronized DUALITY Tactile Stipple Grain (256x256 @ 320px tile, overlay blend)
  let tilePx = 256;
  let tile = document.createElement("canvas");
  tile.width = tilePx;
  tile.height = tilePx;
  let ctx = tile.getContext("2d");
  let img = ctx.createImageData(tilePx, tilePx);
  let data = img.data;
  let seed = DU.NOISE_SEED;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    let r1 = (seed >>> 16) / 65535;
    seed = (seed * 1664525 + 1013904223) >>> 0;
    let r2 = (seed >>> 16) / 65535;
    // Crisp high-contrast monochrome stipple (preserves deep #080808 black under overlay!)
    let v;
    if (r1 < 0.44) {
      v = Math.round(16 + r2 * 64);
    } else if (r1 > 0.56) {
      v = Math.round(176 + r2 * 79);
    } else {
      v = Math.round(108 + r2 * 40);
    }
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
    data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  el.style.backgroundImage = "url(" + tile.toDataURL("image/png") + ")";
}

// ----------------------------------------------------------------------------
// Point Class & Smoothed Trace Helpers (Dr. Renick Week 06 + Moving Average)
// ----------------------------------------------------------------------------
class Point {
  constructor(x, y) {
    this.x = x;
    this.y = y;
  }
}

function smoothPointPath(rawPoints, radius = 2) {
  if (rawPoints.length <= 2) return rawPoints.slice();
  return rawPoints.map((pt, idx) => {
    if (idx === 0 || idx === rawPoints.length - 1) return new Point(pt.x, pt.y);
    let xs = [];
    let ys = [];
    for (let k = -radius; k <= radius; k++) {
      let j = clampRange(idx + k, 0, rawPoints.length - 1);
      xs.push(rawPoints[j].x);
      ys.push(rawPoints[j].y);
    }
    return new Point(mean(xs), mean(ys));
  });
}

function samplePolyline(points, u) {
  if (!points || points.length === 0) return new Point(0, 0);
  if (points.length === 1) return points[0];
  let scaled = clamp01(u) * (points.length - 1);
  let i0 = Math.floor(scaled);
  let i1 = Math.min(points.length - 1, i0 + 1);
  let frac = scaled - i0;
  return new Point(
    points[i0].x + (points[i1].x - points[i0].x) * frac,
    points[i0].y + (points[i1].y - points[i0].y) * frac
  );
}

function clampVoidInsideMonolith(pt, rad, monolithRadiusRatio) {
  // Strictly contain the full circular cut inside the monolith perimeter (d + r <= R, like Image 2!)
  let maxVoidD = Math.max(0.01, monolithRadiusRatio - rad - 0.008);
  let d = Math.hypot(pt.x, pt.y);
  if (d > maxVoidD && d > 0.0001) {
    return new Point((pt.x / d) * maxVoidD, (pt.y / d) * maxVoidD);
  }
  return new Point(pt.x, pt.y);
}

function sampleGoldenVoidPoint(existingPieces, preferredAngle, rad = 0.18, monolithRadiusRatio = 0.74) {
  let maxVoidD = Math.max(0.02, monolithRadiusRatio - rad - 0.01);
  let bestPt = clampVoidInsideMonolith(
    new Point(Math.cos(preferredAngle) * maxVoidD * 0.65, Math.sin(preferredAngle) * maxVoidD * 0.65),
    rad,
    monolithRadiusRatio
  );
  let bestScore = -999;

  for (let trial = 0; trial < 36; trial++) {
    let ang = preferredAngle + randRange(-Math.PI, Math.PI);
    // Favor clean tangent/near-rim nesting inside the monolith just like packed architectural craters
    let r = randRange(maxVoidD * 0.25, maxVoidD * 0.98);
    let cand = new Point(Math.cos(ang) * r, Math.sin(ang) * r);

    let worstOverlap = 0;
    let minClearance = 1.0;
    existingPieces.forEach((pc) => {
      if (pc.exiting) return;
      let d = Math.hypot(cand.x - pc.voidPos.x, cand.y - pc.voidPos.y);
      let clearance = d - (rad + pc.voidRadiusRatio);
      if (clearance < 0) worstOverlap = Math.min(worstOverlap, clearance);
      if (clearance < minClearance) minClearance = clearance;
    });

    // Strongly reward non-overlapping circular cuts strictly inside the monolith!
    let rimFit = 1.0 - Math.abs(r - maxVoidD * 0.84) * 1.1;
    let score = worstOverlap * 8.0 + Math.min(minClearance, 0.22) * 2.2 + rimFit * 0.45;
    if (score > bestScore) {
      bestScore = score;
      bestPt = cand;
    }
  }
  return clampVoidInsideMonolith(bestPt, rad, monolithRadiusRatio);
}

function clampToSafeNorm(nx, ny, radiusRatio) {
  let padPx = 40;
  let maxX = Math.max(0.55, (width * 0.5 - padPx) / Math.max(1, rScale) - radiusRatio);
  let maxY = Math.max(0.45, (height * 0.5 - padPx) / Math.max(1, rScale) - radiusRatio);
  return new Point(clampRange(nx, -maxX, maxX), clampRange(ny, -maxY, maxY));
}

// ----------------------------------------------------------------------------
// FIGMA ASSET ENGINE:
// 1. Generative Monolith Collage (Mode 1) built dynamically from ALL 11 Figma Orbs
// 2. Real Circular Cutout Carving via img.get() (Dr. Renick p5js-photos!)
// ----------------------------------------------------------------------------
let orbDeck = [];

function nextFigmaOrbIndex(totalOrbs) {
  if (totalOrbs <= 0) return 0;
  if (orbDeck.length === 0) {
    // Shuffled deck guarantees ALL 14 orbs rotate evenly without starving any asset!
    orbDeck = buildArray(totalOrbs, (i) => i);
    for (let i = orbDeck.length - 1; i > 0; i--) {
      let j = Math.floor(Math.random() * (i + 1));
      let tmp = orbDeck[i];
      orbDeck[i] = orbDeck[j];
      orbDeck[j] = tmp;
    }
  }
  return orbDeck.pop();
}

// Dramatic Frame 6-inspired Scale-Contrast Deck (~3.8x - 4.2x ratio across Tiny / Medium / Large)
// Guarantees consecutive carved pieces ALWAYS contrast boldly in scale instead of looking uniform.
let scaleDeck = [];
const SMALL_ORB_POOL = [2, 4, 6, 9, 10];       // Spherical radial jewel/pearl Figma orbs
const LARGE_ORB_POOL = [0, 7, 8, 11, 12, 13];  // Sweeping architectural angular Figma orbs

function nextScaleProfile(forcedTier = null) {
  let tier = forcedTier;
  if (!tier) {
    if (scaleDeck.length === 0) {
      // Exact 70% LARGE+MEDIUM (3 LARGE + 4 MEDIUM) / 30% SMALL (3 SMALL accent)
      scaleDeck = [
        "LARGE", "MEDIUM", "LARGE", "MEDIUM", "SMALL",
        "LARGE", "MEDIUM", "SMALL", "MEDIUM", "SMALL",
      ];
      for (let i = scaleDeck.length - 1; i > 0; i--) {
        let j = Math.floor(Math.random() * (i + 1));
        let tmp = scaleDeck[i];
        scaleDeck[i] = scaleDeck[j];
        scaleDeck[j] = tmp;
      }
      // Prevent back-to-back SMALL pulls so tiny pieces always appear as contrast accents!
      for (let i = 1; i < scaleDeck.length; i++) {
        if (scaleDeck[i] === "SMALL" && scaleDeck[i - 1] === "SMALL") {
          let swapIdx = scaleDeck.findIndex((t, idx) => t !== "SMALL" && Math.abs(idx - i) > 1);
          if (swapIdx !== -1) {
            let tmp = scaleDeck[i];
            scaleDeck[i] = scaleDeck[swapIdx];
            scaleDeck[swapIdx] = tmp;
          }
        }
      }
    }
    tier = scaleDeck.pop();
  }

  // Strict 1:1 size match (voidRadius === satRadius) so every cutout matches its flying piece exactly!
  if (tier === "SMALL") {
    let rad = randRange(0.095, 0.128);
    return {
      tier,
      satRadius: rad,
      voidRadius: rad,
      preferCutout: false,
      orbPool: SMALL_ORB_POOL,
    };
  }
  if (tier === "LARGE") {
    let rad = randRange(0.255, 0.315);
    return {
      tier,
      satRadius: rad,
      voidRadius: rad,
      preferCutout: Math.random() < 0.48,
      orbPool: LARGE_ORB_POOL,
    };
  }
  let rad = randRange(0.175, 0.220);
  return {
    tier: "MEDIUM",
    satRadius: rad,
    voidRadius: rad,
    preferCutout: Math.random() < 0.65,
    orbPool: null,
  };
}

// Exact Optical DNA of all 14 native Figma Orbs (sampled directly from user's Figma Kit!)
// Rendered analytically on the GPU at INFINITE VECTOR RESOLUTION with sub-LSB dithering (0 banding, 0 pixelation!)
// type: 0 = Angular conic sweep | 1 = Linear gradient | 2 = Concentric radial | 3 = 3D Top-Left Pearl | 4 = Solid anchor
const FIGMA_ORB_SPECS = [
  { id: 0,  type: 0, lumA: 0.89, lumB: 0.20, focal: [0, 0] },       // orb_01: Crisp Angular (high contrast)
  { id: 1,  type: 1, lumA: 0.76, lumB: 0.37, focal: [0, 0] },       // orb_02: Soft Linear
  { id: 2,  type: 2, lumA: 0.06, lumB: 0.54, focal: [0, 0] },       // orb_03: Dark-Core Radial Vortex
  { id: 3,  type: 1, lumA: 0.57, lumB: 0.10, focal: [0, 0] },       // orb_04: Deep Linear
  { id: 4,  type: 2, lumA: 0.80, lumB: 0.31, focal: [0, 0] },       // orb_05: Luminous-Core Radial
  { id: 5,  type: 2, lumA: 0.36, lumB: 0.65, focal: [0, 0] },       // orb_06: Soft Concave Radial
  { id: 6,  type: 3, lumA: 0.82, lumB: 0.07, focal: [-0.23, -0.41] }, // orb_07: 3D Top-Left Pearl Sphere
  { id: 7,  type: 0, lumA: 0.89, lumB: 0.20, focal: [0, 0] },       // orb_08: Crisp Angular
  { id: 8,  type: 0, lumA: 0.85, lumB: 0.14, focal: [0, 0] },       // orb_09: Deep-Contrast Angular
  { id: 9,  type: 2, lumA: 0.44, lumB: 0.15, focal: [0, 0] },       // orb_10: Muted Dark Radial
  { id: 10, type: 3, lumA: 0.80, lumB: 0.06, focal: [-0.22, -0.41] }, // orb_11: 3D Top-Left Pearl Sphere
  { id: 11, type: 0, lumA: 0.90, lumB: 0.26, focal: [0, 0] },       // orb_12: Light Angular
  { id: 12, type: 0, lumA: 0.92, lumB: 0.36, focal: [0, 0] },       // orb_13: Silver Angular
  { id: 13, type: 0, lumA: 0.90, lumB: 0.30, focal: [0, 0] },       // orb_14: Mid-Light Angular
];

const ANGULAR_BASE_POOL = [0, 7, 8];
const ANGULAR_ALL_POOL = [0, 7, 8, 11, 12, 13];
const PEARL_3D_POOL = [6, 10];
const VORTEX_RADIAL_POOL = [2, 4, 5, 9];
const LINEAR_ARC_POOL = [1, 3];

function pickOrbSpecForProfile(profile) {
  let total = FIGMA_ORB_SPECS.length;
  if (profile && profile.orbPool && profile.orbPool.length > 0) {
    let idx = pick(profile.orbPool) % total;
    return FIGMA_ORB_SPECS[idx];
  }
  return FIGMA_ORB_SPECS[nextFigmaOrbIndex(total)];
}

// Frame 10 Exact 11-Layer Generative Grammar (extracted directly from Figma node 173:36!)
// Obeys all 7 mathematical laws of Frame 10 with randomized orientation, chirality & subtle parametric variation:
//   1. 100% pure BLEND layering with curated per-layer translucency (0.13..0.92, NEVER 100% opaque!)
//   2. Internal Tangency (d + r === 1.00R) on all 4 outer architectural arcs
//   3. 3 Dark-Center -> Bright-Rim frosted radial shells (0.00 -> 0.85 / 1.00)
//   4. Primary dividing angular axis + 2 half-radius tangent angular discs + 1 reversed top angular blade
//   5. Exact-vertex dark pinning anchor locked mathematically onto Layer 2's angular apex + 2nd anchor below sphere
//   6. Translucent 3D Top-Left Pearl Sphere (~57% alpha) straddling the primary dividing seam
//   7. Soft 30% translucent lower-core radial shadow disc balancing the composition
function buildGenerativeMonolithLayers() {
  let layers = [];
  let axisRad = randRange(0, Math.PI * 2);
  let mirror = pick([-1, 1]);

  const ANG_MAIN = { type: 0, lumA: 0.89, lumB: 0.20, focal: [0, 0] };
  const ANG_REV  = { type: 0, lumA: 0.18, lumB: 0.84, focal: [0, 0] };
  const RAD_FROST = { type: 2, lumA: 0.00, lumB: 0.85, focal: [0, 0] };
  const RAD_VEIL  = { type: 2, lumA: 0.00, lumB: 1.00, focal: [0, 0] };
  const RAD_CORE  = { type: 2, lumA: 0.51, lumB: 0.06, focal: [0, 0] };
  const DARK_ANCHOR = { type: 1, lumA: 0.06, lumB: 0.00, focal: [0, 0] };
  const PEARL_3D  = { type: 3, lumA: 0.74, lumB: 0.02, focal: [-0.23, -0.41] };

  // Helper: convert Frame 10 local polar offset (angOffset from axisRad, dist) into (nx, ny)
  function ptPolar(angOff, dist) {
    let a = axisRad + mirror * angOff;
    return { nx: Math.cos(a) * dist, ny: Math.sin(a) * dist, ang: a };
  }

  // Layer 0 — Master Angular Base (r = 1.00R, alpha ~0.88..0.92, sharp light/dark dividing horizon along axisRad!)
  layers.push({
    spec: ANG_MAIN,
    nx: 0,
    ny: 0,
    rRatio: 1.01,
    rot: axisRad,
    alpha: randRange(0.86, 0.92),
    mode: "BLEND",
  });

  // Layer 1 — Half-Radius Tangent Angular Disc #1 (Frame 10 Ellipse 10: r ~0.50R, d = 1 - r, alpha ~0.74..0.82)
  let r1 = randRange(0.47, 0.52);
  let p1 = ptPolar(randRange(-1.72, -1.42), 1.0 - r1);
  layers.push({
    spec: ANG_MAIN,
    nx: p1.nx,
    ny: p1.ny,
    rRatio: r1,
    rot: axisRad + mirror * randRange(-2.55, -2.15),
    alpha: randRange(0.74, 0.82),
    mode: "BLEND",
  });

  // Layer 2 — Half-Radius Tangent Angular Disc #2 (Frame 10 Ellipse 11: r ~0.50R, d = 1 - r, alpha ~0.80..0.88)
  let r2 = randRange(0.47, 0.52);
  let p2 = ptPolar(randRange(2.15, 2.50), 1.0 - r2);
  layers.push({
    spec: ANG_MAIN,
    nx: p2.nx,
    ny: p2.ny,
    rRatio: r2,
    rot: axisRad + mirror * randRange(0.75, 1.15),
    alpha: randRange(0.80, 0.88),
    mode: "BLEND",
  });

  // Layer 3 — Central Dark-Core -> Bright-Rim Frosted Radial Halo (Frame 10 Ellipse 9: r ~0.50R, d ~0, alpha ~0.58..0.66)
  layers.push({
    spec: RAD_FROST,
    nx: randRange(-0.025, 0.025),
    ny: randRange(-0.025, 0.025),
    rRatio: randRange(0.47, 0.53),
    rot: 0,
    alpha: randRange(0.58, 0.66),
    mode: "BLEND",
  });

  // Layer 4 — Whisper-Sheer Tangent Ghost Radial Veil (Frame 10 Ellipse 12: r ~0.63R, d = 1 - r, alpha ~0.12..0.18)
  let r4 = randRange(0.59, 0.66);
  let p4 = ptPolar(randRange(0.42, 0.72), 1.0 - r4);
  layers.push({
    spec: RAD_VEIL,
    nx: p4.nx,
    ny: p4.ny,
    rRatio: r4,
    rot: 0,
    alpha: randRange(0.12, 0.18),
    mode: "BLEND",
  });

  // Layer 5 — Large Opposite-Side Frosted Radial Shell (Frame 10 Ellipse 13: r ~0.71R, d = 1 - r, alpha ~0.36..0.44)
  let r5 = randRange(0.67, 0.74);
  let p5 = ptPolar(randRange(2.90, 3.25), 1.0 - r5);
  layers.push({
    spec: RAD_FROST,
    nx: p5.nx,
    ny: p5.ny,
    rRatio: r5,
    rot: 0,
    alpha: randRange(0.36, 0.44),
    mode: "BLEND",
  });

  // Layer 6 — Soft Lower-Core Translucent Shadow Disc (Frame 10 Ellipse 9: r ~0.25R, d = r, alpha ~0.27..0.34)
  let r6 = randRange(0.22, 0.27);
  let p6 = ptPolar(randRange(-1.72, -1.42), r6);
  layers.push({
    spec: RAD_CORE,
    nx: p6.nx,
    ny: p6.ny,
    rRatio: r6,
    rot: 0,
    alpha: randRange(0.27, 0.34),
    mode: "BLEND",
  });

  // Layer 7 — Translucent Dark Pinning Anchor #1 (Frame 10 Ellipse 9: r ~0.11R, d ~0.65R, alpha ~0.48..0.56)
  let r7 = randRange(0.10, 0.12);
  let p7 = ptPolar(randRange(-0.82, -0.56), randRange(0.60, 0.68));
  layers.push({
    spec: DARK_ANCHOR,
    nx: p7.nx,
    ny: p7.ny,
    rRatio: r7,
    rot: axisRad,
    alpha: randRange(0.48, 0.56),
    mode: "BLEND",
  });

  // Layer 8 — Translucent Dark Pinning Anchor #2 LOCKED AT EXACT APEX OF LAYER 2 (Frame 10 Ellipse 14!)
  let r8 = randRange(0.10, 0.12);
  layers.push({
    spec: DARK_ANCHOR,
    nx: p2.nx,
    ny: p2.ny,
    rRatio: r8,
    rot: axisRad,
    alpha: randRange(0.48, 0.56),
    mode: "BLEND",
  });

  // Layer 9 — 57% Translucent 3D Top-Left Pearl Sphere straddling the primary seam (Frame 10 Ellipse 10!)
  let r9 = randRange(0.235, 0.27);
  let p9 = ptPolar(randRange(-0.08, 0.10), randRange(0.46, 0.53));
  layers.push({
    spec: PEARL_3D,
    nx: p9.nx,
    ny: p9.ny,
    rRatio: r9,
    rot: randRange(-0.10, 0.10), // Preserves Framework Section 10.2 Top-Left diffuse light!
    alpha: randRange(0.54, 0.62),
    mode: "BLEND",
  });

  // Layer 10 — Reversed Angular Top Blade (Frame 10 Ellipse 9: r ~0.43R, d ~0.43R, 0.18 -> 0.84, alpha ~0.54..0.62)
  let r10 = randRange(0.40, 0.45);
  let p10 = ptPolar(randRange(2.82, 3.12), randRange(0.39, 0.46));
  layers.push({
    spec: ANG_REV,
    nx: p10.nx,
    ny: p10.ny,
    rRatio: r10,
    rot: axisRad + mirror * randRange(1.05, 1.38),
    alpha: randRange(0.54, 0.62),
    mode: "BLEND",
  });

  return layers;
}

// ----------------------------------------------------------------------------
// Framework Input Controller (Section 6 + Dr. Renick 20-frame Moving Average)
// ----------------------------------------------------------------------------
class FrameworkInputController {
  constructor() {
    this.rawClientX = 0;
    this.rawClientY = 0;
    this.pointerInside = false;
    this.prevU = null;
    this.prevV = null;
    this.bounds = { left: 0, top: 0, width: 1, height: 1 };

    this.fgX = 0;
    this.fgY = 0;
    this.bgX = 0;
    this.bgY = 0;

    this.speedWindow = buildArray(SPEED_WINDOW, () => 0);
    this.intensity = 0;
    this.harmony = 0.60;
    this.noiseAmpPx = DU.NOISE_AMP_IDLE;
    this.idleSec = 0;
  }

  refreshBounds(el) {
    if (!el) return;
    let r = el.getBoundingClientRect();
    this.bounds = {
      left: r.left,
      top: r.top,
      width: Math.max(1, r.width),
      height: Math.max(1, r.height),
    };
    this.resetSpeedSample();
  }

  resetSpeedSample() {
    this.prevU = null;
    this.prevV = null;
  }

  onPointerMove(clientX, clientY) {
    this.rawClientX = clientX;
    this.rawClientY = clientY;
    this.pointerInside = true;
  }

  onPointerLeave() {
    this.pointerInside = false;
    this.resetSpeedSample();
  }

  update(rawDtSec, isDragging) {
    let dt = Math.max(0, rawDtSec);
    let targetNormX = 0;
    let targetNormY = 0;
    let speedNormPerSec = 0;

    if (this.pointerInside && dt > 0) {
      let u = clamp01((this.rawClientX - this.bounds.left) / this.bounds.width);
      let v = clamp01((this.rawClientY - this.bounds.top) / this.bounds.height);
      targetNormX = 2 * u - 1;
      targetNormY = 2 * v - 1;

      if (this.prevU !== null && this.prevV !== null) {
        let distNorm = Math.hypot(u - this.prevU, v - this.prevV);
        speedNormPerSec = distNorm / dt;
      }
      this.prevU = u;
      this.prevV = v;

      if (speedNormPerSec > 0.015 || isDragging) this.idleSec = 0;
      else this.idleSec += dt;
    } else {
      this.idleSec += dt;
    }

    processArray(this.speedWindow, speedNormPerSec, SPEED_WINDOW);
    let maSpeed = mean(this.speedWindow);
    let intensityTarget = clamp01(maSpeed / DU.SPEED_CAP_NORM_S);
    this.intensity = damp(this.intensity, intensityTarget, dt, DU.TAU_SPEED_MS);

    let fgTau = this.pointerInside ? DU.TAU_FG_MS : DU.TAU_BG_MS;
    if (canHover && !reducedMotion) {
      this.fgX = damp(this.fgX, targetNormX, dt, fgTau);
      this.fgY = damp(this.fgY, targetNormY, dt, fgTau);
      this.bgX = damp(this.bgX, targetNormX, dt, DU.TAU_BG_MS);
      this.bgY = damp(this.bgY, targetNormY, dt, DU.TAU_BG_MS);
    } else {
      this.fgX = 0;
      this.fgY = 0;
      this.bgX = 0;
      this.bgY = 0;
    }

    let isExploring = this.pointerInside && (this.intensity > 0.03 || isDragging);
    let targetNoiseAmp = reducedMotion
      ? 0
      : (isExploring
          ? DU.NOISE_AMP_IDLE + (DU.NOISE_AMP_ACTIVE - DU.NOISE_AMP_IDLE) * clamp01(this.intensity * 1.4 + (isDragging ? 0.45 : 0))
          : DU.NOISE_AMP_IDLE);
    this.noiseAmpPx = damp(this.noiseAmpPx, targetNoiseAmp, dt, DU.STATE_MS * 0.5);

    let targetHarmony;
    if (this.intensity > 0.52) targetHarmony = 0.12;
    else if ((this.pointerInside && this.intensity > 0.02) || isDragging) targetHarmony = 1.0;
    else if (this.idleSec > 6.0) targetHarmony = 0.36;
    else targetHarmony = 0.64;
    this.harmony = damp(this.harmony, targetHarmony, dt, DU.STATE_MS * 2.2);
  }

  getFgParallaxPx() {
    if (!canHover || reducedMotion) return { x: 0, y: 0 };
    let maxP = DU.PARALLAX_FG_MAX * getNarrowScale();
    return clampVector(this.fgX * maxP, this.fgY * maxP, maxP);
  }

  getBgParallaxPx() {
    if (!canHover || reducedMotion) return { x: 0, y: 0 };
    let maxP = DU.PARALLAX_BG_MAX * getNarrowScale();
    return clampVector(this.bgX * maxP, this.bgY * maxP, maxP);
  }

  getTiltRad() {
    if (!canHover || reducedMotion) return 0;
    return clampRange(this.fgX * DU.TILT_MAX_RAD, -DU.TILT_MAX_RAD, DU.TILT_MAX_RAD);
  }
}

// ----------------------------------------------------------------------------
// Background Drift Dots (8 px/s idle, 12 px/s tension, 0 reduced-motion)
// ----------------------------------------------------------------------------
class AmbientDriftDot {
  constructor() {
    this.x = randRange(-0.52, 0.52) * windowWidth;
    this.y = randRange(-0.52, 0.52) * windowHeight;
    this.depth = randRange(0.25, 1.0);
    this.size = 1.0 + this.depth * 1.4;
  }

  update(dtSec, flowAngle, intensity) {
    if (reducedMotion) return;
    let flowSpeed = DU.FLOW_IDLE_PX_S + (DU.FLOW_TENSION_PX_S - DU.FLOW_IDLE_PX_S) * intensity;
    let speed = flowSpeed * (0.45 + this.depth * 0.55);
    this.x += Math.cos(flowAngle) * speed * dtSec;
    this.y += Math.sin(flowAngle) * speed * dtSec;

    let hw = width * 0.52;
    let hh = height * 0.52;
    if (this.x > hw) this.x -= hw * 2;
    if (this.x < -hw) this.x += hw * 2;
    if (this.y > hh) this.y -= hh * 2;
    if (this.y < -hh) this.y += hh * 2;
  }
}

function drawBatchedDots(dots, bgOff, lum, alpha) {
  if (dots.length === 0 || alpha <= 1) return;
  noStroke();
  fill(lum, lum, lum, alpha);
  beginShape(TRIANGLES);
  for (let i = 0; i < dots.length; i++) {
    let d = dots[i];
    let x = d.x + bgOff.x;
    let y = d.y + bgOff.y;
    let r = d.size * 0.5;
    vertex(x - r, y - r, 0);
    vertex(x + r, y - r, 0);
    vertex(x + r, y + r, 0);
    vertex(x - r, y - r, 0);
    vertex(x + r, y + r, 0);
    vertex(x - r, y + r, 0);
  }
  endShape();
}

// ----------------------------------------------------------------------------
// CarvedPiece: Pull Out = DISPLACEMENT (Empty Void + Cutout)
//              Bring Near Another Piece/Void = CREATION (Return Pulse + Bloom!)
// ----------------------------------------------------------------------------
let nextPieceId = 1;

class CarvedPiece {
  constructor(opts) {
    this.id = nextPieceId++;
    this.scaleTier = opts.scaleTier || "MEDIUM";
    this.satRadiusRatio = opts.satRadiusRatio ?? opts.radiusRatio;
    this.voidRadiusRatio = opts.voidRadiusRatio ?? opts.radiusRatio;
    this.radiusRatio = this.satRadiusRatio;

    this.voidPos = new Point(opts.vx, opts.vy);
    this.startPos = new Point(opts.px, opts.py);
    this.targetPos = clampToSafeNorm(opts.tx, opts.ty, this.satRadiusRatio);
    this.pos = new Point(opts.px, opts.py);

    this.createdAtMs = opts.createdAtMs;
    this.isSynthesized = Boolean(opts.isSynthesized);
    this.synthAtMs = this.isSynthesized ? (opts.synthAtMs ?? opts.createdAtMs) : null;
    this.vitality = this.isSynthesized ? 1.0 : 0.0;
    this.hoverAmount = 0.0;
    this.isGrabbed = false;

    this.seed = randRange(2, 95);
    this.phase = randRange(0, Math.PI * 2);
    this.orbRotOffset = randRange(0, Math.PI * 2);
    this.satRotOffset = randRange(-0.35, 0.35);

    // Analytic Figma Orb Specs (rendered on GPU at infinite resolution — 0 pixelation, 0 banding!)
    this.satOrbSpec = opts.satOrbSpec || FIGMA_ORB_SPECS[0];
    this.coreOrbSpec = opts.coreOrbSpec || FIGMA_ORB_SPECS[6];
    this.useRealCutout = Boolean(opts.useRealCutout);
    // Individual translucency per piece (NEVER 100% opaque — creates crisp overlapping architectural planes!)
    this.layerAlpha = randRange(0.66, 0.82);

    this.exiting = false;
    this.exitStartMs = 0;

    this.followsTrace = Math.hypot(this.startPos.x - this.voidPos.x, this.startPos.y - this.voidPos.y) < 0.02;
    if (opts.tracePoints && opts.tracePoints.length >= 2) {
      let smoothed = smoothPointPath(opts.tracePoints, 2);
      smoothed[0] = new Point(this.voidPos.x, this.voidPos.y);
      smoothed[smoothed.length - 1] = new Point(this.targetPos.x, this.targetPos.y);
      this.trace = smoothed;
    } else {
      this.trace = this.buildCurvedTrace(this.voidPos, this.targetPos);
    }
  }

  awakenCreation(activeMs) {
    if (this.isSynthesized) return false;
    this.isSynthesized = true;
    this.synthAtMs = activeMs;
    return true;
  }

  moveSatelliteTo(nx, ny) {
    let clamped = clampToSafeNorm(nx, ny, this.satRadiusRatio);
    this.pos.x = clamped.x;
    this.pos.y = clamped.y;
    this.startPos.x = clamped.x;
    this.startPos.y = clamped.y;
    this.targetPos.x = clamped.x;
    this.targetPos.y = clamped.y;
    this.followsTrace = false;
    this.trace = this.buildCurvedTrace(this.voidPos, this.pos);
  }

  buildCurvedTrace(pA, pB) {
    let dx = pB.x - pA.x;
    let dy = pB.y - pA.y;
    let len = Math.hypot(dx, dy) || 0.01;
    let bendSign = this.seed % 2 > 1 ? 1 : -1;
    let bend = bendSign * Math.min(0.16, len * 0.18);
    let nx = -dy / len;
    let ny = dx / len;
    return buildArray(12, (i) => {
      let u = i / 11;
      let arch = Math.sin(u * Math.PI) * bend;
      return new Point(pA.x + dx * u + nx * arch, pA.y + dy * u + ny * arch);
    });
  }

  beginExit(activeMs) {
    if (this.exiting) return;
    this.exiting = true;
    this.exitStartMs = activeMs;
  }

  getExitOpacity(activeMs) {
    if (!this.exiting) return 1.0;
    return 1.0 - easeExit((activeMs - this.exitStartMs) / DU.STATE_MS);
  }

  isFinishedExiting(activeMs) {
    return this.exiting && activeMs - this.exitStartMs >= DU.STATE_MS;
  }

  dispose() {
    // Analytic vector specs require zero raster texture cleanup
  }

  update(dtSec, activeMs, isHovered) {
    if (!this.isGrabbed) {
      let morphP = clamp01((activeMs - this.createdAtMs) / DU.MORPH_MS);
      let eased = easeStandard(morphP);
      if (this.followsTrace) {
        let pt = samplePolyline(this.trace, eased);
        this.pos.x = pt.x;
        this.pos.y = pt.y;
      } else {
        this.pos.x = this.startPos.x + (this.targetPos.x - this.startPos.x) * eased;
        this.pos.y = this.startPos.y + (this.targetPos.y - this.startPos.y) * eased;
      }
    }

    // Smooth hover feedback (Framework FEEDBACK_MS = 160ms)
    this.hoverAmount = damp(this.hoverAmount, isHovered || this.isGrabbed ? 1 : 0, dtSec, DU.FEEDBACK_MS);

    // Creation vitality rises smoothly right as the eccentric synthesis wave blooms
    if (this.isSynthesized && this.synthAtMs !== null) {
      let synthElapsed = activeMs - this.synthAtMs;
      let bloomDelayMs = DU.STAGGER_MS;
      this.vitality = easeEnter(clamp01((synthElapsed - bloomDelayMs) / DU.ARTWORK_MS));
    } else {
      this.vitality = 0.0;
    }
  }

  getRenderedSatellitePos(activeSec, fgParallax, noiseAmpPx) {
    let baseX = this.pos.x * rScale;
    let baseY = this.pos.y * rScale;
    if (this.isGrabbed) {
      return new Point(baseX, baseY);
    }
    let org = organicOffset(baseX, baseY, activeSec, noiseAmpPx, 240 + this.seed * 0.5);
    let sec = clampVector(fgParallax.x + org.x, fgParallax.y + org.y, DU.SECONDARY_BUDGET_PX * getNarrowScale());
    return new Point(baseX + sec.x, baseY + sec.y);
  }

  drawVoidAndRebirth(activeMs, activeSec, breathScale, fgOffset, entryAlpha) {
    let exitAlpha = this.getExitOpacity(activeMs) * entryAlpha;
    if (exitAlpha <= 0.01) return;

    // Locked dead-center at (0, 0) & fixed radius to match the stationary central monolith!
    let ox = this.voidPos.x * rScale;
    let oy = this.voidPos.y * rScale;
    let vx = ox;
    let vy = oy;
    let vr = this.voidRadiusRatio * rScale;
    let monoR = stage.monolithRadiusRatio * rScale;

    let bloomElapsed = this.isSynthesized && this.synthAtMs !== null
      ? activeMs - (this.synthAtMs + DU.STAGGER_MS)
      : -1;
    let overallBloom = bloomElapsed > 0 ? easeStandard(bloomElapsed / DU.MORPH_MS) : 0;

    // 1. Carved dark void strictly clipped INSIDE monolith — gently fades out as the reborn circle fills 100% of it!
    let voidReveal = easeEnter(clamp01((activeMs - this.createdAtMs) / DU.FEEDBACK_MS));
    let voidDissolve = overallBloom > 0.65 ? 1.0 - easeStandard(clamp01((overallBloom - 0.65) / 0.35)) : 1.0;
    if (voidDissolve > 0.01) {
      drawVoidDisc(vx, vy, vr, 0.84 * voidReveal * voidDissolve * exitAlpha, ox, oy, monoR);
    }

    if (!this.isSynthesized || this.synthAtMs === null || overallBloom <= 0.01) {
      return;
    }

    // 2. CREATION: Reborn circle expands smoothly from 0 -> 100% of the carved void (kín hoàn toàn phần đen!)
    if (this.coreOrbSpec) {
      let coreR = vr * overallBloom;
      let slowSpin = reducedMotion ? 0 : activeSec * ((DU.ROT_DEG_S * 0.35 * Math.PI) / 180);
      let rot = this.coreOrbSpec.type === 3 ? 0 : this.orbRotOffset + slowSpin;
      let coreAlpha = clampRange(this.layerAlpha + 0.06, 0.70, 0.84) * easeEnter(overallBloom) * exitAlpha;
      drawAnalyticOrb(this.coreOrbSpec, vx, vy, coreR, rot, coreAlpha, 0, 0, monoR, "BLEND");
    }
  }

  drawTraceAndSatellite(activeMs, activeSec, breathScale, fgParallax, fgOffset, noiseAmpPx, entryAlpha) {
    let exitAlpha = this.getExitOpacity(activeMs) * entryAlpha;
    if (exitAlpha <= 0.01) return;

    let sat = this.getRenderedSatellitePos(activeSec, fgParallax, noiseAmpPx);
    let sr = this.satRadiusRatio * rScale * breathScale;
    // Individual translucency per layer (never 100% opaque -> crisp multi-plane overlap!)
    let presence = clampRange(this.layerAlpha + (this.isSynthesized ? 0.05 : this.hoverAmount * 0.08), 0.64, 0.86) * exitAlpha;
    let morphP = clamp01((activeMs - this.createdAtMs) / DU.MORPH_MS);
    let monoR = stage.monolithRadiusRatio * rScale;

    if (this.useRealCutout && stage && stage.monolithLayers) {
      let rot = this.satRotOffset * easeStandard(morphP);
      drawRealCutoutComposite(
        stage.monolithLayers,
        this.voidPos.x * rScale,
        this.voidPos.y * rScale,
        monoR,
        sat.x,
        sat.y,
        sr,
        rot,
        presence,
        "EXCLUSION"
      );
    } else if (this.satOrbSpec) {
      let rot =
        this.satOrbSpec.type === 3
          ? 0
          : this.orbRotOffset + (reducedMotion ? 0 : activeSec * ((DU.ROT_DEG_S * 0.25 * Math.PI) / 180));
      drawAnalyticOrb(this.satOrbSpec, sat.x, sat.y, sr, rot, presence, sat.x, sat.y, sr, "EXCLUSION");
    }
  }
}

// ----------------------------------------------------------------------------
// PURE-ASCII ANALYTIC GLSL SHADERS (Resolution-Independent AA at ANY zoom!)
// ----------------------------------------------------------------------------
const VOID_VERT = `
precision highp float;
uniform mat4 uModelViewMatrix;
uniform mat4 uProjectionMatrix;
attribute vec3 aPosition;
varying vec2 vLocal;
void main() {
  vLocal = aPosition.xy;
  gl_Position = uProjectionMatrix * uModelViewMatrix * vec4(aPosition, 1.0);
}
`;

const VOID_FRAG = `
precision highp float;
uniform float uRadius;
uniform float uAlpha;
uniform float uDpr;
uniform vec2 uVoidOffset;
uniform float uMonoRadius;
varying vec2 vLocal;
void main() {
  float distPx = length(vLocal);
  float aa = max(0.32, 0.90 / max(uDpr, 0.02));
  float edgeAA = 1.0 - smoothstep(uRadius - aa, uRadius + aa * 0.5, distPx);
  float distMono = length(vLocal + uVoidOffset);
  float monoMask = 1.0 - smoothstep(uMonoRadius - aa, uMonoRadius + aa * 0.5, distMono);
  float mask = edgeAA * monoMask;
  if (mask <= 0.001) discard;
  float normR = clamp(distPx / max(uRadius, 1.0), 0.0, 1.0);
  vec2 dir = distPx > 0.001 ? vLocal / distPx : vec2(0.0);
  float rimCatch = clamp(dot(dir, normalize(vec2(0.707, 0.707))), 0.0, 1.0);
  float depthShade = mix(0.031, 0.045 + 0.068 * rimCatch, smoothstep(0.45, 1.0, normR));
  // Sub-LSB Interleaved Gradient Noise dithering eliminates 8-bit dark banding completely
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  depthShade = clamp(depthShade + (ign - 0.5) / 255.0, 0.0, 1.0);
  float outAlpha = mask * uAlpha;
  gl_FragColor = vec4(vec3(depthShade) * outAlpha, outAlpha);
}
`;

// Infinite-Resolution Analytic GPU Vector Shader for ALL 14 Figma Orb types!
// Sub-pixel AA on circle rims, clip masks, AND angular seams + sub-LSB dithering (zero banding at ANY zoom!)
const ORB_FRAG = `
precision highp float;
uniform float uRadius;
uniform float uType;
uniform float uRot;
uniform float uLumA;
uniform float uLumB;
uniform vec2 uFocal;
uniform float uAlpha;
uniform float uDpr;
uniform vec2 uClipOffset;
uniform float uClipRadius;
varying vec2 vLocal;
void main() {
  float distPx = length(vLocal);
  float aa = max(0.32, 0.90 / max(uDpr, 0.02));
  float orbMask = 1.0 - smoothstep(uRadius - aa, uRadius + aa * 0.5, distPx);
  float clipDist = length(vLocal + uClipOffset);
  float clipMask = 1.0 - smoothstep(uClipRadius - aa, uClipRadius + aa * 0.5, clipDist);
  float mask = orbMask * clipMask;
  if (mask <= 0.001) discard;

  float c = cos(uRot);
  float s = sin(uRot);
  vec2 p = vec2(c * vLocal.x + s * vLocal.y, -s * vLocal.x + c * vLocal.y) / max(uRadius, 1.0);
  float lum = uLumA;

  if (uType < 0.5) {
    // Type 0: Angular conic sweep with sub-pixel anti-aliased straight cut along +x ray
    float ang = atan(p.y, p.x);
    float t = mod(ang, 6.28318530718) / 6.28318530718;
    float rawLum = mix(uLumA, uLumB, t);
    float seamY = p.y * uRadius;
    if (p.x > 0.0 && abs(seamY) < aa * 1.6) {
      float seamEdge = smoothstep(-aa * 0.8, aa * 0.8, seamY);
      rawLum = mix(uLumB, uLumA, seamEdge);
    }
    float ctrBlend = 1.0 - smoothstep(0.0, aa * 1.4, distPx);
    lum = mix(rawLum, (uLumA + uLumB) * 0.5, ctrBlend);
  } else if (uType < 1.5) {
    // Type 1: Clean Linear Architectural Gradient
    float t = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
    lum = mix(uLumA, uLumB, t);
  } else if (uType < 2.5) {
    // Type 2: Concentric Radial Disc (vortex / concave / luminous core)
    float t = clamp(length(p), 0.0, 1.0);
    lum = mix(uLumA, uLumB, t);
  } else if (uType < 3.5) {
    // Type 3: 3D Top-Left-Lit Pearl Sphere (smooth sculptural falloff, zero banding)
    float dFocal = length(p - uFocal);
    float t = clamp(dFocal / 1.18, 0.0, 1.0);
    float curve = smoothstep(0.0, 1.0, pow(t, 0.90));
    lum = mix(uLumA, uLumB, curve);
  } else {
    // Type 4: Solid Translucent Pinning Anchor / Base Floor
    lum = uLumA;
  }

  // Sub-LSB Interleaved Gradient Noise dithering eliminates 8-bit grayscale banding!
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  lum = clamp(lum + (ign - 0.5) / 255.0, 0.0, 1.0);

  float outAlpha = mask * uAlpha;
  gl_FragColor = vec4(vec3(lum) * outAlpha, outAlpha);
}
`;

// ----------------------------------------------------------------------------
// Low-Level WebGL Drawing Helpers (Infinite-Res Analytic Orbs & Clipped Voids)
// ----------------------------------------------------------------------------
let voidShader = null;
let orbShader = null;
let cutoutFbo = null;
const CUTOUT_FBO_SIZE = 1536;
let currentDpr = 1;
let inputCtrl = null;
let stage = null;
let containerEl = null;
let isReady = false;
let currentMode = 1;

let activeElapsedMs = 0;
let lastPerfMs = 0;
let isTabHidden = document.hidden;
let entryStartMs = 0;
let lastAutoDisplaceSec = 0;

let isDraggingPiece = false;
let grabbedPiece = null;
let hoveredPieceId = null;
let dragStartPt = null;
let dragCurrentPt = null;
let dragTraceRaw = [];
let dragPreviewRadius = 0.16;
let dragPreviewVoidRadius = 0.16;
let dragProfile = null;
let liveUseRealCutout = false;
let liveSatOrbSpec = null;
let dragStartActiveSec = 0;

function drawAnalyticOrb(spec, cx, cy, radius, rotRad, alpha01, clipX, clipY, clipR, mode = "BLEND", dprOverride = null) {
  if (!spec || radius <= 1.2 || alpha01 <= 0.008 || !orbShader) return;
  let dxClip = cx - clipX;
  let dyClip = cy - clipY;
  if (Math.hypot(dxClip, dyClip) > radius + clipR + 4) return; // Fast cull outside clip circle

  let pad = radius + 3.0;
  push();
  clearDepth();
  translate(cx, cy, 0);
  if (mode === "EXCLUSION") {
    blendMode(EXCLUSION);
  } else {
    blendMode(BLEND);
  }
  noStroke();
  fill(255, 200);
  shader(orbShader);
  orbShader.setUniform("uRadius", radius);
  orbShader.setUniform("uType", spec.type);
  orbShader.setUniform("uRot", rotRad || 0);
  orbShader.setUniform("uLumA", spec.lumA);
  orbShader.setUniform("uLumB", spec.lumB);
  orbShader.setUniform("uFocal", spec.focal || [0, 0]);
  orbShader.setUniform("uAlpha", clamp01(alpha01));
  orbShader.setUniform("uDpr", dprOverride !== null ? dprOverride : currentDpr);
  orbShader.setUniform("uClipOffset", [dxClip, dyClip]);
  orbShader.setUniform("uClipRadius", clipR);
  beginShape(TRIANGLE_FAN);
  vertex(-pad, -pad, 0);
  vertex(pad, -pad, 0);
  vertex(pad, pad, 0);
  vertex(-pad, pad, 0);
  endShape();
  resetShader();
  blendMode(BLEND);
  pop();
}

function drawMonolithVectorLayers(layers, monoCenterX, monoCenterY, monoR, clipX, clipY, clipR, alphaScale = 1.0, dprOverride = null) {
  if (!layers || alphaScale <= 0.01) return;
  for (let i = 0; i < layers.length; i++) {
    let L = layers[i];
    let lx = monoCenterX + L.nx * monoR;
    let ly = monoCenterY + L.ny * monoR;
    let lr = L.rRatio * monoR;
    drawAnalyticOrb(L.spec, lx, ly, lr, L.rot, L.alpha * alphaScale, clipX, clipY, clipR, L.mode, dprOverride);
  }
}

function drawRealCutoutComposite(layers, voidOffX, voidOffY, monoR, satX, satY, sr, rotRad, alpha01, mode = "EXCLUSION") {
  if (!layers || sr <= 1.5 || alpha01 <= 0.01) return;
  if (!cutoutFbo) {
    // Graceful fallback if FBO unavailable
    push();
    translate(satX, satY, 0);
    if (rotRad) rotate(rotRad);
    drawMonolithVectorLayers(layers, -voidOffX, -voidOffY, monoR, 0, 0, sr, alpha01 * 0.78);
    pop();
    return;
  }

  let halfFbo = CUTOUT_FBO_SIZE * 0.5;
  let fboClipR = halfFbo * 0.96;
  let fboScale = fboClipR / Math.max(sr, 1);
  // Scale AA width inversely with fboScale so small cutouts downsample with exact 1.0 physical-pixel AA!
  let fboDpr = clampRange((0.90 * Math.max(1, currentDpr)) / Math.max(fboScale, 0.5), 0.025, 4.0);

  cutoutFbo.begin();
  clear(0, 0, 0, 0);
  push();
  ortho(-halfFbo, halfFbo, -halfFbo, halfFbo, -1000, 1000);
  drawMonolithVectorLayers(
    layers,
    -voidOffX * fboScale,
    -voidOffY * fboScale,
    monoR * fboScale,
    0,
    0,
    fboClipR,
    1.0,
    fboDpr
  );
  pop();
  cutoutFbo.end();

  let stampDiam = (sr * 2.0) / 0.96;
  push();
  clearDepth();
  resetShader();
  translate(satX, satY, 0);
  if (rotRad) rotate(rotRad);
  if (mode === "EXCLUSION") {
    blendMode(EXCLUSION);
  } else {
    blendMode(BLEND);
  }
  tint(255, Math.round(clamp01(alpha01) * 255));
  imageMode(CENTER);
  image(cutoutFbo, 0, 0, stampDiam, stampDiam);
  noTint();
  blendMode(BLEND);
  pop();
}

function drawVoidDisc(px, py, radius, alpha01, offsetX = 0, offsetY = 0, monoRadius = 99999) {
  if (radius <= 1.2 || alpha01 <= 0.01 || !voidShader) return;
  let pad = radius + 3.0;
  push();
  clearDepth();
  translate(px, py, 0);
  blendMode(BLEND);
  noStroke();
  fill(255, 200);
  shader(voidShader);
  voidShader.setUniform("uRadius", radius);
  voidShader.setUniform("uAlpha", clamp01(alpha01));
  voidShader.setUniform("uDpr", currentDpr);
  voidShader.setUniform("uVoidOffset", [offsetX, offsetY]);
  voidShader.setUniform("uMonoRadius", monoRadius);
  beginShape(TRIANGLE_FAN);
  vertex(-pad, -pad, 0);
  vertex(pad, -pad, 0);
  vertex(pad, pad, 0);
  vertex(-pad, pad, 0);
  endShape();
  resetShader();
  pop();
}

// ----------------------------------------------------------------------------
// Generative Stage Builder (Uses ALL 14 Figma Assets)
// ----------------------------------------------------------------------------
function disposeStage(oldStage) {
  if (!oldStage) return;
  if (oldStage.pieces) {
    oldStage.pieces.forEach((pc) => pc.dispose());
  }
}

function createGenerativeStage(nowActiveMs) {
  disposeStage(stage);

  // Official Mode 1: Infinite-Resolution 5-Tier Frame 7 Generative Monolith (Pure GPU Vector!)
  let mode = 1;
  currentMode = 1;
  let monolithLayers = buildGenerativeMonolithLayers();
  let monolithRadiusRatio = MONOLITH_RADIUS_RATIO;
  let isCircularMonolith = true;

  let haloCount = pick([2, 3]);
  let flowAngle = randRange(0, Math.PI * 2);
  let monolithBaseRot = randRange(0, Math.PI * 2);

  // Seed 3 compact, well-proportioned pieces (0.14..0.19) gliding smoothly out from the monolith:
  //   - Keeps >85% of the giant translucent monolith clearly visible & intact!
  //   - Pieces 0 & 1: Synthesized Creation pair kissing one rim (2 clean rebirth cores, ZERO lines!)
  //   - Piece 2: Solitary Displaced cutout gliding to opposite rim
  let pieces = [];
  let bonds = [];
  let ripples = [];
  let pairAngle = flowAngle;

  for (let i = 0; i < 3; i++) {
    let rad = i === 2 ? randRange(0.155, 0.19) : randRange(0.135, 0.175);
    let angHint =
      i === 0
        ? pairAngle - 0.34
        : i === 1
        ? pairAngle + 0.30
        : pairAngle + Math.PI + randRange(-0.28, 0.28);
    let voidPt = sampleGoldenVoidPoint(pieces, angHint, rad, monolithRadiusRatio);

    let outAngle =
      i === 0
        ? pairAngle - 0.22
        : i === 1
        ? pairAngle + 0.24
        : pairAngle + Math.PI + randRange(-0.24, 0.24);
    let outDist =
      i < 2
        ? monolithRadiusRatio + rad * randRange(0.74, 0.98)
        : monolithRadiusRatio + rad * randRange(0.95, 1.24);
    let satPt = clampToSafeNorm(Math.cos(outAngle) * outDist, Math.sin(outAngle) * outDist, rad);

    let coreOrbSpec = FIGMA_ORB_SPECS[nextFigmaOrbIndex(FIGMA_ORB_SPECS.length)];
    let satOrbSpec =
      i === 1
        ? FIGMA_ORB_SPECS[pick(PEARL_3D_POOL)]
        : FIGMA_ORB_SPECS[nextFigmaOrbIndex(FIGMA_ORB_SPECS.length)];
    let useRealCutout = i !== 1;
    let synthesized = i < 2;

    pieces.push(
      new CarvedPiece({
        vx: voidPt.x,
        vy: voidPt.y,
        px: voidPt.x,
        py: voidPt.y,
        tx: satPt.x,
        ty: satPt.y,
        radiusRatio: rad,
        satRadiusRatio: rad,
        voidRadiusRatio: rad,
        scaleTier: "MEDIUM",
        isSynthesized: synthesized,
        createdAtMs: nowActiveMs + i * DU.STAGGER_MS,
        synthAtMs: synthesized ? nowActiveMs + DU.STAGGER_MS : null,
        satOrbSpec,
        coreOrbSpec,
        useRealCutout,
      })
    );
  }

  bonds.push({
    aId: pieces[0].id,
    bId: pieces[1].id,
    createdAtMs: nowActiveMs + DU.STAGGER_MS,
  });

  let dots = buildArray(38, () => new AmbientDriftDot());
  entryStartMs = nowActiveMs;
  lastAutoDisplaceSec = nowActiveMs / 1000;

  if (window.Exp3Sound) window.Exp3Sound.playNewPattern();

  return {
    mode,
    monolithLayers,
    monolithRadiusRatio,
    isCircularMonolith,
    monolithBaseRot,
    haloCount,
    flowAngle,
    pieces,
    bonds,
    ripples,
    dots,
    createdAtMs: nowActiveMs,
    pendingIntroCarve: false,
  };
}

function triggerIntroCarve(activeMs) {
  if (!stage) return;
  // Compact single cue piece (0.125..0.155) leaves >95% of the giant monolith intact!
  let rad = randRange(0.125, 0.155);
  let angle = stage.flowAngle + randRange(-0.45, 0.45);
  let voidPt = sampleGoldenVoidPoint(stage.pieces, angle, rad, stage.monolithRadiusRatio);
  let outAngle = Math.atan2(voidPt.y, voidPt.x) + randRange(-0.18, 0.18);
  let outDist = stage.monolithRadiusRatio + rad * randRange(1.05, 1.38);
  let satPt = clampToSafeNorm(Math.cos(outAngle) * outDist, Math.sin(outAngle) * outDist, rad);

  let coreOrbSpec = FIGMA_ORB_SPECS[nextFigmaOrbIndex(FIGMA_ORB_SPECS.length)];
  let satOrbSpec = FIGMA_ORB_SPECS[pick(SMALL_ORB_POOL) % FIGMA_ORB_SPECS.length];
  let useRealCutout = Math.random() < 0.60;

  stage.pieces.push(
    new CarvedPiece({
      vx: voidPt.x,
      vy: voidPt.y,
      px: voidPt.x,
      py: voidPt.y,
      tx: satPt.x,
      ty: satPt.y,
      radiusRatio: rad,
      satRadiusRatio: rad,
      voidRadiusRatio: rad,
      scaleTier: "SMALL",
      isSynthesized: false,
      createdAtMs: activeMs,
      satOrbSpec,
      coreOrbSpec,
      useRealCutout,
    })
  );
  enforceMaxPieces(activeMs);
  if (window.Exp3Sound) window.Exp3Sound.playPull(rad, 0.55);
}

function hasBond(aId, bId) {
  return stage.bonds.some((b) => (b.aId === aId && b.bId === bId) || (b.aId === bId && b.bId === aId));
}

function triggerSynthesis(pieceA, pieceB, activeMs, activeSec, fgParallax, noiseAmp) {
  if (!pieceA || !pieceB || pieceA.id === pieceB.id) return false;
  let awokeA = pieceA.awakenCreation(activeMs);
  let awokeB = pieceB.awakenCreation(activeMs);
  let existingBond = stage.bonds.find(
    (b) => (b.aId === pieceA.id && b.bId === pieceB.id) || (b.aId === pieceB.id && b.bId === pieceA.id)
  );
  let isNewBond = !existingBond;
  let canRippleAgain = !existingBond || activeMs - (existingBond.lastRippleMs || 0) >= 650;

  if (!existingBond) {
    existingBond = {
      aId: pieceA.id,
      bId: pieceB.id,
      createdAtMs: activeMs,
      lastRippleMs: activeMs,
    };
    stage.bonds.push(existingBond);
  } else if (canRippleAgain) {
    existingBond.lastRippleMs = activeMs;
  }

  if ((awokeA || awokeB || isNewBond) && window.Exp3Sound) {
    window.Exp3Sound.playConnect(stage.bonds.length);
  }

  return awokeA || awokeB;
}

function findSynthesisTargets(movingPiece, activeSec, fgParallax, noiseAmp, fgOffset) {
  if (!stage || !movingPiece) return [];
  let mPos = movingPiece.getRenderedSatellitePos(activeSec, fgParallax, noiseAmp);
  let mR = movingPiece.satRadiusRatio * rScale;
  let matches = [];

  for (let other of stage.pieces) {
    if (other.id === movingPiece.id || other.exiting) continue;

    // 1. Satellite-to-Satellite proximity (bringing displaced pieces together = Creation!)
    let oPos = other.getRenderedSatellitePos(activeSec, fgParallax, noiseAmp);
    let oR = other.satRadiusRatio * rScale;
    let dSat = Math.hypot(mPos.x - oPos.x, mPos.y - oPos.y);
    let synthThresh = mR + oR + rScale * 0.12;
    if (dSat <= synthThresh) {
      matches.push({ partner: other, kind: "satellite", mx: (mPos.x + oPos.x) * 0.5, my: (mPos.y + oPos.y) * 0.5, dist: dSat, thresh: synthThresh });
      continue;
    }

    // 2. Satellite-to-Empty-Void proximity (void locked dead-center on stationary monolith at (0, 0))
    if (!other.isSynthesized) {
      let vx = other.voidPos.x * rScale;
      let vy = other.voidPos.y * rScale;
      let vR = other.voidRadiusRatio * rScale;
      let dVoid = Math.hypot(mPos.x - vx, mPos.y - vy);
      let voidThresh = mR + vR + rScale * 0.06;
      if (dVoid <= voidThresh) {
        matches.push({ partner: other, kind: "void", mx: (mPos.x + vx) * 0.5, my: (mPos.y + vy) * 0.5, dist: dVoid, thresh: voidThresh });
      }
    }
  }
  return matches;
}

function enforceMaxPieces(activeMs) {
  let live = stage.pieces.filter((p) => !p.exiting);
  if (live.length > MAX_PIECES) {
    live[0].beginExit(activeMs);
  }
}

function triggerAutonomousDisplacement(activeMs) {
  let prof = nextScaleProfile();
  let satRad = prof.satRadius;
  let voidRad = prof.voidRadius;
  let angle = stage.flowAngle + activeMs * 0.0004 + randRange(-1.1, 1.1);
  let voidPt = sampleGoldenVoidPoint(stage.pieces, angle, voidRad, stage.monolithRadiusRatio);

  let outAngle = Math.atan2(voidPt.y, voidPt.x) + randRange(-0.25, 0.25);
  let outDist = stage.monolithRadiusRatio + satRad * (prof.tier === "LARGE" ? randRange(0.56, 0.82) : randRange(0.90, 1.38));
  let satPt = clampToSafeNorm(Math.cos(outAngle) * outDist, Math.sin(outAngle) * outDist, satRad);

  let coreOrbSpec = FIGMA_ORB_SPECS[nextFigmaOrbIndex(FIGMA_ORB_SPECS.length)];
  let satOrbSpec = pickOrbSpecForProfile(prof);
  let useRealCutout = Boolean(prof.preferCutout);

  // Autonomous drift leaves a Displaced piece waiting for human Synthesis -> Creation!
  stage.pieces.push(
    new CarvedPiece({
      vx: voidPt.x,
      vy: voidPt.y,
      px: voidPt.x,
      py: voidPt.y,
      tx: satPt.x,
      ty: satPt.y,
      radiusRatio: satRad,
      satRadiusRatio: satRad,
      voidRadiusRatio: voidRad,
      scaleTier: prof.tier,
      isSynthesized: false,
      createdAtMs: activeMs,
      satOrbSpec,
      coreOrbSpec,
      useRealCutout,
    })
  );
  enforceMaxPieces(activeMs);
}

function drawDragPreview(fgOffset, breathScale) {
  if (!isDraggingPiece || !dragStartPt || !dragCurrentPt) return;
  let ox = dragStartPt.x * rScale;
  let oy = dragStartPt.y * rScale;
  let sx = ox;
  let sy = oy;
  let cx = dragCurrentPt.x * rScale;
  let cy = dragCurrentPt.y * rScale;
  let vr = dragPreviewVoidRadius * rScale;
  let sr = dragPreviewRadius * rScale;
  let monoR = stage.monolithRadiusRatio * rScale;

  // Pure circular void strictly clipped INSIDE the monolith + translucent EXCLUSION 1:1 cutout/orb!
  drawVoidDisc(sx, sy, vr, 0.84, ox, oy, monoR);
  if (liveUseRealCutout && stage && stage.monolithLayers) {
    drawRealCutoutComposite(stage.monolithLayers, ox, oy, monoR, cx, cy, sr, 0, 0.78, "EXCLUSION");
  } else if (liveSatOrbSpec) {
    drawAnalyticOrb(liveSatOrbSpec, cx, cy, sr, 0, 0.78, cx, cy, sr, "EXCLUSION");
  }
}

// ----------------------------------------------------------------------------
// p5.js v2.3.4 Setup — True 1:1 Native Physical Resolution at ANY Browser Zoom!
// ----------------------------------------------------------------------------
document.addEventListener("visibilitychange", () => {
  isTabHidden = document.hidden;
  if (!isTabHidden) {
    lastPerfMs = performance.now();
    if (inputCtrl) inputCtrl.resetSpeedSample();
  }
});

function computeTargetDpr() {
  let rawDpr = window.devicePixelRatio || 1;
  let maxDim = Math.max(windowWidth, windowHeight, 1);
  // Allow full 1:1 physical pixel density even at 400%-600% Chrome zoom (cap backing store <= 4096px)
  let safeCap = clampRange(4096 / maxDim, 1, 8);
  return clampRange(rawDpr, 1, safeCap);
}

function syncGrainZoom() {
  let el = document.getElementById("du-grain");
  if (!el) return;
  // Keep 512px HiDPI grain tile crisp (~1-2 physical px) even when zoomed to 400%-500%!
  let cssTile = clampRange(512 / Math.max(1, currentDpr), 48, 256);
  el.style.backgroundSize = cssTile.toFixed(1) + "px " + cssTile.toFixed(1) + "px";
}

function syncPixelDensity() {
  let targetDpr = computeTargetDpr();
  if (Math.abs(targetDpr - currentDpr) > 0.02) {
    currentDpr = targetDpr;
    pixelDensity(currentDpr);
    resizeCanvas(windowWidth, windowHeight);
    ortho(-width / 2, width / 2, -height / 2, height / 2, -1000, 1000);
    updateDesignScale();
    syncGrainZoom();
  }
}

function setup() {
  containerEl = document.getElementById("du-art-container");
  let cnv = createCanvas(windowWidth, windowHeight, WEBGL);
  if (containerEl) cnv.parent(containerEl);
  setAttributes("antialias", true);

  currentDpr = computeTargetDpr();
  pixelDensity(currentDpr);
  frameRate(60);
  ortho(-width / 2, width / 2, -height / 2, height / 2, -1000, 1000);
  updateDesignScale();

  // Framework Section 9.1 & 9.2
  noiseSeed(DU.NOISE_SEED);
  noiseDetail(3, 0.5);
  initStaticGrainLayer();
  syncGrainZoom();

  voidShader = createShader(VOID_VERT, VOID_FRAG);
  orbShader = createShader(VOID_VERT, ORB_FRAG);
  cutoutFbo = createFramebuffer({ width: CUTOUT_FBO_SIZE, height: CUTOUT_FBO_SIZE, density: 1, antialias: true });
  inputCtrl = new FrameworkInputController();
  inputCtrl.refreshBounds(containerEl);

  window.addEventListener("pointermove", (e) => inputCtrl.onPointerMove(e.clientX, e.clientY));
  window.addEventListener("pointerleave", () => inputCtrl.onPointerLeave());
  window.addEventListener("blur", () => inputCtrl.onPointerLeave());

  lastPerfMs = performance.now();
  activeElapsedMs = 0;
  stage = createGenerativeStage(activeElapsedMs);
  isReady = true;
}

function draw() {
  if (isTabHidden) return;
  syncPixelDensity();

  // Baseline #080808 immediately while assets load (zero white/black flash!)
  background(DU.BG_RGB[0], DU.BG_RGB[1], DU.BG_RGB[2]);
  if (!isReady || !stage) return;

  let nowPerf = performance.now();
  let rawDtSec = Math.max(0, (nowPerf - lastPerfMs) / 1000);
  lastPerfMs = nowPerf;

  // Framework Section 13.2: exact active elapsed time (unclamped; tab pause resets lastPerfMs)
  activeElapsedMs += rawDtSec * 1000;
  let activeSec = activeElapsedMs / 1000;
  let activeStepSec = Math.min(rawDtSec, 0.1);

  inputCtrl.update(rawDtSec, isDraggingPiece || Boolean(grabbedPiece));
  let intensity = inputCtrl.intensity;
  let noiseAmp = inputCtrl.noiseAmpPx;

  let entryDurMs = reducedMotion ? DU.PRESS_MS : DU.ARTWORK_MS;
  let entryProgress = clamp01((activeElapsedMs - entryStartMs) / entryDurMs);
  let entryEased = reducedMotion ? entryProgress : easeEnter(entryProgress);
  let entryAlpha = entryEased;
  let entryTranslateY = reducedMotion ? 0 : 32 * (1 - entryEased);

  // Framework Section 5.2: Breathing 12s (+-1.5%), Ambient rotation 15 deg/s
  let breathScale = reducedMotion
    ? 1.0
    : 1.0 + DU.BREATH_SCALE_AMP * Math.sin(activeSec * ((Math.PI * 2) / DU.BREATH_CYCLE_S));
  let ambientRotRad = reducedMotion ? 0 : activeSec * ((DU.ROT_DEG_S * Math.PI) / 180);

  // Gentle 1-piece intro cue after 2.2s if user hasn't carved yet (keeps >95% of monolith intact!)
  // Fires even when OS prefers-reduced-motion is enabled (using a clean still-state reveal per Framework Sec 13.1)
  if (
    stage.pendingIntroCarve &&
    !isDraggingPiece &&
    !grabbedPiece &&
    activeElapsedMs - stage.createdAtMs >= INTRO_CARVE_DELAY_MS
  ) {
    stage.pendingIntroCarve = false;
    lastAutoDisplaceSec = activeSec;
    triggerIntroCarve(activeElapsedMs);
  }

  let livePieceCount = stage.pieces.filter((pc) => !pc.exiting).length;
  if (
    !reducedMotion &&
    !stage.pendingIntroCarve &&
    !isDraggingPiece &&
    !grabbedPiece &&
    livePieceCount < 3 &&
    inputCtrl.idleSec > 8.0 &&
    activeSec - lastAutoDisplaceSec >= AUTO_DISPLACE_SEC
  ) {
    lastAutoDisplaceSec = activeSec;
    triggerAutonomousDisplacement(activeElapsedMs);
  }

  let fgParallax = inputCtrl.getFgParallaxPx();
  let bgParallax = inputCtrl.getBgParallaxPx();
  let monolithOrg = organicOffset(0, 0, activeSec, noiseAmp, 200);
  let fgOffset = clampVector(
    fgParallax.x + monolithOrg.x,
    fgParallax.y + monolithOrg.y,
    DU.SECONDARY_BUDGET_PX * getNarrowScale()
  );
  let tiltRad = inputCtrl.getTiltRad();

  // Detect satellite hover cleanly (check smallest/topmost satellites first so tiny orbs are always grabbable!)
  hoveredPieceId = null;
  let overMonolith = false;
  if (!isDraggingPiece && !grabbedPiece) {
    let mxStage = mouseX - width * 0.5;
    let myStage = mouseY - height * 0.5;
    let pickOrder = stage.pieces
      .filter((pc) => !pc.exiting)
      .sort((a, b) => a.satRadiusRatio - b.satRadiusRatio);
    for (let i = 0; i < pickOrder.length; i++) {
      let pc = pickOrder[i];
      let sp = pc.getRenderedSatellitePos(activeSec, fgParallax, noiseAmp);
      let sr = pc.satRadiusRatio * rScale * breathScale;
      if (Math.hypot(mxStage - sp.x, myStage - sp.y) <= Math.max(sr * 1.18, 22)) {
        hoveredPieceId = pc.id;
        break;
      }
    }
    if (hoveredPieceId === null) {
      let monoR = rScale * stage.monolithRadiusRatio;
      overMonolith = Math.hypot(mxStage, myStage) <= monoR;
    }
  }
  if (containerEl) {
    containerEl.style.cursor =
      grabbedPiece || isDraggingPiece ? "grabbing" : hoveredPieceId !== null || overMonolith ? "grab" : "default";
  }

  let dtSim = Math.min(rawDtSec, 0.05);
  stage.dots.forEach((d) => d.update(dtSim, stage.flowAngle, intensity));
  stage.pieces.forEach((pc) => pc.update(activeStepSec, activeElapsedMs, pc.id === hoveredPieceId));

  let finished = stage.pieces.filter((pc) => pc.isFinishedExiting(activeElapsedMs));
  finished.forEach((pc) => pc.dispose());
  let removedIds = new Set(finished.map((pc) => pc.id));
  stage.pieces = stage.pieces.filter((pc) => !pc.isFinishedExiting(activeElapsedMs));
  if (removedIds.size > 0) {
    stage.bonds = stage.bonds.filter((b) => !removedIds.has(b.aId) && !removedIds.has(b.bId));
  }
  stage.ripples = stage.ripples.filter((rp) => activeElapsedMs - rp.startMs < DU.MORPH_MS + DU.MAX_STAGGER_MS);

  let pieceById = new Map(stage.pieces.map((pc) => [pc.id, pc]));
  let bloomingPieces = stage.pieces.filter((pc) => pc.isSynthesized);
  let displacedPieces = stage.pieces.filter((pc) => !pc.isSynthesized);

  // 1. Subtle Background Drift Particles (8..12 px/s, bg parallax <= 8px)
  push();
  clearDepth();
  resetShader();
  drawBatchedDots(stage.dots, bgParallax, 0x70, 92 * entryAlpha);
  pop();

  // 2. Central Monolith LOCKED dead-center at (0, 0) with FIXED size (never moves, tilts, or resizes!)
  push();
  let R = rScale * stage.monolithRadiusRatio;
  drawMonolithVectorLayers(stage.monolithLayers, 0, 0, R, 0, 0, R, 0.99 * entryAlpha);

  // 3. Carved Dark Voids (DISPLACEMENT) + 100% Full-Fill Reborn Cores (CREATION), locked cleanly to monolith
  displacedPieces.forEach((pc) => pc.drawVoidAndRebirth(activeElapsedMs, activeSec, 1.0, { x: 0, y: 0 }, entryAlpha));
  bloomingPieces.forEach((pc) => pc.drawVoidAndRebirth(activeElapsedMs, activeSec, 1.0, { x: 0, y: 0 }, entryAlpha));

  // 4. Pure Displaced & Synthesized Circular Forms (draw largest -> smallest)
  let satDrawOrder = stage.pieces.slice().sort((a, b) => b.satRadiusRatio - a.satRadiusRatio);
  satDrawOrder.forEach((pc) =>
    pc.drawTraceAndSatellite(activeElapsedMs, activeSec, breathScale, fgParallax, { x: 0, y: 0 }, noiseAmp, entryAlpha)
  );

  // 5. Live Displacement Carving Preview while pulling a new circular slice out of the Monolith
  drawDragPreview({ x: 0, y: 0 }, 1.0);

  pop();
}

// ----------------------------------------------------------------------------
// Pointer & Keyboard Interaction — Hướng 3:
//   - Drag out from Monolith = DISPLACEMENT (carve real void + cutout)
//   - Drag any Satellite near another Satellite or Empty Void = CREATION!
// ----------------------------------------------------------------------------
function screenToNorm(mx, my) {
  return new Point((mx - width * 0.5) / Math.max(1, rScale), (my - height * 0.5) / Math.max(1, rScale));
}

function disposeLiveCutout() {
  liveUseRealCutout = false;
  liveSatOrbSpec = null;
}

function mousePressed() {
  if (!isReady || !stage || !inputCtrl) return;
  if (window.Exp3Sound) window.Exp3Sound.unlock();
  let activeSec = activeElapsedMs / 1000;
  let fgParallax = inputCtrl.getFgParallaxPx();
  let noiseAmp = inputCtrl.noiseAmpPx;
  let breathScale = reducedMotion
    ? 1.0
    : 1.0 + DU.BREATH_SCALE_AMP * Math.sin(activeSec * ((Math.PI * 2) / DU.BREATH_CYCLE_S));

  // 1. Check if grabbing an existing satellite (smallest/topmost first so tiny jewel orbs are effortless to grab!)
  let mxStage = mouseX - width * 0.5;
  let myStage = mouseY - height * 0.5;
  let pickOrder = stage.pieces
    .filter((pc) => !pc.exiting)
    .sort((a, b) => a.satRadiusRatio - b.satRadiusRatio);
  for (let i = 0; i < pickOrder.length; i++) {
    let pc = pickOrder[i];
    let sp = pc.getRenderedSatellitePos(activeSec, fgParallax, noiseAmp);
    let sr = pc.satRadiusRatio * rScale * breathScale;
    if (Math.hypot(mxStage - sp.x, myStage - sp.y) <= Math.max(sr * 1.18, 22)) {
      grabbedPiece = pc;
      grabbedPiece.isGrabbed = true;
      lastAutoDisplaceSec = activeSec;
      return;
    }
  }

  // 2. Otherwise start LIVE DISPLACEMENT CARVING strictly inside the Monolith (1:1 exact cut size!)
  stage.pendingIntroCarve = false;
  dragProfile = nextScaleProfile();
  let rawPt = screenToNorm(mouseX, mouseY);
  let pt = clampVoidInsideMonolith(rawPt, dragProfile.voidRadius, stage.monolithRadiusRatio);

  isDraggingPiece = true;
  dragStartPt = pt;
  dragCurrentPt = new Point(pt.x, pt.y);
  dragTraceRaw = [new Point(pt.x, pt.y)];
  dragPreviewRadius = dragProfile.satRadius;
  dragPreviewVoidRadius = dragProfile.voidRadius;
  dragStartActiveSec = activeSec;
  lastAutoDisplaceSec = activeSec;

  disposeLiveCutout();
  liveUseRealCutout = Boolean(dragProfile.preferCutout);
  liveSatOrbSpec = pickOrbSpecForProfile(dragProfile);
  if (window.Exp3Sound) window.Exp3Sound.playPull(dragProfile.satRadius, 0.92);
}

function mouseDragged() {
  if (!stage) return;
  let pt = screenToNorm(mouseX, mouseY);

  // Moving a grabbed satellite: live movement + live synthesis when pieces touch!
  if (grabbedPiece) {
    grabbedPiece.moveSatelliteTo(pt.x, pt.y);
    let activeSec = activeElapsedMs / 1000;
    let fgParallax = inputCtrl.getFgParallaxPx();
    let noiseAmp = inputCtrl.noiseAmpPx;
    let monolithOrg = organicOffset(0, 0, activeSec, noiseAmp, 200);
    let fgOffset = clampVector(
      fgParallax.x + monolithOrg.x,
      fgParallax.y + monolithOrg.y,
      DU.SECONDARY_BUDGET_PX * getNarrowScale()
    );
    let matches = findSynthesisTargets(grabbedPiece, activeSec, fgParallax, noiseAmp, fgOffset);
    matches.forEach((m) => {
      // Trigger Synthesis immediately when brought right into contact!
      let partnerR = (m.kind === "void" ? m.partner.voidRadiusRatio : m.partner.satRadiusRatio) * rScale;
      let contactThresh = (grabbedPiece.satRadiusRatio * rScale + partnerR) * 1.04;
      if (m.dist <= contactThresh) {
        triggerSynthesis(grabbedPiece, m.partner, activeElapsedMs, activeSec, fgParallax, noiseAmp);
      }
    });
    return;
  }

  if (!isDraggingPiece) return;
  let clamped = clampToSafeNorm(pt.x, pt.y, dragPreviewRadius);
  dragCurrentPt = clamped;

  let last = dragTraceRaw[dragTraceRaw.length - 1];
  if (!last || Math.hypot(clamped.x - last.x, clamped.y - last.y) > 0.045) {
    dragTraceRaw.push(new Point(clamped.x, clamped.y));
    if (dragTraceRaw.length > 26) dragTraceRaw.splice(1, 1);
  }
}

function mouseReleased() {
  if (!stage) return;
  let activeSec = activeElapsedMs / 1000;
  let fgParallax = inputCtrl.getFgParallaxPx();
  let noiseAmp = inputCtrl.noiseAmpPx;
  let monolithOrg = organicOffset(0, 0, activeSec, noiseAmp, 200);
  let fgOffset = clampVector(
    fgParallax.x + monolithOrg.x,
    fgParallax.y + monolithOrg.y,
    DU.SECONDARY_BUDGET_PX * getNarrowScale()
  );

  // Case 1: Releasing a grabbed satellite -> trigger Creation with any partner inside resonance range!
  if (grabbedPiece) {
    let matches = findSynthesisTargets(grabbedPiece, activeSec, fgParallax, noiseAmp, fgOffset);
    matches.forEach((m) => {
      triggerSynthesis(grabbedPiece, m.partner, activeElapsedMs, activeSec, fgParallax, noiseAmp);
    });
    grabbedPiece.isGrabbed = false;
    grabbedPiece = null;
    return;
  }

  // Case 2: Releasing a newly carved Displaced slice from the Monolith!
  if (!isDraggingPiece || !dragStartPt || !dragCurrentPt) return;

  let prof = dragProfile || nextScaleProfile();
  let satRad = dragPreviewRadius;
  let voidRad = dragPreviewVoidRadius;

  let dx = dragCurrentPt.x - dragStartPt.x;
  let dy = dragCurrentPt.y - dragStartPt.y;
  let dragDist = Math.hypot(dx, dy);

  let targetX = dragCurrentPt.x;
  let targetY = dragCurrentPt.y;
  let tracePts = dragTraceRaw.slice();

  if (dragDist < 0.24) {
    let baseAng = Math.hypot(dragStartPt.x, dragStartPt.y) > 0.04
      ? Math.atan2(dragStartPt.y, dragStartPt.x)
      : randRange(0, Math.PI * 2);
    let ang = baseAng + randRange(-0.35, 0.35);
    let outDist = stage.monolithRadiusRatio + satRad * (prof.tier === "LARGE" ? 0.68 : 1.05) + randRange(0.06, 0.18);
    targetX = Math.cos(ang) * outDist;
    targetY = Math.sin(ang) * outDist;
    tracePts = null;
  }

  let clampedVoid = clampVoidInsideMonolith(dragStartPt, voidRad, stage.monolithRadiusRatio);
  let vx = clampedVoid.x;
  let vy = clampedVoid.y;
  let finalTarget = clampToSafeNorm(targetX, targetY, satRad);

  let coreOrbSpec = FIGMA_ORB_SPECS[nextFigmaOrbIndex(FIGMA_ORB_SPECS.length)];
  let satOrbSpec = liveSatOrbSpec || pickOrbSpecForProfile(prof);
  let useRealCutout = liveUseRealCutout;
  liveUseRealCutout = false;
  liveSatOrbSpec = null;

  let newPiece = new CarvedPiece({
    vx,
    vy,
    px: dragCurrentPt.x,
    py: dragCurrentPt.y,
    tx: finalTarget.x,
    ty: finalTarget.y,
    radiusRatio: satRad,
    satRadiusRatio: satRad,
    voidRadiusRatio: voidRad,
    scaleTier: prof.tier,
    isSynthesized: false, // Starts as pure DISPLACEMENT (empty void + solitary satellite!)
    createdAtMs: activeElapsedMs,
    tracePoints: tracePts,
    satOrbSpec,
    coreOrbSpec,
    useRealCutout,
  });

  stage.pieces.push(newPiece);

  // If user dropped the carved slice right beside an existing satellite, synthesize Creation immediately!
  let dropMatches = findSynthesisTargets(newPiece, activeSec, fgParallax, noiseAmp, fgOffset);
  dropMatches.forEach((m) => {
    if (m.kind === "satellite") {
      triggerSynthesis(newPiece, m.partner, activeElapsedMs, activeSec, fgParallax, noiseAmp);
    }
  });

  enforceMaxPieces(activeElapsedMs);

  isDraggingPiece = false;
  dragStartPt = null;
  dragCurrentPt = null;
  dragProfile = null;
  dragTraceRaw = [];
}

function keyPressed() {
  if (!isReady) return;
  if (key === "r" || key === "R") {
    if (window.Exp3Sound) window.Exp3Sound.unlock();
    // Regenerate a brand-new unique Mode 1 Generative Collage variation!
    stage = createGenerativeStage(activeElapsedMs);
  }
}

function windowResized() {
  currentDpr = computeTargetDpr();
  pixelDensity(currentDpr);
  resizeCanvas(windowWidth, windowHeight);
  if (voidShader) {
    ortho(-width / 2, width / 2, -height / 2, height / 2, -1000, 1000);
  }
  updateDesignScale();
  syncGrainZoom();
  if (inputCtrl) inputCtrl.refreshBounds(containerEl);
}
