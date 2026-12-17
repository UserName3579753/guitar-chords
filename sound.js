// sound.js v2.4 (sound on/off is remembered) - REAL guitar samples (Meta Steel Guitar, CC0) with the synthetic guitar as a safety net
// ---------------------------------------------------------------------------
// - Every note on every string (frets 0-12) plays the matching recording from  sounds/steel/
//   (medium velocity "Vel02"; the file name contains the string, so the tone matches the string).
// - The 77 files (~6 MB) are downloaded in the background the first time the app opens, stored on
//   the phone (Cache API) and decoded one by one. After that the app also works offline.
// - If a sound is not ready yet or is missing, the synthetic Karplus-Strong tone is played instead,
//   so the app is never silent.
// - Files that fail to download are retried automatically (a few seconds later, and when the phone gets net
//   again), and a missing file is fetched the moment a note needs it.
// - v2.2: the sound keeps working after the app has been in the background / unused for a long time.
//   iOS can suspend or "interrupt" the audio engine. Now every tap wakes it up, a note waits until the engine
//   runs, and if the engine is dead it is rebuilt automatically (no need to restart the app).
// - v2.3: the engine is now rebuilt INSIDE the tap (iOS only allows a new/resumed engine to start during the tap itself;
//   v2.2 waited 0.7 s first, so the rebuilt engine stayed silent). Also rebuilt after the app has been in the background
//   for a while, or if the engine claims to run but its clock is frozen.
// - Keep the exports below unchanged, then the rest of the app keeps working.
//
// Conventions:
//   - "stringLow"  : 0 = low E (6th) ... 5 = high e (1st)   (same order as chord diagrams)
//   - "stringHigh" : 0 = high e (1st) ... 5 = low E (6th)   (same order as the fretboard quiz)
//   - fret         : 0 = open string
// ---------------------------------------------------------------------------

const OPEN_MIDI = [40, 45, 50, 55, 59, 64]; // E2 A2 D3 G3 B3 E4 (low -> high)

// Character per string (index 0 = low E ... 5 = high e).
// bright : how bright the pluck is (lower = darker / more muffled)
// t60    : ring time in seconds until the note has faded away
// pluck  : where the string is plucked (fraction of string length)
// gain   : loudness balance between strings
const VOICE = [
  { bright: 0.30, t60: 3.4, pluck: 0.17, gain: 1.00 },
  { bright: 0.36, t60: 3.1, pluck: 0.17, gain: 1.00 },
  { bright: 0.44, t60: 2.8, pluck: 0.16, gain: 0.98 },
  { bright: 0.54, t60: 2.5, pluck: 0.16, gain: 0.96 },
  { bright: 0.66, t60: 2.2, pluck: 0.15, gain: 0.94 },
  { bright: 0.78, t60: 1.9, pluck: 0.15, gain: 0.92 }
];

const RENDER_SECONDS = 2.6;
const CACHE_LIMIT    = 36;

let ctx       = null;
let master    = null;          // synthetic guitar goes through this "body" filter chain
let sampleBus = null;          // real guitar samples go here (no extra filtering)
let generation = 0;            // raised by stopAll(), so tones that were still waiting to start are dropped
let soundOn  = (() => { try { return localStorage.getItem('guitar.soundOn') !== '0'; } catch (e) { return true; } })();
const cache  = new Map();                 // "string:fret" -> AudioBuffer
const active = new Array(6).fill(null);   // currently ringing note per string

// ---------------------------------------------------------------------------
// Pitch helpers
// ---------------------------------------------------------------------------
export function noteMidi(stringLow, fret) {
  return OPEN_MIDI[stringLow] + fret;
}
function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

