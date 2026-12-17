// quiz.js v1.3 (settings are remembered, fret numbers can be hidden, new quiz types "Note?" and "By fret") - Fretboard Quiz (landscape layout: settings fold down from the top menu)
// ---------------------------------------------------------------------------
// New in this version: score + streak, collapsible settings, fret range,
// help after 2 wrong answers, Hint in "Find all", Auto-next, Smart questions
// and sound (via sound.js).
//
// app.js only needs:   import { enterQuiz } from './quiz.js';
//                      button "btn-quiz" click  ->  enterQuiz();
// ---------------------------------------------------------------------------
import { setupSettingsPanel, setToggleValue, loadPrefs, savePrefs, oneOf, cleanStrings, cleanFrets, syncStrings, isLandscape, onOrientationChange } from './shared.js';
import { playFret, unlockAudio, toggleSound, isSoundOn, isSoundSupported, stopAll } from './sound.js';

// =====================
// Fretboard data
// =====================
// string 0 = high e (top) ... string 5 = low E (bottom)
const OPEN_NOTES    = [4, 11, 7, 2, 9, 4];            // semitone index (0 = C)
const NOTES_SHARP   = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const NOTES_FLAT    = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
const NATURAL_NOTES = ['C','D','E','F','G','A','B'];
const STRING_NAMES  = ['e','B','G','D','A','E'];
const ORDINALS      = ['1st','2nd','3rd','4th','5th','6th'];
const MAX_FRET      = 12;

function getNoteAt(string, fret, useFlat) {
  const semitone = (OPEN_NOTES[string] + fret) % 12;
  return useFlat ? NOTES_FLAT[semitone] : NOTES_SHARP[semitone];
}

const $ = id => document.getElementById(id);
const posKey = p => p.string + ':' + p.fret;

// =====================
// State (settings are remembered on this phone, see "Remembered settings" below; score etc. reset when you leave)
// =====================
const S = {
  type: 'name', noteType: 'natural', accidental: 'sharp', showNames: true,
  strings: [0, 1, 2, 3, 4, 5], fretFrom: 0, fretTo: MAX_FRET,
  autoNext: true, smart: true, fretNums: true,
  question: null, answered: false, wrong: 0, scored: false,
  dots: [],          // feedback dots {string, fret, color}
  hints: [],         // positions shown by the Hint button
  helpPos: null,     // ring shown after 2 wrong taps in Find it
  selected: null,    // By fret: the position you tapped, waiting for its note name
  attempted: new Set(), wrongBy: {},   // By fret: first attempt per position / wrong answers per position
  qid: 0, timer: null,
  score: { correct: 0, total: 0, streak: 0 },
  misses: {}         // note -> number of mistakes (used by Smart)
};
let audioUnlocked = false;

// =====================
// Small helpers
// =====================
let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
}

