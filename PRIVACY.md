# Privacy

Doctor Visit Life keeps your health notes on your phone.

## What stays on your phone

Everything you put in the app: symptoms, mood, medicines, questions, notes, your visits and your ICE card. It's kept in the app's own storage. Victis can't see it. There's no account, no ads, no analytics and no crash reporting. Android's own backup is turned off for this app, so your notes aren't copied to a cloud account; save a backup file yourself if you want one. You can lock it with a password; the app encrypts it on the phone, and the password is never stored or sent anywhere, so nobody can open the file without it, and nobody can reset it.

## The AI write-up: what can leave your phone

"Write it up with AI" on the Visit tab is optional and paid with AI blocks you buy. There are no free AI uses in this app. It only runs when you tap Send, on a screen that shows every word that will go:

- **Sent:** the plain summary of your log for the dates you picked (symptoms, mood, medicines taken or missed, your questions and notes) and your reason for the visit if you typed one. A random AI key goes with it so the server can count your AI blocks. The key isn't tied to your name or email.
- **Never sent:** your name, birth date, contacts, doctor, ICE card, or anything outside the dates you picked.
- **Where:** the Victis AI server at `systems-api.victis.systems`, which passes the text to the Anthropic API to write the reply. The Victis server doesn't store the text, and nothing from your log is used to teach or improve the AI. It keeps only your AI key and its balance, so it can charge blocks, and the safety limits that stop abuse.
- **What comes back:** a short summary in your words and suggested questions for your doctor.

You can remove your AI key from the phone and the server on the More tab.

## Report a bug

"Report a bug" on the More tab, under Help, shows exactly what will be sent before you send it. Report a bug sends your words, the app version and the Android version to the Victis bug intake (`bugs.victis.systems`), only when you tap Send. A report written with no connection waits on the phone and goes when it's back online. No name, email, health notes or anything else from your log goes with it. The intake removes email addresses, links and long numbers from the words, doesn't keep who sent it, and passes the report on to the people who fix the app.

## Permissions

- **Internet**: only for the AI write-up and Report a bug above.
- **Set wallpaper**: only when you tap "Set as my lock screen" for the ICE card picture.

## The lock screen

Anyone who picks up your phone can read its lock screen. The ICE card picture shows only the lines you tick.

## Links

The Learn links open YouTube search results, and the Dollar Donation Club link opens its website, in your phone's browser. Those sites have their own privacy rules.