// ---------------------------------------------------------------------------
// Sound synthesis (pure function, no browser needed)
// Returns a Float32Array with one plucked-string note.
// ---------------------------------------------------------------------------
export function renderPluck(freq, voice, sr, seconds = RENDER_SECONDS) {
  const total = Math.floor(sr * seconds);
  const out   = new Float32Array(total);

  // Delay-line length so the loop resonates exactly at "freq"
  const N    = sr / freq;
  const D    = N - 0.5;                       // the averaging filter adds 0.5 sample
  const L    = Math.max(2, Math.floor(D - 0.5));
  const frac = D - L;                         // 0.5 .. 1.5 samples, handled by an allpass filter
  const a    = (1 - frac) / (1 + frac);
  const loopGain = Math.pow(0.001, 1 / (voice.t60 * freq)); // -60 dB after t60 seconds

  // Start excitation: soft noise burst, darker for thick strings
  const line = new Float32Array(L);
  let seed = 12345 + Math.round(freq * 10);
  let lp = 0;
  for (let i = 0; i < L; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const x = (seed / 4294967296) * 2 - 1;
    lp += voice.bright * (x - lp);
    line[i] = lp;
  }
  // Pluck position (comb filter) gives a more natural tone
  const k   = Math.max(1, Math.round(L * voice.pluck));
  const tmp = line.slice();
  for (let i = 0; i < L; i++) line[i] = tmp[i] - tmp[(i + k) % L];
  // Remove DC offset and scale to full range
  let mean = 0;
  for (let i = 0; i < L; i++) mean += line[i];
  mean /= L;
  let peak0 = 1e-9;
  for (let i = 0; i < L; i++) { line[i] -= mean; peak0 = Math.max(peak0, Math.abs(line[i])); }
  for (let i = 0; i < L; i++) line[i] /= peak0;

  // Karplus-Strong loop
  let idx = 0, prev = 0, apx = 0, apy = 0;
  for (let n = 0; n < total; n++) {
    const y = line[idx];
    out[n] = y;
    const f  = 0.5 * (y + prev) * loopGain;
    prev = y;
    const ap = a * f + apx - a * apy;
    apx = f; apy = ap;
    line[idx] = ap;
    if (++idx === L) idx = 0;
  }

  // Normalise, short fade-in (no click) and fade-out
  let peak = 1e-9;
  for (let n = 0; n < total; n++) peak = Math.max(peak, Math.abs(out[n]));
  const scale   = (0.9 / peak) * voice.gain;
  const fadeIn  = Math.floor(sr * 0.002);
  const fadeOut = Math.floor(sr * 0.4);
  for (let n = 0; n < total; n++) {
    let g = scale;
    if (n < fadeIn) g *= n / fadeIn;
    if (n > total - fadeOut) g *= 0.5 * (1 + Math.cos(Math.PI * (n - (total - fadeOut)) / fadeOut));
    out[n] *= g;
  }
  return out;
}


// ---------------------------------------------------------------------------
// Real guitar samples (Meta Steel Guitar, CC0)
// ---------------------------------------------------------------------------
const SAMPLE_BASE      = new URL('sounds/steel/', import.meta.url).href;
const SAMPLE_CACHE     = 'guitar-steel-v1';            // change the number to force a fresh download
const SAMPLE_MAX_FRET  = 12;
const SAMPLE_LEVEL     = 0.85;                         // every sample is balanced to this peak level
const STRING_FILE      = ['LowE', 'A', 'D', 'G', 'B', 'HighE'];
const NOTE_FILE        = ['C', 'Cs', 'D', 'Ds', 'E', 'F', 'Fs', 'G', 'Gs', 'A', 'As', 'B'];
const SEMITONE         = Math.pow(2, 1 / 12);

const samples = new Map();     // file name -> { raw: ArrayBuffer|null, buf: AudioBuffer|null, gain, failed, decoding }

// Which file (and playback speed) belongs to a string + fret. null = no sample (synthetic is used).
export function sampleSpec(stringLow, fret) {
  if (!(stringLow >= 0 && stringLow <= 5) || !(fret >= 0 && fret <= SAMPLE_MAX_FRET)) return null;
  let midi = OPEN_MIDI[stringLow] + fret, rate = 1;
  // B2 was not recorded on the low E string: play the A#2 recording a semitone up (same as Meta's own map)
  if (stringLow === 0 && midi === 47) { midi = 46; rate = SEMITONE; }
  const file = 'INSGuitarSteel_String' + STRING_FILE[stringLow] + '_Vel02_' +
               NOTE_FILE[midi % 12] + (Math.floor(midi / 12) - 1) + '_01.ogg';
  return { file, rate };
}
export function allSampleFiles() {
  const set = new Set();
  for (let st = 0; st < 6; st++) for (let f = 0; f <= SAMPLE_MAX_FRET; f++) set.add(sampleSpec(st, f).file);
  return [...set];
}

