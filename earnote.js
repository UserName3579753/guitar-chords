// earnote.js v1.3 (settings are remembered, fret numbers can be hidden) v1.2 (Help off by default, "Again" always works) - Ear Quiz: Find the note (landscape layout: settings fold down, repeat + microphone in the bottom bar)
// ---------------------------------------------------------------------------
// The app plays a tone. You find it on your guitar and tap string + fret on the
// fretboard (frets 0-12). The same tone (same octave) can often be played in
// several places: choose "Find once" (default) or "Find all".
//
// Optional helpers (all can be switched on/off in Settings):
//   - Repeat the tone: on demand (default) or automatically every N seconds (steps of 0.5 s)
//   - Microphone: tells you if the tone you play is too low / too high (mic only ON while enabled)
//   - Auto-answer (microphone): the app accepts the answer when you play the right tone
//   - Help after 2 wrong answers, Hint button, String hint, Reveal note name, Hear taps, Smart
// ---------------------------------------------------------------------------
import { $, NOTES_SHARP, NOTES_FLAT, NATURAL_NOTES, noteLabel, describeGap, toast, pickWeighted,
         setupToggle, setToggleValue, loadPrefs, savePrefs, oneOf, cleanStrings, cleanFrets, syncStrings, setupSettingsPanel, isLandscape, onOrientationChange, showScore, createRepeater, wireRepeat, fillNumberSelect } from './shared.js';
import { playNote, unlockAudio, stopAll } from './sound.js';
import { startMic, stopMic, pauseMic, micSupported, micError } from './pitch.js';

// string 0 = high e (top) ... string 5 = low E (bottom)  - same as the Fretboard Quiz
const OPEN_MIDI    = [64, 59, 55, 50, 45, 40];
const STRING_NAMES = ['e', 'B', 'G', 'D', 'A', 'E'];
const ORDINALS     = ['1st', '2nd', '3rd', '4th', '5th', '6th'];
const MAX_FRET     = 12;
const AUTO_NEXT_MS = 1500;

const S = {
  mode: 'one', noteType: 'natural', accidental: 'sharp',
  strings: [0, 1, 2, 3, 4, 5], fretFrom: 0, fretTo: MAX_FRET,
  autoNext: true, help: false, hearTaps: true, reveal: true, strHint: false, smart: true, fretNums: true,
  mic: false, micAuto: false,
  question: null, playPos: null, answered: false, wrong: 0, scored: false,
  dots: [], hints: [], helpPos: null, qid: 0, timer: null,
  score: { correct: 0, total: 0, streak: 0 }, misses: {}
};
let audioUnlocked = false;

const posMidi = (s, f) => OPEN_MIDI[s] + f;
const flat = () => S.accidental === 'flat';
const pcName = midi => (flat() ? NOTES_FLAT : NOTES_SHARP)[midi % 12];
const posKey = p => p.string + ':' + p.fret;

// ---------- tone repeater ----------
const rep = createRepeater(() => { if (S.question && !S.answered && isLandscape()) playTone(); });

function playTone() {
  const p = S.playPos;
  if (!p) return;
  pauseMic(2800);                       // do not "hear" ourselves
  playNote(5 - p.string, p.fret);       // sound.js wants 0 = low E
}
// "Again" button: works at any time, also after the answer (then it only plays - and holds back Auto-next so you can listen)
function replayQuestion() {
  if (!S.question || !isLandscape()) return;
  if (S.answered) { clearAutoNext(); playTone(); return; }
  hearQuestion();
}
function hearQuestion() {               // play now and (re)start the repeat countdown
  if (!S.question || S.answered || !isLandscape()) return;     // the quiz only runs with the phone sideways
  playTone();
  rep.start();
}

// ---------- auto-next ----------
function clearAutoNext() { if (S.timer) { clearTimeout(S.timer); S.timer = null; } }
function scheduleAutoNext() {
  if (!S.autoNext) return;
  clearAutoNext();
  const id = S.qid;
  S.timer = setTimeout(() => { S.timer = null; if (id === S.qid) nextQuestion(); }, AUTO_NEXT_MS);
}

