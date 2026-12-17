// shared.js v1.2 (remembered settings helpers, wireRepeat returns its refresh function) - small helpers used by the metronome, tuner, ear quizzes (and the landscape settings panel of all quizzes)
export const $ = id => document.getElementById(id);

export const NOTES_SHARP   = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
export const NOTES_FLAT    = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
export const NATURAL_NOTES = ['C','D','E','F','G','A','B'];

// Note name with octave, e.g. midi 57 -> "A3"
export function noteLabel(midi, flat) {
  const m = Math.round(midi);
  return (flat ? NOTES_FLAT : NOTES_SHARP)[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
}

// "2 semitones", "1 octave", "1 octave + 2 semitones"
export function describeGap(semis) {
  const n = Math.round(Math.abs(semis));
  const oct = Math.floor(n / 12), rest = n % 12;
  const parts = [];
  if (oct) parts.push(oct + (oct === 1 ? ' octave' : ' octaves'));
  if (rest || !oct) parts.push(rest + (rest === 1 ? ' semitone' : ' semitones'));
  return parts.join(' + ');
}

let toastTimer = null;
export function toast(msg, ms = 3000) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

export function pickWeighted(items, weightFn) {
  let total = 0;
  const w = items.map(it => { const x = Math.max(0.0001, weightFn(it)); total += x; return x; });
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) { r -= w[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}

// A pill toggle (.mini-toggle with .mini-btn[data-val]). onChange(value) runs when a button is tapped.
export function setupToggle(id, onChange) {
  const box = $(id);
  box.querySelectorAll('.mini-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      setToggleValue(id, btn.dataset.val);
      onChange(btn.dataset.val);
    });
  });
}
export function setToggleValue(id, val) {
  $(id).querySelectorAll('.mini-btn').forEach(b => b.classList.toggle('active', b.dataset.val === val));
}

// Fold / unfold a settings block
export function setupFold(buttonId, blockId) {
  $(buttonId).addEventListener('click', () => {
    $(buttonId).classList.toggle('open');
    $(blockId).classList.toggle('open');
  });
}

// Score line (ids are built from a prefix: <p>score-correct, <p>score-total, <p>score-percent, <p>score-streak)
export function showScore(prefix, score) {
  $(prefix + 'score-correct').textContent = score.correct;
  $(prefix + 'score-total').textContent   = score.total;
  $(prefix + 'score-percent').textContent = score.total ? Math.round(score.correct / score.total * 100) + ' %' : '–';
  $(prefix + 'score-streak').textContent  = '🔥 ' + score.streak + ' in a row';
  $(prefix + 'score-streak').classList.toggle('hot', score.streak >= 3);
}

// ---------------------------------------------------------------------------
// Tone repeater: "On demand" (default) or "Auto" every N seconds (steps of 0.5 s, default 5 s)
// ---------------------------------------------------------------------------
export const REPEAT_MIN = 1, REPEAT_MAX = 30, REPEAT_STEP = 0.5, REPEAT_DEFAULT = 5;

export function createRepeater(playFn) {
  let mode = 'demand', secs = REPEAT_DEFAULT, running = false, timer = null;
  const clear = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const arm = () => {
    clear();
    if (running && mode === 'auto') {
      timer = setTimeout(() => { timer = null; if (!running) return; playFn(); arm(); }, secs * 1000);
    }
  };
  return {
    get mode() { return mode; },
    get secs() { return secs; },
    start()     { running = true; arm(); },     // call after the question tone has been played
    stop()      { running = false; clear(); },
    rearm()     { arm(); },                      // call after a manual replay (restarts the countdown)
    setMode(m)  { mode = m; arm(); },
    setSecs(s)  { secs = Math.min(REPEAT_MAX, Math.max(REPEAT_MIN, Math.round(s * 2) / 2)); arm(); return secs; }
  };
}

