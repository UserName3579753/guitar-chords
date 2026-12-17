// v5.9 - (no code change, version number only) v5.8 - Favorites screen: a button per chord, tap to switch favorite on/off (also reachable from the quiz settings). Earlier: v5.5 - real guitar sounds: automatic retry, tap the status line to see missing files; credit pop-over in the home top bar
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import { getFirestore, collection, addDoc, getDocs, updateDoc, deleteDoc, doc, query, where }
  from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { enterQuiz } from './quiz.js';
import { enterChordQuiz, resumeChordQuiz, computePositions } from './chordquiz.js';
import { playChord, stopAll, startSamplePreload, missingSampleFiles } from './sound.js';
import { enterEarNote } from './earnote.js';
import { enterEarChord, resumeEarChord } from './earchord.js';
import { enterMetronome } from './metronome.js';
import { enterTuner } from './tuner.js';
import { stopMic } from './pitch.js';

const firebaseConfig = {
  apiKey: "AIzaSyBU2IUXo1n2wq-pAjvGJew-MA1FnrzuK6Y",
  authDomain: "guitar-chords-2f853.firebaseapp.com",
  projectId: "guitar-chords-2f853",
  storageBucket: "guitar-chords-2f853.firebasestorage.app",
  messagingSenderId: "10711028080",
  appId: "1:10711028080:web:d28e8483cf9919af8affb5"
};

const fbApp = initializeApp(firebaseConfig);
const auth  = getAuth(fbApp);
const db    = getFirestore(fbApp);

// =====================
// Constants
// =====================
const NOTE_ORDER = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
const FINGER_COLORS = {
  '1': '#e53935', '2': '#43a047', '3': '#1e88e5', '4': '#f9a825', 'T': '#555555'
};

// View diagram — tall cells
const V = { STRINGS:6, FRETS:5, CW:44, CH:64, PL:28, PT:36, PR:14, PB:10 };
V.W = V.PL + V.CW*(V.STRINGS-1) + V.PR;
V.H = V.PT + V.CH*V.FRETS + V.PB;

// Edit diagram
const E = { STRINGS:6, FRETS:5, CW:44, CH:48, PL:28, PT:14, PR:14, PB:10 };
E.W = E.PL + E.CW*(E.STRINGS-1) + E.PR;
E.H = E.PT + E.CH*E.FRETS + E.PB;

// =====================
// State
// =====================
let currentUser  = null;
let currentNote  = null;
let allChords    = [];
let chordsLoaded = false;
let editingChord = null;

// Editor state
let editorStrings  = ['x','o','o','o','o','o'];
let editorDots     = [];
let editorBarres   = [];
let selectedFinger = null;
let touchStartPos  = null;
let touchMoved     = false;
let undoStack      = [];   // snapshots for the Undo button

// =====================
// Screen navigation
// =====================
window.showScreen = function(name) {
  stopAll();
  if (name !== 'earnote' && name !== 'tuner') stopMic(true);   // safety: the microphone is never left on
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById('screen-' + name).classList.add('active');
};

// =====================
// Auth
// =====================
document.getElementById('btn-google-login').addEventListener('click', async () => {
  try { await signInWithPopup(auth, new GoogleAuthProvider()); }
  catch (e) { alert('Login failed: ' + e.message); }
});

document.getElementById('btn-logout').addEventListener('click', async () => {
  if (confirm('Sign out?')) {
    chordsLoaded = false; allChords = [];
    await signOut(auth);
  }
});

onAuthStateChanged(auth, user => {
  currentUser = user;
  if (user) { showScreen('home'); loadGuitarSounds(); }
  else showScreen('login');
});