// ---------- pool ----------
function getPool() {
  const pool = [];
  for (const s of S.strings) {
    for (let f = S.fretFrom; f <= S.fretTo; f++) {
      const midi = posMidi(s, f);
      if (S.noteType === 'natural' && !NATURAL_NOTES.includes(pcName(midi))) continue;
      pool.push({ string: s, fret: f, midi });
    }
  }
  return pool;
}
function correctPositions() {
  return S.question ? getPool().filter(p => p.midi === S.question.midi) : [];
}
const foundCount = () => S.dots.filter(d => d.color === 'green').length;

// ---------- score ----------
function recordResult(ok) {
  S.scored = true;
  S.score.total++;
  const key = S.question && pcName(S.question.midi);
  if (ok) {
    S.score.correct++; S.score.streak++;
    if (key && S.misses[key]) S.misses[key]--;
  } else {
    S.score.streak = 0;
    if (key) S.misses[key] = (S.misses[key] || 0) + 1;
  }
  showScore('en-', S.score);
}

function updateSummary() {
  const strs = S.strings.length === 6 ? 'All strings' : S.strings.map(i => STRING_NAMES[i]).join(',');
  const rp = rep.mode === 'auto' ? `repeat ${rep.secs.toFixed(1)} s` : 'repeat on demand';
  $('en-settings-summary').textContent =
    `${S.mode === 'one' ? 'Find once' : 'Find all'} · ${strs} · frets ${S.fretFrom}–${S.fretTo} · ${rp}${S.mic ? ' · 🎤' : ''}`;
}

// ---------- questions ----------
function nextQuestion() {
  clearAutoNext(); rep.stop();
  S.qid++;
  S.answered = false; S.wrong = 0; S.scored = false;
  S.dots = []; S.hints = []; S.helpPos = null; S.playPos = null;

  const prev = S.question;
  const pool = getPool();
  if (!pool.length) {
    S.question = null;
    $('en-question').textContent = 'No notes match these settings. Open ⚙ Settings and change them.';
    updateButtons(); renderFretboard();
    return;
  }
  let midis = [...new Set(pool.map(p => p.midi))];
  if (midis.length > 1 && prev) midis = midis.filter(m => m !== prev.midi);
  const midi = pickWeighted(midis, m => S.smart ? 1 + Math.min(S.misses[pcName(m)] || 0, 4) * 2 : 1);
  S.question = { midi, label: noteLabel(midi, flat()) };
  const cands = correctPositions();
  S.playPos = cands[Math.floor(Math.random() * cands.length)];
  updateQuestionText();
  updateButtons();
  renderFretboard();
  hearQuestion();
  micFeedbackRefresh();
}

function stringHintText() {
  const names = [...new Set(correctPositions().map(p => p.string))].sort((a, b) => a - b)
    .map(s => `${ORDINALS[s]} (${STRING_NAMES[s]})`);
  return 'On: ' + names.join(', ');
}
function updateQuestionText() {
  const q = S.question, el = $('en-question');
  if (!q) return;
  if (S.answered) {
    el.textContent = S.reveal ? `✓ It was ${q.label}` : '✓ Well done!';
    return;
  }
  let t = S.mode === 'one'
    ? '🔊 Listen, find the tone, then tap it'
    : '🔊 Listen and tap ALL places with this tone';
  if (S.strHint) t += ' · ' + stringHintText();
  el.textContent = t;
}

function updateButtons() {
  const q = S.question;
  const isAll = S.mode === 'all' && !!q;
  const total = isAll ? correctPositions().length : 0;
  const found = foundCount();
  const counter = $('en-counter');
  if (isAll) { counter.style.display = 'block'; counter.textContent = `${found} / ${total} found`; }
  else counter.style.display = 'none';
  const nextOff = isAll ? found < total : !q;
  $('en-next').disabled = nextOff;
  $('en-hint').disabled = !q || S.answered;
  $('en-replay').disabled = !q;                 // always available, also after the answer
}

// ---------- answering ----------
function finish(ok) {
  S.answered = true; S.helpPos = null;
  rep.stop();
  if (!S.scored) recordResult(ok);
  updateQuestionText();
  scheduleAutoNext();
}

