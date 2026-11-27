# Guitar Chords App

A PWA (Progressive Web App) for managing guitar chord diagrams and practising the fretboard and chords.

## Features

### Chords
- Google login
- Add, view, edit, copy and delete chord diagrams
- 6 strings, 5 frets with proper nut at top
- Drag finger dots onto the diagram, drag across strings for a barre
- **Undo** in the editor (up to 50 steps while you stay in the same chord)
- **Copy** a chord to start a new one from an existing chord (saved only when you press Save)
- **Favorites**: tap the star on a chord. The Favorites button on the home screen shows only starred chords
- **Play**: strums the chord from low E to high e (synthetic guitar sound)

### Fretboard Quiz
- Three types: Name it, Find it, Find all
- Choose strings, fret range, natural/all notes, # or b
- Score line with percentage and streak (resets when you leave the quiz)
- Collapsible settings with a short summary
- Help after 2 wrong answers (pulsing answer button / blue ring)
- Hint button in Find all
- Auto-next (off by default) and Smart questions (on by default: notes you miss come up more often)
- Sound on/off button. The note is played when you answer correctly

### Chord Quiz
- Shows one of your chords. Tap a position in the diagram, then tap its note
- Open strings and strings under a barre count as positions. Muted strings (X) do not
- Choose: chord name shown/hidden, # or b, all chords or favorites only, root notes A-G
- Same score line and sound button as the fretboard quiz
- Works for chords in frets 1-5 (the range the editor can draw)

### General
- Light theme (white, blue and grey)
- Cloud storage via Firebase Firestore. Favorites are saved as `favorite: true/false` on each chord
- Works as a home screen app on iPhone

## Files
| File | Content |
|---|---|
| `index.html` | All screens |
| `style.css` | Styling (light theme, CSS variables) |
| `app.js` | Login, chord library, editor, favorites, copy, undo, play |
| `quiz.js` | Fretboard Quiz |
| `chordquiz.js` | Chord Quiz |
| `sound.js` | Synthetic guitar sound. Can be replaced with real recordings later without touching other files |
| `manifest.json` | PWA manifest |
| `icon.png` | App icon |
| `hand.jpg` | Hand diagram |

All files must be uploaded together. The app does not work if `quiz.js`, `chordquiz.js` or `sound.js` is missing.

## Setup (GitHub Pages)

1. Upload all files (including `icon.png` and `hand.jpg`) to the repository root
2. In GitHub: Settings -> Pages -> Deploy from a branch -> `main` / `/ (root)`
3. In Firebase Console: Authentication -> Settings -> Authorized domains -> add `username3579753.github.io`
4. Open `https://username3579753.github.io/guitar-chords/` in Safari on iPhone
5. Tap Share -> "Add to Home Screen"

## Sound on iPhone
- Sound is generated in the app, so no sound files are downloaded
- Sound only starts after a tap (an iPhone rule)
- If you hear nothing, check that the ring switch is not on silent

## Updating
After uploading new files, close the app completely (swipe it away in the app switcher) and open it again. If it still looks old, delete the icon from the home screen and add it again from Safari.

## Tech
- Vanilla HTML/CSS/JS (no build step needed). JavaScript is split into ES modules
- Firebase Auth + Firestore
- PWA with manifest
