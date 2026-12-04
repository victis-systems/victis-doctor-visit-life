/*
 * Doctor Visit Life: the screens. Plain JavaScript, no build step, no libraries.
 *
 * Tabs: Log (symptoms, mood, medicines, questions, notes), Visit (the one-page summary, show it, print it, the
 * optional AI write-up), ICE card (emergency info and the lock-screen picture), More (AI blocks, backup, learn).
 * Everything lives on the phone in localStorage. The only network calls are the AI block's, after a tap that shows
 * exactly what will be sent.
 */
(function () {
  "use strict";
  var VC = window.VictisCare, U = VC.util, L = VC.log, S = VC.summary, I = VC.ice;
  var APP = "Doctor Visit Life";
  var VERSION = "1.0.0";
  var store = VC.store.createStore("victis-doctor-visit-life");
  var brain = VC.brain.create({ get settings() { return store.data.settings; } }, save);

  var ui = { tab: "log", sheet: null, show: false, flash: null, busy: {}, logDays: 14, lockPreview: null };

  function data() { return store.data; }
  function me() { return data().activePerson || "me"; }
  function save() {
    if (!store.save()) toast("Couldn't save on this phone. Is its storage full?");
  }
  var e = U.esc;

  // ---- Small helpers ----------------------------------------------------------------------------------------
  var toastTimer = null;
  function toast(text) {
    var t = document.getElementById("toast");
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3200);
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
    for (var i = d.visits.length - 1; i >= 0; i--) if (d.visits[i].personId === p && !d.visits[i].done) return d.visits[i];
    var v = { id: U.uid(), personId: p, date: "", doctor: "", reason: "", range: lastDoneVisit() ? "since" : "30", from: "", ai: "", aiAt: "", aiText: "", showAi: true, showName: true, done: false };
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
  function summaryExtra(v) {
    var card = I.get(data(), me());
    return {
      name: v.showName ? card.name : "",
      dob: v.showName ? card.dob : "",
      allergies: card.allergies, conditions: card.conditions,
      meds: L.medsFor(data(), me()),
      visitDate: v.date, doctor: v.doctor, reason: v.reason,
      ai: v.showAi && v.ai ? v.ai : "",
      app: APP,
    };
  }
  /** Exactly what the AI block sends: the plain summary of the log, the period and the reason in their words. */
  function aiInput(v) {
    var b = buildSummary(v);
    return { log: S.text(b), period: U.fmtRange(b.from, b.to, b.now), reason: v.reason || "" };
  }

  // ---- Render -----------------------------------------------------------------------------------------------
  function render() {
    var app = document.getElementById("app");
    if (ui.show) {
      app.innerHTML = viewShow();
      document.getElementById("nav").hidden = true;
    } else {
      document.getElementById("nav").hidden = false;
      app.innerHTML = ui.tab === "visit" ? viewVisit() : ui.tab === "ice" ? viewIce() : ui.tab === "more" ? viewMore() : viewLog();
    }
    document.querySelectorAll("#nav button").forEach(function (b) {
      var on = b.getAttribute("data-tab") === ui.tab;
      b.classList.toggle("on", on);
      b.setAttribute("aria-current", on ? "page" : "false");
    });
    var sh = document.getElementById("sheet");
    if (ui.sheet) {
      sh.innerHTML = '<div class="sheet-back" data-act="close-sheet"><div class="sheet" role="dialog" aria-modal="true" aria-label="' + e(sheetTitle()) + '">' + viewSheet() + "</div></div>";
      sh.hidden = false;
    } else {
      sh.innerHTML = "";
      sh.hidden = true;
    }
    if (ui.tab === "ice" && !ui.show) drawLockPreview();
  }

  // ---- Log tab ----------------------------------------------------------------------------------------------
  var ADD = [
    { kind: "symptom", label: "Symptom", icon: "🤒" },
    { kind: "mood", label: "Mood", icon: "🙂" },
    { kind: "med", label: "Medicine", icon: "💊" },
    { kind: "question", label: "Question", icon: "❓" },
    { kind: "note", label: "Note", icon: "📝" },
  ];
  function viewLog() {
    var d = data(), h = "<h1>Log</h1>";
    h += '<p class="soft small">Write it down when it happens, so you don\'t have to remember it at the visit.</p>';
    h += '<div class="add-grid">' + ADD.map(function (a) {
      return '<button class="add" data-add="' + a.kind + '"><span class="i" aria-hidden="true">' + a.icon + "</span>" + a.label + "</button>";
    }).join("") + "</div>";
    var from = U.dayKey(U.addDays(new Date(), -ui.logDays + 1));
    var list = d.entries.filter(function (x) { return x.personId === me() && U.dayKey(x.at) >= from; });
    var groups = L.byDay(list);
    if (!groups.length) {
      h += '<div class="card"><p class="soft" style="margin:0">Nothing logged in the last ' + ui.logDays + ' days. Tap a button above to start. Each entry takes a few seconds.</p></div>';
    }
    groups.forEach(function (g) {
      h += '<h3 class="day">' + e(U.fmtDay(g.day)) + "</h3>";
      g.entries.forEach(function (x) { h += entryRow(x); });
    });
    var older = d.entries.some(function (x) { return x.personId === me() && U.dayKey(x.at) < from; });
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
    return '<button class="entry k-' + x.kind + '" data-edit="' + e(x.id) + '"><span class="d">' + e(U.fmtTime(x.at)) + '</span><span class="t">' + e(t.t) + "</span>" +
      (t.s ? '<span class="x">' + e(t.s) + "</span>" : "") + "</button>";
  }

  // ---- Visit tab --------------------------------------------------------------------------------------------
  var RANGES = [{ id: "since", label: "Since my last visit" }, { id: "14", label: "2 weeks" }, { id: "30", label: "30 days" }, { id: "90", label: "90 days" }, { id: "custom", label: "From a date" }];
  function viewVisit() {
    var v = currentVisit(), last = lastDoneVisit(), b = buildSummary(v), h = "<h1>Your next visit</h1>";
    h += '<div class="card">' +
      '<label for="v-date" style="margin-top:0">Visit date</label><input type="date" id="v-date" data-visit="date" value="' + e(v.date) + '" />' +
      '<label for="v-doctor">Who you\'re seeing</label><input type="text" id="v-doctor" data-visit="doctor" maxlength="120" value="' + e(v.doctor) + '" placeholder="For example, Dr. Lee, or the skin clinic" />' +
      '<label for="v-reason">Why you\'re going, in your words</label><textarea id="v-reason" data-visit="reason" maxlength="300" rows="3" placeholder="For example, the headaches are back and the new pills make me tired">' + e(v.reason) + "</textarea>" +
      '<label>What the summary covers</label><div class="chips" role="group" aria-label="What the summary covers">' + RANGES.filter(function (r) { return r.id !== "since" || last; }).map(function (r) {
        var on = v.range === r.id;
        return '<button class="chip' + (on ? " on" : "") + '" data-range="' + r.id + '" aria-pressed="' + on + '">' + e(r.label) + "</button>";
      }).join("") + "</div>" +
      (v.range === "custom" ? '<label for="v-from">From</label><input type="date" id="v-from" data-visit="from" value="' + e(v.from) + '" />' : "") +
      '<p class="faint">' + e(U.fmtRange(b.from, b.to, b.now)) + ": " + U.plural(b.sum.days, "day") + " logged, " + U.plural(b.sum.entries, "entry", "entries") + ".</p>" +
      "</div>";

    h += '<div class="row stack"><button class="btn primary big" data-act="show">Show at the visit</button>' +
      '<button class="btn big" data-act="print">' + (isAndroid() ? "Print or save as PDF" : "Print") + "</button></div>";
    h += '<div class="row"><button class="btn ghost" data-act="copy-text">Copy as text</button><button class="btn ghost" data-act="save-page">Save the page as a file</button></div>';

    // The optional AI block.
    h += '<h2>Write it up with AI <span class="tag">AI blocks</span></h2><div class="card">';
    if (v.ai) {
      h += '<p class="small" style="margin-top:0">Written by AI from your log on ' + e(U.fmtDate(v.aiAt)) + ". Check it against your log; it can get things wrong.</p>" +
        '<div class="ai-text">' + e(v.ai) + "</div>" +
        '<label class="switch"><input type="checkbox" data-visitbox="showAi"' + (v.showAi ? " checked" : "") + " /> Put it on the summary page</label>" +
        (v.aiText !== aiInput(v).log ? '<p class="faint">You\'ve logged more since it was written.</p>' : "") +
        '<div class="row"><button class="btn" data-act="ai-confirm">Write it again</button><button class="btn ghost" data-act="ai-clear">Remove it</button></div>';
    } else {
      h += '<p class="small" style="margin-top:0">Turns your log into a short summary in your own words and suggests questions to ask. It doesn\'t diagnose or suggest treatment. You\'ll see exactly what gets sent first.</p>' +
        '<button class="btn" data-act="ai-confirm">See what gets sent</button>';
    }
    h += flashHtml("ai") + "</div>";

    h += "<h2>Preview</h2>";
    h += '<div class="paper">' + S.html(b, summaryExtra(v)) + "</div>";
    h += '<label class="switch"><input type="checkbox" data-visitbox="showName"' + (v.showName ? " checked" : "") + " /> Put my name and birth date on the page (from the ICE card)</label>";

    h += '<div class="card"><p style="margin-top:0"><b>After the visit</b></p><p class="small">Tick the questions you asked and note the answers. The next summary starts from the day after.</p>' +
      '<button class="btn" data-act="visit-done">The visit is done</button></div>';
    if (last) h += '<p class="faint">Last visit marked done on ' + e(U.fmtDay(last.doneOn)) + (last.doctor ? " with " + e(last.doctor) : "") + ".</p>";
    return h;
  }

  function viewShow() {
    var v = currentVisit(), b = buildSummary(v);
    var qs = b.sum.questions;
    var h = '<div class="show-bar"><button class="btn primary" data-act="show-close">Done</button><span class="faint">Turn the screen toward your doctor, or read from it.</span></div>';
    if (qs.length) {
      h += '<div class="show-qs"><b>Your questions</b> <span class="faint">(tap one once you\'ve asked it)</span>' + qs.map(function (q) {
        return '<button class="q" data-asked="' + e(q.id) + '">☐ ' + e(q.text) + "</button>";
      }).join("") + "</div>";
    }
    h += '<div class="paper show">' + S.html(b, summaryExtra(v)) + "</div>";
    return h;
  }

  // ---- ICE tab ----------------------------------------------------------------------------------------------
  function viewIce() {
    var card = I.get(data(), me()), h = "<h1>ICE card</h1>";
    h += '<p class="soft small">In Case of Emergency: what someone helping you should know, and who to call.</p>';
    h += I.html(card);
    h += '<button class="btn" data-act="ice-edit">' + (I.isEmpty(card) ? "Fill in the card" : "Edit the card") + "</button>";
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
      '<a href="https://www.youtube.com/results?search_query=set+up+emergency+information+android+phone" target="_blank" rel="noopener noreferrer">Videos on how to set it up</a></p></div>';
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
    var s = data().settings, h = "<h1>More</h1>";
    h += '<h2>My medicines</h2><div class="card"><p class="small" style="margin-top:0">Medicines you take regularly. They show as one-tap buttons when you log a medicine, and on the summary.</p>';
    var meds = L.medsFor(data(), me());
    h += meds.length ? '<ul class="plain">' + meds.map(function (m) {
      return '<li class="spread"><span>' + e(m.name) + (m.dose ? ' <span class="faint">' + e(m.dose) + "</span>" : "") + '</span><button class="link" data-stopmed="' + e(m.id) + '">Stopped taking it</button></li>';
    }).join("") + "</ul>" : '<p class="soft small">None yet.</p>';
    h += '<button class="btn" data-act="med-add">Add a medicine</button></div>';

    h += '<h2>AI blocks</h2><div class="card">' +
      '<p class="small" style="margin-top:0">Everything in this app works without the internet. The one paid part is the AI write-up on the Visit tab, which uses AI blocks.</p>' +
      (typeof s.balance === "number" ? "<p><b>AI balance " + e(VC.brain.creditsText(s.balance)) + "</b></p>" : '<p class="soft small">No AI blocks added yet.</p>') +
      '<label for="f-code">Add a block code</label>' +
      '<div class="row"><input type="text" id="f-code" autocomplete="off" autocapitalize="characters" placeholder="VB-XXXX-XXXX-XXXX-XXXX" style="flex:1;min-width:200px" />' +
      '<button class="btn primary" data-act="redeem"' + (ui.busy.redeem ? " disabled" : "") + ">" + (ui.busy.redeem ? "Adding…" : "Add") + "</button></div>" +
      (s.aiKey ? '<div class="row" style="margin-top:8px"><button class="btn ghost" data-act="balance">Check balance</button></div>' : "") +
      flashHtml("blocks") + "</div>";

    h += '<h2>Backup</h2><div class="card"><p class="small" style="margin-top:0">Your log, visits and ICE card live only on this phone. Save a backup now and then and keep it somewhere safe. The backup holds health notes, so treat it like a medical record.</p>' +
      '<div class="row"><button class="btn" data-act="export">Save a backup</button><button class="btn ghost" data-act="import">Restore from a backup</button></div>' +
      '<input type="file" id="f-import" accept="application/json,.json" style="display:none" />' + flashHtml("backup") + "</div>";

    h += '<h2>Learn</h2><div class="card"><ul class="plain">' + LEARN.map(function (l) {
      return '<li><a href="https://www.youtube.com/results?search_query=' + encodeURIComponent(l.q).replace(/%20/g, "+") + '" target="_blank" rel="noopener noreferrer">' + e(l.label) + "</a></li>";
    }).join("") + '</ul><p class="faint">These open YouTube search results in your browser.</p></div>';

    h += '<h2>Give back</h2><div class="card small">' +
      "<p style=\"margin-top:0\">We have all had times in our life that we have struggled and have barely gotten by. It is with the support of our friends and our community that we succeed every day.</p>" +
      "<p>Not everyone can afford drastic acts of charity. But if you can afford $1 a month, I would invite you to join me in giving to the Dollar Donation Club, where collectively everyone giving $1 can change the world. Every month they mega donate to projects and you get a monthly update on what we have achieved together.</p>" +
      '<a class="btn" href="https://dollardonationclub.com/" target="_blank" rel="noopener noreferrer">Visit Dollar Donation Club</a></div>';

    h += '<h2>About</h2><div class="card small">' +
      '<p style="margin-top:0">' + APP + " " + VERSION + " is a free Victis app. No account, no ads, no tracking.</p>" +
      "<p>Your log, your visits and your ICE card stay on this phone. Nothing is sent anywhere unless you tap the AI write-up and then Send. That sends only the summary of your log shown on that screen (no name, birth date, contacts or doctor) to the Victis AI server, which uses the Anthropic API to write the reply. It isn't stored there.</p>" +
      "<p>This app records what you note. It isn't a diagnosis and it doesn't give medical advice. In an emergency, call your local emergency number.</p>" +
      '<p><a href="https://github.com/victis-systems/victis-doctor-visit-life" target="_blank" rel="noopener noreferrer">Source code</a> (GPL-3.0)</p></div>';

    if (s.aiKey) h += '<div style="margin-top:18px"><button class="btn danger" data-act="forget-key">Remove my AI key from this phone and the server</button></div>';
    h += '<div style="margin-top:12px"><button class="btn danger" data-act="wipe">Delete everything in this app</button></div>';
    return h;
  }

  // ---- Sheets -----------------------------------------------------------------------------------------------
  function sheetTitle() {
    var k = ui.sheet && ui.sheet.kind;
    return { symptom: "Symptom", mood: "Mood", med: "Medicine", question: "Question", note: "Note", ice: "ICE card", "med-add": "Add a medicine", ai: "AI write-up", done: "The visit is done" }[k] || "";
  }
  function whenField(at) {
    return '<label for="s-at">When</label><input type="datetime-local" id="s-at" value="' + e(U.localInput(at || new Date())) + '" />';
  }
  function sheetButtons(saveLabel) {
    var ed = ui.sheet.entry;
    return '<div class="row" style="margin-top:16px"><button class="btn primary" data-act="sheet-save">' + e(saveLabel || "Save") + '</button><button class="btn ghost" data-act="close-sheet-btn">Cancel</button>' +
      (ed ? '<button class="btn danger" data-act="sheet-delete">Delete</button>' : "") + "</div>" + flashHtml("sheet");
  }
  function viewSheet() {
    var sh = ui.sheet, x = sh.entry || {}, h = "<h2 style=\"margin-top:0\">" + e(sheetTitle()) + "</h2>";
    if (sh.kind === "symptom") {
      var known = L.knownSymptoms(data(), me()).slice(0, 10);
      h += '<label for="s-name">What is it?</label><input type="text" id="s-name" maxlength="80" value="' + e(x.name || "") + '" placeholder="For example, headache" />';
      if (known.length) h += '<div class="chips">' + known.map(function (n) { return '<button class="chip" data-pickname="' + e(n) + '">' + e(n) + "</button>"; }).join("") + "</div>";
      var sev = x.severity == null ? (sh.severity == null ? 5 : sh.severity) : x.severity;
      if (sh.severity != null) sev = sh.severity;
      h += '<label>How bad, 0 to 10 <span class="faint">(0 is none, 10 is the worst you can imagine)</span></label><div class="sev" role="group" aria-label="How bad">';
      for (var i = 0; i <= 10; i++) h += '<button class="chip' + (i === sev ? " on" : "") + '" data-sev="' + i + '" aria-pressed="' + (i === sev) + '">' + i + "</button>";
      h += "</div>" + whenField(x.at) + '<label for="s-note">Note <span class="faint">(optional: what you were doing, what helped)</span></label><textarea id="s-note" rows="3" maxlength="1000">' + e(x.note || "") + "</textarea>";
      return h + sheetButtons();
    }
    if (sh.kind === "mood") {
      var mood = sh.mood || x.mood || 3;
      h += '<div class="moods" role="group" aria-label="Mood">' + [1, 2, 3, 4, 5].map(function (m) {
        return '<button class="chip mood' + (m === mood ? " on" : "") + '" data-mood="' + m + '" aria-pressed="' + (m === mood) + '">' + e(L.MOODS[m]) + "</button>";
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
    if (sh.kind === "ai") return h + aiSheet();
    if (sh.kind === "done") return h + doneSheet();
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

  function aiSheet() {
    var v = currentVisit(), input = aiInput(v), s = data().settings;
    var h = '<p class="small">This is everything that gets sent to the Victis AI server. Your name, birth date, contacts, doctor and ICE card are not sent. It comes back as a summary in your words and questions you could ask. It isn\'t stored on the server.</p>';
    h += '<pre class="sent">' + e("Period: " + input.period + (input.reason ? "\nMy reason for the visit: " + input.reason : "") + "\n\n" + input.log) + "</pre>";
    if (input.reason) h += '<p class="faint">Don\'t want your reason sent? Clear it on the Visit tab first.</p>';
    h += '<p class="small">It uses AI blocks: usually a few thousand credits. ' + (typeof s.balance === "number" ? "You have " + e(VC.brain.creditsText(s.balance)) + "." : "Add a block code on the More tab first.") + "</p>";
    h += '<div class="row" style="margin-top:12px"><button class="btn primary" data-act="ai-send"' + (ui.busy.ai ? " disabled" : "") + ">" + (ui.busy.ai ? "Writing…" : "Send") + '</button><button class="btn ghost" data-act="close-sheet-btn">Cancel</button></div>';
    return h + flashHtml("ai-sheet");
  }

  function doneSheet() {
    var b = buildSummary(currentVisit()), qs = b.sum.questions;
    var h = qs.length ? '<p class="small">Tick what you asked. Add the answer if you want to remember it. Unticked questions carry over to next time.</p>' : '<p class="small">No open questions.</p>';
    qs.forEach(function (q) {
      h += '<div class="card"><label class="switch"><input type="checkbox" data-doneq="' + e(q.id) + '" /> ' + e(q.text) + "</label>" +
        '<textarea data-donea="' + e(q.id) + '" rows="2" maxlength="1000" placeholder="What the doctor said (optional)" aria-label="Answer"></textarea></div>';
    });
    return h + '<div class="row" style="margin-top:12px"><button class="btn primary" data-act="done-save">Mark the visit done</button><button class="btn ghost" data-act="close-sheet-btn">Cancel</button></div>';
  }

  // ---- Actions ----------------------------------------------------------------------------------------------
  function val(id) { var el = document.getElementById(id); return el ? el.value : ""; }
  function checked(id) { var el = document.getElementById(id); return !!(el && el.checked); }
  function atValue() { var v = val("s-at"); var d = v ? new Date(v) : new Date(); return isNaN(d.getTime()) ? new Date() : d; }

  function openSheet(sheet) { ui.sheet = sheet; ui.flash = null; render(); var f = document.querySelector(".sheet input[type=text], .sheet textarea"); if (f && !sheet.entry && sheet.kind !== "med" && sheet.kind !== "ai") f.focus(); }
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
    L.add(data(), { kind: "med", personId: me(), medId: m.id, name: m.name, dose: m.dose, missed: missed, at: new Date().toISOString() });
    save();
    closeSheet();
    toast((missed ? "Missed " : "Took ") + m.name);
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
    var v = currentVisit(), b = buildSummary(v), doc = S.documentHtml(b, summaryExtra(v));
    var p = native("VictisPrint", "print", { html: doc, name: "Visit summary " + U.dayKey(new Date()) });
    if (p) { p.catch(function (err) { toast("Couldn't open printing: " + (err && err.message || "unknown")); }); return; }
    var area = document.getElementById("print-area");
    area.innerHTML = '<style>' + S.CSS + "</style>" + S.html(b, summaryExtra(v));
    window.print();
  }

  function plainForCopy() {
    var v = currentVisit(), b = buildSummary(v), x = summaryExtra(v), out = ["Visit summary"];
    if (x.name) out.push(x.name + (x.dob ? ", born " + x.dob : ""));
    if (v.date) out.push("Visit: " + U.fmtDay(v.date));
    if (v.reason) out.push("Why I'm here: " + v.reason);
    if (x.ai) out.push("", "Summary (written by AI from my log):", x.ai);
    out.push("", S.text(b));
    if (x.meds.length) out.push("I take: " + x.meds.map(function (m) { return m.dose ? m.name + " " + m.dose : m.name; }).join("; "));
    if (x.allergies) out.push("Allergies: " + x.allergies);
    return out.join("\n");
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

  function sendAi() {
    var v = currentVisit(), input = aiInput(v);
    ui.busy.ai = true;
    ui.flash = null;
    render();
    brain.ask("visit.summary", input).then(function (r) {
      ui.busy.ai = false;
      if (r.ok && r.reply) {
        v.ai = r.reply.slice(0, 4000);
        v.aiAt = new Date().toISOString();
        v.aiText = input.log;
        v.showAi = true;
        save();
        ui.sheet = null;
        setFlash("ai", "ok", "Done. It's on the summary page; check it against your log.");
      } else {
        setFlash("ai-sheet", "error", r.reply || "The AI didn't come back with a summary. You weren't charged.");
      }
      render();
    }, function (err) {
      ui.busy.ai = false;
      setFlash("ai-sheet", "error", err.outOfCredits ? "You're out of AI credits. Add a block code on the More tab. Everything else in the app keeps working." : err.message);
      render();
    });
  }

  function markDone() {
    var v = currentVisit(), d = data();
    document.querySelectorAll("[data-doneq]").forEach(function (el) {
      var id = el.getAttribute("data-doneq");
      var ans = document.querySelector('[data-donea="' + id + '"]');
      var changes = {};
      if (el.checked) changes.status = "asked";
      if (ans && ans.value.trim()) changes.answer = ans.value.trim().slice(0, 1000);
      if (Object.keys(changes).length) L.update(d, id, changes);
    });
    var today = U.dayKey(new Date());
    v.done = true;
    v.doneOn = v.date && v.date <= today ? v.date : today;
    save();
    closeSheet();
    toast("Visit marked done. Your next summary starts from here.");
  }

  function exportBackup() {
    download("doctor-visit-life-backup-" + U.dayKey(new Date()) + ".json", "application/json", store.backupText(APP, false));
    setFlash("backup", "ok", "Backup saved. Your AI key isn't in it, so a shared copy can't spend your blocks.");
    render();
  }
  function importBackup(file) {
    var r = new FileReader();
    r.onload = function () {
      try {
        store.restore(String(r.result), APP);
        save();
        setFlash("backup", "ok", "Restored.");
      } catch (err) {
        setFlash("backup", "error", err.message);
      }
      render();
    };
    r.readAsText(file);
  }

  // ---- Events -----------------------------------------------------------------------------------------------
  document.addEventListener("click", function (ev) {
    var t = ev.target.closest("[data-act],[data-add],[data-edit],[data-tab],[data-range],[data-sev],[data-mood],[data-pickname],[data-took],[data-missed],[data-stopmed],[data-asked]");
    if (!t) return;
    var act = t.getAttribute("data-act");
    if (act === "close-sheet") { if (ev.target === t) closeSheet(); return; }
    if (t.hasAttribute("data-tab")) { ui.tab = t.getAttribute("data-tab"); ui.flash = null; render(); window.scrollTo(0, 0); return; }
    if (t.hasAttribute("data-add")) { openSheet({ kind: t.getAttribute("data-add") }); return; }
    if (t.hasAttribute("data-edit")) {
      var x = data().entries.filter(function (y) { return y.id === t.getAttribute("data-edit"); })[0];
      if (x) openSheet({ kind: x.kind, entry: x, severity: x.severity, mood: x.mood });
      return;
    }
    if (t.hasAttribute("data-range")) { var v = currentVisit(); v.range = t.getAttribute("data-range"); save(); render(); return; }
    if (t.hasAttribute("data-sev")) { keepSheetInputs(); ui.sheet.severity = +t.getAttribute("data-sev"); renderSheetKeep(); return; }
    if (t.hasAttribute("data-mood")) { keepSheetInputs(); ui.sheet.mood = +t.getAttribute("data-mood"); renderSheetKeep(); return; }
    if (t.hasAttribute("data-pickname")) { document.getElementById("s-name").value = t.getAttribute("data-pickname"); return; }
    if (t.hasAttribute("data-took")) { logMed(t.getAttribute("data-took"), false); return; }
    if (t.hasAttribute("data-missed")) { logMed(t.getAttribute("data-missed"), true); return; }
    if (t.hasAttribute("data-stopmed")) {
      var m = data().meds.filter(function (y) { return y.id === t.getAttribute("data-stopmed"); })[0];
      if (m && confirm("Take " + m.name + " off your medicines? Past log entries stay.")) { m.active = false; save(); render(); }
      return;
    }
    if (t.hasAttribute("data-asked")) { L.update(data(), t.getAttribute("data-asked"), { status: "asked" }); save(); render(); return; }

    switch (act) {
      case "close-sheet-btn": closeSheet(); break;
      case "sheet-save": saveSheet(); break;
      case "sheet-delete":
        if (confirm("Delete this entry?")) { L.remove(data(), ui.sheet.entry.id); save(); closeSheet(); toast("Deleted"); }
        break;
      case "older": ui.logDays += 30; render(); break;
      case "show": ui.show = true; render(); window.scrollTo(0, 0); break;
      case "show-close": ui.show = false; render(); break;
      case "print": printSummary(); break;
      case "copy-text": copyText(plainForCopy()); break;
      case "save-page": {
        var cv = currentVisit();
        download("visit-summary-" + U.dayKey(new Date()) + ".html", "text/html", S.documentHtml(buildSummary(cv), summaryExtra(cv)));
        break;
      }
      case "ai-confirm": openSheet({ kind: "ai" }); break;
      case "ai-send": sendAi(); break;
      case "ai-clear": { var av = currentVisit(); av.ai = ""; av.aiAt = ""; av.aiText = ""; save(); render(); break; }
      case "visit-done": openSheet({ kind: "done" }); break;
      case "done-save": markDone(); break;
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
      case "redeem": {
        var code = val("f-code");
        ui.busy.redeem = true; render();
        brain.redeem(code).then(function (bal) {
          ui.busy.redeem = false; setFlash("blocks", "ok", "Added. AI balance " + VC.brain.creditsText(bal) + "."); render();
        }, function (err) { ui.busy.redeem = false; setFlash("blocks", "error", err.message); render(); });
        break;
      }
      case "balance":
        brain.balance().then(function (bal) { setFlash("blocks", "ok", "AI balance " + VC.brain.creditsText(bal) + "."); render(); },
          function (err) { setFlash("blocks", "error", err.message); render(); });
        break;
      case "forget-key":
        if (!confirm("Remove your AI key? Any credits left on it are lost.")) break;
        brain.forget().then(function () { setFlash("blocks", "ok", "Your AI key is removed."); render(); }, function (err) { setFlash("blocks", "error", err.message); render(); });
        break;
      case "export": exportBackup(); break;
      case "import": document.getElementById("f-import").click(); break;
      case "wipe":
        if (confirm("Delete your whole log, your visits, your medicines and your ICE card from this phone? This can't be undone.") && confirm("Are you sure? Save a backup first if you might want it back.")) {
          var key = data().settings.aiKey, bal = data().settings.balance;
          store.wipe();
          data().settings.aiKey = key;
          data().settings.balance = bal;
          save();
          ui.tab = "log";
          render();
          toast("Deleted");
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
    if (ui.sheet) { closeSheet(); return true; }
    if (ui.show) { ui.show = false; render(); return true; }
    if (ui.tab !== "log") { ui.tab = "log"; render(); return true; }
    return false;
  };
  window.addEventListener("keydown", function (ev) { if (ev.key === "Escape" && (ui.sheet || ui.show)) window.doctorVisitBack(); });

  render();
})();