function handleTap(s, f) {
  const q = S.question;
  if (!q || S.answered) return;
  const correct = posMidi(s, f) === q.midi;
  if (correct || S.hearTaps) { pauseMic(2400); playNote(5 - s, f); }

  if (S.mode === 'one') {
    S.dots = S.dots.filter(d => !(d.string === s && d.fret === f));
    S.dots.push({ string: s, fret: f, color: correct ? 'green' : 'red' });
    if (correct) finish(true);
    else wrongAnswer();
  } else {
    if (S.dots.some(d => d.string === s && d.fret === f && d.color === 'green')) return;
    S.dots = S.dots.filter(d => !(d.string === s && d.fret === f));
    S.dots.push({ string: s, fret: f, color: correct ? 'green' : 'red' });
    if (correct) {
      S.hints = S.hints.filter(h => !(h.string === s && h.fret === f));
      if (S.helpPos && S.helpPos.string === s && S.helpPos.fret === f) S.helpPos = null;
      if (foundCount() >= correctPositions().length) finish(true);
    } else wrongAnswer();
  }
  updateButtons();
  renderFretboard();
}

function wrongAnswer() {
  S.wrong++;
  if (!S.scored) recordResult(false);
  if (S.help && S.wrong >= 2 && !S.helpPos) {          // help: a ring on a correct position
    const found = new Set(S.dots.filter(d => d.color === 'green').map(posKey));
    const rest = correctPositions().filter(p => !found.has(posKey(p)));
    if (rest.length) S.helpPos = rest[Math.floor(Math.random() * rest.length)];
  }
}

function onHint() {
  if (!S.question || S.answered) return;
  const found  = new Set(S.dots.filter(d => d.color === 'green').map(posKey));
  const hinted = new Set(S.hints.map(posKey));
  const rest = correctPositions().filter(p => !found.has(posKey(p)));
  if (!rest.length) return;
  const fresh = rest.filter(p => !hinted.has(posKey(p)));
  const list = fresh.length ? fresh : rest;
  const pick = list[Math.floor(Math.random() * list.length)];
  if (!hinted.has(posKey(pick))) S.hints.push({ string: pick.string, fret: pick.fret });
  if (!S.scored) recordResult(false);                  // a hint never counts as a correct answer
  updateButtons(); renderFretboard();
}

