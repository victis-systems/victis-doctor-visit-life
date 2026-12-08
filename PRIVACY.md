# Privacy

Doctor Visit Life keeps your health notes on your phone.

## What stays on your phone

Everything you put in the app: symptoms, mood, medicines, questions, notes, your answers in Prepare my visit, your visits and your ICE card. It's kept in the app's own storage. Victis can't see it. There's no account, no ads, no analytics and no crash reporting. Android's own backup is turned off for this app, so your notes aren't copied to a cloud account; save a backup file yourself if you want one. You can lock it with a password; the app encrypts it on the phone, and the password is never stored or sent anywhere, so nobody can open the file without it, and nobody can reset it.

"Delete everything" on the More tab deletes it all from the app, but keeps an undo copy on this phone only for 30 days, so it can be brought back from More if it was a mistake. Restoring a backup over your log keeps one too. The undo copy never goes in a backup file. At most 3 are kept, each is deleted after 30 days, and "Clear the undo copy" under More deletes them right away.

Delete protection: an optional PIN before anything is deleted, and Recently deleted keeps what you delete for 30 days, on this phone only. Both are under More. The PIN is kept only as a scrambled check value (PBKDF2), never as the PIN itself, and after 5 wrong tries in a row there's a short wait before the next try. If you forget it, "Forgot the PIN?" turns it off by itself after 24 hours. Recently deleted never goes in a backup file, everything in it is deleted after 30 days, and "Empty now" deletes it right away.

## Nothing else leaves your phone

The internet permission is optional and is only ever used to send a bug report you write. Nothing else in the app goes online, and your data stays on your phone. Your visit report is written on the phone, in plain code, from your answers and your log, like filling in a form. There's no AI in the app, and nothing from your log is sent to Victis or anyone else.

Versions before 1.3.0 had an optional AI write-up. It's gone. If your saved data or an old backup still holds the AI key from it, the app removes the key when it opens.

## Report a bug

"Report a bug" on the More tab, under Help, shows exactly what will be sent before you send it. Report a bug sends your words, the app version and the Android version to the Victis bug intake (`bugs.victis.systems`), only when you tap Send. A report written with no connection waits on the phone and goes when it's back online. No name, email, health notes or anything else from your log goes with it. The intake removes email addresses, links and long numbers from the words, doesn't keep who sent it, and passes the report on to the people who fix the app.

## Permissions

- **Internet**: optional, and only for Report a bug above.
- **Set wallpaper**: only when you tap "Set as my lock screen" for the ICE card picture.

## The lock screen

Anyone who picks up your phone can read its lock screen. The ICE card picture shows only the lines you tick.

## Links

The Learn links open YouTube search results, and the Dollar Donation Club link opens its website, in your phone's browser. Those sites have their own privacy rules.

## Contact

Questions about this policy? Email victis.systems@gmail.com.