// ----- decoding (one file at a time, in the background) -----
const decodeQueue = [];
let   pumping     = false;
async function pumpDecode() {
  if (pumping) return;
  pumping = true;
  while (decodeQueue.length) await decodeFile(decodeQueue.shift());
  pumping = false;
}
function decodeFile(file) {
  const s = samples.get(file);
  if (!s) return Promise.resolve(null);
  if (s.buf) return Promise.resolve(s.buf);
  if (s.decoding) return s.decoding;
  if (!s.raw || s.failed) return Promise.resolve(null);
  const c = ensureCtx();
  if (!c) return Promise.resolve(null);
  s.decoding = (async () => {
    try {
      const buf = await c.decodeAudioData(s.raw.slice(0));
      const ch = buf.getChannelData(0);
      let peak = 1e-6;
      for (let i = 0; i < ch.length; i++) { const v = Math.abs(ch[i]); if (v > peak) peak = v; }
      s.gain = Math.min(4, SAMPLE_LEVEL / peak);
      s.buf = buf;
    } catch (e) {
      if (c === ctx) s.failed = true;              // a real decoding error
      else { s.decoding = null; return null; }     // the engine was rebuilt meanwhile: keep the raw data, try again later
    }
    s.raw = null;
    s.decoding = null;
    return s.buf;
  })();
  return s.decoding;
}

// ----- download (parallel, stored on the phone, with automatic retry) -----
const failedFiles = new Set();      // files that could not be downloaded (yet)
const inflight    = new Map();      // file -> promise while it is being fetched
const lastTry     = new Map();      // file -> time of the last on-demand attempt
const RETRY_MS    = [4000, 12000, 30000];   // automatic retries after the first pass
let progressCb = null, attempts = 0, initialDone = false, retryRound = 0, retryTimer = null, retrying = false;
let cachePromise = null;
let preloadPromise = null;

function getCache() {
  if (!cachePromise) cachePromise = ('caches' in window) ? caches.open(SAMPLE_CACHE).catch(() => null) : Promise.resolve(null);
  return cachePromise;
}
function report() {
  if (!progressCb) return;
  const total = allSampleFiles().length;
  try {
    progressCb({
      total, loaded: samples.size, done: attempts, failed: failedFiles.size, missing: [...failedFiles],
      finished: initialDone, retrying: retrying || retryTimer !== null
    });
  } catch (e) {}
}

// Fetch one file (from the phone's storage if it is there, otherwise from the net) and queue it for decoding.
function loadFile(file) {
  if (samples.has(file)) return Promise.resolve(true);
  if (inflight.has(file)) return inflight.get(file);
  const p = (async () => {
    try {
      const cache = await getCache();
      const url = SAMPLE_BASE + file;
      let resp = cache ? await cache.match(url) : undefined;
      if (!resp) {
        resp = await fetch(url);
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        if (cache) { try { await cache.put(url, resp.clone()); } catch (e) {} }
      }
      const raw = await resp.arrayBuffer();
      samples.set(file, { raw, buf: null, gain: 1, failed: false, decoding: null });
      failedFiles.delete(file);
      decodeQueue.push(file);
      pumpDecode();
      return true;
    } catch (e) {
      failedFiles.add(file);
      return false;
    } finally {
      inflight.delete(file);
    }
  })();
  inflight.set(file, p);
  return p;
}

// A note needs a file that is not downloaded: fetch it now (it plays as the real guitar from the next time)
function requestSample(file) {
  if (samples.has(file) || inflight.has(file)) return;
  const now = Date.now();
  if (now - (lastTry.get(file) || 0) < 8000) return;
  lastTry.set(file, now);
  loadFile(file).then(() => report());
}

function scheduleRetry() {
  if (retryTimer || retrying || !failedFiles.size) return;
  if (retryRound >= RETRY_MS.length) { report(); return; }
  retryTimer = setTimeout(async () => {
    retryTimer = null; retryRound++; retrying = true; report();
    await Promise.all([...failedFiles].map(loadFile));
    retrying = false; report();
    if (failedFiles.size) scheduleRetry();
  }, RETRY_MS[retryRound]);
  report();
}

// onProgress({ total, loaded, done, failed, missing, finished, retrying }) is called while the files are fetched.
export function startSamplePreload(onProgress) {
  if (onProgress) progressCb = onProgress;
  if (preloadPromise) { report(); return preloadPromise; }
  const queue = allSampleFiles();
  report();
  const worker = async () => {
    while (queue.length) {
      await loadFile(queue.shift());
      attempts++;
      report();
    }
  };
  preloadPromise = Promise.all([worker(), worker(), worker(), worker()]).then(() => {
    initialDone = true;
    report();
    scheduleRetry();
  });
  // when the phone gets net again: try the missing files once more
  window.addEventListener('online', () => {
    if (!failedFiles.size) return;
    clearTimeout(retryTimer); retryTimer = null; retryRound = 0;
    scheduleRetry();
  });
  return preloadPromise;
}
export function missingSampleFiles() { return [...failedFiles]; }
export function sampleStatus() {
  let decoded = 0;
  samples.forEach(s => { if (s.buf) decoded++; });
  return { total: allSampleFiles().length, downloaded: samples.size, decoded };
}