// ---------- fretboard ----------
function renderFretboard() {
  const container = $('en-fretboard-container');
  const STRINGS = 6, FRETS = MAX_FRET, CW = 44, CH = 32;
  const PL = 34, PT = 28, PR = 14, PB = 20;
  const W = PL + CW * FRETS + PR, H = PT + CH * (STRINGS - 1) + PB;
  const posX = f => f === 0 ? PL - 10 : PL + (f - 0.5) * CW;
  const posY = s => PT + s * CH;
  const q = S.question;
  const tappable = !!q && !S.answered;

  let svg = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:100%;touch-action:manipulation;">`;
  svg += `<rect width="${W}" height="${H}" fill="#eef2f8" rx="8"/>`;
  if (S.fretFrom > 0) svg += `<rect x="0" y="${PT - 12}" width="${PL + (S.fretFrom - 1) * CW}" height="${CH * 5 + 24}" fill="#cfd7e4" opacity="0.45"/>`;
  if (S.fretTo < FRETS) { const x = PL + S.fretTo * CW; svg += `<rect x="${x}" y="${PT - 12}" width="${W - x}" height="${CH * 5 + 24}" fill="#cfd7e4" opacity="0.45"/>`; }
  for (let f = 0; f <= FRETS; f++) {
    const x = PL + f * CW;
    svg += `<line x1="${x}" y1="${PT}" x2="${x}" y2="${PT + CH * 5}" stroke="#9aa5b8" stroke-width="${f === 0 ? 3 : 1}"/>`;
  }
  for (let s = 0; s < STRINGS; s++) {
    const op = S.strings.includes(s) ? 1 : 0.2;
    svg += `<line x1="${PL}" y1="${posY(s)}" x2="${PL + CW * FRETS}" y2="${posY(s)}" stroke="#9a7b3c" stroke-width="${0.8 + s * 0.4}" opacity="${op}"/>`;
  }
  [3, 5, 7, 9].forEach(f => { svg += `<circle cx="${PL + (f - 0.5) * CW}" cy="${PT + CH * 2.5}" r="4" fill="#cfd7e4"/>`; });
  svg += `<circle cx="${PL + 11.5 * CW}" cy="${PT + CH}" r="4" fill="#cfd7e4"/><circle cx="${PL + 11.5 * CW}" cy="${PT + CH * 4}" r="4" fill="#cfd7e4"/>`;
  STRING_NAMES.forEach((name, s) => {
    svg += `<text x="${PL - 22}" y="${posY(s) + 4}" text-anchor="middle" fill="#6b7280" font-size="11" font-family="Oswald" font-weight="700" opacity="${S.strings.includes(s) ? 1 : 0.3}">${name}</text>`;
  });
  for (let f = 1; S.fretNums && f <= FRETS; f++) {
    svg += `<text x="${PL + (f - 0.5) * CW}" y="${PT + CH * 5 + 16}" text-anchor="middle" fill="#6b7280" font-size="10" font-family="Oswald">${f}</text>`;
  }

  if (tappable) {
    for (const s of S.strings) {
      const y = posY(s) - CH / 2;
      if (S.fretFrom === 0) svg += `<rect x="0" y="${y}" width="${PL}" height="${CH}" fill="transparent" class="fb-tap" data-s="${s}" data-f="0"/>`;
      for (let f = Math.max(1, S.fretFrom); f <= S.fretTo; f++) {
        svg += `<rect x="${PL + (f - 1) * CW}" y="${y}" width="${CW}" height="${CH}" fill="transparent" class="fb-tap" data-s="${s}" data-f="${f}"/>`;
      }
    }
  }
  // After the answer in "Find once": show the other places too (hollow green)
  if (q && S.answered && S.mode === 'one') {
    const green = new Set(S.dots.filter(d => d.color === 'green').map(posKey));
    correctPositions().filter(p => !green.has(posKey(p))).forEach(p => {
      svg += `<circle cx="${posX(p.fret)}" cy="${posY(p.string)}" r="10" fill="none" stroke="#43a047" stroke-width="2" stroke-dasharray="3 2" pointer-events="none"/>`;
      svg += `<text x="${posX(p.fret)}" y="${posY(p.string) + 3.5}" text-anchor="middle" fill="#43a047" font-size="9" font-weight="700" font-family="Oswald" pointer-events="none">${pcName(p.midi)}</text>`;
    });
  }
  S.dots.forEach(d => {
    const fill = d.color === 'green' ? '#43a047' : '#e53935';
    svg += `<circle cx="${posX(d.fret)}" cy="${posY(d.string)}" r="10" fill="${fill}" opacity="0.88" pointer-events="none"/>`;
    if (d.color === 'green') svg += `<text x="${posX(d.fret)}" y="${posY(d.string) + 3.5}" text-anchor="middle" fill="#fff" font-size="9" font-weight="700" font-family="Oswald" pointer-events="none">${pcName(posMidi(d.string, d.fret))}</text>`;
  });
  S.hints.forEach(h => { svg += `<circle class="fb-hint-ring" cx="${posX(h.fret)}" cy="${posY(h.string)}" r="12"/>`; });
  if (S.helpPos && !S.answered) svg += `<circle class="fb-hint-ring" cx="${posX(S.helpPos.fret)}" cy="${posY(S.helpPos.string)}" r="12"/>`;
  svg += '</svg>';
  container.innerHTML = svg;
}
$('en-fretboard-container').addEventListener('click', e => {
  const el = e.target.closest('.fb-tap');
  if (el) handleTap(+el.dataset.s, +el.dataset.f);
});

// ---------- microphone helper ----------
let lastReading = null;
function showMicPanel(on) { $('en-mic-panel').style.display = on ? 'flex' : 'none'; $('en-row-micauto').style.display = on ? 'flex' : 'none'; }
function micFeedbackRefresh() { lastReading = null; if (S.mic) onMic(null); }   // a new tone: forget the old reading

function onMic(r) {
  lastReading = r;
  const box = $('en-mic-panel'), line = $('en-mic-line'), verdict = $('en-mic-verdict');
  if (!r) {
    line.textContent = '🎤 Listening… play the tone';
    verdict.textContent = ''; box.className = 'en-mic-panel';
    return;
  }
  line.textContent = `You played ${noteLabel(r.nearest, flat())}`;
  const q = S.question;
  if (!q) { verdict.textContent = ''; box.className = 'en-mic-panel'; return; }
  const diff = r.nearest - q.midi;
  if (diff === 0) {
    const c = Math.round(r.cents);
    verdict.textContent = '✓ Correct pitch!' + (Math.abs(c) > 20 ? (c > 0 ? ' (a little sharp)' : ' (a little flat)') : '');
    box.className = 'en-mic-panel ok';
    if (S.micAuto && S.mode === 'one' && !S.answered) micAnswer();
  } else if (diff % 12 === 0) {
    verdict.textContent = `Right note, but ${describeGap(diff)} too ${diff > 0 ? 'high' : 'low'}`;
    box.className = 'en-mic-panel near';
  } else {
    verdict.textContent = `${diff > 0 ? '▲ Too high' : '▼ Too low'} – ${describeGap(diff)}`;
    box.className = 'en-mic-panel far';
  }
}

