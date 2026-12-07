/*
 * Victis Care core: the data, kept on the phone in localStorage, and the backup file.
 *
 * The data is built for more than one person (people[], and every entry, medicine and visit carries personId),
 * so Caregiver Life can keep a log for each person it looks after with the same code. Doctor Visit Life has one
 * person, "me".
 */
(function (root) {
  "use strict";
  var VC = (root.VictisCare = root.VictisCare || {});

  var VERSION = 1;
  var OLD_SETTINGS = ["aiKey", "balance"];
  var OLD_VISIT = ["ai", "aiAt", "aiText", "showAi"];

  function blank() {
    return {
      version: VERSION,
      people: [{ id: "me", name: "" }],
      activePerson: "me",
      entries: [], // { id, personId, kind: symptom|mood|med|question|note, at, ... } see log.js
      meds: [], // { id, personId, name, dose, active }
      visits: [], // { id, personId, date: "YYYY-MM-DD", doctor, form (see report.js), done, doneOn, said, next, asked }
      ice: {}, // personId -> ICE card fields, see ice.js
      settings: {},
    };
  }

  /** Fills in anything an older or partial copy of the data is missing. Never drops what's there. */
  function normalize(d) {
    var b = blank();
    if (!d || typeof d !== "object") return b;
    Object.keys(b).forEach(function (k) {
      if (d[k] === undefined || d[k] === null) d[k] = b[k];
    });
    ["people", "entries", "meds", "visits"].forEach(function (k) { if (!Array.isArray(d[k])) d[k] = []; });
    if (!d.people.length) d.people = b.people;
    if (typeof d.ice !== "object" || Array.isArray(d.ice)) d.ice = {};
    if (typeof d.settings !== "object" || Array.isArray(d.settings)) d.settings = b.settings;
    // Older versions had an optional AI write-up. Its key, balance and drafts are dropped: nothing here goes online now.
    OLD_SETTINGS.forEach(function (k) { delete d.settings[k]; });
    d.visits = d.visits.filter(function (v) { return v && typeof v === "object"; });
    d.visits.forEach(function (v) {
      OLD_VISIT.forEach(function (k) { delete v[k]; });
      if (v.form != null && (typeof v.form !== "object" || Array.isArray(v.form))) delete v.form;
    });
    d.version = VERSION;
    return d;
  }

  /**
   * @param {string} key localStorage key
   * @param {Storage|null} storage
   */
  function createStore(key, storage) {
    if (storage === undefined) {
      try { storage = root.localStorage; } catch (e) { storage = null; }
    }
    var data;
    try { data = normalize(JSON.parse((storage && storage.getItem(key)) || "null")); } catch (e) { data = blank(); }

    return {
      get data() { return data; },
      save: function () {
        try { if (storage) storage.setItem(key, JSON.stringify(data)); return true; } catch (e) { return false; }
      },
      /** The backup file's text: everything in the app, as JSON. */
      backupText: function (app) {
        var copy = JSON.parse(JSON.stringify(data));
        return JSON.stringify({ app: app, kind: "victis-care-backup", savedAt: new Date().toISOString(), data: copy }, null, 2);
      },
      /** Replaces the data with a backup file's. Throws a plain sentence when it isn't one. */
      restore: function (text, app) {
        var parsed;
        try { parsed = JSON.parse(text); } catch (e) { throw new Error("That file isn't a backup from this app."); }
        if (!parsed || parsed.kind !== "victis-care-backup" || !parsed.data) throw new Error("That file isn't a backup from this app.");
        if (app && parsed.app !== app) throw new Error("That backup is from " + (parsed.app || "another app") + ".");
        data = normalize(parsed.data);
        return data;
      },
      wipe: function () { data = blank(); },
    };
  }

  VC.store = { createStore: createStore, blank: blank, normalize: normalize, VERSION: VERSION };
})(typeof window !== "undefined" ? window : globalThis);
