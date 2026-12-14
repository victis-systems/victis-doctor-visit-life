/*
 * Doctor Visit Life: the screens. Plain JavaScript, no build step, no libraries.
 *
 * Tabs: Log (symptoms, mood, medicines, questions, notes), Visit ("Prepare my visit", a form one question per
 * screen, and the one-page report: show it, print it, copy it), ICE card (emergency info and the lock-screen
 * picture), More (medicines, look, help, backup, learn).
 * Everything lives on the phone in localStorage. The only network call is Report a bug on More
 * (js/victis-report-bug.js), only when the person taps Send.
 */
(function () {
  "use strict";
  var VC = window.VictisCare, U = VC.util, L = VC.log, S = VC.summary, I = VC.ice, K = VC.lock, R = VC.report;
  var APP = "Doctor Visit Life";
  var VERSION = "1.3.1";
  var store = VC.store.createStore("victis-doctor-visit-life");

  var ui = { tab: "log", sheet: null, show: false, prep: null, flash: null, busy: {}, logDays: 14, lockPreview: null, logFilter: "all", showZoom: 1 };

  // ---- Look: light or dark, and text size ---------------------------------------------------------------------
  var THEMES = [{ id: "auto", label: "Follow my phone" }, { id: "dark", label: "Dark" }, { id: "light", label: "Light" }];
  var SIZES = [{ id: "normal", label: "Normal", aria: "Normal text" }, { id: "large", label: "Large", aria: "Large text" }, { id: "xl", label: "Extra large", aria: "Extra large text" }];
  function applyLook() {
    var s = store.data.settings, root = document.documentElement;
    var theme = s.theme || "dark", size = s.textSize || "normal";
    root.setAttribute("data-theme", theme);
    root.setAttribute("data-size", size);
    var light = theme === "light" || (theme === "auto" && window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", light ? "#f6f8fb" : "#0A0A0F");
  }
  function choiceChips(name, list, current) {
    return '<div class="chips" role="group" aria-label="' + e(name) + '">' + list.map(function (c) {
      var on = c.id === current;
      return '<button class="chip' + (on ? " on" : "") + '" data-look="' + e(name) + ":" + c.id + '" aria-pressed="' + on + '"' + (c.aria ? ' aria-label="' + e(c.aria) + '"' : "") + ">" + e(c.label) + "</button>";
    }).join("") + "</div>";
  }

  function data() { return store.data; }
  function me() { return data().activePerson || "me"; }
  function save() {
    if (!store.save()) toast("Couldn't save on this phone. Is its storage full?");
  }
  var e = U.esc;

  // ---- Small helpers ----------------------------------------------------------------------------------------
  var toastTimer = null, toastUndo = null;
  /** A short note at the bottom. With undo, it stays a little longer and has an Undo button. */
  function toast(text, undo) {
    var t = document.getElementById("toast");
    t.innerHTML = "<span>" + e(text) + "</span>" + (undo ? '<button type="button" data-act="undo">Undo</button>' : "");
    toastUndo = undo || null;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; toastUndo = null; }, undo ? 7000 : 3200);
  }
  function hideToast() { var t = document.getElementById("toast"); t.hidden = true; toastUndo = null; clearTimeout(toastTimer); }
  /**
   * Inside Victis Dev every app is a tab on one site and they all share one storage, so "Delete everything" is
   * never offered there. window.__victisDevTab (true or false) overrides the check for tests.
   */
  function isDevTab() {
    if (typeof window.__victisDevTab === "boolean") return window.__victisDevTab;
    return location.hostname === "dev.victis.systems" && location.pathname.indexOf("/apps/") === 0;
  }
  /** Keeps an undo copy before a big delete. Returns it, or null after telling the person it couldn't be kept. */
  function keepUndo(label) {
    try { return store.snapshot(label); } catch (err) { toast(err.message); return null; }
  }
  // ---- Delete protection (js/victis-delete-guard.js, the _kits/delete-guard kit) -------------------------------
  // Derek, 2026-12-08: "Add it to all apps". Before anything is deleted: the delete PIN when one is set, then a copy
  // in Recently deleted for 30 days, on this phone only. If the copy can't be kept, nothing is deleted. The undo copy
  // above stays exactly as it was; this sits beside it.
  function G() { return window.VictisDeleteGuard || null; }
  /**
   * Asks the delete PIN (when one is set), then keeps `payload` in Recently deleted. Resolves { id } when the delete
   * may go ahead (id is the Recently deleted copy, or null when nothing needed keeping), or null when it mustn't.
   */
  function guardDelete(what, kind, label, payload, action) {
    var g = G();
    if (!g) return Promise.resolve({ id: null });
    return g.allow({ what: what, action: action }).then(function (ok) {
      if (!ok) return null;
      if (!kind) return { id: null };
      try { return { id: g.keep({ kind: kind, label: label, data: payload }) }; } catch (err) { toast(err.message); return null; }
    });
  }
  /** Drops a Recently deleted copy when the delete didn't happen after all (or Undo put it back). */
  function unkeep(gd) { var g = G(); if (g && gd && gd.id) { try { g.remove(gd.id); } catch (err) { /* it goes on its own after 30 days */ } } }
  function copyOf(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
  var ENTRY_WORDS = { symptom: "Symptom", mood: "Mood", med: "Medicine", question: "Question", note: "Note" };
  function entryLabel(x) {
    var what = (x.kind === "symptom" || x.kind === "med" ? x.name + (x.kind === "med" && x.missed ? ", missed" : "") : x.kind === "mood" ? "" : x.text || "").slice(0, 80);
    return (ENTRY_WORDS[x.kind] || "Entry") + (what ? ": " + what : "") + " (" + U.fmtDay(x.at) + ")";
  }
  /** Puts things back by id; what's already here is left alone. */
  function putBack(d, list, items) {
    if (!Array.isArray(d[list])) d[list] = [];
    (items || []).forEach(function (x) {
      if (!x || typeof x.id !== "string") return;
      for (var i = 0; i < d[list].length; i++) if (d[list][i].id === x.id) return;
      d[list].push(copyOf(x));
    });
  }
  /** Brings back one thing from Recently deleted. True once it's back (then it leaves Recently deleted). */
  function restoreDeleted(item) {
    var d = data(), x = item.data || {};
    try {
      if (item.kind === "entry") {
        if (!x.entry || !x.entry.id) return false;
        putBack(d, "entries", [x.entry]);
      } else if (item.kind === "everything") {
        if (!store.hasContent()) {
          // Nothing here now (after Delete everything): it all comes back as it was. How the app looks stays as it is.
          var keepSettings = copyOf(d.settings);
          store.restore(JSON.stringify({ kind: "victis-care-backup", app: APP, data: x }), APP);
          d = data();
          Object.keys(keepSettings).forEach(function (k) { d.settings[k] = keepSettings[k]; });
        } else {
          (x.people || []).forEach(function (p) { if (p && p.id && !d.people.some(function (q) { return q.id === p.id; })) d.people.push(copyOf(p)); });
          putBack(d, "entries", x.entries);
          putBack(d, "meds", x.meds);
          // A blank visit started since steps aside for the one being brought back.
          var blank = function (v) { return !v.done && !v.date && !v.doctor && !Object.keys(v.form || {}).length; };
          if ((x.visits || []).some(function (v) { return !v.done; })) d.visits = d.visits.filter(function (v) { return !blank(v); });
          putBack(d, "visits", x.visits);
          Object.keys(x.ice || {}).forEach(function (k) { if (!d.ice[k] || I.isEmpty(d.ice[k])) d.ice[k] = copyOf(x.ice[k]); });
        }
      } else return false;
    } catch (err) { toast(err.message); return false; }
    if (!store.save()) { toast("Couldn't save on this phone. Is its storage full?"); return false; }
    render();
    return true;
  }
  if (G()) G().init({ app: "victis-doctor-visit-life", name: APP, restore: restoreDeleted });

  /** Brings back the undo copy taken at `at` (an ISO time). */
  function bringBack(at) {
    var list = store.undoList(), i = -1;
    list.forEach(function (x, j) { if (x.at === at && i < 0) i = j; });
    if (i < 0) throw new Error("That undo copy isn't on this phone any more.");
    store.undo(i);
    applyLook();
  }
  function native(plugin, method, args) {
    var cap = window.Capacitor;
    if (!cap || typeof cap.nativePromise !== "function" || !(cap.isNativePlatform && cap.isNativePlatform())) return null;
    return cap.nativePromise(plugin, method, args || {});
  }
  function isAndroid() { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); }
  function download(name, mime, content) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
  function flashHtml(place) {
    var f = ui.flash;
    if (!f || f.place !== place) return "";
    return '<div class="' + (f.kind === "error" ? "error" : "notice") + '" role="alert">' + e(f.text) + "</div>";
  }
  function setFlash(place, kind, text) { ui.flash = { place: place, kind: kind, text: text }; }

  // ---- Visits -----------------------------------------------------------------------------------------------
  /** The visit being prepared (made on first use). */
  function currentVisit() {
    var d = data(), p = me();
    for (var i = d.visits.length - 1; i >= 0; i--) {
      var cur = d.visits[i];
      if (cur.personId === p && !cur.done) {
        if (!cur.form || typeof cur.form !== "object") cur.form = {};
        return cur;
      }
    }
    var v = { id: U.uid(), personId: p, date: "", doctor: "", form: {}, range: lastDoneVisit() ? "since" : "30", from: "", showName: true, done: false };
    d.visits.push(v);
    return v;
  }
  function lastDoneVisit() {
    var best = null;
    data().visits.forEach(function (v) { if (v.personId === me() && v.done && (!best || v.doneOn > best.doneOn)) best = v; });
    return best;
  }
  /** The days the summary covers, as "YYYY-MM-DD". */
  function periodOf(v) {
    var today = U.dayKey(new Date()), last = lastDoneVisit(), from;
    if (v.range === "since" && last) from = U.dayKey(U.addDays(last.doneOn, 1));
    else if (v.range === "custom" && /^\d{4}-\d{2}-\d{2}$/.test(v.from || "")) from = v.from;
    else from = U.dayKey(U.addDays(today, -(+v.range || 30) + 1));
    if (from > today) from = today;
    return { from: from, to: today };
  }
  function buildSummary(v) {
    var p = periodOf(v);
    return S.build(data(), me(), { from: p.from, to: p.to, now: new Date() });
  }
  /** What the log already knows for the form's blanks (until the person changes them). */
  function prefillFor(v, b) {
    b = b || buildSummary(v);
    var card = I.get(data(), me()), last = lastDoneVisit();
    return R.prefill(data(), me(), b.sum, {
      from: b.from, to: b.to, now: b.now,
      // The ICE card's allergies, or else what was said at the last visit. A visit from before the form keeps its old reason.
      allergies: card.allergies || (last && last.form && last.form.allergies) || "",
      reason: v.reason || "",
    });
  }
  function answersFor(v, b) { return R.resolve(v.form, prefillFor(v, b)); }
  function wordsFor(v, b) { return R.paragraphs(answersFor(v, b), { lastVisit: !!lastDoneVisit() }); }
  function summaryExtra(v, b) {
    var card = I.get(data(), me()), a = answersFor(v, b);
    return {
      name: v.showName ? card.name : "",
      dob: v.showName ? card.dob : "",
      // Medicines and allergies the person answered on the form are already in their words; don't say them twice.
      allergies: R.tidy(a.allergies) ? "" : card.allergies,
      conditions: card.conditions,
      meds: R.tidy(a.meds) ? [] : L.medsFor(data(), me()),
      visitDate: v.date, doctor: v.doctor,
      words: R.paragraphs(a, { lastVisit: !!lastDoneVisit() }),
      lastVisit: v.showLast !== false ? lastVisitForPage() : null,
      app: APP,
    };
  }
  /** What the doctor said last time, for the top of the next page. Null when nothing was written down. */
  function lastVisitForPage() {
    var l = lastDoneVisit();
    if (!l || !(l.said || l.next)) return null;
    return { date: l.doneOn, doctor: l.doctor || "", said: l.said || "", next: l.next || "" };
  }
  /** Every finished visit, newest first. */
  function pastVisits() {
    return data().visits.filter(function (v) { return v.personId === me() && v.done; })
      .sort(function (a, b) { return (b.doneOn || "") < (a.doneOn || "") ? -1 : (b.doneOn || "") > (a.doneOn || "") ? 1 : 0; });
  }

  // ---- Render -----------------------------------------------------------------------------------------------
  var TAB_NAMES = { log: "Log", visit: "Visit", ice: "ICE card", more: "More" };
  function welcomed() { return !!data().settings.welcomed; }
  // The first screen (the welcome, then Log) ends with this plain link. The phone's browser opens it; nothing is fetched.
  var CREATED_BY = '<p class="made-by"><a href="https://victis.systems" target="_blank" rel="noopener noreferrer">Created by Victis Systems</a></p>';
  function render() {
    var app = document.getElementById("app");
    var hadSheet = !document.getElementById("sheet").hidden;
    applyLook();
    if (!welcomed()) {
      app.innerHTML = viewWelcome() + CREATED_BY;
      document.getElementById("nav").hidden = true;
      document.title = "Welcome · " + APP;
    } else if (ui.show) {
      app.innerHTML = viewShow();
      document.getElementById("nav").hidden = true;
      document.title = "Show at the visit · " + APP;
    } else if (ui.prep != null) {
      app.innerHTML = viewPrep();
      document.getElementById("nav").hidden = true;
      document.title = "Prepare my visit · " + APP;
    } else {
      document.getElementById("nav").hidden = false;
      app.innerHTML = ui.tab === "visit" ? viewVisit() : ui.tab === "ice" ? viewIce() : ui.tab === "more" ? viewMore() : viewLog() + CREATED_BY;
      document.title = TAB_NAMES[ui.tab] + " · " + APP;
    }
    document.querySelectorAll("#nav button").forEach(function (b) {
      var on = b.getAttribute("data-tab") === ui.tab;
      b.classList.toggle("on", on);
      b.setAttribute("aria-current", on ? "page" : "false");
    });
    var sh = document.getElementById("sheet");
    if (ui.sheet) {
      sh.innerHTML = '<div class="sheet-back" data-act="close-sheet"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">' + viewSheet() + "</div></div>";
      sh.hidden = false;
      // A screen reader starts at the sheet's title when it opens.
      if (!hadSheet) { var st = document.getElementById("sheet-title"); if (st) st.focus(); }
    } else {
      sh.innerHTML = "";
      sh.hidden = true;
    }
    if (ui.tab === "ice" && !ui.show) drawLockPreview();
  }

  // ---- Welcome (first open, or again from More) ---------------------------------------------------------------
  function viewWelcome() {
    var s = data().settings;
    var h = '<div class="welcome"><h1 class="hello" tabindex="-1" id="welcome-title">Welcome to Doctor Visit Life</h1>' +
      '<p class="soft">Walk into your next appointment knowing what to say.</p>' +
      "<ol>" +
      '<li><span class="i" aria-hidden="true">📋</span><span><b>Log it when it happens</b>Symptoms, mood, medicines and questions, a few seconds each.</span></li>' +
      '<li><span class="i" aria-hidden="true">🩺</span><span><b>One page for the visit</b>Answer a few short questions and the app writes them up in your words. Show it on your phone or print it. Your questions are right there, so none get forgotten.</span></li>' +
      '<li><span class="i" aria-hidden="true">🆘</span><span><b>An emergency (ICE) card</b>Allergies, medicines and who to call, on your lock screen if you want.</span></li>' +
      "</ol>" +
      '<p class="small soft">Everything stays on this phone. No account, no ads, no tracking, and it works without the internet.</p>' +
      "<h2>Text size</h2>" + choiceChips("Text size", SIZES, s.textSize || "normal") +
      '<p class="faint">You can change this, and light or dark, any time under More.</p>' +
      '<div class="row stack" style="margin-top:18px"><button class="btn primary big" data-welcome="log">Start my log</button>' +
      '<button class="btn big" data-welcome="ice">Fill in my emergency card first</button></div>' +
      "</div>";
    return h;
  }

  // ---- Help -----------------------------------------------------------------------------------------------------
  var HELP = [
    { id: "log", q: "How do I log something?", a: "<ol><li>On the Log tab, tap Symptom, Mood, Medicine, Question or Note.</li><li>Fill in what you can. Only the name of a symptom or medicine is needed.</li><li>Tap Save. It's on the list with the time.</li></ol><p>Tap any entry on the list to change it or delete it. If you delete one by mistake, tap Undo at the bottom of the screen.</p>" },
    { id: "meds", q: "How do one-tap medicines work?", a: "<p>When you log a medicine, tick \"I take this regularly\". Next time you tap Medicine it's a button: Took it, or Missed. You can also add them under More, then My medicines.</p>" },
    { id: "visit", q: "How do I get ready for a visit?", a: "<ol><li>Open the Visit tab and fill in the date and who you're seeing.</li><li>Pick what the report covers, like the last 30 days or since your last visit.</li><li>Tap Prepare my visit and answer the questions, one per screen. Skip any you like.</li><li>Check the report in the preview. At the visit, tap Show at the visit, or print it beforehand.</li></ol>" },
    { id: "prep", q: "How does Prepare my visit write my report?", a: "<p>It's like filling in a form. Each question finishes a sentence, like \"I'm here about...\" or \"It started...\", so your report reads in your own words. Some answers are filled in for you from your log, like your medicines, missed doses and how bad a symptom has been. Change anything that isn't right.</p><p>It's all done on this phone in plain code. Nothing is sent anywhere. The report only says what you wrote and what you logged. It never guesses a cause, gives a diagnosis or suggests a treatment.</p>" },
    { id: "show", q: "What does Show at the visit do?", a: "<p>It fills the screen with your one-page report and your questions at the top. Turn the phone toward your doctor, or read from it. Tap a question once you've asked it. The A+ button makes the page bigger.</p>" },
    { id: "after", q: "What do I do after the visit?", a: "<p>On the Visit tab, tap The visit is done. Tick the questions you asked and write down what the doctor said and what happens next. It's kept under Past visits, and goes at the top of your next page. Your next report starts from the day after, and unasked questions carry over.</p>" },
    { id: "ice", q: "What is the ICE card?", a: "<p>ICE means In Case of Emergency. It holds what someone helping you should know, like allergies and medicines, and who to call. You pick which lines may show on the lock screen picture, because anyone holding your phone can read the lock screen.</p>" },
    { id: "lock", q: "How do I put the ICE card on my lock screen?", a: "<p>Fill in the card, then on the ICE card tab tap Set as my lock screen. It changes only the lock screen. To undo it, pick another lock screen picture in your phone's settings. On a computer, save the picture instead.</p>" },
    { id: "backup", q: "How do I keep my log safe, or move it to a new phone?", a: "<p>Under More, tap Save a backup now and then, and keep the file somewhere safe. Lock it with a password so nobody else can open it; if the password is forgotten, nobody can open the file. On a new phone, install the app and tap Restore from a backup. The backup holds health notes, so treat it like a medical record.</p><p>If you tap Delete everything, a copy stays on this phone only for 30 days. Bring it back under More, in Bring back what was deleted, or clear it there.</p><p>Everything you delete, from one entry to the whole log, also waits in Recently deleted under More for 30 days. You can also set a delete PIN there, so nothing is deleted without it.</p>" },
    { id: "text", q: "Can I make the text bigger?", a: "<p>Yes. Under More, then Look, pick Large or Extra large. You can also pick light or dark there.</p>" },
  ];
  function helpList(open) {
    return HELP.map(function (x) {
      return '<details class="help" data-helpid="' + x.id + '"' + (x.id === open ? " open" : "") + "><summary>" + e(x.q) + "</summary>" + x.a + "</details>";
    }).join("");
  }
  function head(title, topic) {
    return '<div class="head"><h1 tabindex="-1" id="tab-title">' + e(title) + '</h1><button class="help-link" data-help="' + topic + '" aria-label="Help with ' + e(title) + '">? Help</button></div>';
  }

  // ---- Log tab ----------------------------------------------------------------------------------------------
  var ADD = [
    { kind: "symptom", label: "Symptom", icon: "🤒" },
    { kind: "mood", label: "Mood", icon: "🙂" },
    { kind: "med", label: "Medicine", icon: "💊" },
    { kind: "question", label: "Question", icon: "❓" },
    { kind: "note", label: "Note", icon: "📝" },
  ];
  var FILTERS = [{ id: "all", label: "All" }, { id: "symptom", label: "Symptoms" }, { id: "mood", label: "Mood" }, { id: "med", label: "Medicines" }, { id: "question", label: "Questions" }, { id: "note", label: "Notes" }];
  /** "in 3 days", "tomorrow", "today", or "" once it's past. */
  function whenFromNow(dayKey) {
    var today = U.dayKey(new Date());
    if (!dayKey || dayKey < today) return "";
    var n = Math.round((U.startOfDay(dayKey) - U.startOfDay(today)) / 86400000);
    return n === 0 ? "today" : n === 1 ? "tomorrow" : "in " + n + " days";
  }
  function openQuestions() {
    return data().entries.filter(function (x) { return x.personId === me() && x.kind === "question" && x.status !== "asked"; });
  }
  function viewLog() {
    var d = data(), h = head("Log", "log");
    var mine = d.entries.filter(function (x) { return x.personId === me(); });
    h += '<p class="soft small">Write it down when it happens, so you don\'t have to remember it at the visit.</p>';

    // The next visit, when one has a date coming up.
    var v = currentVisit(), soon = whenFromNow(v.date), oq = openQuestions().length;
    if (soon) {
      h += '<button class="banner" data-tab="visit"><b>Visit ' + e(soon) + (v.doctor ? " with " + e(v.doctor) : "") + "</b>" +
        '<span class="soft small">' + (oq ? U.plural(oq, "question") + " ready. " : "No questions yet. ") + "Tap to get the page ready.</span></button>";
    }

    h += '<div class="add-grid">' + ADD.map(function (a) {
      return '<button class="add" data-add="' + a.kind + '"><span class="i" aria-hidden="true">' + a.icon + "</span>" + a.label + "</button>";
    }).join("") + "</div>";

    if (!mine.length) {
      h += '<div class="card"><p style="margin-top:0"><b>Your log is empty.</b> A few ideas to start:</p><ul class="tips soft small">' +
        "<li>Had a headache today? Tap <b>Symptom</b>, pick how bad, and Save.</li>" +
        "<li>Take a pill every day? Tap <b>Medicine</b> and tick \"I take this regularly\" for a one-tap button.</li>" +
        "<li>Something you want to ask your doctor? Tap <b>Question</b> so it's on the page at the visit.</li>" +
        '</ul><button class="link" data-help="log">More help</button></div>';
      return h;
    }

    var from = U.dayKey(U.addDays(new Date(), -ui.logDays + 1));
    var f = ui.logFilter;
    h += '<div class="filters" role="group" aria-label="Show">' + FILTERS.map(function (x) {
      var on = x.id === f;
      return '<button class="chip' + (on ? " on" : "") + '" data-filter="' + x.id + '" aria-pressed="' + on + '">' + e(x.label) + "</button>";
    }).join("") + "</div>";
    var list = mine.filter(function (x) { return U.dayKey(x.at) >= from && (f === "all" || x.kind === f); });
    var groups = L.byDay(list);
    if (!groups.length) {
      var what = f === "all" ? "Nothing" : "No " + FILTERS.filter(function (x) { return x.id === f; })[0].label.toLowerCase();
      h += '<div class="card"><p class="soft" style="margin:0">' + e(what) + " logged in the last " + ui.logDays + " days.</p></div>";
    }
    groups.forEach(function (g) {
      h += '<h3 class="day">' + e(U.fmtDay(g.day)) + "</h3>";
      g.entries.forEach(function (x) { h += entryRow(x); });
    });
    var older = mine.some(function (x) { return U.dayKey(x.at) < from && (f === "all" || x.kind === f); });
    if (older) h += '<button class="btn ghost" data-act="older">Show older entries</button>';
    return h;
  }
  function entryText(x) {
    if (x.kind === "symptom") return { t: x.name + " · " + x.severity + "/10", s: x.note || "" };
    if (x.kind === "mood") return { t: "Mood: " + L.MOODS[x.mood], s: x.note || "" };
    if (x.kind === "med") return { t: (x.missed ? "Missed " : "Took ") + x.name + (x.dose ? " " + x.dose : ""), s: x.note || "" };
    if (x.kind === "question") return { t: (x.status === "asked" ? "Asked: " : "Question: ") + x.text, s: x.answer ? "Answer: " + x.answer : "" };
    return { t: x.text, s: "" };
  }
  function entryRow(x) {
    var t = entryText(x);
    return '<button class="entry k-' + x.kind + '" data-edit="' + e(x.id) + '" aria-label="' + e(U.fmtTime(x.at) + ", " + t.t + (t.s ? ". " + t.s : "") + ". Tap to change.") + '"><span class="d">' + e(U.fmtTime(x.at)) + '</span><span class="t">' + e(t.t) + "</span>" +
      (t.s ? '<span class="x">' + e(t.s) + "</span>" : "") + "</button>";
  }

  // ---- Visit tab --------------------------------------------------------------------------------------------
  var RANGES = [{ id: "since", label: "Since my last visit" }, { id: "14", label: "2 weeks" }, { id: "30", label: "30 days" }, { id: "90", label: "90 days" }, { id: "custom", label: "From a date" }];
  function viewVisit() {
    var v = currentVisit(), last = lastDoneVisit(), b = buildSummary(v), h = head("Your next visit", "visit");
    var qn = b.sum.questions.length, soon = whenFromNow(v.date), pr = R.progress(answersFor(v, b), qn);
    h += '<h2><span class="step" aria-hidden="true">1</span>About the visit</h2>';
    h += '<div class="card">' +
      '<label for="v-date" style="margin-top:0">Visit date</label><input type="date" id="v-date" data-visit="date" value="' + e(v.date) + '" />' +
      '<label for="v-doctor">Who you\'re seeing</label><input type="text" id="v-doctor" data-visit="doctor" maxlength="120" value="' + e(v.doctor) + '" placeholder="Like Dr. Lee" />' +
      '<label>What the report covers</label><div class="chips" role="group" aria-label="What the report covers">' + RANGES.filter(function (r) { return r.id !== "since" || last; }).map(function (r) {
        var on = v.range === r.id;
        return '<button class="chip' + (on ? " on" : "") + '" data-range="' + r.id + '" aria-pressed="' + on + '">' + e(r.label) + "</button>";
      }).join("") + "</div>" +
      (v.range === "custom" ? '<label for="v-from">From</label><input type="date" id="v-from" data-visit="from" value="' + e(v.from) + '" />' : "") +
      '<p class="faint">' + e(U.fmtRange(b.from, b.to, b.now)) + ": " + U.plural(b.sum.days, "day") + " logged, " + U.plural(b.sum.entries, "entry", "entries") + ".</p>" +
      '<p class="faint saved-note">Saved as you type.</p>' +
      "</div>";

    // The form that writes the report, one question per screen.
    h += '<h2><span class="step" aria-hidden="true">2</span>Prepare what to say</h2><div class="card">' +
      '<p class="small" style="margin-top:0">Answer a few short questions, one per screen. The app writes them up as your report, in your words. Some answers are already filled in from your log.</p>' +
      '<p class="faint">' + (pr.done ? pr.done + " of " + pr.total + " answered." : "Not started yet.") + "</p>" +
      '<button class="btn primary big wide" data-act="prep">Prepare my visit</button></div>';

    // A quick check that the page is ready.
    h += '<h2><span class="step" aria-hidden="true">3</span>Check it\'s ready</h2><div class="card"><ul class="checklist">' +
      checkItem(!!v.date, v.date ? "Visit " + (soon || "on " + U.fmtDay(v.date)) : "No visit date yet (optional)") +
      checkItem(pr.done > 1, pr.done ? pr.done + " of " + pr.total + " questions answered" : "No answers yet (Prepare my visit)") +
      checkItem(b.sum.entries > 0, b.sum.entries ? U.plural(b.sum.entries, "entry", "entries") + " on the page" : "Nothing logged in this period yet") +
      checkItem(qn > 0, qn ? U.plural(qn, "question") + " to ask" : "No questions yet") +
      checkItem(!I.isEmpty(I.get(data(), me())), I.isEmpty(I.get(data(), me())) ? "Allergies and medicines aren't filled in (ICE card)" : "Allergies and medicines from your ICE card") +
      "</ul>" +
      '<div class="row"><button class="btn" data-add="question">Add a question</button>' +
      (b.sum.entries ? "" : '<button class="btn ghost" data-tab="log">Go to the log</button>') +
      (I.isEmpty(I.get(data(), me())) ? '<button class="btn ghost" data-tab="ice">Fill in the ICE card</button>' : "") +
      "</div></div>";

    h += '<h2><span class="step" aria-hidden="true">4</span>Show it or print it</h2>';
    h += '<div class="row stack"><button class="btn primary big" data-act="show">Show at the visit</button>' +
      '<button class="btn big" data-act="print">' + (isAndroid() ? "Print or save as PDF" : "Print") + "</button></div>";
    h += '<div class="row"><button class="btn ghost" data-act="copy-text">Copy as text</button><button class="btn ghost" data-act="save-page">Save the page as a file</button></div>';

    h += "<h2>Preview</h2>";
    h += '<div class="paper">' + S.html(b, summaryExtra(v, b)) + "</div>";
    h += '<label class="switch"><input type="checkbox" data-visitbox="showName"' + (v.showName ? " checked" : "") + " /> Put my name and birth date on the page (from the ICE card)</label>";
    if (lastVisitForPage()) h += '<label class="switch"><input type="checkbox" data-visitbox="showLast"' + (v.showLast !== false ? " checked" : "") + " /> Put what the doctor said last time on the page</label>";

    h += '<div class="card"><p style="margin-top:0"><b>After the visit</b></p><p class="small">Tick the questions you asked and note the answers. The next report starts from the day after.</p>' +
      '<button class="btn" data-act="visit-done">The visit is done</button></div>';
    h += viewPastVisits();
    return h;
  }

  // ---- Prepare my visit: the form, one step per screen ----------------------------------------------------------
  function viewPrep() {
    var v = currentVisit(), b = buildSummary(v), pre = prefillFor(v, b), a = R.resolve(v.form, pre);
    var n = R.STEPS.length, i = Math.max(0, Math.min(n - 1, ui.prep)), step = R.STEPS[i], last = i === n - 1;
    var h = '<div class="prep-bar"><button class="btn" data-act="prep-close">Close</button>' +
      '<span class="faint" id="prep-count">Question ' + (i + 1) + " of " + n + "</span></div>" +
      '<div class="progress" role="progressbar" aria-label="How far through the questions" aria-valuemin="1" aria-valuemax="' + n + '" aria-valuenow="' + (i + 1) + '"><span style="width:' + Math.round(((i + 1) / n) * 100) + '%"></span></div>';
    var title = step.id === "changes" && !lastDoneVisit() ? "Has anything changed lately?" : step.id === "changes" ? "Has anything changed since your last visit?" : step.title;
    h += '<h1 class="prep-q" tabindex="-1" id="prep-title">' + e(title) + "</h1>";
    if (step.help) h += '<p class="soft">' + e(step.help) + "</p>";
    if (step.id === "questions") {
      var qs = b.sum.questions;
      h += qs.length ? '<div class="card"><ul class="plain">' + qs.map(function (q) {
        return '<li><button class="entry k-question" data-edit="' + e(q.id) + '" aria-label="' + e(q.text + ". Tap to change.") + '"><span class="t">' + e(q.text) + "</span></button></li>";
      }).join("") + "</ul></div>" : '<p class="card soft">No questions yet.</p>';
      h += '<button class="btn big wide" data-add="question">Add a question</button>';
    } else {
      step.fields.forEach(function (k) {
        var f = R.FIELDS[k], lead = typeof f.lead === "function" ? f.lead({ lastVisit: !!lastDoneVisit() }) : f.lead;
        var fromLog = v.form[k] == null && pre[k];
        h += '<label class="lead-in" for="f-' + k + '">' + e(lead.trim()) + " …</label>" +
          '<textarea id="f-' + k + '" data-form="' + k + '" rows="' + (f.list ? 4 : 3) + '" maxlength="500" placeholder="' + e("For example, " + f.placeholder) + '">' + e(a[k]) + "</textarea>";
        if (fromLog) h += '<p class="faint from-log">Filled in from your log' + (pre.symptom && (k === "started" || k === "often" || k === "bad") ? " (" + e(pre.symptom) + ")" : "") + ". Change it if it isn't right.</p>";
        else if (pre[k] && v.form[k] !== pre[k]) h += '<button class="link" data-prefill="' + k + '">Use what\'s in my log</button>';
      });
      h += '<p class="faint">Leave it empty to skip it. It\'s saved as you type.</p>';
    }
    // What this step adds to the report, so the person sees their sentence.
    if (step.fields.length) {
      var lines = step.fields.map(function (k) { return R.sentence(k, a[k], { lastVisit: !!lastDoneVisit() }); }).filter(Boolean);
      h += '<div class="prep-preview" aria-live="polite"><b>On your report:</b> <span id="prep-sentence">' + (lines.length ? e(lines.join(" ")) : '<span class="faint">nothing yet</span>') + "</span></div>";
    }
    h += '<div class="row stack prep-nav">' +
      (last ? '<button class="btn primary big" data-act="prep-close">See my report</button>' : '<button class="btn primary big" data-act="prep-next">Next</button>') +
      (i > 0 ? '<button class="btn big" data-act="prep-back">Back</button>' : "") + "</div>";
    return h;
  }
  function prepGo(i) {
    ui.prep = i;
    render();
    window.scrollTo(0, 0);
    var t = document.getElementById("prep-title"); if (t) t.focus({ preventScroll: true });
  }
  function prepClose() {
    ui.prep = null;
    ui.tab = "visit";
    render();
    var paper = document.querySelector("#app .paper");
    if (paper && paper.scrollIntoView) paper.scrollIntoView({ block: "start" });
  }

  /** The visits that are done, newest first: what the doctor said, what happens next and the answers they gave. */
  function viewPastVisits() {
    var list = pastVisits();
    if (!list.length) return "";
    var h = '<h2>Past visits</h2>';
    list.forEach(function (pv, i) {
      var asked = pv.asked || [];
      var title = U.fmtDay(pv.doneOn) + (pv.doctor ? " with " + pv.doctor : "");
      var about = R.tidy(pv.form && pv.form.concern) || pv.reason || "";
      h += '<details class="card past"' + (i === 0 ? " open" : "") + "><summary><b>" + e(title) + "</b>" +
        (about ? '<span class="soft small"> · ' + e(about) + "</span>" : "") + "</summary>";
      // What the report said, from the answers kept when the visit was marked done.
      var said = pv.form ? R.paragraphs(R.resolve(pv.form, {}), { lastVisit: !!pv.hadLastVisit }) : [];
      if (said.length) h += '<p class="small" style="margin-bottom:4px"><b>What I said in my report</b></p>' + said.map(function (para) { return '<p class="small soft">' + e(para.join(" ")) + "</p>"; }).join("");
      if (pv.said) h += '<p class="small"><b>What the doctor said:</b> ' + e(pv.said) + "</p>";
      if (pv.next) h += '<p class="small"><b>What happens next:</b> ' + e(pv.next) + "</p>";
      if (asked.length) h += '<p class="small" style="margin-bottom:4px"><b>Questions I asked</b></p><ul class="small past-qs">' + asked.map(function (q) {
        return "<li>" + e(q.text) + (q.answer ? '<br><span class="soft">Answer: ' + e(q.answer) + "</span>" : "") + "</li>";
      }).join("") + "</ul>";
      if (!pv.said && !pv.next && !asked.length && !said.length) h += '<p class="small soft">Nothing written down for this visit.</p>';
      h += '<div class="row"><button class="btn ghost" data-pastvisit="' + e(pv.id) + '" aria-label="Edit the notes for ' + e(title) + '">Edit the notes</button></div></details>';
    });
    return h;
  }

  function checkItem(ok, text) {
    return "<li>" + (ok ? '<span class="ok" aria-label="Done">✓</span>' : '<span class="no" aria-label="Not yet">○</span>') + "<span>" + e(text) + "</span></li>";
  }

  function viewShow() {
    var v = currentVisit(), b = buildSummary(v);
    var qs = b.sum.questions;
    var h = '<div class="show-bar"><button class="btn primary" data-act="show-close">Done</button>' +
      '<div class="zoom-btns"><button class="btn" data-zoom="-1" aria-label="Smaller page"' + (ui.showZoom <= 0.8 ? " disabled" : "") + '>A−</button><button class="btn" data-zoom="1" aria-label="Bigger page"' + (ui.showZoom >= 1.8 ? " disabled" : "") + ">A+</button></div></div>" +
      '<p class="faint" style="margin:0 0 8px">Turn the screen toward your doctor, or read from it.</p>';
    if (qs.length) {
      h += '<div class="show-qs"><b>Your questions</b> <span class="faint">(tap one once you\'ve asked it)</span>' + qs.map(function (q) {
        return '<button class="q" data-asked="' + e(q.id) + '">☐ ' + e(q.text) + "</button>";
      }).join("") + "</div>";
    }
    h += '<div class="paper show" style="zoom:' + ui.showZoom + '">' + S.html(b, summaryExtra(v, b)) + "</div>";
    return h;
  }

  // ---- ICE tab ----------------------------------------------------------------------------------------------
  function viewIce() {
    var card = I.get(data(), me()), h = head("ICE card", "ice");
    h += '<p class="soft small">In Case of Emergency: what someone helping you should know, and who to call.</p>';
    h += I.html(card);
    if (I.isEmpty(card)) h += '<p class="small soft">Fill in only what you want: allergies, medicines, conditions and who to call are the most useful. It also puts your allergies and medicines on the visit page.</p>';
    h += '<button class="btn' + (I.isEmpty(card) ? " primary big" : "") + '" data-act="ice-edit">' + (I.isEmpty(card) ? "Fill in the card" : "Edit the card") + "</button>";
    if (!I.isEmpty(card)) {
      h += "<h2>On the lock screen</h2>";
      h += '<p class="notice">Anyone who picks up your phone can read the lock screen. Only the lines you tick in the card show there. You choose.</p>';
      h += '<canvas id="lock-preview" class="lock-preview" width="1080" height="2340" aria-label="Lock screen picture preview"></canvas>';
      h += '<p class="faint" id="lock-fit"></p>';
      h += '<div class="row stack">' +
        (isAndroid() ? '<button class="btn primary big" data-act="lock-set">Set as my lock screen</button>' : "") +
        '<button class="btn big" data-act="lock-save">Save the picture</button></div>';
      h += '<p class="faint">' + (isAndroid() ? "Setting it changes only the lock screen, not your home screen. To undo it, pick another lock screen picture in your phone's settings." : "Save the picture, then set it as your lock screen in your phone's settings.") + "</p>";
    }
    h += '<div class="card small"><p style="margin-top:0"><b>Your phone has an emergency info screen too.</b> On most Android phones it\'s under Settings, then Safety and emergency. Rescuers can open it from the lock screen without unlocking. ' +
      '<a class="tall" href="https://www.youtube.com/results?search_query=set+up+emergency+information+android+phone" target="_blank" rel="noopener noreferrer">Videos on how to set it up</a></p></div>';
    return h;
  }
  function lockSize() {
    var s = window.screen || {}, r = window.devicePixelRatio || 1;
    var w = Math.round((s.width || 412) * r), hgt = Math.round((s.height || 915) * r);
    if (w > hgt) { var t = w; w = hgt; hgt = t; }
    var scale = Math.min(1, 1440 / w);
    return { w: Math.max(720, Math.round(w * scale)), h: Math.max(1280, Math.round(hgt * scale)) };
  }
  function drawLockPreview() {
    var c = document.getElementById("lock-preview");
    if (!c) return;
    var sz = lockSize();
    c.width = sz.w;
    c.height = sz.h;
    var r = I.drawLockScreen(c, I.get(data(), me()));
    if (!drawLockPreview.fontsAsked && document.fonts && document.fonts.load) {
      // The picture is drawn in Inter (bundled in fonts/). A canvas can't wait for a font, so load its weights and draw again.
      drawLockPreview.fontsAsked = true;
      Promise.all(["500", "600", "700"].map(function (w) { return document.fonts.load(w + " 16px Inter"); })).then(drawLockPreview, function () {});
    }
    var fit = document.getElementById("lock-fit");
    if (fit) fit.textContent = r.shown < r.total ? "Only the first " + r.shown + " of " + r.total + " lines fit. Untick some in the card, or shorten them." : "";
  }
  function lockPng() {
    var c = document.createElement("canvas"), sz = lockSize();
    c.width = sz.w;
    c.height = sz.h;
    I.drawLockScreen(c, I.get(data(), me()));
    return c.toDataURL("image/png");
  }

  // ---- More tab ---------------------------------------------------------------------------------------------
  var LEARN = [
    { label: "Getting ready for a doctor's appointment", q: "how to prepare for a doctor appointment" },
    { label: "Questions to ask your doctor", q: "questions to ask your doctor at an appointment" },
    { label: "Keeping a symptom diary", q: "how to keep a symptom diary" },
    { label: "Talking with your doctor about medicines", q: "questions to ask about a new medication" },
    { label: "Setting up emergency info on an Android phone", q: "set up emergency information android phone" },
  ];
  function viewMore() {
    var s = data().settings, h = head("More", "backup");
    h += '<h2>My medicines</h2><div class="card"><p class="small" style="margin-top:0">Medicines you take regularly. They show as one-tap buttons when you log a medicine, and on the summary.</p>';
    var meds = L.medsFor(data(), me());
    h += meds.length ? '<ul class="plain">' + meds.map(function (m) {
      return '<li class="spread"><span>' + e(m.name) + (m.dose ? ' <span class="faint">' + e(m.dose) + "</span>" : "") + '</span><button class="link" data-stopmed="' + e(m.id) + '">Stopped taking it</button></li>';
    }).join("") + "</ul>" : '<p class="soft small">None yet.</p>';
    h += '<button class="btn" data-act="med-add">Add a medicine</button></div>';

    h += '<h2>Look</h2><div class="card"><p class="small" style="margin-top:0">Text size</p>' + choiceChips("Text size", SIZES, s.textSize || "normal") +
      '<p class="small">Light or dark</p>' + choiceChips("Light or dark", THEMES, s.theme || "dark") + "</div>";

    h += '<h2>Help</h2><div class="card">' + helpList("") +
      '<div class="row" style="margin-top:8px"><button class="btn ghost" data-act="welcome-again">Show the welcome again</button><button class="btn ghost" data-act="report-bug">Report a bug</button></div></div>';

    var gs = G() ? G().status() : null;
    if (gs) {
      h += '<h2>Delete protection</h2><div class="card" id="guard-card"><p class="small" style="margin-top:0">An optional PIN before anything is deleted, and Recently deleted keeps what you delete for 30 days, on this phone only.</p>' +
        '<p class="small faint">' + (gs.pin ? "Delete PIN is on." : "Delete PIN is off.") + " " + (gs.kept ? U.plural(gs.kept, "thing") + " in Recently deleted." : "Nothing in Recently deleted.") + "</p>" +
        '<div class="row"><button class="btn" data-act="guard-settings">Delete protection</button><button class="btn ghost" data-act="guard-trash">Recently deleted</button></div></div>';
    }

    var undos = store.undoList();
    if (undos.length) {
      h += '<h2>Bring back what was deleted</h2><div class="card" id="undo-card"><p class="small" style="margin-top:0">A copy of what was deleted is kept on this phone only, for 30 days, so it can be brought back. It isn\'t in backups.</p><ul class="plain">' +
        undos.map(function (x, i) {
          return '<li class="spread"><span>' + e(x.label) + ' <span class="faint">' + e(U.fmtDay(x.at)) + '</span></span><button class="btn" data-undo="' + i + '">Bring it back</button></li>';
        }).join("") + "</ul>" +
        '<div class="row" style="margin-top:8px"><button class="btn ghost" data-act="undo-clear">Clear the undo copy</button></div>' + flashHtml("undo") + "</div>";
    }

    var hasData = data().entries.length > 0;
    h += '<h2>Backup</h2><div class="card"><p class="small" style="margin-top:0">Your log, visits and ICE card live only on this phone. Save a backup now and then and keep it somewhere safe. The backup holds health notes, so treat it like a medical record.</p>' +
      (hasData ? '<p class="small' + (!s.lastBackup || U.dayKey(U.addDays(new Date(), -30)) > U.dayKey(s.lastBackup) ? " notice" : " faint") + '">' +
        (s.lastBackup ? "Last backup " + e(U.fmtDay(s.lastBackup)) + "." : "No backup saved yet.") + "</p>" : "") +
      '<div class="row"><button class="btn" data-act="export">Save a backup</button><button class="btn ghost" data-act="import">Restore from a backup</button></div>' +
      '<input type="file" id="f-import" accept="application/json,.json" style="display:none" />' + flashHtml("backup") + "</div>";

    h += '<h2>Learn</h2><div class="card"><ul class="plain links">' + LEARN.map(function (l) {
      return '<li><a href="https://www.youtube.com/results?search_query=' + encodeURIComponent(l.q).replace(/%20/g, "+") + '" target="_blank" rel="noopener noreferrer">' + e(l.label) + "</a></li>";
    }).join("") + '</ul><p class="faint">These open YouTube search results in your browser.</p></div>';

    h += '<h2>Give back</h2><div class="card small">' +
      "<p style=\"margin-top:0\">We have all had times in our life that we have struggled and have barely gotten by. It is with the support of our friends and our community that we succeed every day.</p>" +
      "<p>Not everyone can afford drastic acts of charity. But if you can afford $1 a month, I would invite you to join me in giving to the Dollar Donation Club, where collectively everyone giving $1 can change the world. Every month they mega donate to projects and you get a monthly update on what we have achieved together.</p>" +
      '<a class="btn" href="https://dollardonationclub.com/" target="_blank" rel="noopener noreferrer">Visit Dollar Donation Club</a></div>';

    h += '<h2>About</h2><div class="card small">' +
      '<p style="margin-top:0">' + APP + " " + VERSION + " is a free Victis app. No account, no ads, no tracking.</p>" +
      "<p>Your log, your visits and your ICE card stay on this phone. Your report is written on the phone, in plain code, from your answers and your log. Nothing from it is sent anywhere.</p>" +
      "<p>The internet permission is optional and is only ever used to send a bug report you write. Nothing else in the app goes online, and your data stays on your phone. Report a bug, under Help, sends your words, the app version and the Android version to the Victis bug intake (bugs.victis.systems), only when you tap Send. A report written with no connection waits on the phone and goes when it's back online.</p>" +
      "<p>Questions about privacy: victis.systems@gmail.com</p>" +
      "<p>After Delete everything, a copy stays on this phone only for 30 days so it can be brought back from More. You can clear it there.</p>" +
      "<p>Delete protection: an optional PIN before anything is deleted, and Recently deleted keeps what you delete for 30 days, on this phone only.</p>" +
      "<p>This app records what you note. It isn't a diagnosis and it doesn't give medical advice. In an emergency, call your local emergency number.</p>" +
      '<p><a class="tall" href="https://github.com/victis-systems/victis-doctor-visit-life" target="_blank" rel="noopener noreferrer">Source code</a> (Apache-2.0)</p></div>';

    if (!isDevTab()) h += '<div style="margin-top:18px"><button class="btn danger" data-act="wipe">Delete everything in this app</button></div>';
    return h;
  }

  // ---- Sheets -----------------------------------------------------------------------------------------------
  function sheetTitle() {
    var k = ui.sheet && ui.sheet.kind;
    return { symptom: "Symptom", mood: "Mood", med: "Medicine", question: "Question", note: "Note", ice: "ICE card", "med-add": "Add a medicine", done: "The visit is done", past: "Notes from the visit", backup: "Save a backup", unlock: "Open a locked backup", help: "Help" }[k] || "";
  }
  function whenField(at) {
    return '<label for="s-at">When</label><input type="datetime-local" id="s-at" value="' + e(U.localInput(at || new Date())) + '" />';
  }
  function sheetButtons(saveLabel) {
    var ed = ui.sheet.entry;
    return flashHtml("sheet") + '<div class="row" style="margin-top:16px"><button class="btn primary" data-act="sheet-save">' + e(saveLabel || "Save") + '</button><button class="btn ghost" data-act="close-sheet-btn">Cancel</button>' +
      (ed ? '<button class="btn danger" data-act="sheet-delete">Delete</button>' : "") + "</div>";
  }
  var SEV_WORDS = ["None", "Mild", "Mild", "Mild", "Moderate", "Moderate", "Moderate", "Severe", "Severe", "Severe", "The worst I can imagine"];
  var MOOD_FACES = ["", "😣", "😕", "😐", "🙂", "😄"];
  function viewSheet() {
    var sh = ui.sheet, x = sh.entry || {};
    var h = '<div class="sheet-head"><h2 id="sheet-title" tabindex="-1">' + e(sheetTitle()) + '</h2><button class="x-btn" data-act="close-sheet-btn" aria-label="Close">✕</button></div>';
    if (sh.kind === "help") return h + '<div style="margin-top:8px">' + helpList(sh.topic) + "</div>" +
      '<div class="row" style="margin-top:12px"><button class="btn" data-act="close-sheet-btn">Close</button></div>';
    if (sh.kind === "symptom") {
      var known = L.knownSymptoms(data(), me()).slice(0, 10);
      h += '<label for="s-name">What is it?</label><input type="text" id="s-name" maxlength="80" value="' + e(x.name || "") + '" placeholder="For example, headache" />';
      if (known.length) h += '<p class="faint" style="margin:6px 0 0">Or pick one you\'ve logged before:</p><div class="chips" role="group" aria-label="Symptoms you\'ve logged before">' + known.map(function (n) { var on = n === (sh.name != null ? sh.name : x.name); return '<button class="chip' + (on ? " on" : "") + '" data-pickname="' + e(n) + '" aria-pressed="' + on + '">' + e(n) + "</button>"; }).join("") + "</div>";
      var sev = x.severity == null ? (sh.severity == null ? 5 : sh.severity) : x.severity;
      if (sh.severity != null) sev = sh.severity;
      h += '<label>How bad, 0 to 10 <span class="faint">(0 is none, 10 is the worst you can imagine)</span></label><div class="sev" role="group" aria-label="How bad">';
      for (var i = 0; i <= 10; i++) h += '<button class="chip' + (i === sev ? " on" : "") + '" data-sev="' + i + '" aria-pressed="' + (i === sev) + '">' + i + "</button>";
      h += '</div><p class="sev-word" aria-live="polite">' + sev + " out of 10: " + e(SEV_WORDS[sev]) + "</p>" + whenField(x.at) + '<label for="s-note">Note <span class="faint">(optional: what you were doing, what helped)</span></label><textarea id="s-note" rows="3" maxlength="1000">' + e(x.note || "") + "</textarea>";
      return h + sheetButtons();
    }
    if (sh.kind === "mood") {
      var mood = sh.mood || x.mood || 3;
      h += '<div class="moods" role="group" aria-label="Mood">' + [1, 2, 3, 4, 5].map(function (m) {
        return '<button class="chip mood' + (m === mood ? " on" : "") + '" data-mood="' + m + '" aria-pressed="' + (m === mood) + '" aria-label="' + e(L.MOODS[m]) + '"><span aria-hidden="true">' + MOOD_FACES[m] + " </span>" + e(L.MOODS[m]) + "</button>";
      }).join("") + "</div>" + whenField(x.at) +
        '<label for="s-note">Note <span class="faint">(optional)</span></label><textarea id="s-note" rows="3" maxlength="1000">' + e(x.note || "") + "</textarea>";
      return h + sheetButtons();
    }
    if (sh.kind === "med") {
      var meds = L.medsFor(data(), me());
      if (!sh.entry && meds.length) {
        h += '<p class="small soft">Tap one to log it now.</p><div class="medlist">' + meds.map(function (m) {
          return '<div class="spread medrow"><span>' + e(m.name) + (m.dose ? ' <span class="faint">' + e(m.dose) + "</span>" : "") + '</span><span class="row"><button class="btn primary" data-took="' + e(m.id) + '">Took it</button><button class="btn ghost" data-missed="' + e(m.id) + '">Missed</button></span></div>';
        }).join("") + '</div><h3>Or something else</h3>';
      }
      h += '<label for="s-name">Medicine</label><input type="text" id="s-name" maxlength="80" value="' + e(x.name || "") + '" placeholder="For example, ibuprofen" />' +
        '<label for="s-dose">Dose <span class="faint">(optional)</span></label><input type="text" id="s-dose" maxlength="60" value="' + e(x.dose || "") + '" placeholder="For example, 200 mg" />' +
        '<label class="switch"><input type="checkbox" id="s-missed"' + (x.missed ? " checked" : "") + " /> I missed this dose</label>" + whenField(x.at) +
        '<label for="s-note">Note <span class="faint">(optional: side effects, why you took it)</span></label><textarea id="s-note" rows="2" maxlength="1000">' + e(x.note || "") + "</textarea>" +
        (!sh.entry ? '<label class="switch"><input type="checkbox" id="s-keep" /> I take this regularly (add it to my medicines)</label>' : "");
      return h + sheetButtons();
    }
    if (sh.kind === "question") {
      if (!sh.entry) h += '<p class="small soft" style="margin-top:0">It goes on your visit page under My questions, and at the top when you show the page.</p>';
      h += '<label for="s-text">Your question for the doctor</label><textarea id="s-text" rows="4" maxlength="1000" placeholder="For example, could my new pills be why I\'m tired?">' + e(x.text || "") + "</textarea>";
      if (sh.entry) {
        h += '<label class="switch"><input type="checkbox" id="s-asked"' + (x.status === "asked" ? " checked" : "") + " /> I asked it</label>" +
          '<label for="s-answer">What the doctor said <span class="faint">(optional)</span></label><textarea id="s-answer" rows="3" maxlength="1000">' + e(x.answer || "") + "</textarea>";
      }
      return h + whenField(x.at) + sheetButtons();
    }
    if (sh.kind === "note") {
      h += '<label for="s-text">Note</label><textarea id="s-text" rows="5" maxlength="1000">' + e(x.text || "") + "</textarea>" + whenField(x.at);
      return h + sheetButtons();
    }
    if (sh.kind === "med-add") {
      h += '<label for="s-name">Medicine</label><input type="text" id="s-name" maxlength="80" />' +
        '<label for="s-dose">Dose and how often <span class="faint">(optional)</span></label><input type="text" id="s-dose" maxlength="60" placeholder="For example, 10 mg each morning" />';
      return h + sheetButtons("Add");
    }
    if (sh.kind === "ice") return h + iceForm();
    if (sh.kind === "done") return h + doneSheet();
    if (sh.kind === "backup") {
      h += '<p class="small" style="margin-top:0">The backup holds your health notes. Lock it with a password so nobody else can open it if the file gets shared or lost.</p>' +
        '<label for="b-pass">Password</label><input type="password" id="b-pass" autocomplete="new-password" maxlength="200" />' +
        '<label for="b-again">The same password again</label><input type="password" id="b-again" autocomplete="new-password" maxlength="200" />' +
        '<p class="faint">At least ' + K.MIN_LENGTH + ' characters. Write it down somewhere safe: if it\'s forgotten, the backup can\'t be opened, and nobody can reset it.</p>' +
        flashHtml("backup-sheet") +
        '<div class="row" style="margin-top:12px"><button class="btn primary" data-act="export-locked"' + (ui.busy.backup ? " disabled" : "") + ">" + (ui.busy.backup ? "Locking…" : "Save it locked") + "</button>" +
        '<button class="btn ghost" data-act="export-plain">Save without a password</button></div>';
      return h;
    }
    if (sh.kind === "unlock") {
      var pk = K.peek(ui.pendingRestore || "") || {};
      h += '<p class="small" style="margin-top:0">This backup is locked' + (pk.savedAt ? " (saved " + e(U.fmtDay(pk.savedAt)) + ")" : "") + ". Type the password it was saved with.</p>" +
        '<label for="u-pass">Password</label><input type="password" id="u-pass" autocomplete="current-password" maxlength="200" />' +
        (data().entries.length ? '<p class="faint">Opening it replaces what\'s on this phone now.</p>' : "") +
        flashHtml("unlock") +
        '<div class="row" style="margin-top:12px"><button class="btn primary" data-act="unlock-restore"' + (ui.busy.unlock ? " disabled" : "") + ">" + (ui.busy.unlock ? "Opening…" : "Open and restore") + '</button><button class="btn ghost" data-act="close-sheet-btn">Cancel</button></div>';
      return h;
    }
    if (sh.kind === "past") {
      var pv = visitById(sh.visitId) || {};
      h += '<label for="p-doctor">Who you saw</label><input type="text" id="p-doctor" maxlength="120" value="' + e(pv.doctor || "") + '" />' +
        '<label for="p-said">What the doctor said</label><textarea id="p-said" rows="4" maxlength="2000">' + e(pv.said || "") + "</textarea>" +
        '<label for="p-next">What happens next</label><textarea id="p-next" rows="3" maxlength="1000">' + e(pv.next || "") + "</textarea>";
      (pv.asked || []).forEach(function (q, i) {
        h += '<label for="p-a' + i + '">Answer to: ' + e(q.text) + '</label><textarea id="p-a' + i + '" rows="2" maxlength="1000">' + e(q.answer || "") + "</textarea>";
      });
      return h + '<div class="row" style="margin-top:12px"><button class="btn primary" data-act="past-save">Save</button><button class="btn ghost" data-act="close-sheet-btn">Cancel</button></div>';
    }
    return h;
  }

  function iceForm() {
    var c = I.get(data(), me()), h = '<p class="small soft">Fill in only what you want. Tick "Lock screen" for lines that may show on the lock-screen picture.</p>';
    I.FIELDS.forEach(function (f) {
      var long = f.max > 120;
      h += '<div class="icefield"><label for="i-' + f.key + '">' + e(f.label) + "</label>" +
        (long ? '<textarea id="i-' + f.key + '" data-ice="' + f.key + '" rows="2" maxlength="' + f.max + '">' + e(c[f.key] || "") + "</textarea>"
          : '<input type="text" id="i-' + f.key + '" data-ice="' + f.key + '" maxlength="' + f.max + '" value="' + e(c[f.key] || "") + '" />') +
        '<label class="switch small"><input type="checkbox" data-iceshow="' + f.key + '"' + (c.show[f.key] ? " checked" : "") + " /> Lock screen</label></div>";
      if (f.key === "meds" && L.medsFor(data(), me()).length) h += '<button class="link" data-act="ice-fillmeds">Fill in from my medicines</button>';
    });
    h += "<h3>Who to call</h3>";
    for (var i = 0; i < I.MAX_CONTACTS; i++) {
      var k = c.contacts[i] || {};
      h += '<div class="contact"><input type="text" data-contact="' + i + '" data-cf="name" maxlength="60" placeholder="Name" value="' + e(k.name || "") + '" aria-label="Contact ' + (i + 1) + ' name" />' +
        '<input type="text" data-contact="' + i + '" data-cf="relation" maxlength="40" placeholder="Who they are, like sister" value="' + e(k.relation || "") + '" aria-label="Contact ' + (i + 1) + ' relation" />' +
        '<input type="tel" data-contact="' + i + '" data-cf="phone" maxlength="30" placeholder="Phone" value="' + e(k.phone || "") + '" aria-label="Contact ' + (i + 1) + ' phone" /></div>';
    }
    h += '<label class="switch"><input type="checkbox" data-iceshow="contacts"' + (c.show.contacts ? " checked" : "") + " /> Show who to call on the lock screen</label>";
    return h + '<div class="row" style="margin-top:16px"><button class="btn primary" data-act="ice-save">Save</button><button class="btn ghost" data-act="close-sheet-btn">Cancel</button></div>';
  }

  function doneSheet() {
    var b = buildSummary(currentVisit()), qs = b.sum.questions;
    var h = qs.length ? '<p class="small">Tick what you asked. Add the answer if you want to remember it. Unticked questions carry over to next time.</p>' : '<p class="small">No open questions.</p>';
    qs.forEach(function (q) {
      h += '<div class="card"><label class="switch"><input type="checkbox" data-doneq="' + e(q.id) + '" /> ' + e(q.text) + "</label>" +
        '<textarea data-donea="' + e(q.id) + '" rows="2" maxlength="1000" placeholder="What the doctor said (optional)" aria-label="Answer"></textarea></div>';
    });
    h += '<label for="done-said">What the doctor said <span class="faint">(optional)</span></label><textarea id="done-said" rows="3" maxlength="2000" placeholder="For example, blood pressure is fine, try cutting back on coffee"></textarea>' +
      '<label for="done-next">What happens next <span class="faint">(optional)</span></label><textarea id="done-next" rows="2" maxlength="1000" placeholder="For example, blood test next week, come back in 3 months"></textarea>' +
      '<p class="faint">It stays on this phone, under Past visits on the Visit tab, and goes at the top of your next page.</p>';
    return h + '<div class="row" style="margin-top:12px"><button class="btn primary" data-act="done-save">Mark the visit done</button><button class="btn ghost" data-act="close-sheet-btn">Cancel</button></div>';
  }

  // ---- Actions ----------------------------------------------------------------------------------------------
  function val(id) { var el = document.getElementById(id); return el ? el.value : ""; }
  function checked(id) { var el = document.getElementById(id); return !!(el && el.checked); }
  function atValue() { var v = val("s-at"); var d = v ? new Date(v) : new Date(); return isNaN(d.getTime()) ? new Date() : d; }

  function openSheet(sheet) { hideToast(); ui.sheet = sheet; ui.flash = null; render(); var f = document.querySelector(".sheet input[type=text], .sheet textarea"); if (f && !sheet.entry && sheet.kind !== "med") f.focus(); }
  function closeSheet() { ui.sheet = null; render(); }

  function saveSheet() {
    var sh = ui.sheet, x = sh.entry, d = data();
    try {
      if (sh.kind === "med-add") {
        L.addMed(d, me(), val("s-name"), val("s-dose"));
        save();
        closeSheet();
        toast("Added to your medicines");
        return;
      }
      var entry = { kind: sh.kind, personId: me(), at: atValue().toISOString(), note: val("s-note") };
      if (sh.kind === "symptom") { entry.name = val("s-name"); entry.severity = sh.severity != null ? sh.severity : x ? x.severity : 5; }
      if (sh.kind === "mood") entry.mood = sh.mood || (x && x.mood) || 3;
      if (sh.kind === "med") {
        entry.name = val("s-name"); entry.dose = val("s-dose"); entry.missed = checked("s-missed");
        if (x && x.medId) entry.medId = x.medId;
      }
      if (sh.kind === "question" || sh.kind === "note") entry.text = val("s-text");
      if (sh.kind === "question") {
        entry.status = x ? (checked("s-asked") ? "asked" : "open") : "open";
        if (x) entry.answer = val("s-answer");
      }
      if (x) { entry.id = x.id; L.update(d, x.id, L.clean(entry)); }
      else {
        var c = L.add(d, entry);
        if (sh.kind === "med" && checked("s-keep")) { var m = L.addMed(d, me(), c.name, c.dose); c.medId = m.id; }
      }
      save();
      closeSheet();
      toast(x ? "Saved" : "Logged");
    } catch (err) {
      setFlash("sheet", "error", err.message);
      render();
    }
  }

  function logMed(medId, missed) {
    var m = data().meds.filter(function (y) { return y.id === medId; })[0];
    if (!m) return;
    var added = L.add(data(), { kind: "med", personId: me(), medId: m.id, name: m.name, dose: m.dose, missed: missed, at: new Date().toISOString() });
    save();
    closeSheet();
    toast((missed ? "Logged missed: " : "Logged: took ") + m.name, function () { L.remove(data(), added.id); });
  }

  function saveIce() {
    var card = { contacts: [], show: {} };
    document.querySelectorAll("[data-ice]").forEach(function (el) { card[el.getAttribute("data-ice")] = el.value; });
    document.querySelectorAll("[data-iceshow]").forEach(function (el) { card.show[el.getAttribute("data-iceshow")] = el.checked; });
    document.querySelectorAll("[data-contact]").forEach(function (el) {
      var i = +el.getAttribute("data-contact");
      card.contacts[i] = card.contacts[i] || {};
      card.contacts[i][el.getAttribute("data-cf")] = el.value;
    });
    I.set(data(), me(), card);
    save();
    closeSheet();
    toast("ICE card saved");
  }

  function printSummary() {
    var v = currentVisit(), b = buildSummary(v), doc = S.documentHtml(b, summaryExtra(v, b));
    var p = native("VictisPrint", "print", { html: doc, name: "Visit report " + U.dayKey(new Date()) });
    if (p) { p.catch(function (err) { toast("Couldn't open printing: " + (err && err.message || "unknown")); }); return; }
    var area = document.getElementById("print-area");
    area.innerHTML = '<style>' + S.CSS + "</style>" + S.html(b, summaryExtra(v, b));
    window.print();
  }

  function plainForCopy() {
    var v = currentVisit(), b = buildSummary(v);
    return S.plain(b, summaryExtra(v, b));
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { toast("Copied. Paste it into a message or your patient portal."); }, function () { fallbackCopy(text); });
    } else fallbackCopy(text);
  }
  function fallbackCopy(text) {
    var t = document.createElement("textarea");
    t.value = text;
    document.body.appendChild(t);
    t.select();
    try { document.execCommand("copy"); toast("Copied"); } catch (err) { toast("Couldn't copy on this phone."); }
    t.remove();
  }

  function questionText(id) {
    var q = data().entries.filter(function (x) { return x.id === id; })[0];
    return q ? q.text : "";
  }
  function visitById(id) { return data().visits.filter(function (v) { return v.id === id; })[0]; }
  function savePastVisit() {
    var pv = visitById(ui.sheet.visitId);
    if (!pv) return closeSheet();
    pv.doctor = val("p-doctor").trim().slice(0, 120);
    pv.said = val("p-said").trim().slice(0, 2000);
    pv.next = val("p-next").trim().slice(0, 1000);
    (pv.asked || []).forEach(function (q, i) {
      q.answer = val("p-a" + i).trim().slice(0, 1000);
      if (q.id && questionText(q.id)) L.update(data(), q.id, { answer: q.answer });
    });
    save();
    closeSheet();
    toast("Saved");
  }
  function markDone() {
    var v = currentVisit(), d = data(), asked = [];
    document.querySelectorAll("[data-doneq]").forEach(function (el) {
      var id = el.getAttribute("data-doneq");
      var ans = document.querySelector('[data-donea="' + id + '"]');
      var changes = {};
      if (el.checked) changes.status = "asked";
      if (ans && ans.value.trim()) changes.answer = ans.value.trim().slice(0, 1000);
      if (Object.keys(changes).length) L.update(d, id, changes);
      if (el.checked) asked.push({ id: id, text: questionText(id), answer: changes.answer || "" });
    });
    var today = U.dayKey(new Date());
    // Keep the report's answers as they were on the day, prefilled ones included, so Past visits can show them.
    v.form = R.clean(answersFor(v));
    v.hadLastVisit = !!lastDoneVisit();
    delete v.reason;
    v.asked = asked;
    v.said = val("done-said").trim().slice(0, 2000);
    v.next = val("done-next").trim().slice(0, 1000);
    v.done = true;
    v.doneOn = v.date && v.date <= today ? v.date : today;
    save();
    closeSheet();
    toast("Visit marked done. Your next summary starts from here.");
  }

  /** Renders again without losing what's typed in these fields (a re-render rebuilds the sheet). */
  function renderKeeping(ids) {
    var kept = ids.map(function (id) { return val(id); });
    render();
    ids.forEach(function (id, i) { var el = document.getElementById(id); if (el) el.value = kept[i]; });
  }
  function backupName() { return "doctor-visit-life-backup-" + U.dayKey(new Date()) + ".json"; }
  function backupSaved(locked) {
    data().settings.lastBackup = new Date().toISOString();
    save();
    ui.sheet = null;
    setFlash("backup", "ok", locked ? "Locked backup saved. Keep the password safe: it's the only way to open it." : "Backup saved without a password. Keep the file somewhere private.");
    render();
  }
  function exportBackup() {
    download(backupName(), "application/json", store.backupText(APP));
    backupSaved(false);
  }
  function exportLocked() {
    var pass = val("b-pass"), problem = K.checkPassword(pass, val("b-again"));
    if (problem) { setFlash("backup-sheet", "error", problem); renderKeeping(["b-pass", "b-again"]); return; }
    ui.busy.backup = true; renderKeeping(["b-pass", "b-again"]);
    K.lock(store.backupText(APP), pass, APP).then(function (text) {
      ui.busy.backup = false;
      download(backupName(), "application/json", text);
      backupSaved(true);
    }, function (err) {
      ui.busy.backup = false;
      setFlash("backup-sheet", "error", err.message);
      renderKeeping(["b-pass", "b-again"]);
    });
  }
  /** Puts a backup's data in place of what's on the phone, after asking when there's something to lose. */
  function restoreText(text, place) {
    store.restore(text, APP, true); // checks the file without changing anything
    if (data().entries.length && place !== "unlock" && !confirm("Restore this backup? It replaces your log, visits and ICE card on this phone with the ones in the file. What's here now is kept on this phone for 30 days, so you can bring it back from More.")) return false;
    var had = store.hasContent();
    // Restoring replaces what's here: the delete PIN first, and a copy in Recently deleted.
    guardDelete("what's on this phone now (the backup replaces it)", had ? "everything" : null, "What was here before restoring a backup", had ? copyOf(data()) : null, "Restore").then(function (gd) {
      if (!gd) return;
      try {
        if (had && !keepUndo("What was here before restoring a backup")) { unkeep(gd); return; }
        store.restore(text, APP);
        save();
        ui.sheet = null;
        ui.pendingRestore = null;
        setFlash("backup", "ok", "Restored.");
        render();
      } catch (err) {
        unkeep(gd);
        setFlash(place === "unlock" ? "unlock" : "backup", "error", err.message);
        render();
      }
    });
    return true;
  }
  function importBackup(file) {
    var r = new FileReader();
    r.onload = function () {
      var text = String(r.result);
      var input = document.getElementById("f-import");
      if (input) input.value = "";
      if (K.isLocked(text)) {
        var pk = K.peek(text);
        if (pk && pk.app && pk.app !== APP) { setFlash("backup", "error", "That backup is from " + pk.app + "."); render(); return; }
        ui.pendingRestore = text;
        openSheet({ kind: "unlock" });
        var f = document.getElementById("u-pass"); if (f) f.focus();
        return;
      }
      try { restoreText(text, "file"); } catch (err) { setFlash("backup", "error", err.message); render(); }
    };
    r.readAsText(file);
  }
  function unlockRestore() {
    var pass = val("u-pass");
    ui.busy.unlock = true; renderKeeping(["u-pass"]);
    K.unlock(ui.pendingRestore || "", pass).then(function (text) {
      ui.busy.unlock = false;
      try { restoreText(text, "unlock"); } catch (err) { setFlash("unlock", "error", err.message); render(); }
    }, function (err) {
      ui.busy.unlock = false;
      setFlash("unlock", "error", err.message);
      render();
      var up = document.getElementById("u-pass"); if (up) up.focus();
    });
  }

  // ---- Events -----------------------------------------------------------------------------------------------
  document.addEventListener("click", function (ev) {
    if (ev.target.closest("#toast") && !ev.target.closest("button")) { hideToast(); return; }
    var t = ev.target.closest("[data-act],[data-add],[data-edit],[data-tab],[data-range],[data-sev],[data-mood],[data-pickname],[data-took],[data-missed],[data-stopmed],[data-asked],[data-welcome],[data-look],[data-help],[data-filter],[data-zoom],[data-pastvisit],[data-prefill],[data-undo]");
    if (!t) return;
    var act = t.getAttribute("data-act");
    if (act === "close-sheet") { if (ev.target === t) closeSheet(); return; }
    if (act === "undo") { var u = toastUndo; hideToast(); if (u) { u(); save(); render(); toast("Undone"); } return; }
    if (t.hasAttribute("data-welcome")) {
      data().settings.welcomed = true;
      save();
      ui.tab = t.getAttribute("data-welcome") === "ice" ? "ice" : "log";
      render();
      window.scrollTo(0, 0);
      if (ui.tab === "ice") openSheet({ kind: "ice" });
      return;
    }
    if (t.hasAttribute("data-look")) {
      var parts = t.getAttribute("data-look").split(":"), st = data().settings;
      if (parts[0] === "Text size") st.textSize = parts[1]; else st.theme = parts[1];
      save();
      render();
      return;
    }
    if (t.hasAttribute("data-help")) { openSheet({ kind: "help", topic: t.getAttribute("data-help") }); return; }
    if (t.hasAttribute("data-filter")) { ui.logFilter = t.getAttribute("data-filter"); render(); return; }
    if (t.hasAttribute("data-zoom")) { ui.showZoom = Math.max(0.8, Math.min(1.8, Math.round((ui.showZoom + 0.2 * +t.getAttribute("data-zoom")) * 10) / 10)); render(); return; }
    if (t.hasAttribute("data-tab")) {
      hideToast();
      ui.tab = t.getAttribute("data-tab"); ui.flash = null; ui.sheet = null; render(); window.scrollTo(0, 0);
      var tt = document.getElementById("tab-title"); if (tt) tt.focus({ preventScroll: true });
      return;
    }
    if (t.hasAttribute("data-add")) { openSheet({ kind: t.getAttribute("data-add") }); return; }
    if (t.hasAttribute("data-edit")) {
      var x = data().entries.filter(function (y) { return y.id === t.getAttribute("data-edit"); })[0];
      if (x) openSheet({ kind: x.kind, entry: x, severity: x.severity, mood: x.mood });
      return;
    }
    if (t.hasAttribute("data-range")) { var v = currentVisit(); v.range = t.getAttribute("data-range"); save(); render(); return; }
    if (t.hasAttribute("data-sev")) { keepSheetInputs(); ui.sheet.severity = +t.getAttribute("data-sev"); renderSheetKeep(); return; }
    if (t.hasAttribute("data-mood")) { keepSheetInputs(); ui.sheet.mood = +t.getAttribute("data-mood"); renderSheetKeep(); return; }
    if (t.hasAttribute("data-pickname")) {
      document.getElementById("s-name").value = t.getAttribute("data-pickname");
      document.querySelectorAll("[data-pickname]").forEach(function (c) { var on = c === t; c.classList.toggle("on", on); c.setAttribute("aria-pressed", on); });
      return;
    }
    if (t.hasAttribute("data-took")) { logMed(t.getAttribute("data-took"), false); return; }
    if (t.hasAttribute("data-missed")) { logMed(t.getAttribute("data-missed"), true); return; }
    if (t.hasAttribute("data-stopmed")) {
      var m = data().meds.filter(function (y) { return y.id === t.getAttribute("data-stopmed"); })[0];
      if (m) { m.active = false; save(); render(); toast(m.name + " is off your medicines. Past entries stay.", function () { m.active = true; }); }
      return;
    }
    if (t.hasAttribute("data-prefill")) {
      // Back to what the log says for this blank.
      delete currentVisit().form[t.getAttribute("data-prefill")];
      save();
      render();
      return;
    }
    if (t.hasAttribute("data-undo")) {
      var uc = store.undoList()[+t.getAttribute("data-undo")];
      if (!uc) { render(); return; }
      if (!confirm("Bring back what was deleted: " + uc.label + " (" + U.fmtDay(uc.at) + ")?" +
        (store.hasContent() ? " What's in the app now is kept as an undo copy, so it isn't lost." : ""))) return;
      try { bringBack(uc.at); setFlash("undo", "ok", "Brought back."); render(); toast("Brought back"); } catch (err) { toast(err.message); }
      return;
    }
    if (t.hasAttribute("data-pastvisit")) { openSheet({ kind: "past", visitId: t.getAttribute("data-pastvisit") }); return; }
    if (t.hasAttribute("data-asked")) {
      var qid = t.getAttribute("data-asked");
      L.update(data(), qid, { status: "asked" }); save(); render();
      toast("Marked as asked", function () { L.update(data(), qid, { status: "open" }); });
      return;
    }

    switch (act) {
      case "close-sheet-btn": closeSheet(); break;
      case "sheet-save": saveSheet(); break;
      case "sheet-delete": {
        // No "are you sure": it can be undone for a few seconds instead. The delete PIN (when one is set) and a copy
        // in Recently deleted come first.
        var gone = ui.sheet.entry;
        guardDelete("this " + (ENTRY_WORDS[gone.kind] || "entry").toLowerCase(), "entry", entryLabel(gone), { entry: gone }).then(function (gd) {
          if (!gd) return;
          var at = data().entries.indexOf(gone);
          if (at < 0) { unkeep(gd); closeSheet(); return; }
          L.remove(data(), gone.id); save(); closeSheet();
          toast("Entry deleted", function () { data().entries.splice(Math.max(0, at), 0, gone); unkeep(gd); });
        });
        break;
      }
      case "welcome-again": data().settings.welcomed = false; save(); render(); window.scrollTo(0, 0); break;
      case "report-bug": if (window.VictisReportBug) window.VictisReportBug.open(); break;
      case "guard-settings": if (G()) G().openSettings().then(function () { if (ui.tab === "more" && !ui.sheet) render(); }); break;
      case "guard-trash": if (G()) G().openTrash().then(function () { if (ui.tab === "more" && !ui.sheet) render(); }); break;
      case "older": ui.logDays += 30; render(); break;
      case "show": ui.show = true; render(); window.scrollTo(0, 0); break;
      case "show-close": ui.show = false; render(); break;
      case "print": printSummary(); break;
      case "copy-text": copyText(plainForCopy()); break;
      case "save-page": {
        var cv = currentVisit();
        download("visit-report-" + U.dayKey(new Date()) + ".html", "text/html", S.documentHtml(buildSummary(cv), summaryExtra(cv)));
        break;
      }
      case "prep": hideToast(); prepGo(0); break;
      case "prep-next": prepGo((ui.prep || 0) + 1); break;
      case "prep-back": prepGo(Math.max(0, (ui.prep || 0) - 1)); break;
      case "prep-close": prepClose(); break;
      case "visit-done": openSheet({ kind: "done" }); break;
      case "done-save": markDone(); break;
      case "past-save": savePastVisit(); break;
      case "ice-edit": openSheet({ kind: "ice" }); break;
      case "ice-save": saveIce(); break;
      case "ice-fillmeds": {
        var box = document.getElementById("i-meds");
        if (box) box.value = L.medsFor(data(), me()).map(function (y) { return y.dose ? y.name + " " + y.dose : y.name; }).join(", ").slice(0, 300);
        break;
      }
      case "lock-save": {
        var png = lockPng();
        download("ice-lock-screen.png", "image/png", dataUrlBlob(png));
        break;
      }
      case "lock-set": {
        if (!confirm("Set this picture as your lock screen? Anyone who picks up your phone will be able to read it.")) break;
        var p = native("VictisLockScreen", "set", { png: lockPng().split(",")[1] });
        if (p) p.then(function () { toast("Lock screen set"); }, function (err) { toast("Couldn't set the lock screen: " + (err && err.message || "unknown")); });
        break;
      }
      case "med-add": openSheet({ kind: "med-add" }); break;
      case "export": openSheet({ kind: "backup" }); var bp = document.getElementById("b-pass"); if (bp) bp.focus(); break;
      case "export-locked": exportLocked(); break;
      case "export-plain": exportBackup(); break;
      case "unlock-restore": unlockRestore(); break;
      case "import": document.getElementById("f-import").click(); break;
      case "undo-clear":
        if (!confirm("Delete the undo copy from this phone? What was deleted can't be brought back after this.")) break;
        guardDelete("the undo copy").then(function (gd) {
          if (!gd) return;
          store.clearUndo();
          render();
          toast("Undo copy cleared");
        });
        break;
      case "wipe":
        if (isDevTab()) break; // never inside Victis Dev: every app there shares one storage
        if (confirm("Delete your whole log, your visits, your medicines and your ICE card from this phone? A copy is kept on this phone for 30 days, so you can bring it back from More, and you can clear it there.") && confirm("Are you sure?")) {
          var had = store.hasContent();
          guardDelete("everything in " + APP, had ? "everything" : null, "Everything in the app", copyOf(data())).then(function (gd) {
            if (!gd || isDevTab()) { unkeep(gd); return; }
            var old = data().settings, kept;
            try { kept = store.wipe("Everything in the app"); } catch (err) { unkeep(gd); toast(err.message); return; }
            // Keep how the app looks. Everything else is gone.
            ["theme", "textSize", "welcomed"].forEach(function (k) { if (old[k] != null) data().settings[k] = old[k]; });
            save();
            ui.tab = "log";
            render();
            if (kept) toast("Everything deleted", function () { try { bringBack(kept.at); unkeep(gd); } catch (err) { toast(err.message); } });
            else toast("Everything deleted");
          });
        }
        break;
    }
  });

  function dataUrlBlob(href) {
    var bin = atob(href.split(",")[1]), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: "image/png" });
  }

  // Keep what's typed in a sheet when it redraws (picking a severity or mood).
  var kept = {};
  function keepSheetInputs() {
    kept = {};
    document.querySelectorAll(".sheet input, .sheet textarea").forEach(function (el) { if (el.id) kept[el.id] = el.type === "checkbox" ? el.checked : el.value; });
  }
  function renderSheetKeep() {
    render();
    Object.keys(kept).forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      if (el.type === "checkbox") el.checked = kept[id]; else el.value = kept[id];
    });
  }

  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (t.hasAttribute("data-visit")) {
      currentVisit()[t.getAttribute("data-visit")] = t.value.slice(0, +t.getAttribute("maxlength") || 300);
      save();
      // Update the preview in place: a full redraw while typing would move the cursor or eat the next tap.
      var paper = document.querySelector("#app .paper");
      if (paper && t.type !== "date") paper.innerHTML = S.html(buildSummary(currentVisit()), summaryExtra(currentVisit()));
    }
    if (t.hasAttribute("data-form")) {
      var fv = currentVisit(), key = t.getAttribute("data-form");
      fv.form = fv.form || {};
      fv.form[key] = t.value.slice(0, 500);
      save();
      // Show the sentence it makes, without a redraw (that would move the cursor).
      var out = document.getElementById("prep-sentence"), step = R.STEPS[ui.prep || 0];
      if (out && step) {
        var a = answersFor(fv), ctx = { lastVisit: !!lastDoneVisit() };
        var lines = step.fields.map(function (k) { return R.sentence(k, a[k], ctx); }).filter(Boolean);
        out.innerHTML = lines.length ? e(lines.join(" ")) : '<span class="faint">nothing yet</span>';
      }
      var note = t.parentNode && t.nextElementSibling;
      if (note && note.classList && note.classList.contains("from-log")) note.hidden = true;
    }
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target;
    // Dates change what the summary covers, so redraw. Text fields already updated the preview as they were typed.
    if (t.hasAttribute("data-visit") && t.type === "date") { render(); return; }
    if (t.hasAttribute("data-visitbox")) { currentVisit()[t.getAttribute("data-visitbox")] = t.checked; save(); render(); return; }
    if (t.id === "f-import" && t.files && t.files[0]) importBackup(t.files[0]);
  });

  // Android back: close the top layer first.
  window.doctorVisitBack = function () {
    if (!document.getElementById("toast").hidden) hideToast();
    // The Report a bug screen sits on top of everything: Back closes it first (it closes on Escape).
    if (document.querySelector(".vrb-back")) { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); return true; }
    // So do the Delete protection sheets (the PIN, Recently deleted): Back closes the one on top.
    if (G() && G().back()) return true;
    if (ui.sheet) { closeSheet(); return true; }
    if (ui.show) { ui.show = false; render(); return true; }
    if (ui.prep != null) { if (ui.prep > 0) prepGo(ui.prep - 1); else prepClose(); return true; }
    if (ui.tab !== "log") { ui.tab = "log"; render(); return true; }
    return false;
  };
  window.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && !ev.defaultPrevented && (ui.sheet || ui.show || ui.prep != null)) window.doctorVisitBack(); });

  // The preview uses the same styles as the printed page, so what you see is what prints.
  var pageStyle = document.createElement("style");
  pageStyle.textContent = S.CSS;
  document.head.appendChild(pageStyle);

  // "Follow my phone" switches when the phone does.
  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: light)");
    if (mq.addEventListener) mq.addEventListener("change", applyLook); else if (mq.addListener) mq.addListener(applyLook);
  }

  // Write the tidied data back once, so anything older versions kept (like the old AI key) is gone from the phone.
  store.save();
  render();
  // Report a bug (More, under Help): sends only on Send; one written offline waits on the phone and goes when it's back online.
  if (window.VictisReportBug) window.VictisReportBug.init({ app: "victis-doctor-visit-life", name: APP, version: VERSION });
})();