function micAnswer() {                 // auto-answer: the app accepts the tone you played
  S.dots = correctPositions().map(p => ({ string: p.string, fret: p.fret, color: 'green' }));
  finish(true);
  updateButtons(); renderFretboard();
}

async function enableMic() {
  if (!micSupported()) { toast('Microphone is not available on this device'); setToggleValue('en-t-mic', 'off'); return; }
  try {
    await startMic(onMic, () => {      // the app went to the background: the microphone was switched off
      S.mic = false; setToggleValue('en-t-mic', 'off'); showMicPanel(false); updateSummary();
      toast('Microphone switched off (the app went to the background)');
    });
    S.mic = true; lastReading = null;
    showMicPanel(true); onMic(null);
  } catch (e) {
    S.mic = false; setToggleValue('en-t-mic', 'off'); showMicPanel(false);
    toast(micError(e), 5000);
  }
  updateSummary();
}
function disableMic() {
  stopMic(); S.mic = false; lastReading = null;
  setToggleValue('en-t-mic', 'off'); showMicPanel(false); updateSummary();
}

// ---------- settings wiring ----------
const tg = (id, fn) => setupToggle(id, v => { fn(v); if (id !== 'en-t-mic' && id !== 'en-t-micauto') persist(); });
tg('en-t-mode',    v => { S.mode = v; nextQuestion(); updateSummary(); });
tg('en-t-notes',   v => { S.noteType = v; nextQuestion(); });
tg('en-t-acc',     v => { S.accidental = v; renderFretboard(); if (S.question) { S.question.label = noteLabel(S.question.midi, flat()); updateQuestionText(); } });
tg('en-t-autonext',v => { S.autoNext = v === 'on'; if (!S.autoNext) clearAutoNext(); else if (S.answered) scheduleAutoNext(); });
tg('en-t-help',    v => { S.help = v === 'on'; if (!S.help) { S.helpPos = null; renderFretboard(); } });
tg('en-t-taps',    v => { S.hearTaps = v === 'on'; });
tg('en-t-reveal',  v => { S.reveal = v === 'on'; updateQuestionText(); });
tg('en-t-strhint', v => { S.strHint = v === 'on'; updateQuestionText(); });
tg('en-t-smart',   v => { S.smart = v === 'on'; });
tg('en-t-fretnums', v => { S.fretNums = v === 'show'; renderFretboard(); });
tg('en-t-mic',     v => { if (v === 'on') enableMic(); else disableMic(); });
tg('en-t-micauto', v => { S.micAuto = v === 'on'; });
const showRep = wireRepeat({ toggle: 'en-t-repeat', row: 'en-repeat-row', minus: 'en-rep-minus', plus: 'en-rep-plus', value: 'en-rep-value' }, rep, () => { updateSummary(); persist(); });
setupSettingsPanel({ button: 'en-btn-settings', panel: 'en-settings', backdrop: 'en-backdrop', done: 'en-settings-done' });

// strings dropdown
const stringBtn = $('en-btn-string-select'), stringDrop = $('en-string-dropdown');
stringBtn.addEventListener('click', () => { stringBtn.classList.toggle('open'); stringDrop.classList.toggle('open'); });
stringDrop.querySelectorAll('input[type="checkbox"]').forEach(cb => {
  cb.addEventListener('change', () => {
    const checked = [...stringDrop.querySelectorAll('input:checked')].map(c => +c.dataset.string);
    if (!checked.length) { cb.checked = true; return; }
    S.strings = checked.sort((a, b) => a - b);
    $('en-string-text').textContent = S.strings.length === 6 ? 'All strings' : S.strings.map(i => STRING_NAMES[i]).join(', ');
    persist(); updateSummary(); nextQuestion();
  });
});
// fret range
fillNumberSelect($('en-fret-from'), 0, MAX_FRET, 0);
fillNumberSelect($('en-fret-to'), 0, MAX_FRET, MAX_FRET);
function onFretChange(changed) {
  let a = +$('en-fret-from').value, b = +$('en-fret-to').value;
  if (a > b) { if (changed === 'from') b = a; else a = b; }
  $('en-fret-from').value = a; $('en-fret-to').value = b;
  S.fretFrom = a; S.fretTo = b;
  persist(); updateSummary(); nextQuestion();
}
$('en-fret-from').addEventListener('change', () => onFretChange('from'));
$('en-fret-to').addEventListener('change', () => onFretChange('to'));