// ---------------------------------------------------------------------------
// Audio engine (browser)
// ---------------------------------------------------------------------------
function ensureCtx() {
  if (ctx && ctx.state === 'closed') ctx = null;   // a closed engine can never be used again
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;

  // iOS 16.4+: try to play sound even if the ring switch is on silent. (Ignored if unsupported.)
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}

  ctx = new AC();

  // Simple "guitar body": a little warmth at the bottom, a little less top end, and a limiter
  const body1 = ctx.createBiquadFilter();
  body1.type = 'peaking'; body1.frequency.value = 110; body1.gain.value = 4; body1.Q.value = 1.1;
  const body2 = ctx.createBiquadFilter();
  body2.type = 'peaking'; body2.frequency.value = 230; body2.gain.value = 2.5; body2.Q.value = 1.2;
  const top = ctx.createBiquadFilter();
  top.type = 'highshelf'; top.frequency.value = 4500; top.gain.value = -6;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 20; comp.ratio.value = 4;
  comp.attack.value = 0.003; comp.release.value = 0.25;
  const out = ctx.createGain();
  out.gain.value = 0.8;

  body1.connect(body2); body2.connect(top); top.connect(comp); comp.connect(out); out.connect(ctx.destination);
  master = body1;

  // Real guitar samples skip the "body" filters (the recordings already have a body) but share the limiter
  sampleBus = ctx.createGain();
  sampleBus.gain.value = 1;
  sampleBus.connect(comp);
  return ctx;
}

// ---------------------------------------------------------------------------
// Keeping the engine alive (iOS suspends / interrupts it after a long time in the background)
// ---------------------------------------------------------------------------
// The golden rule of iOS: an engine can only be started (resumed / created) DURING a tap. So everything that
// wakes or rebuilds the engine happens synchronously in revive(), which runs at the very start of every tap.
let builtAt = 0, lastRebuild = 0, hiddenAt = 0, sample = null;   // sample = clock check { wall, audio, c }
const HIDDEN_REBUILD_MS = 20000;   // app has been in the background this long: build a fresh engine to be safe

// Throw the old engine away and build a new one (decoded samples are kept: they work in any engine)
function rebuildCtx() {
  const old = ctx;
  ctx = null; master = null; sampleBus = null; sample = null;
  active.fill(null);
  try { if (old) old.close().catch(() => {}); } catch (e) {}
  lastRebuild = Date.now();
  return ensureCtx();
}

// Start the engine + play one silent sample (this is what really "unlocks" it on iOS)
function kick(c) {
  if (!c) return;
  try { c.resume().catch(() => {}); } catch (e) {}
  try {
    const b = c.createBuffer(1, 1, c.sampleRate);
    const src = c.createBufferSource();
    src.buffer = b; src.connect(c.destination); src.start(0);
  } catch (e) {}
}

// Must be called synchronously inside a tap. Checks the engine and wakes / rebuilds it if needed.
function revive() {
  const now = Date.now();
  let c = ctx;
  if (c && c.state === 'closed') { ctx = null; c = null; }
  if (!c) { c = ensureCtx(); if (c) { builtAt = now; kick(c); } return c; }

  let need = false;
  if (c.state !== 'running') need = true;                                   // asleep / "interrupted"
  else {
    if (hiddenAt && now - hiddenAt > HIDDEN_REBUILD_MS) need = true;        // was in the background for a while
    if (!sample || sample.c !== c) sample = { wall: now, audio: c.currentTime, c };
    else if (now - sample.wall >= 3000) {                                   // "running" but is the clock really moving?
      const wallSec = (now - sample.wall) / 1000, audioSec = c.currentTime - sample.audio;
      if (audioSec < wallSec * 0.5) need = true;
      sample = { wall: now, audio: c.currentTime, c };
    }
  }
  if (c.state === 'running' && !need) { if (hiddenAt && now - hiddenAt <= HIDDEN_REBUILD_MS) hiddenAt = 0; return c; }

  // Do not rebuild an engine that was only just built (it may still be starting up) - just give it a nudge
  if (need && now - builtAt > 2000 && now - lastRebuild > 1500) {
    c = rebuildCtx();
    if (c) builtAt = now;
    hiddenAt = 0;
  }
  if (c && c.state !== 'running') kick(c);
  return c;
}

