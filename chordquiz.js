// chordquiz.js v1.5 (settings are remembered) v1.4 ("Edit favorites" button in the settings) (Favorites on by default) - Chord Quiz (landscape layout: settings fold down from the top menu) (horizontal diagram) (free choice: tap a position, then tap its note)
// ---------------------------------------------------------------------------
// Uses the chords you have saved. A chord is shown as a diagram. Every string
// that sounds (fretted notes, barres and open strings) is a "position".
// Muted strings (X) do not count.
//
// app.js needs:   import { enterChordQuiz } from './chordquiz.js';
//                 button "btn-chordquiz" click -> await ensureChordsLoaded(); enterChordQuiz(allChords);
//
// Chord data (as stored in Firestore):
//   strings: ['x','o','o','o','o','o']   index 0 = LOW E ... index 5 = HIGH e
//   dots:    [{ string, fret, finger }]  string index as above, fret 1-5
//   barres:  [{ fret, fromString, toString, finger }]
//   favorite: true / false   (added by the star in app.js)
// ---------------------------------------------------------------------------
import { setupSettingsPanel, setToggleValue, loadPrefs, savePrefs, oneOf } from './shared.js';
import { playChordString, unlockAudio, toggleSound, isSoundOn, isSoundSupported, stopAll } from './sound.js';

const OPEN_MIDI   = [40, 45, 50, 55, 59, 64];   // E2 A2 D3 G3 B3 E4 (low -> high)
const NOTES_SHARP = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const NOTES_FLAT  = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
const FINGER_COLORS = { '1': '#e53935', '2': '#43a047', '3': '#1e88e5', '4': '#f9a825', 'T': '#555555' };
const ROOTS = ['A','B','C','D','E','F','G'];

const $ = id => document.getElementById(id);

// =====================
// State (resets when the app is closed)
// =====================
const S = {
  showName: true, accidental: 'sharp', favsOnly: true,
  roots: new Set(ROOTS),
  chords: [],            // all chords, handed over by app.js
  chord: null,           // current chord
  positions: [],         // [{ string, fret, semitone }]
  selected: null,        // string index of the selected position
  done: new Set(),       // string indexes that are answered correctly
  attempted: new Set(),  // string indexes that have had a first attempt
  flash: null,           // string index that blinks red
  score: { correct: 0, total: 0, streak: 0 }
};
let audioUnlocked = false;
let toastTimer = null;

// Remembered settings (stored on this phone)
const PREF_KEY = 'chordquiz';
function persist() {
  savePrefs(PREF_KEY, { showName: S.showName, accidental: S.accidental, favsOnly: S.favsOnly, roots: [...S.roots] });
}
(function restore() {
  const p = loadPrefs(PREF_KEY);
  if (typeof p.showName === 'boolean') S.showName = p.showName;
  S.accidental = oneOf(p.accidental, ['sharp', 'flat'], S.accidental);
  if (typeof p.favsOnly === 'boolean') S.favsOnly = p.favsOnly;
  if (Array.isArray(p.roots)) {
    const r = p.roots.filter(x => ROOTS.includes(x));
    if (r.length) S.roots = new Set(r);
  }
  setToggleValue('toggle-cq-showname', S.showName ? 'show' : 'hide');
  setToggleValue('toggle-cq-accidental', S.accidental);
  setToggleValue('toggle-cq-favs', S.favsOnly ? 'favs' : 'all');
  document.querySelectorAll('#cq-roots .chip').forEach(c => c.classList.toggle('active', S.roots.has(c.dataset.root)));
})();
const noteBtns = {};     // note name -> button

function toast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
}

const noteName = semitone => (S.accidental === 'flat' ? NOTES_FLAT : NOTES_SHARP)[semitone];

// =====================
// Which strings sound, and which fret each one is played at
// =====================
export function computePositions(chord) {
  const strings = chord.strings || ['o','o','o','o','o','o'];
  const dots    = chord.dots    || [];
  const barres  = chord.barres  || [];
  const out = [];
  for (let s = 0; s < 6; s++) {
    if (String(strings[s]).toLowerCase() === 'x') continue;      // muted
    let fret = 0;                                                // open unless fretted
    dots.forEach(d => { if (d.string === s && d.fret > fret) fret = d.fret; });
    barres.forEach(b => {
      if (s >= b.fromString && s <= b.toString && b.fret > fret) fret = b.fret;
    });
    out.push({ string: s, fret, semitone: (OPEN_MIDI[s] + fret) % 12 });
  }
  return out;
}