// ---------- remembered settings (stored on this phone; the microphone always starts OFF) ----------
const PREF_KEY = 'earnote';
function persist() {
  savePrefs(PREF_KEY, { mode: S.mode, noteType: S.noteType, accidental: S.accidental, strings: S.strings,
    fretFrom: S.fretFrom, fretTo: S.fretTo, autoNext: S.autoNext, help: S.help, hearTaps: S.hearTaps,
    reveal: S.reveal, strHint: S.strHint, smart: S.smart, fretNums: S.fretNums, repMode: rep.mode, repSecs: rep.secs });
}
(function restore() {
  const p = loadPrefs(PREF_KEY);
  S.mode = oneOf(p.mode, ['one', 'all'], S.mode);
  S.noteType = oneOf(p.noteType, ['natural', 'all'], S.noteType);
  S.accidental = oneOf(p.accidental, ['sharp', 'flat'], S.accidental);
  S.strings = cleanStrings(p.strings, S.strings);
  const fr = cleanFrets(p.fretFrom, p.fretTo, MAX_FRET);
  if (fr) { S.fretFrom = fr[0]; S.fretTo = fr[1]; }
  ['autoNext', 'help', 'hearTaps', 'reveal', 'strHint', 'smart', 'fretNums'].forEach(k => { if (typeof p[k] === 'boolean') S[k] = p[k]; });
  rep.setMode(oneOf(p.repMode, ['demand', 'auto'], 'demand'));
  if (typeof p.repSecs === 'number') rep.setSecs(p.repSecs);
  const onoff = b => b ? 'on' : 'off';
  setToggleValue('en-t-mode', S.mode); setToggleValue('en-t-notes', S.noteType); setToggleValue('en-t-acc', S.accidental);
  setToggleValue('en-t-autonext', onoff(S.autoNext)); setToggleValue('en-t-help', onoff(S.help));
  setToggleValue('en-t-taps', onoff(S.hearTaps)); setToggleValue('en-t-reveal', onoff(S.reveal));
  setToggleValue('en-t-strhint', onoff(S.strHint)); setToggleValue('en-t-smart', onoff(S.smart));
  setToggleValue('en-t-fretnums', S.fretNums ? 'show' : 'hide'); setToggleValue('en-t-repeat', rep.mode);
  syncStrings('en-string-dropdown', 'en-string-text', S.strings, STRING_NAMES);
  $('en-fret-from').value = S.fretFrom; $('en-fret-to').value = S.fretTo;
  showRep();
})();

// ---------- buttons ----------
$('en-replay').addEventListener('click', replayQuestion);
$('en-next').addEventListener('click', nextQuestion);
$('en-hint').addEventListener('click', onHint);

// Phone turned upright: the quiz pauses (no sound, microphone off). Turned sideways again: it carries on.
onOrientationChange(landscape => {
  if (!$('screen-earnote').classList.contains('active')) return;
  if (!landscape) {
    clearAutoNext(); rep.stop(); stopAll();
    if (S.mic) disableMic();
  } else if (S.answered) nextQuestion();
  else if (S.question) hearQuestion();
});

$('en-back').addEventListener('click', () => {
  clearAutoNext(); rep.stop(); stopAll();
  if (S.mic) disableMic();
  S.qid++;
  S.score = { correct: 0, total: 0, streak: 0 }; S.misses = {};
  window.showScreen('home');
});

// ---------- entry point ----------
export function enterEarNote() {
  if (!audioUnlocked) { unlockAudio(); audioUnlocked = true; }   // inside a tap
  S.score = { correct: 0, total: 0, streak: 0 }; S.misses = {}; S.question = null;
  if (S.mic) disableMic(); else showMicPanel(false);
  showScore('en-', S.score);
  updateSummary();
  window.showScreen('earnote');
  nextQuestion();
}
