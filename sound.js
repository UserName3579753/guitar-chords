// sound.js v1.0 - synthetic guitar sound (Karplus-Strong plucked string)
// ---------------------------------------------------------------------------
// Self-contained: no files are downloaded and it works offline.
// If we later find a library of real guitar recordings, ONLY this file is replaced.
// Keep the exports below unchanged, then the rest of the app keeps working.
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

let ctx      = null;
let master   = null;
let soundOn  = true;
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
// Audio engine (browser)
// ---------------------------------------------------------------------------
function ensureCtx() {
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
  return ctx;
}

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

function pluck(stringLow, fret, delaySec, velocity) {
  const c = ensureCtx();
  if (!c || stringLow < 0 || stringLow > 5) return;
  if (c.state !== 'running') c.resume().catch(() => {});

  const buf = getBuffer(c, stringLow, fret);
  const t   = c.currentTime + delaySec + 0.005;

  // A string can only ring one note at a time: damp the previous note on this string
  const prev = active[stringLow];
  if (prev) {
    try {
      prev.g.gain.cancelScheduledValues(t);
      prev.g.gain.setTargetAtTime(0, t, 0.015);
      prev.src.stop(t + 0.12);
    } catch (e) {}
  }

  const src = c.createBufferSource();
  src.buffer = buf;
  const g = c.createGain();
  g.gain.value = velocity;
  src.connect(g); g.connect(master);
  src.start(t);
  const voice = { src, g };
  active[stringLow] = voice;
  src.onended = () => { if (active[stringLow] === voice) active[stringLow] = null; };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

// Call this inside a tap/click (iOS only allows sound after a user tap).
export function unlockAudio() {
  const c = ensureCtx();
  if (!c) return false;
  if (c.state !== 'running') c.resume().catch(() => {});
  try {
    const b = c.createBuffer(1, 1, c.sampleRate);
    const s = c.createBufferSource();
    s.buffer = b; s.connect(c.destination); s.start(0);
  } catch (e) {}
  return true;
}

export function isSoundSupported() {
  return !!(window.AudioContext || window.webkitAudioContext);
}

// Sound on/off (used by the speaker button in the quizzes)
export function isSoundOn()       { return soundOn; }
export function setSoundOn(on)    { soundOn = !!on; if (!soundOn) stopAll(); return soundOn; }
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
  if (!ctx) return;
  const t = ctx.currentTime;
  for (let s = 0; s < 6; s++) {
    const v = active[s];
    if (!v) continue;
    try { v.g.gain.setTargetAtTime(0, t, 0.02); v.src.stop(t + 0.15); } catch (e) {}
    active[s] = null;
  }
}
