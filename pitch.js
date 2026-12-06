// pitch.js v1.0 - microphone pitch detection (YIN)
// ---------------------------------------------------------------------------
// The microphone is ONLY on between startMic() and stopMic().
// It also stops by itself if the app goes to the background.
// Nothing is recorded or sent anywhere - the sound is analysed live and thrown away.
// ---------------------------------------------------------------------------
import { getAudioContext, unlockAudio, setAudioSessionType } from './sound.js';

const FFT = 4096;
const MIN_FREQ = 60, MAX_FREQ = 1000;      // guitar range (with some room)
const RMS_GATE = 0.008;                    // below this = silence

let refA = 440;                            // A4 in Hz (tuner can change it)
let stream = null, source = null, analyser = null, buf = null;
let timer = null, onReading = null, onStopped = null;
let pausedUntil = 0, lastGood = 0;
let recent = [];                           // last readings (midi) for smoothing

export function setReferenceA(hz) { refA = hz; }
export function getReferenceA()   { return refA; }
export function isMicOn()         { return !!stream; }
export function micSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
         !!(window.AudioContext || window.webkitAudioContext);
}

export const midiFromFreq = f => 69 + 12 * Math.log2(f / refA);
export const freqFromMidi = m => refA * Math.pow(2, (m - 69) / 12);

// Ignore the microphone for a while (used while the app itself plays a tone)
export function pauseMic(ms) {
  pausedUntil = performance.now() + ms;
  recent = [];
}

// Start listening. onRead gets { freq, midi, cents, nearest } or null (silence / paused).
// onStop is called if the microphone stops without stopMic() being called (e.g. app goes to background).
export async function startMic(onRead, onStop) {
  if (stream) stopMic(true);
  if (!micSupported()) throw new Error('This browser has no microphone support.');
  unlockAudio();
  const ctx = getAudioContext();
  if (!ctx) throw new Error('Audio is not available.');
  setAudioSessionType('play-and-record');
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
  } catch (e) {
    stream = null;
    setAudioSessionType('playback');
    throw e;
  }
  if (ctx.state !== 'running') { try { await ctx.resume(); } catch (e) {} }
  source = ctx.createMediaStreamSource(stream);
  analyser = ctx.createAnalyser();
  analyser.fftSize = FFT;
  source.connect(analyser);                 // NOT connected to the speakers
  buf = new Float32Array(analyser.fftSize);
  onReading = onRead; onStopped = onStop || null;
  recent = []; pausedUntil = 0; lastGood = 0;
  timer = setInterval(tick, 50);
  document.addEventListener('visibilitychange', onHidden);
}

export function stopMic(silent) {
  if (timer) { clearInterval(timer); timer = null; }
  document.removeEventListener('visibilitychange', onHidden);
  try { if (source) source.disconnect(); } catch (e) {}
  try { if (stream) stream.getTracks().forEach(t => t.stop()); } catch (e) {}
  const cb = onStopped;
  stream = null; source = null; analyser = null; buf = null; onReading = null; onStopped = null; recent = [];
  setAudioSessionType('playback');
  if (!silent && cb) { /* stopped by the caller: no callback */ }
}

function onHidden() {
  if (document.visibilityState === 'hidden' && stream) {
    const cb = onStopped;
    stopMic(true);
    if (cb) cb();
  }
}

function tick() {
  if (!analyser || !onReading) return;
  const now = performance.now();
  if (now < pausedUntil) { onReading(null); return; }
  analyser.getFloatTimeDomainData(buf);
  const sr = analyser.context.sampleRate;
  const f = detect(buf, sr);
  if (f) {
    const m = midiFromFreq(f);
    recent.push(m);
    if (recent.length > 5) recent.shift();
    // need 3 readings that agree (within 0.6 semitone) to avoid jumping around
    const sorted = [...recent].sort((a, b) => a - b);
    const med = sorted[Math.floor(sorted.length / 2)];
    const agree = recent.filter(x => Math.abs(x - med) < 0.6).length;
    if (agree >= 3) {
      lastGood = now;
      const nearest = Math.round(med);
      onReading({ freq: freqFromMidi(med), midi: med, nearest, cents: (med - nearest) * 100 });
      return;
    }
  } else {
    recent = [];
  }
  if (now - lastGood > 450) onReading(null);
}

// YIN pitch detection. Returns frequency in Hz or 0.
function detect(x, sr) {
  const n = x.length;
  let rms = 0;
  for (let i = 0; i < n; i++) rms += x[i] * x[i];
  rms = Math.sqrt(rms / n);
  if (rms < RMS_GATE) return 0;

  const W = n >> 1;
  const tauMin = Math.max(2, Math.floor(sr / MAX_FREQ));
  const tauMax = Math.min(W - 1, Math.floor(sr / MIN_FREQ));
  const d = new Float32Array(tauMax + 1);
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let j = 0; j < W; j++) { const diff = x[j] - x[j + tau]; sum += diff * diff; }
    d[tau] = sum;
  }
  // cumulative mean normalised difference
  let run = 0;
  d[0] = 1;
  for (let tau = 1; tau <= tauMax; tau++) {
    run += d[tau];
    d[tau] = run ? d[tau] * tau / run : 1;
  }
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (d[t] < 0.15) {
      while (t + 1 <= tauMax && d[t + 1] < d[t]) t++;
      tau = t; break;
    }
  }
  if (tau < 0) {                              // fall back to the deepest dip if it is clear enough
    let best = tauMin;
    for (let t = tauMin; t <= tauMax; t++) if (d[t] < d[best]) best = t;
    if (d[best] < 0.3) tau = best; else return 0;
  }
  // parabolic interpolation for a more exact value
  let t0 = tau;
  if (tau > 1 && tau < tauMax) {
    const a = d[tau - 1], b = d[tau], c = d[tau + 1];
    const den = a + c - 2 * b;
    if (den !== 0) t0 = tau + (a - c) / (2 * den);
  }
  return sr / t0;
}

// Friendly text for microphone errors
export function micError(e) {
  if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError'))
    return 'Microphone access was denied. Allow it in the iPhone settings for Safari / this app, then try again.';
  if (e && e.name === 'NotFoundError') return 'No microphone was found.';
  return 'Could not start the microphone: ' + ((e && e.message) || e);
}
