# Doctor Visit Life

Doctor Visit Life is a free Victis Life app (package `systems.victis.doctorvisitlife`) for people managing symptoms or a condition. They log symptoms (0 to 10), mood (1 to 5), medicines taken or missed, questions for the doctor and notes. Before a visit, "Prepare my visit" asks a few questions, one per screen (what they want help with, when it started, how often and how bad, what makes it better or worse, what they've tried, changes, medicines and missed doses, allergies, other doctors or tests, what they want from the visit, their questions). Answers the log already has are filled in for them. The app then writes a one-page visit report in plain code: their answers as first-person sentences ("In my words") plus what the log shows (counts, usual and worst, a better/worse trend, missed doses, open questions), to show on screen, print, save as PDF or copy as text. After the visit they tick the questions they asked. An ICE card holds emergency info and can become a lock-screen picture where they choose each line that shows. Everything is free and nothing goes online.

## Rules

- **Android first, F-Droid first.** The same `index.html` also works in a browser.
- **No Google at all.** No Google libraries, services, fonts or sign-in. The only Google thing allowed is plain YouTube links (the Learn list and the ICE tip), which Derek wants in every app.
- **No trackers.** No analytics, no crash reporters, no accounts, no cloud sync.
- **No AI, no servers, no network calls.** Life apps never touch AI or the Victis brain (Derek, 2026-12-07: "I wouldn't even want AI on our system to have things that might violate HIPAA"). The report is built from templates in plain code, like filling in a PDF form. No `fetch`, `XMLHttpRequest`, `WebSocket` or `sendBeacon` anywhere in `js/` or `index.html` (a test checks this). The Android app has no internet permission (`tools:node="remove"`).
- **Health notes stay on the phone.** Keep `S.text()` free of anything that names the person (a test checks this). The form's prefill reads only the person's own log and their ICE card allergies, never their name, birth date, contacts or doctor.
- **Not medical advice.** The report only says what the person typed or logged, each answer finishing a fixed sentence start (`js/core/report.js`). It never diagnoses, names causes, or suggests treatment or medicine changes. Never add a sentence start or prefill that does (a test checks the wording).
- **F-Droid.** No anti-features: no network, no Google, no trackers. Never mention Derek's past employer anywhere user-facing.
- **Emulator only, silent.** Test in the emulator with `-noaudio`; never require a physical phone.
- **Secrets never go in the repo** (keystores, passwords, `local.properties`). Old saved data and old backups may still hold an AI key from before 1.3.0: `store.normalize` drops it on load.
- **Test data is made up.** Never put a real person's health notes in tests or screenshots.

## Layout

- `index.html`: the page and its styles. `js/app.js`: the screens (Log, Visit, ICE card, More) and sheets.
- `js/core/`: the Victis Care core, written so Caregiver Life can reuse it. Every entry has a `personId`; data holds `people[]` and `activePerson`. `util.js` (dates, escaping), `store.js` (localStorage, backup and restore), `log.js` (entries, medicines, `summarize`), `report.js` (the "Prepare my visit" questions, prefill from the log, and the first-person sentences; the answers live on each visit as `visit.form`), `summary.js` (the page, its plain-text copy, and what the log shows), `ice.js` (the card and the lock-screen canvas), `lock.js` (password-locked backups).
- `android-app/`: Capacitor 8 wrapper. `PrintPlugin` (Android's print screen, "Save as PDF"), `LockScreenPlugin` (WallpaperManager `FLAG_LOCK`), `SaveFilePlugin` (downloads go to Android's "Save to" screen). `web-extra/victis-android.js` calls `window.doctorVisitBack` for Back.
- `scripts/make-icons.mjs`: draws every icon PNG with no image libraries. The launcher vectors in `res/drawable/` match it.
- `tests/`: `npm test` runs the core tests in Node in three time zones; `npm run test:browser` runs Playwright at phone width with every outside request blocked.
