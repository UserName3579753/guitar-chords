# Guitar App

A PWA (Progressive Web App) for guitar: chord library, quizzes, ear training, metronome and tuner.

**Orientation:** the menu, chords, metronome and tuner are used upright (portrait). **All four quizzes are used sideways (landscape).**

## Home screen
Chords · Fretboard Quiz · Chord Quiz · Ear Quiz: Find the note · Ear Quiz: Find the chord · Metronome · Tuner

## Features

## Landscape quizzes (all four)
All four quizzes share the same layout:
```
 ‹ Back  Title      ✓ 7/9 · 78 % · 🔥 3      [⚙ Settings ▼]  (🔊)     <- menu on top
                     question line (one thin line)
               FRETBOARD / CHORD DIAGRAM  (all the room that is left)
 game buttons for this quiz ...                         [Next ›]      <- bottom bar
```
- **⚙ Settings** folds down from the top menu, over the fretboard. It is **closed** when a quiz starts. Close it with **✓ Done**, by tapping ⚙ again, by tapping outside the panel, or by turning the phone
- A closed panel is removed completely (not just see-through), so no invisible layer can steal a tap on the fretboard. Top menu and bottom bar keep a safe margin to the iPhone notch and home bar
- **Phone upright (portrait):** the quiz does not run. You see only the settings (full size, easy to set) and a note "Turn your phone sideways to start the quiz". Turning the phone while playing pauses the quiz (no sound, microphone off). Turning it back carries on
- Things you change while playing are in the **bottom bar**, the rest is in ⚙ Settings

| Quiz | Bottom bar | ⚙ Settings |
|---|---|---|
| Fretboard Quiz | note buttons (Name it, Note?, By fret), counter + 💡 Hint (Find all), Next | quiz type, strings, frets, natural/all, # / b, string names, fret numbers, auto-next, smart |
| Chord Quiz | note buttons, counter, Next | chord name show/hide, # / b, all/favorites, root notes |
| Ear: Find the note | 🔁 Again, Repeat (On demand / Auto + − time +), 🎤 (+ Auto-answer), counter, 💡, Next | find once/all, strings, frets, natural/all, # / b, fret numbers, auto-next, help, hear taps, show note name, string hint, smart |
| Ear: Find the chord | 🔁 Again, Repeat (On demand / Auto + − time +), chord names (swipe sideways), 💡, Next | all/favorites, root notes, auto-next, help, diagram after answer |

## Quizzes in detail

### Chords
- Google login. Pick a root note A-G (or Favorites), then swipe through the chords
- **Edit, Copy and Delete directly on each chord**, and "+ New" at the top. Back/Save returns to the same chord
- Undo in the editor (50 steps), Favorites (star), Play (strums the chord)

### Fretboard Quiz
- Five quiz types: **Name it**, **Find it**, **Find all**, **Note?** and **By fret**. Strings, fret range, natural/all, # or b. Score, streak, hints, Smart, sound
- **Note?**: the fretboard is hidden. You only get the question ("What is the note on the 4th string (D), fret 5?") and hear the tone. Answer with the note buttons at the bottom. Tap the empty area to hear the tone again. Without string names (Settings -> String names -> Hide) the question is "...on the 4th string, fret 5?"
- **By fret**: the app picks one fret (random order) and highlights it from top to bottom. Tap a string in that fret, then name its note with the buttons at the bottom. When every string in the fret is named, the next fret comes (or press Next to skip). With "Natural only" the positions with # / b look the same but cannot be tapped. Strings and fret range from Settings still apply
- **String names** (Show / Hide) also controls whether "(D)" is shown in the questions of Name it and Note?
- **Fret numbers** (Show / Hide): hides the numbers under the fretboard so only the dots show (also in Ear Quiz: Find the note)
- Auto-next is on by default

### Chord Quiz
- Horizontal diagram (like the fretboard). Tap a position, then its note

