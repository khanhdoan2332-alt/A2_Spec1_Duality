/**
 * DUALITY — Experiment 3 (Echo of Erasure) Artwork Sound Engine
 * Strictly plays the 3 core artwork sounds only (no ambient bed, ready for main site integration):
 *   1. exp3_pull.wav          — pulling/carving a slice out of the monolith (Displacement)
 *   2. exp3_new_pattern.wav   — new circular monolith pattern & 3 staggered circles flying out (Reload / [R])
 *   3. exp3_connect_1..7.wav  — 7 warm velvet pentatonic notes (G3 A3 C4 D4 E4 G4 A4) for flowing Creation melody
 *
 * Flowing Generative Melody Theory (Connect — 7-Note Warm Pentatonic):
 *   - Scale: G3, A3, C4, D4, E4, G4, A4 (full warm A-minor / C-major pentatonic, zero dissonance on overlap)
 *   - Wave Momentum (Melodic Arcs): moves smoothly in rising/falling phrases (2-3 notes) instead of jittering
 *   - Gap-Fill Counterpoint: after any wide leap (>= 3 steps), gracefully steps back inward
 *   - 3-Note Freshness Memory: prevents repeats and suppresses recent 3-note loops so it never feels stiff
 *   - Gentle Phrase Cadence + Occasional Whisper Harmony: settles softly toward A3/C4/E4 on beat 4,
 *     with an occasional delayed soft harmonic shadow (5th/octave bloom) for human warmth
 */