// =====================
// Real guitar sounds: download in the background, small status line on the home screen
// (the synthetic guitar is played for any note that is not ready yet, so nothing is ever silent)
// =====================
let soundsStarted = false;
function loadGuitarSounds() {
  if (soundsStarted) return;
  soundsStarted = true;
  const el = document.getElementById('sound-status');
  let showTimer = null;
  startSamplePreload(p => {
    if (!el) return;
    if (!p.finished) {
      el.textContent = 'Loading guitar sounds ' + Math.min(p.done, p.total) + '/' + p.total;
      // only show the line if loading takes a moment (no flicker when the sounds are already stored on the phone)
      if (!showTimer) showTimer = setTimeout(() => el.classList.add('show'), 500);
      return;
    }
    clearTimeout(showTimer);
    if (p.failed === 0) {
      el.classList.remove('show');
    } else if (p.retrying) {
      el.textContent = 'Guitar sounds: ' + p.loaded + '/' + p.total + ' loaded, retrying…';
      el.classList.add('show');
    } else {
      el.textContent = 'Guitar sounds: ' + p.loaded + '/' + p.total + ' loaded (rest is synthetic) – tap for details';
      el.classList.add('show');
    }
  });
}

// Tap the status line to see which sound files could not be loaded
document.getElementById('sound-status').addEventListener('click', () => {
  const m = missingSampleFiles();
  if (!m.length) return;
  alert('These guitar sound files could not be loaded (' + m.length + '):\n\n' + m.join('\n') +
        '\n\nCheck that they are in the folder sounds/steel/ on GitHub, with exactly these names.');
});

// Credit note: the (i) in the top bar of the home screen opens / closes a small pop-over (it takes no room from the menu)
const creditBtn = document.getElementById('btn-credit');
const creditPop = document.getElementById('credit-text');
function setCreditOpen(open) {
  creditPop.classList.toggle('open', open);
  creditBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
}
creditBtn.addEventListener('click', e => { e.stopPropagation(); setCreditOpen(!creditPop.classList.contains('open')); });
document.addEventListener('click', () => setCreditOpen(false));   // a tap anywhere else (also navigating) closes it

// =====================
// Home: Chords pill, then note buttons
// =====================
document.getElementById('btn-chords').addEventListener('click', () => showScreen('chordnotes'));

document.querySelectorAll('.note-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    try {
      await ensureChordsLoaded();
      showViewScreen({ note: btn.dataset.note });
    } catch (e) {
      alert('Could not load your chords: ' + e.message);
    }
  });
});

// Quiz buttons (the quiz code lives in quiz.js and chordquiz.js)
document.getElementById('btn-quiz').addEventListener('click', () => {
  enterQuiz();
});

document.getElementById('btn-chordquiz').addEventListener('click', async () => {
  try {
    await ensureChordsLoaded();
    enterChordQuiz(allChords);
  } catch (e) {
    alert('Could not load your chords: ' + e.message);
  }
});

// New pills
document.getElementById('btn-earnote').addEventListener('click', () => enterEarNote());
document.getElementById('btn-metronome').addEventListener('click', () => enterMetronome());
document.getElementById('btn-tuner').addEventListener('click', () => enterTuner());
document.getElementById('btn-earchord').addEventListener('click', async () => {
  try {
    await ensureChordsLoaded();
    enterEarChord(allChords);
  } catch (e) {
    alert('Could not load your chords: ' + e.message);
  }
});

// Favorites button (under Chords): the new Favorites screen
document.getElementById('btn-favorites').addEventListener('click', async () => {
  try {
    await ensureChordsLoaded();
    window.openFavorites({ onBack: () => showScreen('chordnotes') });
  } catch (e) {
    alert('Could not load your chords: ' + e.message);
  }
});

// =====================
// Load chords (with cache)
// =====================
async function ensureChordsLoaded(forceReload = false) {
  if (chordsLoaded && !forceReload) return;
  const q = query(collection(db, 'chords'), where('uid', '==', currentUser.uid));
  const snap = await getDocs(q);
  allChords = [];
  snap.forEach(d => allChords.push({ id: d.id, ...d.data() }));
  allChords.sort((a, b) => {
    const ni = NOTE_ORDER.indexOf(a.note) - NOTE_ORDER.indexOf(b.note);
    if (ni !== 0) return ni;
    return a.name.localeCompare(b.name);
  });
  chordsLoaded = true;
}

