/*
 * Victis Care core: password-locked backups.
 *
 * A locked backup is the normal backup text, encrypted on the phone with a key made from the password
 * (PBKDF2, SHA-256, 310,000 rounds, then AES-GCM 256). The password is never stored or sent anywhere, so
 * nobody can open the file without it, us included, and nobody can reset it.
 *
 * Uses the browser's built-in WebCrypto only. No library, no network.
 */
(function (root) {
  "use strict";
  var VC = (root.VictisCare = root.VictisCare || {});

  var KIND = "victis-care-backup-locked";
  var ROUNDS = 310000;
  var MIN_LENGTH = 6;

  function subtle() {
    var c = root.crypto;
    if (!c || !c.subtle || !c.getRandomValues || typeof root.TextEncoder !== "function" || typeof root.TextDecoder !== "function") throw new Error("This phone can't lock files. Save the backup without a password instead.");
    return c;
  }
  function toB64(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  function fromB64(text) {
    var s = atob(text), out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function keyFrom(c, password, salt, rounds) {
    return c.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]).then(function (base) {
      return c.subtle.deriveKey({ name: "PBKDF2", salt: salt, iterations: rounds, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    });
  }

  /** A plain sentence when the password won't do, or "" when it's fine. */
  function checkPassword(password, again) {
    if (!password || password.length < MIN_LENGTH) return "Use at least " + MIN_LENGTH + " characters.";
    if (again !== undefined && password !== again) return "The two passwords don't match.";
    return "";
  }

  /** Is this file a locked backup? */
  function isLocked(text) {
    try { var p = JSON.parse(text); return !!(p && p.kind === KIND); } catch (e) { return false; }
  }

  /**
   * Locks a backup's text with a password. Resolves to the locked file's text.
   * The app name and the date stay readable so the file can say what it is.
   */
  function lock(plainText, password, app) {
    var problem = checkPassword(password);
    if (problem) return Promise.reject(new Error(problem));
    var c;
    try { c = subtle(); } catch (e) { return Promise.reject(e); }
    var salt = c.getRandomValues(new Uint8Array(16)), iv = c.getRandomValues(new Uint8Array(12));
    return Promise.resolve().then(function () { return keyFrom(c, password, salt, ROUNDS); }).then(function (key) {
      return c.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, new TextEncoder().encode(plainText));
    }).then(function (sealed) {
      return JSON.stringify({ app: app, kind: KIND, version: 1, savedAt: new Date().toISOString(), kdf: "PBKDF2-SHA256", rounds: ROUNDS, cipher: "AES-GCM-256", salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(sealed)) }, null, 2);
    });
  }

  /** Opens a locked backup. Resolves to the plain backup text, or rejects with a plain sentence. */
  function unlock(lockedText, password) {
    var p;
    try { p = JSON.parse(lockedText); } catch (e) { return Promise.reject(new Error("That file isn't a backup from this app.")); }
    if (!p || p.kind !== KIND || !p.salt || !p.iv || !p.data) return Promise.reject(new Error("That file isn't a locked backup."));
    var c;
    try { c = subtle(); } catch (e) { return Promise.reject(e); }
    var rounds = +p.rounds || ROUNDS;
    if (rounds < 100000 || rounds > 5000000) return Promise.reject(new Error("That file isn't a locked backup."));
    var salt, iv, data;
    try { salt = fromB64(p.salt); iv = fromB64(p.iv); data = fromB64(p.data); } catch (e) { return Promise.reject(new Error("That backup file is damaged.")); }
    return Promise.resolve().then(function () { return keyFrom(c, password || "", salt, rounds); }).then(function (key) {
      return c.subtle.decrypt({ name: "AES-GCM", iv: iv }, key, data).catch(function () { throw new Error("That password doesn't open this backup. Check it and try again."); });
    }).then(function (plain) {
      return new TextDecoder().decode(plain);
    });
  }

  /** What a locked file says about itself without the password: the app and the day it was saved. */
  function peek(text) {
    try { var p = JSON.parse(text); return { app: p.app || "", savedAt: p.savedAt || "", locked: p.kind === KIND }; } catch (e) { return null; }
  }

  VC.lock = { lock: lock, unlock: unlock, isLocked: isLocked, checkPassword: checkPassword, peek: peek, KIND: KIND, MIN_LENGTH: MIN_LENGTH };
})(typeof window !== "undefined" ? window : globalThis);