function getPool() {
  return S.chords.filter(c =>
    S.roots.has(c.note) &&
    (!S.favsOnly || c.favorite === true) &&
    computePositions(c).length > 0);
}

// =====================
// Score
// =====================
function recordResult(ok) {
  S.score.total++;
  if (ok) { S.score.correct++; S.score.streak++; } else S.score.streak = 0;
  updateScore();
}
function updateScore() {
  const { correct, total, streak } = S.score;
  $('cq-score-correct').textContent = correct;
  $('cq-score-total').textContent   = total;
  $('cq-score-percent').textContent = total ? Math.round(correct / total * 100) + ' %' : '–';
  $('cq-score-streak').textContent  = '🔥 ' + streak + ' in a row';
  $('cq-score-streak').classList.toggle('hot', streak >= 3);
}

// =====================
// Settings summary + sound button
// =====================
function updateSummary() {
  const roots = S.roots.size === 7 ? 'all roots' : ROOTS.filter(r => S.roots.has(r)).join('');
  $('cq-settings-summary').textContent =
    `${S.showName ? 'Name shown' : 'Name hidden'} · ${S.accidental === 'flat' ? 'b' : '#'} · ` +
    `${S.favsOnly ? '★ only' : 'All chords'} · ${roots}`;
}
function updateSoundBtn() {
  const btn = $('btn-cq-sound');
  btn.textContent = isSoundOn() ? '🔊' : '🔇';
  btn.classList.toggle('off', !isSoundOn());
}

// =====================
// Choosing the next chord
// =====================
function nextChord() {
  const pool = getPool();
  S.selected = null; S.flash = null;
  S.done = new Set(); S.attempted = new Set();

  const empty = $('cq-empty');
  if (!pool.length) {
    S.chord = null; S.positions = [];
    empty.style.display = 'block';
    empty.textContent = S.chords.length === 0
      ? 'You have no chords yet. Add some under Chords first.'
      : (S.favsOnly
          ? 'No favorite chords match these settings. Tap the star on a chord, or change ⚙ Settings.'
          : 'No chords match these settings. Open ⚙ Settings and select more root notes.');
    $('cq-chord-name').textContent = '';
    updateInfo(); renderDiagram();
    return;
  }
  empty.style.display = 'none';

  let cands = pool;
  if (pool.length > 1 && S.chord) cands = pool.filter(c => c.id !== S.chord.id);
  S.chord = cands[Math.floor(Math.random() * cands.length)];
  S.positions = computePositions(S.chord);
  $('cq-chord-name').textContent = S.chord.name || '';
  updateInfo();
  renderDiagram();
}

// Name visibility, counter, Next button
function updateInfo() {
  $('cq-chord-name').classList.toggle('hidden', !S.showName || !S.chord);
  const counter = $('cq-counter');
  if (S.chord) {
    counter.style.display = 'block';
    counter.textContent = `${S.done.size} / ${S.positions.length} matched`;
  } else counter.style.display = 'none';
  $('btn-cq-next').disabled = !S.chord || S.done.size < S.positions.length;
  $('cq-question').textContent = !S.chord ? '—'
    : (S.done.size >= S.positions.length ? 'Well done! Tap Next.'
       : (S.selected === null ? 'Tap a position, then its note' : 'Now tap the note'));
}

// =====================
// Answering
// =====================
function selectPosition(s) {
  if (!S.chord || S.done.has(s)) return;
  S.selected = (S.selected === s) ? null : s;
  updateInfo();
  renderDiagram();
}

function flashButton(note, cls) {
  const b = noteBtns[note];
  if (!b) return;
  b.classList.add(cls);
  setTimeout(() => b.classList.remove(cls), cls === 'wrong' ? 500 : 700);
}

function onNote(note) {
  if (!S.chord) return;
  if (S.selected === null) { toast('Tap a position in the diagram first'); return; }
  const pos = S.positions.find(p => p.string === S.selected);
  if (!pos || S.done.has(pos.string)) return;

  const correct = noteName(pos.semitone) === note;
  if (!S.attempted.has(pos.string)) {            // only the first attempt counts for the score
    S.attempted.add(pos.string);
    recordResult(correct);
  }

  if (correct) {
    S.done.add(pos.string);
    S.selected = null;
    flashButton(note, 'correct');
    playChordString(pos.string, pos.fret);
    updateInfo();
    renderDiagram();
  } else {
    S.flash = pos.string;
    flashButton(note, 'wrong');
    renderDiagram();
    const id = pos.string;
    setTimeout(() => { if (S.flash === id) { S.flash = null; renderDiagram(); } }, 600);
  }
}