// =====================
// Small helpers for the chord screens
// =====================
function toast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 2500);
}

function makeEl(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls)  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// Favorites: a star on each chord, saved as "favorite: true/false" on the chord in Firestore
function setStar(btn, on) {
  btn.textContent = on ? '★' : '☆';
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-label', on ? 'Remove from favorites' : 'Add to favorites');
}
function makeStar(chord) {
  const btn = makeEl('button', 'btn-star');
  btn.type = 'button';
  setStar(btn, chord.favorite === true);
  btn.addEventListener('click', () => toggleFavorite(chord, btn));
  return btn;
}
async function toggleFavorite(chord, btn) {
  const newVal = chord.favorite !== true;
  chord.favorite = newVal;
  setStar(btn, newVal);
  try {
    await updateDoc(doc(db, 'chords', chord.id), { favorite: newVal });
  } catch (e) {
    chord.favorite = !newVal;           // could not save: put the star back
    setStar(btn, !newVal);
    toast('Could not save favorite. Check your connection.');
  }
}

// Play: strum the chord (string 0 = low E ... 5 = high e, same as the diagrams)
function chordFrets(chord) {
  const frets = [-1, -1, -1, -1, -1, -1];
  computePositions(chord).forEach(p => { frets[p.string] = p.fret; });
  return frets;
}
function makePlayBtn(chord) {
  const btn = makeEl('button', 'btn-play', '▶ Play');
  btn.type = 'button';
  btn.addEventListener('click', () => {
    const frets = chordFrets(chord);
    if (frets.every(f => f < 0)) { toast('This chord has no strings to play'); return; }
    let ms = 0;
    try { ms = playChord(frets); }
    catch (e) { toast('Sound is not available on this device'); return; }
    btn.classList.add('playing');
    setTimeout(() => btn.classList.remove('playing'), ms + 700);
  });
  return btn;
}

// =====================
// Favorites screen: one button per chord. Tap = favorite on/off (yellow = favorite).
// Also opened from the settings of the Chord Quiz and Ear Quiz: Find the chord (they pass their own onBack).
// =====================
let favBack = null;

window.openFavorites = function(opts = {}) {
  favBack = opts.onBack || (() => showScreen('chordnotes'));
  renderFavorites();
  showScreen('favorites');
  document.querySelector('#screen-favorites .fav-content').scrollTop = 0;
};

document.getElementById('btn-fav-back').addEventListener('click', () => {
  const back = favBack; favBack = null;
  if (back) back(allChords); else showScreen('chordnotes');
});

function updateFavCount() {
  const n = allChords.filter(c => c.favorite === true).length;
  document.getElementById('fav-count').textContent = '★ ' + n;
}

function renderFavorites() {
  const box = document.getElementById('fav-list');
  box.innerHTML = '';
  updateFavCount();
  if (!allChords.length) {
    box.appendChild(makeEl('div', 'fav-empty', 'You have no chords yet. Add some under Chords first.'));
    return;
  }
  const roots = [...NOTE_ORDER];
  allChords.forEach(c => { if (!roots.includes(c.note)) roots.push(c.note); });
  roots.forEach(root => {
    const list = allChords.filter(c => c.note === root);
    if (!list.length) return;
    const group = makeEl('div', 'fav-group');
    group.appendChild(makeEl('div', 'fav-group-title', root === 'B' ? 'B (H)' : root));
    const grid = makeEl('div', 'fav-grid');
    list.forEach(chord => {
      const b = makeEl('button', 'fav-chord-btn' + (chord.favorite === true ? ' on' : ''), chord.name);
      b.type = 'button';
      b.setAttribute('aria-pressed', chord.favorite === true ? 'true' : 'false');
      b.addEventListener('click', () => toggleFavoriteButton(chord, b));
      grid.appendChild(b);
    });
    group.appendChild(grid);
    box.appendChild(group);
  });
}