### Ear Quiz: Find the note
- The app plays a tone (frets 0-12). Find it on your guitar and tap string + fret
- **Find once** (default) or **Find all** places (same octave)
- Repeat the tone: 🔁 button in the bottom bar - **On demand** (default) or **Auto** every N seconds (steps of 0.5 s, default 5 s), set in the bottom bar
- Switchable helpers: Help after 2 wrong, Hint, String hint, Show note name, Hear tapped notes, Smart, Auto-next
- **🎤 Microphone (off by default, switch in the bottom bar):** tells you if the tone you play is too low / too high compared with the tone in the quiz, and which note you played (a thin label on top of the fretboard that never blocks a tap). Optional **Auto-answer**: the app accepts the answer when you play the right tone (Find once only)
- The microphone is only on while the switch is On. It is turned off when you switch it off, press Back, or the app goes to the background. Nothing is recorded

### Ear Quiz: Find the chord
- The app strums one of your saved chords. Tap the chord name in the bottom bar (swipe sideways if there are many). Same repeat options in the bottom bar
- All chords / Favorites, root notes, Help after 2 wrong, Hint (root note), diagram after the answer (can be hidden)

### Metronome
- Big BPM number. Type the BPM, or use -10 / -1 / +1 / +10 (hold to repeat). Start/Stop
- The beats of the bar are always shown as dots (**Beats per bar**, default 4), lighting up one by one
- Toggle: **Accent on beat 1** (higher click + red first dot; without it all dots look the same) and **Tap tempo**
- BPM and settings are remembered. The screen stays awake while it runs (iOS 16.4+)

### Tuner (own pill)
- Uses the microphone only while you press Start. Any note or Guitar strings mode, cents + "too low / too high"
- Tap a string to hear its reference tone. Adjustable reference pitch (A = 430-450 Hz)

## Files
| File | Content |
|---|---|
| `index.html` | All screens |
| `style.css` | Styling (menu, chords, metronome, tuner, shared pieces) |
| `landscape.css` | Styling of the four landscape quizzes (top menu, folding settings, bottom bar) |
| `app.js` | Login, chord library, editor, home buttons |
| `quiz.js` | Fretboard Quiz |
| `chordquiz.js` | Chord Quiz |
| `earnote.js` | Ear Quiz: Find the note (incl. microphone helper) |
| `earchord.js` | Ear Quiz: Find the chord |
| `metronome.js` | Metronome |
| `tuner.js` | Tuner |
| `pitch.js` | Microphone + pitch detection (YIN) |
| `shared.js` | Small helpers: toggles, repeat timer, orientation, the folding settings panel |
| `sw.js` | Service worker: makes the app always load the newest files (see Updating) |
| `sound.js` | Guitar sound (real samples, synthetic as safety net) + metronome click |
| `manifest.json` | PWA manifest |
| `sounds/steel/` | 77+ guitar recordings (`.ogg`), see Guitar sounds below |
| `icon.png`, `hand.jpg` | Images |

All files must be uploaded together. A ready-made zip (`guitar-app-v5.9.zip`) contains them all except the sound files, `icon.png` and `hand.jpg`, which stay in your repository as they are.

## Setup (GitHub Pages)
1. Upload all files (including `icon.png` and `hand.jpg`) to the repository root
2. GitHub: Settings -> Pages -> Deploy from a branch -> `main` / `/ (root)`
3. Firebase Console: Authentication -> Settings -> Authorized domains -> add `username3579753.github.io`
4. Open `https://username3579753.github.io/guitar-chords/` in Safari on iPhone
5. Tap Share -> "Add to Home Screen"

