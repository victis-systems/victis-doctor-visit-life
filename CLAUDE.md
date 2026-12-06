# Doctor Visit Life

Doctor Visit Life is a free Victis Life app (package `systems.victis.doctorvisitlife`) for people managing symptoms or a condition. They log symptoms (0 to 10), mood (1 to 5), medicines taken or missed, questions for the doctor and notes. Before a visit the app builds a one-page summary in plain code (counts, usual and worst, a better/worse trend, missed doses, open questions) to show on screen, print, save as PDF or copy as text. After the visit they tick the questions they asked. An ICE card holds emergency info and can become a lock-screen picture where they choose each line that shows. The one paid part is the optional AI write-up ("Write it up with AI", brain feature `visit.summary`), paid with AI blocks, with no free tier yet (Derek's call).

## Rules

- **Android first, F-Droid first.** The same `index.html` also works in a browser.
- **No Google at all.** No Google libraries, services, fonts or sign-in. The only Google thing allowed is plain YouTube links (the Learn list and the ICE tip), which Derek wants in every app.
- **No trackers.** No analytics, no crash reporters, no accounts, no cloud sync.
- **Health notes stay on the phone.** The only network calls are the AI block's: `POST /api/key`, `GET /api/wallet`, `POST /api/wallet/redeem`, `POST /api/ai/visit.summary` and `DELETE /api/key` on `https://systems-api.victis.systems`, and only after a tap. The AI sheet shows every word that goes; it never sends the name, birth date, contacts, doctor or ICE card. Keep `S.text()` free of anything that names the person (a test checks this).
- **Free stays free.** Logging, the summary, printing, the ICE card and backups never need AI blocks or the internet.
- **Not medical advice.** The app records what the person notes. The brain's `visit.summary` prompt (victis-systems repo, `cloudflare/worker/src/prompts.js`) writes in the person's voice and never diagnoses, names causes, or suggests treatment or medicine changes.
- **F-Droid.** `.github/fdroid/ai-blocks` declares the AI block. `full_description.txt` must keep its NON-FREE NETWORK SERVICES section (what goes to the server and what comes back). Never mention Derek's past employer anywhere user-facing.
- **Emulator only, silent.** Test in the emulator with `-noaudio`; never require a physical phone.
- **Big deletes keep an undo copy; none in Victis Dev.** Before "Delete everything" (and restoring a backup over the log), `store.snapshot()` keeps the whole data in localStorage `victis-doctor-visit-life.undo`: newest first, at most 3, each for 30 days, with the AI key, balance and free start blanked (`store.undo()` keeps the phone's current ones). If it can't be written, nothing is deleted. It never goes in `backupText()` or a hand-off. More shows "Bring back what was deleted" and "Clear the undo copy". Inside Victis Dev (`dev.victis.systems/apps/...`, every app shares one storage) the Delete everything button isn't rendered and the action refuses (`isDevTab()`, `window.__victisDevTab` overrides it in tests). A delete of one thing deletes only that thing.
- **Secrets never go in the repo** (keystores, passwords, `local.properties`, AI keys). Backups leave the AI key out unless asked.
- **Test data is made up.** Never put a real person's health notes in tests or screenshots.

## Layout

- `index.html`: the page and its styles. `js/app.js`: the screens (Log, Visit, ICE card, More) and sheets.
- `js/core/`: the Victis Care core, written so Caregiver Life can reuse it. Every entry has a `personId`; data holds `people[]` and `activePerson`. `util.js` (dates, escaping), `store.js` (localStorage, backup and restore), `log.js` (entries, medicines, `summarize`), `summary.js` (the page and the plain text the AI gets), `ice.js` (the card and the lock-screen canvas), `brain.js` (AI key, wallet, `ask`).
- `android-app/`: Capacitor 8 wrapper. `PrintPlugin` (Android's print screen, "Save as PDF"), `LockScreenPlugin` (WallpaperManager `FLAG_LOCK`), `SaveFilePlugin` (downloads go to Android's "Save to" screen). `web-extra/victis-android.js` calls `window.doctorVisitBack` for Back.
- `scripts/make-icons.mjs`: draws every icon PNG with no image libraries. The launcher vectors in `res/drawable/` match it.
- `tests/`: `npm test` runs the core tests in Node; `npm run test:browser` runs Playwright at phone width with every outside request blocked.