// Resolves with a running engine, or null if the phone will not start one within "ms" milliseconds
function waitRunning(ms) {
  return new Promise(res => {
    const t0 = performance.now();
    const check = () => {
      const c = ctx;
      if (c && c.state === 'running') { res(c); return; }
      if (performance.now() - t0 > ms) { res(null); return; }
      setTimeout(check, 25);
    };
    check();
  });
}

// Every tap anywhere checks the engine (a tap is the only moment iOS allows it to be started)
['touchend', 'click'].forEach(ev => document.addEventListener(ev, () => { if (ctx) revive(); }, { capture: true, passive: true }));
// Remember when the app went to the background
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  // Coming back to the app: try a gentle resume (works if iOS allows it; otherwise the next tap does it)
  if (ctx && ctx.state !== 'running') { try { ctx.resume().catch(() => {}); } catch (e) {} }
});
window.addEventListener('pageshow', () => {
  if (ctx && ctx.state !== 'running') { try { ctx.resume().catch(() => {}); } catch (e) {} }
});

function getBuffer(c, stringLow, fret) {
  const key = stringLow + ':' + fret;
  let buf = cache.get(key);
  if (buf) { cache.delete(key); cache.set(key, buf); return buf; }   // refresh order
  const freq = midiToFreq(noteMidi(stringLow, fret));
  const data = renderPluck(freq, VOICE[stringLow], c.sampleRate);
  buf = c.createBuffer(1, data.length, c.sampleRate);
  buf.copyToChannel(data, 0);
  cache.set(key, buf);
  if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  return buf;
}

// A string can only ring one note at a time: damp the previous note on this string
function damp(stringLow, t) {
  const prev = active[stringLow];
  if (!prev) return;
  try {
    prev.g.gain.cancelScheduledValues(t);
    prev.g.gain.setTargetAtTime(0, t, 0.015);
    prev.src.stop(t + 0.12);
  } catch (e) {}
}
function register(stringLow, src, g) {
  const voice = { src, g };
  active[stringLow] = voice;
  src.onended = () => { if (active[stringLow] === voice) active[stringLow] = null; };
}

function playSynth(c, stringLow, fret, t, velocity) {
  const buf = getBuffer(c, stringLow, fret);
  damp(stringLow, t);
  const src = c.createBufferSource();
  src.buffer = buf;
  const g = c.createGain();
  g.gain.value = velocity;
  src.connect(g); g.connect(master);
  src.start(t);
  register(stringLow, src, g);
}

function playSample(c, stringLow, s, rate, t, velocity) {
  damp(stringLow, t);
  const src = c.createBufferSource();
  src.buffer = s.buf;
  if (rate !== 1) src.playbackRate.value = rate;
  const g = c.createGain();
  const v = velocity * s.gain;
  const endT = t + s.buf.duration / rate;
  g.gain.setValueAtTime(0, t);                              // tiny fade-in: no click
  g.gain.linearRampToValueAtTime(v, t + 0.002);
  g.gain.setValueAtTime(v, Math.max(t + 0.003, endT - 0.2)); // soft fade-out at the very end
  g.gain.linearRampToValueAtTime(0, endT);
  src.connect(g); g.connect(sampleBus);
  src.start(t);
  register(stringLow, src, g);
}

function pluck(stringLow, fret, delaySec, velocity) {
  if (!(stringLow >= 0 && stringLow <= 5)) return;
  const c = ensureCtx();
  if (!c) return;
  if (c.state === 'running') { pluckNow(c, stringLow, fret, delaySec, velocity); return; }
  // The engine is asleep (the tap has already tried to wake / rebuild it): wait for it, then play.
  // A stopAll() meanwhile cancels the note, and a note is never played "late" in a burst.
  const gen = generation;
  try { c.resume().catch(() => {}); } catch (e) {}
  waitRunning(1500).then(c2 => {
    if (gen !== generation || !c2) return;
    pluckNow(c2, stringLow, fret, delaySec, velocity);
  });
}

