// earchord.js v1.4 (settings are remembered) - Ear Quiz: Find the chord (landscape layout: settings fold down, repeat in the bottom bar)
// v1.3: "Edit favorites" button in the settings (opens the Favorites screen, Back returns to the quiz)
// v1.2: chord buttons wrap over several rows, Favorites on / Auto-next off / Help off by default, "Again" always works
// ---------------------------------------------------------------------------
// The app strums one of YOUR saved chords. You find it on your guitar and tap
// its name. After the answer the diagram is shown (can be switched off).
//
// Settings: all chords / favorites, root notes A-G, repeat (on demand or auto,
// steps of 0.5 s, default 5 s), auto-next, help after 2 wrong, hint (shows the root note),
// show diagram after answer.
//
// app.js:  import { enterEarChord } from './earchord.js';  enterEarChord(allChords)
// ---------------------------------------------------------------------------
import { $, toast, setupToggle, setToggleValue, loadPrefs, savePrefs, oneOf, setupSettingsPanel, isLandscape, onOrientationChange, showScore, createRepeater, wireRepeat } from './shared.js';
import { playChord, stopAll, unlockAudio } from './sound.js';
import { computePositions } from './chordquiz.js';

const ROOTS = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const FINGER_COLORS = { '1': '#e53935', '2': '#43a047', '3': '#1e88e5', '4': '#f9a825', 'T': '#555555' };
const AUTO_NEXT_MS = 1800;

const S = {
  favsOnly: true, roots: new Set(ROOTS),
  autoNext: false, help: false, showDiagram: true,
  chords: [], chord: null, answered: false, wrong: 0, scored: false, hinted: false,
  qid: 0, timer: null,
  score: { correct: 0, total: 0, streak: 0 }
};
let audioUnlocked = false;
const nameBtns = {};                                   // chord name -> button

const norm = n => String(n || '').trim().toLowerCase();
const rep = createRepeater(() => { if (S.chord && !S.answered && isLandscape()) strum(); });

// Remembered settings (stored on this phone)
const PREF_KEY = 'earchord';
function persist() {
  savePrefs(PREF_KEY, { favsOnly: S.favsOnly, roots: [...S.roots], autoNext: S.autoNext, help: S.help,
                        showDiagram: S.showDiagram, repMode: rep.mode, repSecs: rep.secs });
}
(function restore() {
  const p = loadPrefs(PREF_KEY);
  if (typeof p.favsOnly === 'boolean') S.favsOnly = p.favsOnly;
  if (typeof p.autoNext === 'boolean') S.autoNext = p.autoNext;
  if (typeof p.help === 'boolean') S.help = p.help;
  if (typeof p.showDiagram === 'boolean') S.showDiagram = p.showDiagram;
  if (Array.isArray(p.roots)) { const r = p.roots.filter(x => ROOTS.includes(x)); if (r.length) S.roots = new Set(r); }
  rep.setMode(oneOf(p.repMode, ['demand', 'auto'], 'demand'));
  if (typeof p.repSecs === 'number') rep.setSecs(p.repSecs);
  setToggleValue('ec-t-favs', S.favsOnly ? 'favs' : 'all');
  setToggleValue('ec-t-autonext', S.autoNext ? 'on' : 'off');
  setToggleValue('ec-t-help', S.help ? 'on' : 'off');
  setToggleValue('ec-t-diagram', S.showDiagram ? 'show' : 'hide');
  setToggleValue('ec-t-repeat', rep.mode);
  $('ec-roots').querySelectorAll('.chip').forEach(c => c.classList.toggle('active', S.roots.has(c.dataset.root)));
})();