// Wires the "Repeat" toggle + the +/- stepper. ids: { toggle, row, minus, plus, value }
export function wireRepeat(ids, rep, onChange) {
  const show = () => {
    $(ids.value).textContent = rep.secs.toFixed(1) + ' s';
    $(ids.row).style.display = rep.mode === 'auto' ? 'flex' : 'none';
  };
  setupToggle(ids.toggle, v => { rep.setMode(v); show(); if (onChange) onChange(); });
  $(ids.minus).addEventListener('click', () => { rep.setSecs(rep.secs - REPEAT_STEP); show(); if (onChange) onChange(); });
  $(ids.plus).addEventListener('click',  () => { rep.setSecs(rep.secs + REPEAT_STEP); show(); if (onChange) onChange(); });
  show();
  return show;                      // call it to refresh the display after the values were set from outside
}

// ---------------------------------------------------------------------------
// Remembered settings (stored on this phone, one entry per quiz)
// ---------------------------------------------------------------------------
export function loadPrefs(key) {
  try {
    const d = JSON.parse(localStorage.getItem('guitar.prefs.' + key) || '{}');
    return d && typeof d === 'object' ? d : {};
  } catch (e) { return {}; }
}
export function savePrefs(key, obj) {
  try { localStorage.setItem('guitar.prefs.' + key, JSON.stringify(obj)); } catch (e) {}
}
export const oneOf = (v, list, def) => list.includes(v) ? v : def;
// a list of string numbers (0-5): keeps only valid ones, falls back to def if nothing is left
export function cleanStrings(a, def) {
  if (!Array.isArray(a)) return def;
  const ok = [...new Set(a.filter(i => Number.isInteger(i) && i >= 0 && i <= 5))].sort((x, y) => x - y);
  return ok.length ? ok : def;
}
// fret range: returns [from, to] or null if the saved values are not usable
export function cleanFrets(from, to, max) {
  return Number.isInteger(from) && Number.isInteger(to) && from >= 0 && to <= max && from <= to ? [from, to] : null;
}
// show the chosen strings in the strings dropdown (checkboxes + button text)
export function syncStrings(dropId, textId, strings, names) {
  $(dropId).querySelectorAll('input[type="checkbox"]').forEach(cb => { cb.checked = strings.includes(+cb.dataset.string); });
  $(textId).textContent = strings.length === 6 ? 'All strings' : strings.map(i => names[i]).join(', ');
}

// Fill a <select> with the numbers from..to
export function fillNumberSelect(sel, from, to, selected) {
  sel.innerHTML = '';
  for (let i = from; i <= to; i++) {
    const o = document.createElement('option');
    o.value = i; o.textContent = i;
    if (i === selected) o.selected = true;
    sel.appendChild(o);
  }
}

// ---------------------------------------------------------------------------
// Landscape quizzes: orientation + the settings panel that folds down from the top menu
// ---------------------------------------------------------------------------
const orientationMQ = window.matchMedia('(orientation: landscape)');
export const isLandscape = () => orientationMQ.matches;
// fn(true) when the phone is turned to landscape, fn(false) when turned to portrait
export function onOrientationChange(fn) {
  const handler = e => fn(e.matches);
  if (orientationMQ.addEventListener) orientationMQ.addEventListener('change', handler);
  else if (orientationMQ.addListener) orientationMQ.addListener(handler);
}

// ids: { button, panel, backdrop, done }. The panel is CLOSED to start with. It closes again when you tap
// "Done", tap outside the panel (the backdrop) or turn the phone. Closed = display:none, so it can never block a tap.
export function setupSettingsPanel(ids) {
  const btn = $(ids.button), panel = $(ids.panel), back = $(ids.backdrop), done = ids.done ? $(ids.done) : null;
  const set = on => {
    btn.classList.toggle('open', on);
    panel.classList.toggle('open', on);
    back.classList.toggle('open', on);
  };
  btn.addEventListener('click', () => set(!panel.classList.contains('open')));
  back.addEventListener('click', () => set(false));
  if (done) done.addEventListener('click', () => set(false));
  onOrientationChange(() => set(false));
  return { open: () => set(true), close: () => set(false), isOpen: () => panel.classList.contains('open') };
}