function pluckNow(c, stringLow, fret, delaySec, velocity) {
  const t    = c.currentTime + delaySec + 0.005;
  const spec = sampleSpec(stringLow, fret);
  const s    = spec && samples.get(spec.file);

  if (s && s.buf) {                                          // normal case: real guitar, ready
    playSample(c, stringLow, s, spec.rate, t, velocity);
    return;
  }
  if (s && !s.failed && (s.raw || s.decoding)) {             // downloaded, just not decoded yet: wait a moment
    const gen = generation;
    decodeFile(spec.file).then(buf => {
      if (gen !== generation) return;                        // stopAll() was called meanwhile
      const cc = ensureCtx();
      if (!cc || cc.state !== 'running') return;
      const t2 = Math.max(t, cc.currentTime + 0.005);
      if (buf) playSample(cc, stringLow, s, spec.rate, t2, velocity);
      else playSynth(cc, stringLow, fret, t2, velocity);
    });
    return;
  }
  if (spec) requestSample(spec.file);                        // not downloaded: fetch it now, for the next time
  playSynth(c, stringLow, fret, t, velocity);                // ...and play the synthetic safety net this time
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

// Call this inside a tap/click (iOS only allows sound after a user tap).
export function unlockAudio() {
  const c = revive() || ensureCtx();
  if (!c) return false;
  return true;
}

export function isSoundSupported() {
  return !!(window.AudioContext || window.webkitAudioContext);
}

// Sound on/off (used by the speaker button in the quizzes)
export function isSoundOn()       { return soundOn; }
export function setSoundOn(on)    { soundOn = !!on; try { localStorage.setItem('guitar.soundOn', soundOn ? '1' : '0'); } catch (e) {} if (!soundOn) stopAll(); return soundOn; }
export function toggleSound()     { return setSoundOn(!soundOn); }

// One note, fretboard-quiz order (stringHigh: 0 = high e ... 5 = low E). Respects the sound on/off button.
export function playFret(stringHigh, fret) {
  if (!soundOn) return;
  pluck(5 - stringHigh, fret, 0, 1);
}

// One note, chord-diagram order (stringLow: 0 = low E ... 5 = high e). Respects the sound on/off button.
export function playChordString(stringLow, fret, delaySec = 0) {
  if (!soundOn) return;
  pluck(stringLow, fret, delaySec, 1);
}

// A whole chord, strummed from low E to high e.
// frets: array of 6 values, index 0 = low E ... 5 = high e. Use -1 (or null) for a muted string, 0 for open.
// This is an explicit "Play" press, so it ignores the sound on/off button.
// Returns the strum length in milliseconds.
export function playChord(frets, strumMs = 38) {
  unlockAudio();
  let n = 0;
  for (let s = 0; s < 6; s++) {
    const f = frets[s];
    if (f === null || f === undefined || f < 0) continue;
    pluck(s, f, (n * strumMs) / 1000, 0.82 + 0.03 * n);
    n++;
  }
  return Math.max(0, (n - 1) * strumMs);
}

export function stopAll() {
  generation++;
  if (!ctx) return;
  const t = ctx.currentTime;
  for (let s = 0; s < 6; s++) {
    const v = active[s];
    if (!v) continue;
    try { v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, 0.02); v.src.stop(t + 0.15); } catch (e) {}
    active[s] = null;
  }
}


// ---------------------------------------------------------------------------
// v1.1 additions (used by the metronome, ear quizzes, tuner and microphone)
// ---------------------------------------------------------------------------

// The shared audio engine (the microphone and the metronome use the same one)
export function getAudioContext() { return ensureCtx(); }

// iOS: 'play-and-record' while the microphone is on, 'playback' otherwise. Ignored where unsupported.
export function setAudioSessionType(type) {
  try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) {}
}

// One note, chord-diagram order (stringLow: 0 = low E ... 5 = high e).
// An explicit "play this" - it ignores the sound on/off button (used by the ear quizzes and the tuner).
export function playNote(stringLow, fret) {
  unlockAudio();
  pluck(stringLow, fret, 0, 1);
}

// Metronome click at an exact time (seconds on the audio clock).
export function playClick(when, accent) {
  const c = ensureCtx();
  if (!c) return;
  const t = Math.max(when, c.currentTime);
  const osc = c.createOscillator();
  const g   = c.createGain();
  osc.type = 'triangle';
  osc.frequency.value = accent ? 1560 : 1040;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(accent ? 0.95 : 0.7, t + 0.002);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  osc.connect(g); g.connect(c.destination);
  osc.start(t);
  osc.stop(t + 0.09);
}