function chordFrets(chord) {
  const frets = [-1, -1, -1, -1, -1, -1];
  computePositions(chord).forEach(p => { frets[p.string] = p.fret; });
  return frets;
}
function strum() {
  if (!S.chord) return;
  try { playChord(chordFrets(S.chord)); } catch (e) { toast('Sound is not available on this device'); }
}
function hearQuestion() { if (!S.chord || S.answered || !isLandscape()) return; strum(); rep.start(); }   // the quiz only runs with the phone sideways
// "Again" button: works at any time, also after a correct answer (then it only plays - and holds back Auto-next so you can listen)
function replayChord() {
  if (!S.chord || !isLandscape()) return;
  if (S.answered) { clearAutoNext(); strum(); return; }
  hearQuestion();
}

function clearAutoNext() { if (S.timer) { clearTimeout(S.timer); S.timer = null; } }
function scheduleAutoNext() {
  if (!S.autoNext) return;
  clearAutoNext();
  const id = S.qid;
  S.timer = setTimeout(() => { S.timer = null; if (id === S.qid) nextChord(); }, AUTO_NEXT_MS);
}

function getPool() {
  return S.chords.filter(c => S.roots.has(c.note) && (!S.favsOnly || c.favorite === true) &&
                              computePositions(c).length > 0);
}

function updateSummary() {
  const roots = S.roots.size === 7 ? 'all roots' : ROOTS.filter(r => S.roots.has(r)).join('');
  const rp = rep.mode === 'auto' ? `repeat ${rep.secs.toFixed(1)} s` : 'repeat on demand';
  $('ec-settings-summary').textContent = `${S.favsOnly ? '★ only' : 'All chords'} · ${roots} · ${rp}`;
}

// answer buttons: one per distinct chord name in the pool
function buildButtons(pool) {
  const panel = $('ec-answer-panel');
  panel.innerHTML = '';
  Object.keys(nameBtns).forEach(k => delete nameBtns[k]);
  const seen = new Set();
  pool.forEach(c => {
    const k = norm(c.name);
    if (!k || seen.has(k)) return;
    seen.add(k);
    const b = document.createElement('button');
    b.className = 'quiz-answer-btn';
    b.textContent = c.name;
    b.addEventListener('click', () => onAnswer(b, c.name));
    panel.appendChild(b);
    nameBtns[k] = b;
  });
}

function nextChord() {
  clearAutoNext(); rep.stop();
  S.qid++;
  S.answered = false; S.wrong = 0; S.scored = false; S.hinted = false;
  const pool = getPool();
  const empty = $('ec-empty');
  buildButtons(pool);

  if (!pool.length) {
    S.chord = null;
    empty.style.display = 'block';
    empty.textContent = S.chords.length === 0
      ? 'You have no chords yet. Add some under Chords first.'
      : (S.favsOnly ? 'No favorite chords match these settings. Tap the star on a chord, or change ⚙ Settings.'
                    : 'No chords match these settings. Open ⚙ Settings and select more root notes.');
    $('ec-question').textContent = '—';
    updateButtons(); renderDiagram();
    return;
  }
  empty.style.display = 'none';
  let cands = pool;
  if (pool.length > 1 && S.chord) cands = pool.filter(c => norm(c.name) !== norm(S.chord.name) || c.id !== S.chord.id);
  if (!cands.length) cands = pool;
  S.chord = cands[Math.floor(Math.random() * cands.length)];
  $('ec-question').textContent = '🔊 Listen, find the chord, then tap its name';
  updateButtons(); renderDiagram();
  hearQuestion();
}

function updateButtons() {
  const on = !!S.chord;
  $('ec-replay').disabled = !on;                 // always available, also after the answer
  $('ec-hint').disabled   = !on || S.answered || S.hinted;
  $('btn-ec-next').disabled = !on;
}

function onAnswer(btn, name) {
  if (!S.chord || S.answered || btn.classList.contains('wrong')) return;
  const ok = norm(name) === norm(S.chord.name);
  if (ok) {
    btn.classList.remove('pulse'); btn.classList.add('correct');
    S.answered = true; rep.stop();
    if (!S.scored) recordResult(true);
    $('ec-question').textContent = `✓ It was ${S.chord.name}`;
    updateButtons(); renderDiagram();
    scheduleAutoNext();
  } else {
    btn.classList.add('wrong');
    S.wrong++;
    if (!S.scored) recordResult(false);
    if (S.help && S.wrong >= 2) {
      const right = nameBtns[norm(S.chord.name)];
      if (right) right.classList.add('pulse');
    }
  }
}