// =====================
// Chord diagram (SVG) with tappable positions
// =====================
// Horizontal layout like the Fretboard Quiz: nut on the left, high e at the top.
// Open strings and X marks sit to the left of the nut.
const D = { STRINGS: 6, FRETS: 5, CW: 70, CH: 40, PL: 74, PT: 26, PR: 16, PB: 30 };
D.W = D.PL + D.CW * D.FRETS + D.PR;
D.H = D.PT + D.CH * (D.STRINGS - 1) + D.PB;
const STRING_LABELS = ['E','A','D','G','B','e'];   // index 0 = low E ... 5 = high e

function renderDiagram() {
  const box = $('cq-diagram');
  if (!S.chord) { box.innerHTML = ''; return; }
  const { STRINGS, FRETS, CW, CH, PL, PT, W, H } = D;
  const strings = S.chord.strings || ['o','o','o','o','o','o'];
  const dots    = S.chord.dots    || [];
  const barres  = S.chord.barres  || [];
  const px = f => PL + (f - 0.5) * CW;            // x of a fretted note
  const py = s => PT + (STRINGS - 1 - s) * CH;    // y of a string (low E at the bottom)
  const OPEN_X = PL - 26;                         // x of open-string markers and X
  const r  = CH * 0.36;
  const top = PT - 14, bottom = PT + CH * (STRINGS - 1) + 14;

  let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:100%;">`;
  svg += `<rect width="${W}" height="${H}" fill="#eef2f8" rx="8"/>`;
  // frets (vertical) and nut
  for (let f = 1; f <= FRETS; f++) {
    svg += `<line x1="${PL + f * CW}" y1="${PT}" x2="${PL + f * CW}" y2="${PT + CH * 5}" stroke="#9aa5b8" stroke-width="1.5"/>`;
  }
  svg += `<rect x="${PL - 4}" y="${PT - 2}" width="5" height="${CH * 5 + 4}" fill="#374151" rx="2"/>`;
  // strings (horizontal)
  for (let s = 0; s < STRINGS; s++) {
    svg += `<line x1="${PL}" y1="${py(s)}" x2="${PL + CW * FRETS}" y2="${py(s)}" stroke="#9a7b3c" stroke-width="${0.8 + (5 - s) * 0.4}"/>`;
  }
  // fret numbers
  for (let f = 1; f <= FRETS; f++) {
    svg += `<text x="${px(f)}" y="${PT + CH * 5 + 22}" text-anchor="middle" fill="#6b7280" font-size="12" font-family="Oswald">${f}</text>`;
  }
  // string names and X for muted strings
  strings.forEach((v, s) => {
    const muted = String(v).toLowerCase() === 'x';
    svg += `<text x="12" y="${py(s) + 4}" text-anchor="middle" fill="#6b7280" font-size="12" font-weight="700" font-family="Oswald" opacity="${muted ? 0.35 : 1}">${STRING_LABELS[s]}</text>`;
    if (muted) {
      svg += `<text x="${OPEN_X}" y="${py(s) + 6}" text-anchor="middle" fill="#e53935" font-size="18" font-weight="700" font-family="Oswald">X</text>`;
    }
  });
  // fingering (barres first, then dots)
  barres.forEach(b => {
    const y1 = py(b.toString), y2 = py(b.fromString), x = px(b.fret);
    svg += `<rect x="${x - r}" y="${y1 - r}" width="${r * 2}" height="${(y2 - y1) + r * 2}" rx="${r}" fill="${FINGER_COLORS[b.finger] || '#888'}"/>`;
  });
  dots.forEach(d => {
    svg += `<circle cx="${px(d.fret)}" cy="${py(d.string)}" r="${r}" fill="${FINGER_COLORS[d.finger] || '#888'}"/>`;
  });

  // Position markers: fretted -> on the dot, open -> left of the nut
  S.positions.forEach(p => {
    const x = p.fret === 0 ? OPEN_X : px(p.fret);
    const y = py(p.string);
    const rr = p.fret === 0 ? 13 : r - 3;
    let cls = 'cq-pos';
    if (S.done.has(p.string)) cls += ' correct';
    else if (S.flash === p.string) cls += ' wrong';
    else if (S.selected === p.string) cls += ' selected';
    const label = S.done.has(p.string) ? noteName(p.semitone) : '';
    svg += `<g class="${cls}" data-s="${p.string}">`;
    svg += `<circle class="cq-pos-bg" cx="${x}" cy="${y}" r="${rr}"/>`;
    if (label) svg += `<text class="cq-pos-label" x="${x}" y="${y + 5}">${label}</text>`;
    // large invisible touch area
    if (p.fret === 0) svg += `<rect x="${PL - 54}" y="${y - CH / 2}" width="54" height="${CH}" fill="transparent"/>`;
    else svg += `<rect x="${x - CW / 2}" y="${y - CH / 2}" width="${CW}" height="${CH}" fill="transparent"/>`;
    svg += `</g>`;
  });
  svg += '</svg>';
  box.innerHTML = svg;
}