## Microphone on iPhone
- The first time, iPhone asks for permission to use the microphone. Tap Allow
- If you pressed "Don't allow": Settings -> Safari -> Microphone (or the app's own entry) -> Allow
- While the microphone is on, iOS can lower the volume a little. This is an iPhone rule
- Works best in a quiet room, one string at a time. Chords cannot be detected reliably

## Guitar sounds
- Every note (each string, frets 0-12) plays a real recording of a steel-string guitar, from the folder `sounds/steel/` (medium velocity, files named `INSGuitarSteel_String<String>_Vel02_<Note>_01.ogg`)
- The files (about 6 MB) are downloaded in the background the first time the app opens (a small "Loading guitar sounds" line shows on the home screen) and are stored on the phone, so later the app works offline
- If a sound is not ready yet or a file is missing, the app plays the old synthetic guitar tone instead. The app is never silent
- Files that fail to download are retried automatically (after a few seconds, again later, and when the phone gets net again). A file that a note needs is fetched right away. If some are still missing, the home screen says e.g. "62/77 loaded (rest is synthetic)". Tap that line to see the file names
- B2 on the low E string was not recorded: the A#2 recording is played one semitone higher (same as Meta's own sample map)
- OGG needs iOS 18.4 or newer. On older iOS the synthetic guitar is used
- To force a fresh download of the sounds, change `SAMPLE_CACHE` (e.g. `guitar-steel-v2`) at the top of the sample section in `sound.js`

## Sound on iPhone
- Sound starts after a tap (iPhone rule). If you hear nothing, check that the ring switch is not on silent

## Updating
The app has a small service worker (`sw.js`) that asks GitHub for the newest files every time the app opens. So after uploading new files: wait until GitHub has deployed (green check under Actions), then **close the app completely and open it again** (swipe it away, open it). The new version is there right away. The app version is shown when you tap the (i) in the top bar of the home screen.

- Offline / very slow net: the app starts from the copy stored on the phone
- The guitar sound files are not touched by this (they are stored separately, see `SAMPLE_CACHE` in `sound.js`)
- `sw.js` must be uploaded together with the other files. If you add a new `.js` or `.css` file to the app, also add its name to the `CORE` list at the top of `sw.js` (only needed to make the app start offline)
- The manifest allows both orientations (`"orientation": "any"`). An installed iPhone app cannot be locked to landscape, so the quizzes simply wait for you to turn the phone. If the app does not turn, check that the iPhone Rotation Lock (Control Centre) is off
- **One time only:** a phone that runs an old version without `sw.js` must first be updated manually: delete the icon, open the address in Safari, Share -> Add to Home Screen. After that the app updates itself

## Credits
Guitar sounds: "Meta Steel Guitar" by Meta Creative Audio (https://github.com/facebookincubator/Meta-open-sound), licensed under CC0 1.0 Universal (public domain, no credit required). The same text is shown when you tap the (i) in the top bar of the home screen.

## Tech
Vanilla HTML/CSS/JS, ES modules, Firebase Auth + Firestore, PWA manifest. No build step.


## What changed in this update (v5.9)
- **Settings are remembered** on this phone (Fretboard Quiz, Chord Quiz, Ear Quiz: Find the note, Ear Quiz: Find the chord): quiz type, strings, frets, toggles, root notes, repeat time and the 🔊 sound button. Score and streak still start from zero. The microphone always starts OFF. Settings are stored per device (not in Firebase)
- **Fret numbers toggle** in the Fretboard Quiz and Ear Quiz: Find the note
- **New Fretboard Quiz types: "Note?"** (hidden fretboard, name the note from a question) **and "By fret"** (name the notes fret by fret)
- "Name it" question text now follows the String names toggle

## Earlier updates (v5.8)
- **New Favorites screen** (Chords -> Favorites): shows ALL your chords as buttons, grouped by root note. Tap a chord to make it a favorite (the button turns yellow, like the star). Tap again to remove it. Saved right away. The star on each chord under Chords still works as before. (The old Favorites carousel with diagrams is replaced by this screen.)
- **"★ Edit favorites" button** in ⚙ Settings of the Chord Quiz and Ear Quiz: Find the chord. It opens the same screen. Back returns to the quiz (score kept) and picks the next chord from your new favorites.
- **Sound after a long pause** (`sound.js` v2.3): the sound engine is now rebuilt directly inside the tap (iOS only allows that during a tap). It is also rebuilt after the app has been in the background for a while, or if the engine claims to run but is frozen.

## Earlier updates
- **Sound no longer disappears** after the app has been unused for a long time or after visiting another app (`sound.js` v2.2). Every tap wakes the sound engine, and if iOS has killed it, a new one is built automatically.
- **Ear Quiz: Find the chord:** chord buttons wrap over several rows (no sideways swiping), Favorites on by default, Auto-next and Help after 2 wrong off by default, and "Again" always works (also after a correct answer).
- **Chord Quiz:** Favorites on by default.
- **Ear Quiz: Find the note:** Help after 2 wrong off by default, "Again" always works.