function recordResult(ok) {
  S.scored = true;
  S.score.total++;
  if (ok) { S.score.correct++; S.score.streak++; } else S.score.streak = 0;
  showScore('ec-', S.score);
}

// Hint: shows the root note of the chord (counts as a miss)
$('ec-hint').addEventListener('click', () => {
  if (!S.chord || S.answered || S.hinted) return;
  S.hinted = true;
  if (!S.scored) recordResult(false);
  $('ec-question').textContent = `💡 The root note is ${S.chord.note}`;
  updateButtons();
});

// ---------- diagram (shown after the answer) ----------
const D = { STRINGS: 6, FRETS: 5, CW: 70, CH: 40, PL: 74, PT: 26, PR: 16, PB: 30 };
D.W = D.PL + D.CW * D.FRETS + D.PR;
D.H = D.PT + D.CH * (D.STRINGS - 1) + D.PB;
const STRING_LABELS = ['E', 'A', 'D', 'G', 'B', 'e'];

function renderDiagram() {
  const box = $('ec-diagram');
  if (!S.chord) { box.innerHTML = ''; return; }
  if (!S.answered || !S.showDiagram) {
    box.innerHTML = `<div class="ec-listen"><div class="ec-listen-icon">🎧</div><div>${S.answered ? S.chord.name : 'Listen…'}</div></div>`;
    return;
  }
  const { STRINGS, FRETS, CW, CH, PL, PT, W, H } = D;
  const strings = S.chord.strings || ['o','o','o','o','o','o'];
  const dots = S.chord.dots || [], barres = S.chord.barres || [];
  const px = f => PL + (f - 0.5) * CW, py = s => PT + (STRINGS - 1 - s) * CH;
  const OPEN_X = PL - 26, r = CH * 0.36;
  const positions = computePositions(S.chord);

  let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:100%;">`;
  svg += `<rect width="${W}" height="${H}" fill="#eef2f8" rx="8"/>`;
  for (let f = 1; f <= FRETS; f++) svg += `<line x1="${PL + f * CW}" y1="${PT}" x2="${PL + f * CW}" y2="${PT + CH * 5}" stroke="#9aa5b8" stroke-width="1.5"/>`;
  svg += `<rect x="${PL - 4}" y="${PT - 2}" width="5" height="${CH * 5 + 4}" fill="#374151" rx="2"/>`;
  for (let s = 0; s < STRINGS; s++) svg += `<line x1="${PL}" y1="${py(s)}" x2="${PL + CW * FRETS}" y2="${py(s)}" stroke="#9a7b3c" stroke-width="${0.8 + (5 - s) * 0.4}"/>`;
  for (let f = 1; f <= FRETS; f++) svg += `<text x="${px(f)}" y="${PT + CH * 5 + 22}" text-anchor="middle" fill="#6b7280" font-size="12" font-family="Oswald">${f}</text>`;
  strings.forEach((v, s) => {
    const muted = String(v).toLowerCase() === 'x';
    svg += `<text x="12" y="${py(s) + 4}" text-anchor="middle" fill="#6b7280" font-size="12" font-weight="700" font-family="Oswald" opacity="${muted ? 0.35 : 1}">${STRING_LABELS[s]}</text>`;
    if (muted) svg += `<text x="${OPEN_X}" y="${py(s) + 6}" text-anchor="middle" fill="#e53935" font-size="18" font-weight="700" font-family="Oswald">X</text>`;
  });
  positions.filter(p => p.fret === 0).forEach(p => {
    svg += `<circle cx="${OPEN_X}" cy="${py(p.string)}" r="9" fill="none" stroke="#1976d2" stroke-width="2.5"/>`;
  });
  barres.forEach(b => {
    const y1 = py(b.toString), y2 = py(b.fromString), x = px(b.fret);
    svg += `<rect x="${x - r}" y="${y1 - r}" width="${r * 2}" height="${(y2 - y1) + r * 2}" rx="${r}" fill="${FINGER_COLORS[b.finger] || '#888'}"/>`;
  });
  dots.forEach(d => {
    svg += `<circle cx="${px(d.fret)}" cy="${py(d.string)}" r="${r}" fill="${FINGER_COLORS[d.finger] || '#888'}"/>`;
    svg += `<text x="${px(d.fret)}" y="${py(d.string) + 5}" text-anchor="middle" fill="#fff" font-size="14" font-weight="700" font-family="Oswald">${d.finger}</text>`;
  });
  svg += '</svg>';
  box.innerHTML = svg;
}