(function initExp3SoundEngine() {
  const SFX_VOLUME = 0.88;

  const FILES = {
    pull: "./assets/audio/exp3_pull.wav",
    newPattern: "./assets/audio/exp3_new_pattern.wav",
    connect1: "./assets/audio/exp3_connect_1.wav", // 0: G3 (warm deep)
    connect2: "./assets/audio/exp3_connect_2.wav", // 1: A3 (soulful root)
    connect3: "./assets/audio/exp3_connect_3.wav", // 2: C4 (approved warm)
    connect4: "./assets/audio/exp3_connect_4.wav", // 3: D4 (approved warm)
    connect5: "./assets/audio/exp3_connect_5.wav", // 4: E4 (approved warm)
    connect6: "./assets/audio/exp3_connect_6.wav", // 5: G4 (velvet rounded)
    connect7: "./assets/audio/exp3_connect_7.wav", // 6: A4 (soft high cloud)
  };

  // Smooth voice-leading base weights across 0..6 (G3, A3, C4, D4, E4, G4, A4)
  const MARKOV_WEIGHTS = [
    [0.00, 0.36, 0.38, 0.18, 0.08, 0.00, 0.00], // from G3 -> A3, C4, D4, E4
    [0.20, 0.00, 0.36, 0.24, 0.16, 0.04, 0.00], // from A3 -> C4, D4, G3, E4
    [0.10, 0.24, 0.00, 0.32, 0.24, 0.10, 0.00], // from C4 -> D4, E4, A3, G4
    [0.04, 0.14, 0.28, 0.00, 0.32, 0.18, 0.04], // from D4 -> E4, C4, G4, A3
    [0.00, 0.10, 0.22, 0.28, 0.00, 0.28, 0.12], // from E4 -> D4, G4, C4, A4
    [0.00, 0.04, 0.10, 0.22, 0.38, 0.00, 0.26], // from G4 -> E4, A4, D4
    [0.00, 0.00, 0.08, 0.18, 0.34, 0.40, 0.00], // from A4 -> G4, E4, D4 (gentle drift down)
  ];

  // Consonant soft companion harmony pairs (idx -> gentle companion idx)
  const HARMONY_SHADOW = {
    0: 4, // G3 -> soft E4
    1: 4, // A3 -> soft E4 (warm 5th)
    2: 5, // C4 -> soft G4 (warm 5th)
    3: 1, // D4 -> soft A3
    4: 1, // E4 -> soft A3 (warm root)
    5: 2, // G4 -> soft C4
    6: 4, // A4 -> soft E4
  };

  const CADENCE_ANCHORS = new Set([1, 2, 4]); // A3, C4, E4 (warm A-minor / C-major pillars)
  const PHRASE_DYNAMICS = [0.88, 0.78, 0.84, 0.74];

  let useHtmlFallback = window.location.protocol === "file:";
  let ctx = null;
  const buffers = {};
  let preloadPromise = null;
  let unlocked = false;

  let lastPullMs = 0;
  let lastPatternMs = 0;
  let lastConnectMs = 0;

  // Flowing melodic-arc state
  let curNote = -1;
  let history = [];      // last 3 notes for anti-repetition freshness
  let lastJump = 0;
  let trend = 1;         // +1 ascending wave, -1 descending wave
  let trendSteps = 0;
  let phraseBeat = 0;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function pickWeighted(weights) {
    let total = 0;
    for (let i = 0; i < weights.length; i++) total += weights[i];
    if (total <= 0) return 2;
    let r = Math.random() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) return i;
    }
    return weights.length - 1;
  }

  function resetMelodyState() {
    curNote = -1;
    history = [];
    lastJump = 0;
    trend = Math.random() < 0.5 ? 1 : -1;
    trendSteps = 0;
    phraseBeat = 0;
  }

  function nextMelodicNote(nowMs) {
    // Fresh warm opening on first touch or after long stillness (> 7s)
    if (curNote < 0 || (lastConnectMs > 0 && nowMs - lastConnectMs > 7000)) {
      const openings = [1, 2, 3, 4]; // A3, C4, D4, E4
      const start = openings[Math.floor(Math.random() * openings.length)];
      curNote = start;
      history = [start];
      lastJump = 0;
      trend = start <= 2 ? 1 : -1;
      trendSteps = 0;
      phraseBeat = 0;
      return { idx: curNote, vol: PHRASE_DYNAMICS[0], bloomHarmony: false };
    }

    const w = MARKOV_WEIGHTS[curNote].slice();

    // 1. Wave Momentum (Melodic Arc): encourage 2-3 smooth notes flowing in the same direction,
    //    then naturally turn back so the melody rises and falls like breathing
    if (curNote <= 1) {
      trend = 1;
      trendSteps = 0;
    } else if (curNote >= 5) {
      trend = -1;
      trendSteps = 0;
    } else if (trendSteps >= 3 || (trendSteps >= 2 && Math.random() < 0.45)) {
      trend = -trend;
      trendSteps = 0;
    }

    for (let i = 0; i < 7; i++) {
      const diff = i - curNote;
      if (diff * trend > 0) w[i] *= 1.85;
      else if (diff * trend < 0) w[i] *= 0.65;
    }

    // 2. Gap-Fill Counterpoint Rule: after a wide leap (>= 3 degrees), step gracefully back inward
    if (Math.abs(lastJump) >= 3) {
      const backDir = lastJump > 0 ? -1 : 1;
      for (let i = 0; i < 7; i++) {
        const step = (i - curNote) * backDir;
        if (step === 1 || step === 2) w[i] *= 3.0;
        else if (step <= 0) w[i] *= 0.2;
      }
    }

    // 3. 3-Note Freshness Memory: strongly suppresses loops & recent repeats
    const nHist = history.length;
    if (nHist >= 1) w[history[nHist - 1]] = 0;        // never repeat same note
    if (nHist >= 2) w[history[nHist - 2]] *= 0.14;    // strongly avoid A -> B -> A
    if (nHist >= 3) w[history[nHist - 3]] *= 0.42;    // discourage tight 3-note cycling

    // 4. 4-Beat Phrase Cadence Gravity: softly lean toward A3 / C4 / E4 on beat 4
    const beat = (phraseBeat + 1) % 4;
    if (beat === 3) {
      for (let i = 0; i < 7; i++) {
        if (CADENCE_ANCHORS.has(i)) w[i] *= 1.9;
      }
    }

    const chosen = pickWeighted(w);
    const jump = chosen - curNote;
    if (jump * trend > 0) trendSteps += 1;
    else {
      trend = jump > 0 ? 1 : -1;
      trendSteps = 1;
    }

    lastJump = jump;
    curNote = chosen;
    history.push(chosen);
    if (history.length > 3) history.shift();
    phraseBeat = beat;

    const vol = PHRASE_DYNAMICS[beat] * (0.95 + Math.random() * 0.10);
    // Occasional gentle harmonic shadow bloom on phrase endings (beat 4) for organic warmth
    const bloomHarmony = beat === 3 && Math.random() < 0.35;
    return { idx: curNote, vol, bloomHarmony };
  }

  function ensureWebAudio() {
    if (useHtmlFallback) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) {
        useHtmlFallback = true;
        return null;
      }
      ctx = new AC();
    }
    return ctx;
  }

  function preloadBuffers() {
    if (useHtmlFallback) return Promise.resolve();
    if (preloadPromise) return preloadPromise;
    const ac = ensureWebAudio();
    if (!ac) return Promise.resolve();
    preloadPromise = Promise.all(
      Object.entries(FILES).map(async ([key, url]) => {
        const resp = await fetch(url);
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        const ab = await resp.arrayBuffer();
        buffers[key] = await ac.decodeAudioData(ab);
      })
    ).catch(() => {
      useHtmlFallback = true;
    });
    return preloadPromise;
  }

  function playOneShot(key, { volume = 1.0, rate = 1.0, allowBeforeGesture = false } = {}) {
    if ((!unlocked && !allowBeforeGesture) || document.hidden) return;

    const finalVol = clamp(volume * SFX_VOLUME, 0.0, 1.0);
    const finalRate = clamp(rate, 0.70, 1.40);

    if (useHtmlFallback) {
      try {
        const a = new Audio(FILES[key]);
        a.volume = finalVol;
        a.playbackRate = finalRate;
        a.preservesPitch = false;
        a.play().catch(() => {});
      } catch (_) {}
      return;
    }

    const ac = ensureWebAudio();
    const buf = buffers[key];
    if (!ac || !buf) return;
    if (ac.state === "suspended") {
      ac.resume().catch(() => {});
      if (!unlocked) return;
    }

    const src = ac.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = finalRate;

    const g = ac.createGain();
    g.gain.value = finalVol;
    src.connect(g);
    g.connect(ac.destination);
    src.start(0);
  }

  function unlock() {
    if (unlocked) {
      if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
      return;
    }
    unlocked = true;
    if (!useHtmlFallback) {
      const ac = ensureWebAudio();
      if (ac && ac.state === "suspended") ac.resume().catch(() => {});
      preloadBuffers();
    }
  }

  function onFirstGesture() {
    unlock();
    window.removeEventListener("pointerdown", onFirstGesture, true);
    window.removeEventListener("keydown", onFirstGesture, true);
  }
  window.addEventListener("pointerdown", onFirstGesture, true);
  window.addEventListener("keydown", onFirstGesture, true);
  window.addEventListener("DOMContentLoaded", () => {
    if (!useHtmlFallback) preloadBuffers();
  });

  window.Exp3Sound = {
    unlock,

    /** 01 Pull — pitch adapts softly to carved slice size */
    playPull(radiusRatio = 0.16, vol = 0.92) {
      const now = performance.now();
      if (now - lastPullMs < 90) return;
      lastPullMs = now;
      const sizeNorm = clamp((radiusRatio - 0.08) / 0.22, 0, 1);
      const sizeRate = 1.10 - 0.22 * sizeNorm;
      const jitter = 1.0 + (Math.random() - 0.5) * 0.05;
      playOneShot("pull", { volume: vol, rate: sizeRate * jitter });
    },

    /** 02 New Pattern — synced to monolith rise (720ms) + 3 circles flying out (80ms stagger, 960ms glide) */
    playNewPattern() {
      const now = performance.now();
      if (now - lastPatternMs < 350) return;
      lastPatternMs = now;

      resetMelodyState();

      const rate = 0.985 + Math.random() * 0.03;
      if (!useHtmlFallback && !buffers.newPattern) {
        const triggeredAt = now;
        preloadBuffers().then(() => {
          if (performance.now() - triggeredAt < 350) {
            playOneShot("newPattern", { volume: 0.92, rate, allowBeforeGesture: true });
          }
        });
        return;
      }
      playOneShot("newPattern", { volume: 0.92, rate, allowBeforeGesture: true });
    },

    /** 03 Connect — 7-note warm velvet flowing melody (G3 A3 C4 D4 E4 G4 A4) */
    playConnect() {
      const now = performance.now();
      if (now - lastConnectMs < 220) return;
      const { idx, vol, bloomHarmony } = nextMelodicNote(now);
      lastConnectMs = now;

      playOneShot("connect" + (idx + 1), { volume: vol, rate: 1.0 });

      if (bloomHarmony && HARMONY_SHADOW[idx] !== undefined) {
        const compIdx = HARMONY_SHADOW[idx];
        setTimeout(() => {
          playOneShot("connect" + (compIdx + 1), { volume: vol * 0.42, rate: 1.0 });
        }, 125);
      }
    },
  };
})();