async function toggleFavoriteButton(chord, btn) {
  const newVal = chord.favorite !== true;
  const apply = v => {
    chord.favorite = v;
    btn.classList.toggle('on', v);
    btn.setAttribute('aria-pressed', v ? 'true' : 'false');
    updateFavCount();
  };
  apply(newVal);
  try {
    await updateDoc(doc(db, 'chords', chord.id), { favorite: newVal });
  } catch (e) {
    apply(!newVal);                      // could not save: put the button back
    toast('Could not save favorite. Check your connection.');
  }
}

// =====================
// View screen (with Edit / Copy / Delete directly on each chord)
// =====================
// viewCtx remembers what the view shows, so we can come back to the same chord
let viewCtx = { note: null, favoritesOnly: false, focusId: null };

function viewList(ctx) {
  return ctx.favoritesOnly ? allChords.filter(c => c.favorite === true) : allChords;
}

// ctx: { note, favoritesOnly, focusId, focusIndex }
function showViewScreen(ctx) {
  viewCtx = { note: ctx.note || null, favoritesOnly: !!ctx.favoritesOnly, focusId: null };
  if (viewCtx.note) currentNote = viewCtx.note;
  const favoritesOnly = viewCtx.favoritesOnly;
  const list     = viewList(viewCtx);
  const titleEl  = document.getElementById('chord-list-title');
  const carousel = document.getElementById('chord-carousel');
  const dotsEl   = document.getElementById('scroll-dots');
  titleEl.textContent = favoritesOnly ? '⭐ Favorites' : (viewCtx.note || 'Chords');
  carousel.innerHTML = '';
  carousel.onscroll  = null;
  carousel.scrollLeft = 0;
  dotsEl.innerHTML   = '';

  if (list.length === 0) {
    carousel.innerHTML = favoritesOnly
      ? `<div class="chord-card"><div class="empty-state">
           <p>No favorites yet.<br/>Tap the ☆ on a chord to add it here.</p>
         </div></div>`
      : `<div class="chord-card"><div class="empty-state">
           <p>No chords yet.<br/>Tap "+ New" to add one!</p>
         </div></div>`;
    showScreen('chords');
    return;
  }

  list.forEach(chord => {
    const card = makeEl('div', 'chord-card');
    card.dataset.note = chord.note;
    const head = makeEl('div', 'chord-card-head');
    head.appendChild(makeEl('div', 'chord-card-name', chord.name));
    head.appendChild(makeStar(chord));
    head.appendChild(makePlayBtn(chord));
    card.appendChild(head);
    card.insertAdjacentHTML('beforeend', buildDiagramSVG(chord, V));

    const acts  = makeEl('div', 'chord-card-actions');
    const bEdit = makeEl('button', 'btn-edit-chord',   '✏️ Edit');
    const bCopy = makeEl('button', 'btn-copy-chord',   '⧉ Copy');
    const bDel  = makeEl('button', 'btn-delete-chord', '🗑 Delete');
    bEdit.addEventListener('click', () => openEditor(chord));
    bCopy.addEventListener('click', () => openEditor(chord, true));   // opens as a NEW chord
    bDel.addEventListener('click',  () => deleteChord(chord));
    acts.append(bEdit, bCopy, bDel);
    card.appendChild(acts);

    carousel.appendChild(card);
  });

  list.forEach((_, i) => {
    dotsEl.appendChild(makeEl('div', 'scroll-dot' + (i === 0 ? ' active' : '')));
  });

  // Which chord to show first
  let target = 0;
  if (ctx.focusId) {
    const i = list.findIndex(c => c.id === ctx.focusId);
    if (i >= 0) target = i;
  } else if (typeof ctx.focusIndex === 'number') {
    target = Math.max(0, Math.min(ctx.focusIndex, list.length - 1));
  } else if (!favoritesOnly && viewCtx.note) {
    const i = list.findIndex(c => c.note === viewCtx.note);
    if (i >= 0) target = i;
  }

  const setCurrent = idx => {
    const c = list[idx];
    if (!c) return;
    viewCtx.focusId = c.id;
    currentNote = c.note;
    if (!favoritesOnly) titleEl.textContent = c.note;
    document.querySelectorAll('.scroll-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
  };
  setCurrent(target);

  carousel.onscroll = () => {
    setCurrent(Math.round(carousel.scrollLeft / carousel.clientWidth));
  };

  showScreen('chords');
  if (target > 0) {
    requestAnimationFrame(() => { carousel.scrollLeft = target * carousel.clientWidth; });
  }
}

document.getElementById('btn-add-new').addEventListener('click', () => openEditor(null));

// =====================
// Delete chord
// =====================
async function deleteChord(chord) {
  if (!confirm(`Delete "${chord.name}"?`)) return;
  const idx = viewList(viewCtx).findIndex(c => c.id === chord.id);
  try {
    await deleteDoc(doc(db, 'chords', chord.id));
    await ensureChordsLoaded(true);
  } catch (e) {
    toast('Could not delete. Check your connection.');
    return;
  }
  showViewScreen({ note: viewCtx.note, favoritesOnly: viewCtx.favoritesOnly, focusIndex: idx });
}

// =====================
// Editor
// =====================
window.openEditor = function(chord, asCopy = false) {
  editingChord   = asCopy ? null : chord;   // a copy is saved as a NEW chord
  if (chord) viewCtx.focusId = chord.id;     // Back returns to this chord
  selectedFinger = null;
  undoStack      = [];

  if (chord) {
    document.getElementById('edit-title').textContent = asCopy ? 'Copy of Chord' : 'Edit Chord';
    document.getElementById('edit-note').value = chord.note;
    document.getElementById('edit-name').value = chord.name + (asCopy ? ' (copy)' : '');
    editorStrings = chord.strings ? [...chord.strings] : ['o','o','o','o','o','o'];
    editorDots    = chord.dots    ? chord.dots.map(d => ({...d}))   : [];
    editorBarres  = chord.barres  ? chord.barres.map(b => ({...b})) : [];
  } else {
    document.getElementById('edit-title').textContent = 'New Chord';
    document.getElementById('edit-note').value = currentNote || 'A';
    document.getElementById('edit-name').value = '';
    editorStrings = ['x','o','o','o','o','o'];
    editorDots    = [];
    editorBarres  = [];
  }

  document.getElementById('btn-edit-back').onclick = () =>
    showViewScreen({ note: viewCtx.note, favoritesOnly: viewCtx.favoritesOnly, focusId: viewCtx.focusId });
  renderEditor();
  showScreen('edit');
};

function renderEditor() {
  renderStringLabels();
  renderEditorDiagram();
  renderPalette();
  updateUndoBtn();
}

// Undo: a snapshot is saved before every change to strings, dots and barres
function pushUndo() {
  undoStack.push({
    strings: [...editorStrings],
    dots:    editorDots.map(d => ({ ...d })),
    barres:  editorBarres.map(b => ({ ...b }))
  });
  if (undoStack.length > 50) undoStack.shift();
}
function updateUndoBtn() {
  document.getElementById('btn-undo').disabled = undoStack.length === 0;
}
function undoLast() {
  const snap = undoStack.pop();
  if (!snap) return;
  editorStrings = snap.strings;
  editorDots    = snap.dots;
  editorBarres  = snap.barres;
  renderEditor();
}
document.getElementById('btn-undo').addEventListener('click', undoLast);

function renderPalette() {
  document.querySelectorAll('.palette-dot').forEach(d => {
    d.classList.toggle('selected', d.dataset.finger === selectedFinger);
    d.onclick = () => {
      selectedFinger = (selectedFinger === d.dataset.finger) ? null : d.dataset.finger;
      renderPalette();
    };
  });
}

function renderStringLabels() {
  const container = document.getElementById('editor-string-labels');
  container.innerHTML = '';
  const spacer = document.createElement('div');
  spacer.style.width = E.PL + 'px';
  container.appendChild(spacer);
  editorStrings.forEach((val, s) => {
    const btn = document.createElement('button');
    btn.className = 'string-label-btn ' + (val === 'o' ? 'open' : 'muted');
    btn.textContent = val.toUpperCase();
    btn.style.width  = E.CW + 'px';
    btn.style.height = '28px';
    btn.addEventListener('click', () => {
      pushUndo();
      editorStrings[s] = editorStrings[s] === 'o' ? 'x' : 'o';
      renderEditor();
    });
    container.appendChild(btn);
  });
}

// =====================
// Editor diagram
// =====================
function renderEditorDiagram() {
  const container = document.getElementById('editor-diagram');
  container.innerHTML = '';
  const { STRINGS, FRETS, CW, CH, PL, PT, W, H } = E;

  let svg = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" id="editor-svg" style="touch-action:none;">`;
  svg += `<rect x="${PL}" y="${PT}" width="${CW*(STRINGS-1)}" height="5" fill="#374151" rx="2"/>`;
  svg += `<rect x="${PL}" y="${PT+7}" width="${CW*(STRINGS-1)}" height="2" fill="#374151" rx="1"/>`;
  for (let f = 1; f <= FRETS; f++) {
    const y = PT + f * CH;
    svg += `<line x1="${PL}" y1="${y}" x2="${PL+CW*(STRINGS-1)}" y2="${y}" stroke="#9aa5b8" stroke-width="1.5"/>`;
  }
  for (let s = 0; s < STRINGS; s++) {
    const x = PL + s * CW;
    svg += `<line x1="${x}" y1="${PT}" x2="${x}" y2="${PT+CH*FRETS}" stroke="#9a7b3c" stroke-width="1.5"/>`;
  }
  for (let s = 0; s < STRINGS; s++) {
    for (let f = 1; f <= FRETS; f++) {
      const cx = PL + s * CW;
      const cy = PT + (f-0.5) * CH;
      svg += `<rect x="${cx-CW/2}" y="${cy-CH/2}" width="${CW}" height="${CH}" fill="transparent" class="tap-cell" data-s="${s}" data-f="${f}"/>`;
    }
  }
  editorBarres.forEach((barre, idx) => {
    const r  = CH * 0.38;
    const x1 = PL + barre.fromString * CW;
    const x2 = PL + barre.toString   * CW;
    const cy = PT + (barre.fret-0.5) * CH;
    const color = FINGER_COLORS[barre.finger] || '#888';
    svg += `<rect x="${x1-r}" y="${cy-r}" width="${(x2-x1)+r*2}" height="${r*2}" rx="${r}" fill="${color}" class="placed-barre" data-idx="${idx}" style="cursor:pointer"/>`;
    svg += `<text x="${(x1+x2)/2}" y="${cy+5}" text-anchor="middle" fill="white" font-size="13" font-weight="700" font-family="Oswald" pointer-events="none">${barre.finger}</text>`;
  });
  editorDots.forEach((dot, idx) => {
    const cx = PL + dot.string * CW;
    const cy = PT + (dot.fret-0.5) * CH;
    const r  = CH * 0.38;
    const color = FINGER_COLORS[dot.finger] || '#888';
    svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" class="placed-dot" data-idx="${idx}" style="cursor:pointer"/>`;
    svg += `<text x="${cx}" y="${cy+5}" text-anchor="middle" fill="white" font-size="13" font-weight="700" font-family="Oswald" pointer-events="none">${dot.finger}</text>`;
  });
  svg += '</svg>';
  container.innerHTML = svg;

  const svgEl = container.querySelector('svg');

  container.querySelectorAll('.placed-dot').forEach(el => {
    el.addEventListener('click', e => { e.stopPropagation(); pushUndo(); editorDots.splice(+el.dataset.idx, 1); renderEditor(); });
  });
  container.querySelectorAll('.placed-barre').forEach(el => {
    el.addEventListener('click', e => { e.stopPropagation(); pushUndo(); editorBarres.splice(+el.dataset.idx, 1); renderEditor(); });
  });

  svgEl.addEventListener('touchstart', e => {
    if (!selectedFinger) return;
    e.preventDefault();
    const t = e.touches[0];
    touchStartPos = svgPoint(svgEl, t.clientX, t.clientY);
    touchMoved = false;
  }, { passive: false });
  svgEl.addEventListener('touchmove', e => { e.preventDefault(); touchMoved = true; }, { passive: false });
  svgEl.addEventListener('touchend', e => {
    if (!selectedFinger || !touchStartPos) return;
    e.preventDefault();
    const t = e.changedTouches[0];
    const endPos = svgPoint(svgEl, t.clientX, t.clientY);
    if (!touchMoved) placeDot(touchStartPos.string, touchStartPos.fret, selectedFinger);
    else if (touchStartPos.fret === endPos.fret && touchStartPos.string !== endPos.string) placeBarre(touchStartPos.fret, touchStartPos.string, endPos.string, selectedFinger);
    else placeDot(endPos.string, endPos.fret, selectedFinger);
    touchStartPos = null;
  }, { passive: false });

  let mouseStart = null, mouseMoved = false;
  svgEl.addEventListener('mousedown', e => { if (!selectedFinger) return; mouseStart = svgPoint(svgEl, e.clientX, e.clientY); mouseMoved = false; });
  svgEl.addEventListener('mousemove', () => { mouseMoved = true; });
  svgEl.addEventListener('mouseup', e => {
    if (!selectedFinger || !mouseStart) return;
    const endPos = svgPoint(svgEl, e.clientX, e.clientY);
    if (!mouseMoved) placeDot(mouseStart.string, mouseStart.fret, selectedFinger);
    else if (mouseStart.fret === endPos.fret && mouseStart.string !== endPos.string) placeBarre(mouseStart.fret, mouseStart.string, endPos.string, selectedFinger);
    else placeDot(endPos.string, endPos.fret, selectedFinger);
    mouseStart = null;
  });
}

function svgPoint(svgEl, clientX, clientY) {
  const rect = svgEl.getBoundingClientRect();
  const x = clientX - rect.left;
  const y = clientY - rect.top;
  let bestS = 0, bestSD = Infinity;
  for (let s = 0; s < E.STRINGS; s++) {
    const d = Math.abs(x - (E.PL + s * E.CW));
    if (d < bestSD) { bestSD = d; bestS = s; }
  }
  let bestF = 1, bestFD = Infinity;
  for (let f = 1; f <= E.FRETS; f++) {
    const d = Math.abs(y - (E.PT + (f-0.5) * E.CH));
    if (d < bestFD) { bestFD = d; bestF = f; }
  }
  return { string: bestS, fret: bestF };
}

function placeDot(string, fret, finger) {
  pushUndo();
  const existing = editorDots.findIndex(d => d.string === string && d.fret === fret && d.finger === finger);
  if (existing >= 0) editorDots.splice(existing, 1);
  else {
    editorDots = editorDots.filter(d => !(d.string === string && d.fret === fret));
    editorDots.push({ string, fret, finger });
  }
  renderEditor();
}

function placeBarre(fret, s1, s2, finger) {
  pushUndo();
  const fromString = Math.min(s1, s2);
  const toString   = Math.max(s1, s2);
  const existing = editorBarres.findIndex(b => b.fret === fret && b.finger === finger && b.fromString === fromString && b.toString === toString);
  if (existing >= 0) editorBarres.splice(existing, 1);
  else {
    editorBarres = editorBarres.filter(b => !(b.fret === fret && b.finger === finger));
    editorBarres.push({ fret, fromString, toString, finger });
  }
  renderEditor();
}

// =====================
// Build diagram SVG
// =====================
function buildDiagramSVG(chord, dim) {
  const strings = chord.strings || ['o','o','o','o','o','o'];
  const dots    = chord.dots    || [];
  const barres  = chord.barres  || [];
  const { STRINGS, FRETS, CW, CH, PL, PT, W, H } = dim;

  let svg = `<svg class="diagram-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  svg += `<rect x="${PL}" y="${PT}" width="${CW*(STRINGS-1)}" height="5" fill="#374151" rx="2"/>`;
  svg += `<rect x="${PL}" y="${PT+7}" width="${CW*(STRINGS-1)}" height="2" fill="#374151" rx="1"/>`;
  for (let f = 1; f <= FRETS; f++) {
    const y = PT + f * CH;
    svg += `<line x1="${PL}" y1="${y}" x2="${PL+CW*(STRINGS-1)}" y2="${y}" stroke="#9aa5b8" stroke-width="1.5"/>`;
  }
  for (let s = 0; s < STRINGS; s++) {
    const x = PL + s * CW;
    svg += `<line x1="${x}" y1="${PT}" x2="${x}" y2="${PT+CH*FRETS}" stroke="#9a7b3c" stroke-width="1.5"/>`;
  }
  strings.forEach((label, s) => {
    const x = PL + s * CW;
    const color = label === 'o' ? '#1976d2' : '#e53935';
    svg += `<text x="${x}" y="${PT-10}" text-anchor="middle" fill="${color}" font-size="14" font-weight="700" font-family="Oswald">${label.toUpperCase()}</text>`;
  });
  barres.forEach(barre => {
    const r  = CH * 0.38;
    const x1 = PL + barre.fromString * CW;
    const x2 = PL + barre.toString   * CW;
    const cy = PT + (barre.fret-0.5) * CH;
    const color = FINGER_COLORS[barre.finger] || '#888';
    svg += `<rect x="${x1-r}" y="${cy-r}" width="${(x2-x1)+r*2}" height="${r*2}" rx="${r}" fill="${color}"/>`;
    svg += `<text x="${(x1+x2)/2}" y="${cy+5}" text-anchor="middle" fill="white" font-size="13" font-weight="700" font-family="Oswald">${barre.finger}</text>`;
  });
  dots.forEach(dot => {
    const cx = PL + dot.string * CW;
    const cy = PT + (dot.fret-0.5) * CH;
    const r  = CH * 0.38;
    const color = FINGER_COLORS[dot.finger] || '#888';
    svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}"/>`;
    svg += `<text x="${cx}" y="${cy+5}" text-anchor="middle" fill="white" font-size="13" font-weight="700" font-family="Oswald">${dot.finger}</text>`;
  });
  svg += '</svg>';
  return svg;
}

// =====================
// Save chord
// =====================
document.getElementById('btn-save-chord').addEventListener('click', async () => {
  const note = document.getElementById('edit-note').value;
  const name = document.getElementById('edit-name').value.trim();
  if (!name) { alert('Please enter a chord name.'); return; }

  const data = { uid: currentUser.uid, note, name, strings: editorStrings, dots: editorDots, barres: editorBarres };

  const saveBtn = document.getElementById('btn-save-chord');
  saveBtn.disabled = true;
  try {
    let id;
    if (editingChord) { await updateDoc(doc(db, 'chords', editingChord.id), data); id = editingChord.id; }
    else { const ref = await addDoc(collection(db, 'chords'), data); id = ref.id; }
    await ensureChordsLoaded(true);
    currentNote = note;
    // stay in Favorites only if we edited a chord that is a favorite
    const keepFav = viewCtx.favoritesOnly && !!editingChord && editingChord.favorite === true;
    showViewScreen({ note, favoritesOnly: keepFav, focusId: id });
  } catch (e) {
    toast('Could not save. Check your connection.');
  } finally {
    saveBtn.disabled = false;
  }
});

// =====================
// Helpers
// =====================
function escapeHtml(str) {
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