// ---------- settings wiring ----------
const tg = (id, fn) => setupToggle(id, v => { fn(v); persist(); });
tg('ec-t-favs',     v => { S.favsOnly = v === 'favs'; updateSummary(); nextChord(); });
tg('ec-t-autonext', v => { S.autoNext = v === 'on'; if (!S.autoNext) clearAutoNext(); else if (S.answered) scheduleAutoNext(); });
tg('ec-t-help',     v => { S.help = v === 'on'; if (!S.help) Object.values(nameBtns).forEach(b => b.classList.remove('pulse')); });
tg('ec-t-diagram',  v => { S.showDiagram = v === 'show'; renderDiagram(); });
wireRepeat({ toggle: 'ec-t-repeat', row: 'ec-repeat-row', minus: 'ec-rep-minus', plus: 'ec-rep-plus', value: 'ec-rep-value' }, rep, () => { updateSummary(); persist(); });
const settingsPanel = setupSettingsPanel({ button: 'ec-btn-settings', panel: 'ec-settings', backdrop: 'ec-backdrop', done: 'ec-settings-done' });

// "Edit favorites": opens the Favorites screen (in app.js). Back there returns to this quiz with the new favorites.
$('ec-edit-favs').addEventListener('click', () => {
  settingsPanel.close();
  clearAutoNext(); rep.stop(); stopAll();
  window.openFavorites({ onBack: chords => resumeEarChord(chords) });
});

$('ec-roots').querySelectorAll('.chip').forEach(chip => {
  chip.addEventListener('click', () => {
    const root = chip.dataset.root;
    if (S.roots.has(root)) {
      if (S.roots.size === 1) { toast('Keep at least one root note selected'); return; }
      S.roots.delete(root); chip.classList.remove('active');
    } else { S.roots.add(root); chip.classList.add('active'); }
    persist(); updateSummary(); nextChord();
  });
});

$('ec-replay').addEventListener('click', replayChord);

// Phone turned upright: the quiz pauses (no sound). Turned sideways again: it carries on.
onOrientationChange(landscape => {
  if (!$('screen-earchord').classList.contains('active')) return;
  if (!landscape) { clearAutoNext(); rep.stop(); stopAll(); }
  else if (S.answered) nextChord();
  else if (S.chord) hearQuestion();
});
$('btn-ec-next').addEventListener('click', nextChord);
$('ec-back').addEventListener('click', () => {
  clearAutoNext(); rep.stop(); stopAll();
  S.qid++; S.chord = null;
  S.score = { correct: 0, total: 0, streak: 0 };
  window.showScreen('home');
});

export function enterEarChord(chords) {
  if (!audioUnlocked) { unlockAudio(); audioUnlocked = true; }
  S.chords = Array.isArray(chords) ? chords : [];
  S.chord = null;
  S.score = { correct: 0, total: 0, streak: 0 };
  showScore('ec-', S.score);
  updateSummary();
  window.showScreen('earchord');
  nextChord();
}

// Back from the Favorites screen: same quiz, score kept, new chord picked from the (possibly changed) favorites
export function resumeEarChord(chords) {
  if (Array.isArray(chords)) S.chords = chords;
  updateSummary();
  window.showScreen('earchord');
  nextChord();
}