function pickWeighted(items, weightFn) {
  let total = 0;
  const w = items.map(it => { const x = Math.max(0.0001, weightFn(it)); total += x; return x; });
  let r = Math.random() * total;
  for (let i = 0; i < items.length; i++) { r -= w[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}
// Smart: notes you have missed come up more often
function noteWeight(note) {
  return S.smart ? 1 + Math.min(S.misses[note] || 0, 4) * 2 : 1;
}

function clearAutoNext() { if (S.timer) { clearTimeout(S.timer); S.timer = null; } }
function scheduleAutoNext() {
  if (!S.autoNext) return;
  clearAutoNext();
  const id = S.qid;
  S.timer = setTimeout(() => { S.timer = null; if (id === S.qid) nextQuestion(); }, 1100);
}

// =====================
// Pool of positions (selected strings, fret range, natural/all)
// =====================
function getPool() {
  const useFlat = S.accidental === 'flat';
  const pool = [];
  for (const s of S.strings) {
    for (let f = S.fretFrom; f <= S.fretTo; f++) {
      const note = getNoteAt(s, f, useFlat);
      if (S.noteType === 'natural' && !NATURAL_NOTES.includes(note)) continue;
      pool.push({ string: s, fret: f, note });
    }
  }
  return pool;
}
function correctPositions() {
  if (!S.question) return [];
  return getPool().filter(p => p.note === S.question.note);
}
function foundCount() { return S.dots.filter(d => d.color === 'green').length; }

// =====================
// Score
// =====================
function recordResult(ok, noteArg) {
  S.scored = true;
  S.score.total++;
  const note = noteArg || (S.question && S.question.note);
  if (ok) {
    S.score.correct++; S.score.streak++;
    if (note && S.misses[note]) S.misses[note]--;       // gets rarer when you answer right
  } else {
    S.score.streak = 0;
    if (note) S.misses[note] = (S.misses[note] || 0) + 1;
  }
  updateScore();
}
function updateScore() {
  const { correct, total, streak } = S.score;
  $('score-correct').textContent = correct;
  $('score-total').textContent   = total;
  $('score-percent').textContent = total ? Math.round(correct / total * 100) + ' %' : '–';
  $('score-streak').textContent  = '🔥 ' + streak + ' in a row';
  $('score-streak').classList.toggle('hot', streak >= 3);
}

// =====================
// Settings summary + sound button
// =====================
function updateSummary() {
  const typeName = { name: 'Name it', find: 'Find it', findall: 'Find all', recall: 'Note?', fret: 'By fret' }[S.type];
  const strs = S.strings.length === 6 ? 'All strings' : S.strings.map(i => STRING_NAMES[i]).join(',');
  $('quiz-settings-summary').textContent = `${typeName} · ${strs} · frets ${S.fretFrom}–${S.fretTo}`;
}
function updateSoundBtn() {
  const btn = $('btn-quiz-sound');
  btn.textContent = isSoundOn() ? '🔊' : '🔇';
  btn.classList.toggle('off', !isSoundOn());
}

// =====================
// Questions
// =====================
const flatOn = () => S.accidental === 'flat';
const stringDesc = s => `${ORDINALS[s]} string` + (S.showNames ? ` (${STRING_NAMES[s]})` : '');

function playQuestionTone() {          // "Note?": the tone is heard together with the question (only with the phone sideways)
  const q = S.question;
  if (q && q.type === 'recall' && isLandscape()) playFret(q.string, q.fret);
}

function nextQuestion() {
  clearAutoNext();
  S.qid++;
  S.answered = false; S.wrong = 0; S.scored = false;
  S.dots = []; S.hints = []; S.helpPos = null;
  S.selected = null; S.attempted = new Set(); S.wrongBy = {};

  const prev = S.question;
  const pool = getPool();
  const panel = $('quiz-answer-panel');
  panel.innerHTML = '';
  $('quiz-counter').style.display = 'none';

  if (!pool.length) {
    S.question = null;
    $('quiz-question').textContent = 'No notes match these settings. Open ⚙ Settings and change them.';
    updateButtons(); renderFretboard();
    return;
  }

  if (S.type === 'findall') {
    let notes = [...new Set(pool.map(p => p.note))];
    if (notes.length > 1 && prev && prev.type === 'findall') notes = notes.filter(n => n !== prev.note);
    const note = pickWeighted(notes, noteWeight);
    S.question = { type: 'findall', note };
    $('quiz-question').textContent = `Find all ${note} on the fretboard`;
  } else if (S.type === 'fret') {
    let frets = [...new Set(pool.map(p => p.fret))];
    if (frets.length > 1 && prev && prev.type === 'fret') frets = frets.filter(x => x !== prev.fret);
    const fw = x => !S.smart ? 1 : 1 + Math.min(8, pool.filter(p => p.fret === x).reduce((a, p) => a + (S.misses[p.note] || 0), 0));
    const fret = pickWeighted(frets, fw);
    S.question = { type: 'fret', fret, targets: pool.filter(p => p.fret === fret) };
    updateQuestionText();
    renderAnswerPanel();
  } else {
    let cands = pool;
    if (pool.length > 1 && prev && prev.string !== undefined) {
      cands = pool.filter(p => !(p.string === prev.string && p.fret === prev.fret));
    }
    const p = pickWeighted(cands, c => noteWeight(c.note));
    S.question = { type: S.type, ...p };
    if (S.type === 'name') {
      refreshQuestionText();
      renderAnswerPanel();
    } else if (S.type === 'recall') {
      refreshQuestionText();
      renderAnswerPanel();
    } else {
      $('quiz-question').textContent = `Find ${p.note} on the fretboard`;
    }
  }
  updateButtons();
  renderFretboard();
  playQuestionTone();
}

// Name it / Note?: the question text follows the "String names" toggle
function refreshQuestionText() {
  const q = S.question;
  if (!q) return;
  if (q.type === 'name') {
    const fretDesc = q.fret === 0 ? 'open string' : `fret ${q.fret}`;
    $('quiz-question').textContent = `${stringDesc(q.string)}, ${fretDesc} — what note is this?`;
  } else if (q.type === 'recall') {
    $('quiz-question').textContent = q.fret === 0
      ? `What is the note on the open ${stringDesc(q.string)}?`
      : `What is the note on the ${stringDesc(q.string)}, fret ${q.fret}?`;
  }
}

function updateQuestionText() {          // By fret
  const q = S.question;
  if (!q || q.type !== 'fret') return;
  const name = q.fret === 0 ? 'The open strings' : `Fret ${q.fret}`;
  $('quiz-question').textContent = S.answered ? `✓ ${name} done` : `${name}: tap a string, then name the note`;
}

function updateButtons() {
  const q = S.question;
  const isAll = S.type === 'findall' && !!q;
  const total = isAll ? correctPositions().length : 0;
  const found = foundCount();

  const isFret = S.type === 'fret' && !!q;
  const counter = $('quiz-counter');
  if (isAll) { counter.style.display = 'block'; counter.textContent = `${found} / ${total} found`; }
  else if (isFret) { counter.style.display = 'block'; counter.textContent = `${found} / ${q.targets.length} named`; }
  else counter.style.display = 'none';

  $('btn-next-question').disabled = isAll ? found < total : !q;

  const hint = $('btn-quiz-hint');
  hint.style.display = S.type === 'findall' ? 'block' : 'none';
  hint.disabled = !isAll || found >= total;
}

// Name it: answer buttons
function renderAnswerPanel() {
  const notes = S.accidental === 'flat' ? NOTES_FLAT : NOTES_SHARP;
  const list  = S.noteType === 'natural' ? NATURAL_NOTES : notes;
  const panel = $('quiz-answer-panel');
  panel.innerHTML = '';
  list.forEach(note => {
    const btn = document.createElement('button');
    btn.className = 'quiz-answer-btn';
    btn.textContent = note;
    btn.addEventListener('click', () => (S.type === 'fret' ? onFretAnswer(btn, note) : onAnswer(btn, note)));
    panel.appendChild(btn);
  });
  if (S.type === 'fret') {              // By fret: the buttons wait until you have tapped a string
    const sel = S.selected;
    panel.querySelectorAll('.quiz-answer-btn').forEach(b => { b.disabled = !sel || S.answered; });
    if (sel && (S.wrongBy[posKey(sel)] || 0) >= 2) {
      const right = getNoteAt(sel.string, sel.fret, flatOn());
      panel.querySelectorAll('.quiz-answer-btn').forEach(b => { if (b.textContent === right) b.classList.add('pulse'); });
    }
  }
}

function onAnswer(btn, note) {
  const q = S.question;
  if (!q || S.answered || btn.classList.contains('wrong')) return;
  if (note === q.note) {
    btn.classList.remove('pulse');
    btn.classList.add('correct');
    S.answered = true;
    if (!S.scored) recordResult(true);
    playFret(q.string, q.fret);
    renderFretboard(); updateButtons();
    scheduleAutoNext();
  } else {
    btn.classList.add('wrong');
    S.wrong++;
    if (!S.scored) recordResult(false);
    if (S.wrong >= 2) {      // help: the right button pulses
      $('quiz-answer-panel').querySelectorAll('.quiz-answer-btn').forEach(b => {
        if (b.textContent === q.note) b.classList.add('pulse');
      });
    }
  }
}

// By fret: tap a string in the highlighted fret, then name its note
function onFretTap(s, f) {
  const q = S.question;
  if (!q || S.answered) return;
  if (!q.targets.some(p => p.string === s && p.fret === f)) return;          // not a position in this quiz
  if (S.dots.some(d => d.string === s && d.fret === f)) return;              // already named
  if (S.selected && S.selected.string === s && S.selected.fret === f) return;
  S.selected = { string: s, fret: f };
  renderAnswerPanel();
  renderFretboard();
}

function onFretAnswer(btn, note) {
  const q = S.question, sel = S.selected;
  if (!q || !sel || S.answered || btn.disabled || btn.classList.contains('wrong')) return;
  const key = posKey(sel);
  const right = getNoteAt(sel.string, sel.fret, flatOn());
  if (note === right) {
    if (!S.attempted.has(key)) { S.attempted.add(key); recordResult(true, right); }
    S.dots.push({ string: sel.string, fret: sel.fret, color: 'green' });
    playFret(sel.string, sel.fret);
    S.selected = null;
    if (foundCount() >= q.targets.length) { S.answered = true; updateQuestionText(); scheduleAutoNext(); }
    renderAnswerPanel(); updateButtons(); renderFretboard();
  } else {
    btn.classList.add('wrong');
    S.wrongBy[key] = (S.wrongBy[key] || 0) + 1;
    if (!S.attempted.has(key)) { S.attempted.add(key); recordResult(false, right); }
    if (S.wrongBy[key] >= 2) {          // help: the right button pulses
      $('quiz-answer-panel').querySelectorAll('.quiz-answer-btn').forEach(b => { if (b.textContent === right) b.classList.add('pulse'); });
    }
  }
}

// Find it / Find all: tap on the fretboard
function handleTap(s, f) {
  const q = S.question;
  if (!q) return;
  if (S.type === 'fret') { onFretTap(s, f); return; }
  const note = getNoteAt(s, f, S.accidental === 'flat');
  const correct = note === q.note;

  if (S.type === 'find') {
    if (S.answered) return;
    S.dots = S.dots.filter(d => !(d.string === s && d.fret === f));
    S.dots.push({ string: s, fret: f, color: correct ? 'green' : 'red' });
    if (correct) {
      S.answered = true; S.helpPos = null;
      if (!S.scored) recordResult(true);
      playFret(s, f);
      scheduleAutoNext();
    } else {
      S.wrong++;
      if (!S.scored) recordResult(false);
      if (S.wrong >= 2 && !S.helpPos) {      // help: ring on a correct position
        const all = correctPositions();
        if (all.length) S.helpPos = all[Math.floor(Math.random() * all.length)];
      }
    }
  } else {
    if (S.answered) return;
    if (S.dots.some(d => d.string === s && d.fret === f && d.color === 'green')) return;
    S.dots = S.dots.filter(d => !(d.string === s && d.fret === f));
    S.dots.push({ string: s, fret: f, color: correct ? 'green' : 'red' });
    if (correct) {
      S.hints = S.hints.filter(h => !(h.string === s && h.fret === f));
      playFret(s, f);
      if (foundCount() >= correctPositions().length) {
        S.answered = true;
        if (!S.scored) recordResult(true);
        scheduleAutoNext();
      }
    } else if (!S.scored) {
      recordResult(false);
    }
  }
  updateButtons();
  renderFretboard();
}

// Hint (Find all): shows one position you have not found yet
function onHint() {
  if (S.type !== 'findall' || !S.question || S.answered) return;
  const found  = new Set(S.dots.filter(d => d.color === 'green').map(posKey));
  const hinted = new Set(S.hints.map(posKey));
  const rest   = correctPositions().filter(p => !found.has(posKey(p)));
  if (!rest.length) return;
  const fresh = rest.filter(p => !hinted.has(posKey(p)));
  const pick  = (fresh.length ? fresh : rest)[Math.floor(Math.random() * (fresh.length ? fresh.length : rest.length))];
  if (!hinted.has(posKey(pick))) S.hints.push({ string: pick.string, fret: pick.fret });
  if (!S.scored) recordResult(false);        // a hint never counts as a correct answer
  updateButtons();
  renderFretboard();
}

// =====================
// Fretboard SVG
// =====================
function renderBlind() {
  // "Note?": the fretboard is hidden on purpose - you picture it in your head. Tap the area to hear the tone again.
  const q = S.question;
  let h = '<div class="fb-blind">';
  if (q) {
    h += `<div class="fb-blind-line">${stringDesc(q.string)}</div>`;
    h += `<div class="fb-blind-line">${q.fret === 0 ? 'open string' : 'fret ' + q.fret}</div>`;
    h += S.answered ? `<div class="fb-blind-ans ok">= ${q.note}</div>` : '<div class="fb-blind-ans">?</div>';
  }
  $('quiz-fretboard-container').innerHTML = h + '</div>';
}

function renderFretboard() {
  if (S.type === 'recall') { renderBlind(); return; }
  const container = $('quiz-fretboard-container');
  const showNames = S.showNames;
  const STRINGS = 6, FRETS = MAX_FRET, CW = 44, CH = 32;
  const PL = showNames ? 34 : 24, PT = 28, PR = 14, PB = 20;
  const W = PL + CW * FRETS + PR;
  const H = PT + CH * (STRINGS - 1) + PB;
  const posX = f => f === 0 ? PL - 10 : PL + (f - 0.5) * CW;
  const posY = s => PT + s * CH;
  const q = S.question;
  const tappable = (S.type === 'find' || S.type === 'findall') && !!q && !S.answered;

  let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:100%;touch-action:manipulation;">`;
  svg += `<rect width="${W}" height="${H}" fill="#eef2f8" rx="8"/>`;

  // Frets outside the chosen range are shaded
  if (S.fretFrom > 0) {
    svg += `<rect x="0" y="${PT - 12}" width="${PL + (S.fretFrom - 1) * CW}" height="${CH * 5 + 24}" fill="#cfd7e4" opacity="0.45"/>`;
  }
  if (S.fretTo < FRETS) {
    const x = PL + S.fretTo * CW;
    svg += `<rect x="${x}" y="${PT - 12}" width="${W - x}" height="${CH * 5 + 24}" fill="#cfd7e4" opacity="0.45"/>`;
  }

  // Fret lines
  for (let f = 0; f <= FRETS; f++) {
    const x = PL + f * CW;
    svg += `<line x1="${x}" y1="${PT}" x2="${x}" y2="${PT + CH * 5}" stroke="#9aa5b8" stroke-width="${f === 0 ? 3 : 1}"/>`;
  }
  // Strings (unselected ones are faded)
  for (let s = 0; s < STRINGS; s++) {
    const y = posY(s), thick = 0.8 + s * 0.4;
    const op = S.strings.includes(s) ? 1 : 0.2;
    svg += `<line x1="${PL}" y1="${y}" x2="${PL + CW * FRETS}" y2="${y}" stroke="#9a7b3c" stroke-width="${thick}" opacity="${op}"/>`;
  }
  // Fret markers
  [3, 5, 7, 9].forEach(f => {
    svg += `<circle cx="${PL + (f - 0.5) * CW}" cy="${PT + CH * 2.5}" r="4" fill="#cfd7e4"/>`;
  });
  svg += `<circle cx="${PL + 11.5 * CW}" cy="${PT + CH}" r="4" fill="#cfd7e4"/>`;
  svg += `<circle cx="${PL + 11.5 * CW}" cy="${PT + CH * 4}" r="4" fill="#cfd7e4"/>`;

  // String names
  if (showNames) {
    STRING_NAMES.forEach((name, s) => {
      const op = S.strings.includes(s) ? 1 : 0.3;
      svg += `<text x="${PL - 22}" y="${posY(s) + 4}" text-anchor="middle" fill="#6b7280" font-size="11" font-family="Oswald" font-weight="700" opacity="${op}">${name}</text>`;
    });
  }
  // Fret numbers
  for (let f = 1; S.fretNums && f <= FRETS; f++) {
    svg += `<text x="${PL + (f - 0.5) * CW}" y="${PT + CH * 5 + 16}" text-anchor="middle" fill="#6b7280" font-size="10" font-family="Oswald">${f}</text>`;
  }

  // Name it: ring on the question position
  if (q && S.type === 'name') {
    svg += `<circle cx="${posX(q.fret)}" cy="${posY(q.string)}" r="10" fill="none" stroke="#1976d2" stroke-width="2.5"/>`;
    if (S.answered) {
      svg += `<circle cx="${posX(q.fret)}" cy="${posY(q.string)}" r="10" fill="#43a047" opacity="0.85"/>`;
      svg += `<text x="${posX(q.fret)}" y="${posY(q.string) + 3.5}" text-anchor="middle" fill="#fff" font-size="9" font-weight="700" font-family="Oswald" pointer-events="none">${q.note}</text>`;
    }
  }

  // By fret: the fret in play is highlighted from top to bottom; only the positions that belong to the quiz can be tapped
  if (q && S.type === 'fret') {
    const hx = q.fret === 0 ? 0 : PL + (q.fret - 1) * CW, hw = q.fret === 0 ? PL : CW;
    svg += `<rect x="${hx}" y="${PT - 12}" width="${hw}" height="${CH * 5 + 24}" fill="#1976d2" opacity="0.16" rx="4" pointer-events="none"/>`;
    if (!S.answered) {
      q.targets.forEach(p => {
        const x0 = p.fret === 0 ? 0 : PL + (p.fret - 1) * CW, w0 = p.fret === 0 ? PL : CW;
        svg += `<rect x="${x0}" y="${posY(p.string) - CH / 2}" width="${w0}" height="${CH}" fill="transparent" class="fb-tap" data-s="${p.string}" data-f="${p.fret}"/>`;
      });
    }
    if (S.selected) {
      svg += `<circle cx="${posX(S.selected.fret)}" cy="${posY(S.selected.string)}" r="10" fill="#1976d2" opacity="0.9" pointer-events="none"/>`;
      svg += `<text x="${posX(S.selected.fret)}" y="${posY(S.selected.string) + 3.5}" text-anchor="middle" fill="#fff" font-size="10" font-weight="700" font-family="Oswald" pointer-events="none">?</text>`;
    }
  }

  // Tap zones: only selected strings and frets inside the range
  if (tappable) {
    for (const s of S.strings) {
      const y = posY(s) - CH / 2;
      if (S.fretFrom === 0) {
        svg += `<rect x="0" y="${y}" width="${PL}" height="${CH}" fill="transparent" class="fb-tap" data-s="${s}" data-f="0"/>`;
      }
      for (let f = Math.max(1, S.fretFrom); f <= S.fretTo; f++) {
        svg += `<rect x="${PL + (f - 1) * CW}" y="${y}" width="${CW}" height="${CH}" fill="transparent" class="fb-tap" data-s="${s}" data-f="${f}"/>`;
      }
    }
  }

  // Feedback dots
  S.dots.forEach(d => {
    const fill = d.color === 'green' ? '#43a047' : '#e53935';
    svg += `<circle cx="${posX(d.fret)}" cy="${posY(d.string)}" r="10" fill="${fill}" opacity="0.88" pointer-events="none"/>`;
    if (d.color === 'green') {
      const n = getNoteAt(d.string, d.fret, S.accidental === 'flat');
      svg += `<text x="${posX(d.fret)}" y="${posY(d.string) + 3.5}" text-anchor="middle" fill="#fff" font-size="9" font-weight="700" font-family="Oswald" pointer-events="none">${n}</text>`;
    }
  });
  // Hint rings (Find all) and help ring (Find it)
  S.hints.forEach(h => {
    svg += `<circle class="fb-hint-ring" cx="${posX(h.fret)}" cy="${posY(h.string)}" r="12"/>`;
  });
  if (S.helpPos && !S.answered) {
    svg += `<circle class="fb-hint-ring" cx="${posX(S.helpPos.fret)}" cy="${posY(S.helpPos.string)}" r="12"/>`;
  }

  svg += '</svg>';
  container.innerHTML = svg;
}

// One click listener for the whole fretboard (the SVG is rebuilt every time)
$('quiz-fretboard-container').addEventListener('click', e => {
  const el = e.target.closest('.fb-tap');
  if (!el) return;
  handleTap(+el.dataset.s, +el.dataset.f);
});

// "Note?": tap the (blind) area to hear the tone again
$('quiz-fretboard-container').addEventListener('click', e => {
  if (e.target.closest('.fb-blind')) playQuestionTone();
});
// Phone turned upright: no sound. Turned sideways again: "Note?" plays its tone again.
onOrientationChange(landscape => {
  if (!$('screen-quiz').classList.contains('active')) return;
  if (!landscape) stopAll();
  else if (S.type === 'recall' && S.question && !S.answered) playQuestionTone();
});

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
setupToggle('toggle-quiz-type',    v => { S.type = v;       nextQuestion(); });
setupToggle('toggle-note-type',    v => { S.noteType = v;   nextQuestion(); });
setupToggle('toggle-accidental',   v => { S.accidental = v; nextQuestion(); });
setupToggle('toggle-string-names', v => { S.showNames = v === 'show'; refreshQuestionText(); renderFretboard(); });
setupToggle('toggle-fret-numbers', v => { S.fretNums = v === 'show'; renderFretboard(); });
setupToggle('toggle-autonext',     v => { S.autoNext = v === 'on'; if (!S.autoNext) clearAutoNext(); else if (S.answered) scheduleAutoNext(); });
setupToggle('toggle-smart',        v => { S.smart = v === 'on'; });

// Remembered settings (stored on this phone)
const PREF_KEY = 'fretquiz';
function persist() {
  savePrefs(PREF_KEY, { type: S.type, noteType: S.noteType, accidental: S.accidental, showNames: S.showNames,
    fretNums: S.fretNums, strings: S.strings, fretFrom: S.fretFrom, fretTo: S.fretTo, autoNext: S.autoNext, smart: S.smart });
}
(function restore() {
  const p = loadPrefs(PREF_KEY);
  S.type = oneOf(p.type, ['name', 'find', 'findall', 'recall', 'fret'], S.type);
  S.noteType = oneOf(p.noteType, ['natural', 'all'], S.noteType);
  S.accidental = oneOf(p.accidental, ['sharp', 'flat'], S.accidental);
  S.strings = cleanStrings(p.strings, S.strings);
  const fr = cleanFrets(p.fretFrom, p.fretTo, MAX_FRET);
  if (fr) { S.fretFrom = fr[0]; S.fretTo = fr[1]; }
  ['showNames', 'fretNums', 'autoNext', 'smart'].forEach(k => { if (typeof p[k] === 'boolean') S[k] = p[k]; });
  setToggleValue('toggle-quiz-type', S.type); setToggleValue('toggle-note-type', S.noteType);
  setToggleValue('toggle-accidental', S.accidental);
  setToggleValue('toggle-string-names', S.showNames ? 'show' : 'hide');
  setToggleValue('toggle-fret-numbers', S.fretNums ? 'show' : 'hide');
  setToggleValue('toggle-autonext', S.autoNext ? 'on' : 'off');
  setToggleValue('toggle-smart', S.smart ? 'on' : 'off');
  syncStrings('string-dropdown', 'string-select-text', S.strings, STRING_NAMES);
  $('sel-fret-from').value = S.fretFrom; $('sel-fret-to').value = S.fretTo;
})();

// Settings panel: folds down from the top menu (closed to start with)
setupSettingsPanel({ button: 'btn-quiz-settings', panel: 'quiz-settings', backdrop: 'quiz-backdrop', done: 'quiz-settings-done' });

// Strings dropdown (at least one string must stay selected)
const stringBtn = $('btn-string-select');
const stringDropdown = $('string-dropdown');
stringBtn.addEventListener('click', () => {
  stringBtn.classList.toggle('open');
  stringDropdown.classList.toggle('open');
});
stringDropdown.querySelectorAll('input[type="checkbox"]').forEach(cb => {
  cb.addEventListener('change', () => {
    const checked = [...stringDropdown.querySelectorAll('input:checked')].map(c => +c.dataset.string);
    if (!checked.length) { cb.checked = true; return; }
    S.strings = checked.sort((a, b) => a - b);
    $('string-select-text').textContent =
      S.strings.length === 6 ? 'All strings' : S.strings.map(i => STRING_NAMES[i]).join(', ');
    persist();
    updateSummary();
    nextQuestion();
  });
});

// Fret range: "from" is never allowed to be higher than "to"
const selFrom = $('sel-fret-from'), selTo = $('sel-fret-to');
function onFretChange(changed) {
  let a = +selFrom.value, b = +selTo.value;
  if (a > b) { if (changed === 'from') b = a; else a = b; }
  selFrom.value = a; selTo.value = b;
  S.fretFrom = a; S.fretTo = b;
  persist();
  updateSummary();
  nextQuestion();
}
selFrom.addEventListener('change', () => onFretChange('from'));
selTo.addEventListener('change', () => onFretChange('to'));

// =====================
// Buttons
// =====================
$('btn-next-question').addEventListener('click', nextQuestion);
$('btn-quiz-hint').addEventListener('click', onHint);

$('btn-quiz-sound').addEventListener('click', () => {
  unlockAudio();
  const on = toggleSound();
  updateSoundBtn();
  if (on) toast('Sound on. If you hear nothing, check that the iPhone ring switch is not on silent.');
});

$('btn-quiz-back').addEventListener('click', () => {
  clearAutoNext();
  stopAll();
  S.qid++;
  S.score = { correct: 0, total: 0, streak: 0 };   // score and mistakes are forgotten when you leave
  S.misses = {};
  window.showScreen('home');
});

// =====================
// Entry point (called from app.js)
// =====================
export function enterQuiz() {
  if (!audioUnlocked) { unlockAudio(); audioUnlocked = true; }   // this runs inside a tap
  $('btn-quiz-sound').style.display = isSoundSupported() ? '' : 'none';
  S.score = { correct: 0, total: 0, streak: 0 };
  S.misses = {};
  updateScore();
  updateSoundBtn();
  updateSummary();
  window.showScreen('quiz');
  nextQuestion();
}