// One click listener for the diagram (the SVG is rebuilt every time)
$('cq-diagram').addEventListener('click', e => {
  const g = e.target.closest('.cq-pos');
  if (g) selectPosition(+g.dataset.s);
});

// =====================
// Note buttons (follow the # / b setting)
// =====================
function buildNoteButtons() {
  const panel = $('cq-answer-panel');
  panel.innerHTML = '';
  Object.keys(noteBtns).forEach(k => delete noteBtns[k]);
  (S.accidental === 'flat' ? NOTES_FLAT : NOTES_SHARP).forEach(note => {
    const b = document.createElement('button');
    b.className = 'quiz-answer-btn';
    b.textContent = note;
    b.addEventListener('click', () => onNote(note));
    panel.appendChild(b);
    noteBtns[note] = b;
  });
}

// =====================
// Settings: wiring
// =====================
function setupToggle(id, onChange) {
  const box = $(id);
  box.querySelectorAll('.mini-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      box.querySelectorAll('.mini-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      onChange(btn.dataset.val);
      persist();
      updateSummary();
    });
  });
}
setupToggle('toggle-cq-showname',   v => { S.showName = v === 'show'; updateInfo(); });
setupToggle('toggle-cq-accidental', v => { S.accidental = v === 'flat' ? 'flat' : 'sharp'; buildNoteButtons(); nextChord(); });
setupToggle('toggle-cq-favs',       v => { S.favsOnly = v === 'favs'; nextChord(); });

$('cq-roots').querySelectorAll('.chip').forEach(chip => {
  chip.addEventListener('click', () => {
    const root = chip.dataset.root;
    if (S.roots.has(root)) {
      if (S.roots.size === 1) { toast('Keep at least one root note selected'); return; }
      S.roots.delete(root); chip.classList.remove('active');
    } else {
      S.roots.add(root); chip.classList.add('active');
    }
    persist();
    updateSummary();
    nextChord();
  });
});

// Settings panel: folds down from the top menu (closed to start with)
const settingsPanel = setupSettingsPanel({ button: 'btn-cq-settings', panel: 'cq-settings', backdrop: 'cq-backdrop', done: 'cq-settings-done' });

// "Edit favorites": opens the Favorites screen (in app.js). Back there returns to this quiz with the new favorites.
$('cq-edit-favs').addEventListener('click', () => {
  settingsPanel.close();
  stopAll();
  window.openFavorites({ onBack: chords => resumeChordQuiz(chords) });
});

// =====================
// Buttons
// =====================
$('btn-cq-next').addEventListener('click', nextChord);

$('btn-cq-sound').addEventListener('click', () => {
  unlockAudio();
  const on = toggleSound();
  updateSoundBtn();
  if (on) toast('Sound on. If you hear nothing, check that the iPhone ring switch is not on silent.');
});

$('btn-cq-back').addEventListener('click', () => {
  stopAll();
  S.score = { correct: 0, total: 0, streak: 0 };    // forgotten when you leave
  S.chord = null;
  window.showScreen('home');
});

// =====================
// Entry point (called from app.js)
// =====================
export function enterChordQuiz(chords) {
  if (!audioUnlocked) { unlockAudio(); audioUnlocked = true; }   // runs inside a tap
  S.chords = Array.isArray(chords) ? chords : [];
  S.chord = null;
  S.score = { correct: 0, total: 0, streak: 0 };
  $('btn-cq-sound').style.display = isSoundSupported() ? '' : 'none';
  updateScore();
  updateSoundBtn();
  updateSummary();
  buildNoteButtons();
  window.showScreen('chordquiz');
  nextChord();
}

// Back from the Favorites screen: same quiz, score kept, new chord picked from the (possibly changed) favorites
export function resumeChordQuiz(chords) {
  if (Array.isArray(chords)) S.chords = chords;
  updateSummary();
  window.showScreen('chordquiz');
  nextChord();
}
