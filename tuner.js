// tuner.js v1.0 - Tuner (microphone)
// ---------------------------------------------------------------------------
// The microphone is only on while the tuner is started (button), and it is
// turned off when you press Stop, leave the screen or the app goes to the background.
// Modes: Chromatic (any note) or Guitar strings (E A D G B e).
// Tap a string button to hear a reference tone.
// ---------------------------------------------------------------------------
import { $, setupToggle, toast, NOTES_SHARP, NOTES_FLAT, noteLabel } from './shared.js';
import { startMic, stopMic, pauseMic, isMicOn, micSupported, setReferenceA, getReferenceA, micError } from './pitch.js';
import { playNote, stopAll } from './sound.js';

const STRINGS = [   // low -> high, same order as sound.js (stringLow)
  { name: 'E', num: 6, midi: 40 }, { name: 'A', num: 5, midi: 45 }, { name: 'D', num: 4, midi: 50 },
  { name: 'G', num: 3, midi: 55 }, { name: 'B', num: 2, midi: 59 }, { name: 'e', num: 1, midi: 64 }
];
const S = { mode: 'chromatic', flat: false, busy: false };

function noteOnly(midi) {
  return (S.flat ? NOTES_FLAT : NOTES_SHARP)[((Math.round(midi) % 12) + 12) % 12];
}

function showIdle(text) {
  $('tu-note').textContent = '–';
  $('tu-sub').textContent = text || '';
  $('tu-verdict').textContent = '';
  $('tu-verdict').className = 'tuner-verdict';
  $('tu-hz').textContent = '';
  $('tu-needle').style.left = '50%';
  $('tu-needle').className = 'tuner-needle';
  document.querySelectorAll('.tu-string').forEach(b => b.classList.remove('detected'));
}

function onReading(r) {
  if (!r) { showIdle(isMicOn() ? 'Listening… play a string' : ''); return; }
  let label, sub, cents, detectedIdx = -1;
  if (S.mode === 'guitar') {
    let best = 0;
    STRINGS.forEach((s, i) => { if (Math.abs(r.midi - s.midi) < Math.abs(r.midi - STRINGS[best].midi)) best = i; });
    const s = STRINGS[best];
    cents = (r.midi - s.midi) * 100;
    label = s.name;
    sub = `String ${s.num} (${noteLabel(s.midi, S.flat)})`;
    detectedIdx = best;
  } else {
    cents = r.cents;
    label = noteOnly(r.nearest);
    sub = noteLabel(r.nearest, S.flat);
  }
  const abs = Math.abs(cents);
  const cls = abs <= 5 ? 'ok' : (abs <= 15 ? 'near' : 'far');
  $('tu-note').textContent = label;
  $('tu-sub').textContent = sub;
  $('tu-hz').textContent = `${r.freq.toFixed(1)} Hz · ${cents >= 0 ? '+' : ''}${cents.toFixed(0)} cents`;
  const v = $('tu-verdict');
  v.className = 'tuner-verdict ' + cls;
  v.textContent = abs <= 5 ? '✓ In tune' : (cents < 0 ? '▼ Too low – tune up' : '▲ Too high – tune down');
  const n = $('tu-needle');
  n.className = 'tuner-needle ' + cls;
  n.style.left = (50 + Math.max(-50, Math.min(50, cents))) + '%';
  document.querySelectorAll('.tu-string').forEach((b, i) => b.classList.toggle('detected', i === detectedIdx));
}

function updateUi() {
  const on = isMicOn();
  $('tu-start').textContent = on ? '■ Stop tuner' : '🎤 Start tuner';
  $('tu-start').classList.toggle('running', on);
  if (!on) showIdle('Tap Start, then play a string');
}

async function toggleMic() {
  if (S.busy) return;
  if (isMicOn()) { stopMic(); updateUi(); return; }
  if (!micSupported()) { toast('Microphone is not available on this device'); return; }
  S.busy = true;
  try {
    await startMic(onReading, () => { updateUi(); toast('Tuner stopped (the app went to the background)'); });
    showIdle('Listening… play a string');
  } catch (e) {
    toast(micError(e), 5000);
  }
  S.busy = false;
  updateUi();
}
$('tu-start').addEventListener('click', toggleMic);

// reference tones
const strBox = $('tu-strings');
STRINGS.forEach((s, i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'tu-string';
  b.innerHTML = `<b>${s.name}</b><small>${s.num}</small>`;
  b.addEventListener('click', () => {
    pauseMic(2600);
    playNote(i, 0);
    b.classList.add('playing');
    setTimeout(() => b.classList.remove('playing'), 900);
  });
  strBox.appendChild(b);
});

setupToggle('tu-t-mode', v => { S.mode = v; });
setupToggle('tu-t-acc',  v => { S.flat = v === 'flat'; });

// Reference A (A4 = 440 Hz by default)
function showRef() { $('tu-ref').textContent = 'A = ' + getReferenceA() + ' Hz'; }
$('tu-ref-minus').addEventListener('click', () => { setReferenceA(Math.max(430, getReferenceA() - 1)); showRef(); });
$('tu-ref-plus').addEventListener('click',  () => { setReferenceA(Math.min(450, getReferenceA() + 1)); showRef(); });

$('tu-back').addEventListener('click', () => { stopMic(); stopAll(); window.showScreen('home'); });

export function enterTuner() {
  stopMic();
  setReferenceA(440);
  showRef();
  updateUi();
  window.showScreen('tuner');
}
