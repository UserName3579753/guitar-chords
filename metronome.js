// metronome.js v1.1 - Metronome
// ---------------------------------------------------------------------------
// Big BPM number, typed BPM, +/-1 and +/-10 buttons (hold to repeat), Start/Stop.
// Beat dots (beats per bar) are always shown. Optional (toggle): accent on beat 1 (first click higher + red dot), tap tempo.
// Clicks are scheduled on the audio clock, so the tempo stays steady.
// BPM and settings are remembered on this device.
// ---------------------------------------------------------------------------
import { $, setupToggle, setToggleValue, toast, fillNumberSelect } from './shared.js';
import { getAudioContext, unlockAudio, playClick } from './sound.js';

const KEY = 'guitar.metronome';
const MIN_BPM = 20, MAX_BPM = 300;
const LOOKAHEAD = 0.15;       // seconds scheduled ahead
const TICK_MS = 25;

const S = {
  bpm: 100, accent: false, beats: 4, tapOn: false,
  running: false, beat: 0, nextTime: 0, timer: null, taps: [], wake: null
};

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || '{}');
    if (d.bpm >= MIN_BPM && d.bpm <= MAX_BPM) S.bpm = Math.round(d.bpm);
    if (typeof d.accent === 'boolean') S.accent = d.accent;
    if (d.beats >= 2 && d.beats <= 12) S.beats = d.beats;
    if (typeof d.tapOn === 'boolean') S.tapOn = d.tapOn;
  } catch (e) {}
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ bpm: S.bpm, accent: S.accent, beats: S.beats, tapOn: S.tapOn })); } catch (e) {}
}

function tempoName(b) {
  if (b < 40) return 'Grave';
  if (b < 60) return 'Largo';
  if (b < 76) return 'Adagio';
  if (b < 108) return 'Andante';
  if (b < 120) return 'Moderato';
  if (b < 156) return 'Allegro';
  if (b < 176) return 'Vivace';
  if (b < 200) return 'Presto';
  return 'Prestissimo';
}

function setBpm(v) {
  v = Math.round(Number(v));
  if (!isFinite(v)) v = S.bpm;
  S.bpm = Math.min(MAX_BPM, Math.max(MIN_BPM, v));
  $('met-bpm').value = S.bpm;
  $('met-tempo-name').textContent = tempoName(S.bpm);
  save();
}

// ---------- beat dots ----------
function buildDots() {
  const box = $('met-beats');
  box.innerHTML = '';
  const n = S.beats;                       // the dots are always shown; accent only changes colour + click
  for (let i = 0; i < n; i++) {
    const d = document.createElement('div');
    d.className = 'met-dot' + (S.accent && i === 0 ? ' first' : '');
    box.appendChild(d);
  }
}
function flash(idx) {
  if (!S.running) return;
  const dots = $('met-beats').children;
  const i = idx;
  for (let k = 0; k < dots.length; k++) dots[k].classList.toggle('on', k === i);
}
function clearDots() {
  [...$('met-beats').children].forEach(d => d.classList.remove('on'));
}

// ---------- scheduler ----------
function schedule() {
  const c = getAudioContext();
  if (!c) return;
  while (S.nextTime < c.currentTime + LOOKAHEAD) {
    const idx = S.beat % S.beats;
    playClick(S.nextTime, S.accent && idx === 0);
    const delay = Math.max(0, (S.nextTime - c.currentTime) * 1000);
    setTimeout(() => flash(idx), delay);
    S.beat++;
    S.nextTime += 60 / S.bpm;
  }
}

async function requestWake() {
  try { if (navigator.wakeLock) S.wake = await navigator.wakeLock.request('screen'); } catch (e) { S.wake = null; }
}
function releaseWake() {
  try { if (S.wake) S.wake.release(); } catch (e) {}
  S.wake = null;
}

function start() {
  if (S.running) return;
  unlockAudio();
  const c = getAudioContext();
  if (!c) { toast('Sound is not available on this device'); return; }
  S.running = true;
  S.beat = 0;
  S.nextTime = c.currentTime + 0.08;
  schedule();
  S.timer = setInterval(schedule, TICK_MS);
  requestWake();
  updateStartBtn();
}
function stop() {
  S.running = false;
  if (S.timer) { clearInterval(S.timer); S.timer = null; }
  releaseWake();
  clearDots();
  updateStartBtn();
}
function updateStartBtn() {
  const b = $('met-start');
  b.textContent = S.running ? '■ Stop' : '▶ Start';
  b.classList.toggle('running', S.running);
}

// ---------- buttons that repeat while held ----------
function holdButton(id, delta) {
  const el = $(id);
  let t1 = null, t2 = null;
  const end = () => { clearTimeout(t1); clearInterval(t2); t1 = t2 = null; };
  el.addEventListener('pointerdown', e => {
    e.preventDefault();
    setBpm(S.bpm + delta);
    end();
    t1 = setTimeout(() => { t2 = setInterval(() => setBpm(S.bpm + delta), 90); }, 450);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => el.addEventListener(ev, end));
  el.addEventListener('contextmenu', e => e.preventDefault());
}
holdButton('met-m10', -10);
holdButton('met-m1',  -1);
holdButton('met-p1',   1);
holdButton('met-p10', 10);

// typed BPM
const bpmInput = $('met-bpm');
bpmInput.addEventListener('change', () => setBpm(bpmInput.value));
bpmInput.addEventListener('keydown', e => { if (e.key === 'Enter') bpmInput.blur(); });
bpmInput.addEventListener('focus', () => { try { bpmInput.select(); } catch (e) {} });

// Start / stop
$('met-start').addEventListener('click', () => { if (S.running) stop(); else start(); });

// Tap tempo
$('met-tap').addEventListener('click', () => {
  const now = performance.now();
  if (S.taps.length && now - S.taps[S.taps.length - 1] > 2000) S.taps = [];
  S.taps.push(now);
  if (S.taps.length > 8) S.taps.shift();
  if (S.taps.length >= 2) {
    const avg = (S.taps[S.taps.length - 1] - S.taps[0]) / (S.taps.length - 1);
    setBpm(60000 / avg);
  }
  $('met-tap').classList.add('hit');
  setTimeout(() => $('met-tap').classList.remove('hit'), 90);
});

// ---------- settings ----------
function applySettingsUi() {
  $('met-tap').style.display       = S.tapOn ? 'block' : 'none';
  setToggleValue('met-t-accent', S.accent ? 'on' : 'off');
  setToggleValue('met-t-tap',    S.tapOn  ? 'on' : 'off');
  $('met-sel-beats').value = S.beats;
  buildDots();
}
setupToggle('met-t-accent', v => { S.accent = v === 'on'; save(); applySettingsUi(); });
setupToggle('met-t-tap',    v => { S.tapOn  = v === 'on'; S.taps = []; save(); applySettingsUi(); });
fillNumberSelect($('met-sel-beats'), 2, 12, 4);
$('met-sel-beats').addEventListener('change', () => { S.beats = +$('met-sel-beats').value; save(); buildDots(); });

// Leaving / backgrounding stops the metronome (iPhone pauses sound in the background anyway)
$('met-back').addEventListener('click', () => { stop(); window.showScreen('home'); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && S.running) stop(); });

// ---------- entry point ----------
export function enterMetronome() {
  load();
  setBpm(S.bpm);
  applySettingsUi();
  updateStartBtn();
  window.showScreen('metronome');
}
