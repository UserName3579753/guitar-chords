# Guitar Chords App

A PWA (Progressive Web App) for managing guitar chord diagrams and practising the fretboard.

## Features
- Google login
- Add, view, edit and delete chord diagrams
- 6 strings, 5 frets with proper nut at top
- Drag finger dots onto the diagram
- Fretboard quiz (Name it / Find it / Find all) with selectable strings
- Light theme
- Cloud storage via Firebase Firestore
- Works as a home screen app on iPhone

## Setup (GitHub Pages)

1. Upload all files (including `icon.png` and `hand.jpg`) to the repository root
2. In GitHub: Settings -> Pages -> Deploy from a branch -> `main` / `/ (root)`
3. In Firebase Console: Authentication -> Settings -> Authorized domains -> add `username3579753.github.io`
4. Open `https://username3579753.github.io/guitar-chords/` in Safari on iPhone
5. Tap Share -> "Add to Home Screen"

## Tech
- Vanilla HTML/CSS/JS (no build step needed)
- Firebase Auth + Firestore
- PWA with manifest
