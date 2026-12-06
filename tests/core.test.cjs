// Unit tests for the shared Victis Care core (js/core). Run with `npm test`. No network, no browser.
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const fs = require("node:fs");
for (const f of ["util", "store", "log", "summary", "report", "ice", "lock"]) require(path.join(__dirname, "..", "js", "core", f + ".js"));
const VC = globalThis.VictisCare;
const { util: U, store: St, log: L, summary: S, report: R, ice: I, lock: K } = VC;

function memStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
function at(day, hour) { return new Date(day + "T" + String(hour).padStart(2, "0") + ":00:00").toISOString(); }
function sample() {
  const d = St.blank();
  // Made-up log over two weeks: headaches getting worse, a missed dose, two questions.
  ["2026-11-21", "2026-11-23", "2026-11-25"].forEach((day, i) => L.add(d, { kind: "symptom", name: "Headache", severity: 3 + i, at: at(day, 9) }));
  ["2026-11-29", "2026-12-01", "2026-12-03"].forEach((day, i) => L.add(d, { kind: "symptom", name: "headache", severity: 6 + i, at: at(day, 9), note: i === 2 ? "after work" : "" }));
  L.add(d, { kind: "symptom", name: "Tired", severity: 4, at: at("2026-12-02", 15) });
  L.add(d, { kind: "mood", mood: 2, at: at("2026-12-01", 20) });
  L.add(d, { kind: "mood", mood: 4, at: at("2026-12-03", 20) });
  const m = L.addMed(d, "me", "Testamine", "10 mg");
  L.add(d, { kind: "med", medId: m.id, name: m.name, dose: m.dose, at: at("2026-12-01", 8) });
  L.add(d, { kind: "med", medId: m.id, name: m.name, dose: m.dose, missed: true, at: at("2026-12-02", 8) });
  L.add(d, { kind: "question", text: "Could the pills make me tired?", at: at("2026-11-10", 12) });
  L.add(d, { kind: "question", text: "Old one I asked", status: "asked", at: at("2026-11-10", 12) });
  L.add(d, { kind: "note", text: "Slept badly all week", at: at("2026-12-02", 7) });
  return d;
}

test("util: days, ranges and escaping", () => {
  assert.equal(U.dayKey(new Date(2026, 11, 4, 23, 30)), "2026-12-04");
  assert.equal(U.dayKey(U.addDays("2026-12-01", -1)), "2026-11-30");
  assert.equal(U.fmtRange("2026-11-06", "2026-12-04", new Date(2026, 11, 4)), "Nov 6 to Dec 4");
  assert.equal(U.esc('<b a="x">&'), "&lt;b a=&quot;x&quot;&gt;&amp;");
  assert.equal(U.median([3, 1, 2]), 2);
  assert.equal(U.median([1, 2]), 1.5);
  assert.equal(U.plural(1, "day"), "1 day");
  assert.equal(U.plural(2, "entry", "entries"), "2 entries");
});

test("log: clean refuses empty entries and clamps numbers", () => {
  assert.throws(() => L.clean({ kind: "symptom", name: " " }), /symptom/);
  assert.throws(() => L.clean({ kind: "question", text: "" }), /question/);
  assert.throws(() => L.clean({ kind: "weird" }), /Unknown/);
  assert.equal(L.clean({ kind: "symptom", name: "Pain", severity: 42 }).severity, 10);
  assert.equal(L.clean({ kind: "mood", mood: -3 }).mood, 1);
  assert.equal(L.clean({ kind: "question", text: "Q", status: "nope" }).status, "open");
});

test("log: summarize groups symptoms by name and finds the trend", () => {
  const s = L.summarize(sample(), "me", "2026-11-21", "2026-12-04");
  const h = s.symptoms[0];
  assert.equal(h.name.toLowerCase(), "headache");
  assert.equal(h.count, 6);
  assert.equal(h.worst, 8);
  assert.equal(h.trend, "worse");
  assert.equal(s.mood.count, 2);
  assert.deepEqual(s.mood.lowDays, ["2026-12-01"]);
  assert.equal(s.meds[0].taken, 1);
  assert.equal(s.meds[0].missed, 1);
  // Open questions carry over from before the period; asked ones don't.
  assert.deepEqual(s.questions.map((q) => q.text), ["Could the pills make me tired?"]);
  assert.equal(s.notes.length, 1);
});

test("log: another person's entries stay out (Caregiver Life reuse)", () => {
  const d = sample();
  d.people.push({ id: "mom", name: "Mom" });
  L.add(d, { kind: "symptom", personId: "mom", name: "Dizzy", severity: 7, at: at("2026-12-02", 10) });
  const mine = L.summarize(d, "me", "2026-11-21", "2026-12-04");
  assert.ok(!mine.symptoms.some((x) => x.name === "Dizzy"));
  const hers = L.summarize(d, "mom", "2026-11-21", "2026-12-04");
  assert.deepEqual(hers.symptoms.map((x) => x.name), ["Dizzy"]);
});

test("summary: the plain text holds the log and nothing that names the person", () => {
  const d = sample();
  I.set(d, "me", { name: "Pat Example", dob: "Jan 1, 1980", contacts: [{ name: "Sam", phone: "555-0100" }] });
  const b = S.build(d, "me", { from: "2026-11-21", to: "2026-12-04", now: new Date(2026, 11, 4) });
  const t = S.text(b);
  assert.match(t, /Headache: logged 6 times on 6 days; usually 5\.5\/10, worst 8\/10 on Dec 3; worse in the second half\./);
  assert.match(t, /Testamine 10 mg: taken 1 time; missed 1 time \(Dec 2\)\./);
  assert.match(t, /Could the pills make me tired\?/);
  assert.doesNotMatch(t, /Pat|1980|Sam|555/);
});

test("summary: the page escapes what was typed", () => {
  const d = St.blank();
  L.add(d, { kind: "note", text: "<script>alert(1)</script>", at: at("2026-12-03", 9) });
  const b = S.build(d, "me", { from: "2026-12-01", to: "2026-12-04", now: new Date(2026, 11, 4) });
  const h = S.html(b, { name: "<img src=x>", words: [["I'm here about a & b."]] });
  assert.doesNotMatch(h, /<script>|<img/);
  assert.match(h, /a &amp; b/);
  assert.match(S.documentHtml(b, {}), /^<!doctype html>/);
});

test("store: saves, backs up and restores", () => {
  const mem = memStorage();
  const s1 = St.createStore("k", mem);
  L.add(s1.data, { kind: "note", text: "hello", at: at("2026-12-01", 9) });
  s1.save();
  const s2 = St.createStore("k", mem);
  assert.equal(s2.data.entries.length, 1);
  const backup = s2.backupText("Doctor Visit Life");
  const s3 = St.createStore("other", memStorage());
  s3.restore(backup, "Doctor Visit Life");
  assert.equal(s3.data.entries[0].text, "hello");
  assert.throws(() => s3.restore('{"kind":"victis-care-backup","app":"Payday Life","data":{}}', "Doctor Visit Life"), /Payday Life/);
  assert.throws(() => s3.restore("not json", "Doctor Visit Life"), /isn't a backup/);
});

test("store: old data and old backups with the AI write-up's fields load cleanly, and the key is dropped", () => {
  const old = {
    version: 1, people: [{ id: "me", name: "" }], activePerson: "me",
    entries: [{ id: "a1", personId: "me", kind: "note", text: "old note", at: at("2026-11-02", 9) }],
    meds: [], ice: {},
    visits: [
      { id: "v1", personId: "me", date: "2026-11-10", doctor: "Dr. Example", reason: "Old reason", range: "30", ai: "Old AI text", aiAt: "2026-11-09T10:00:00Z", aiText: "x", showAi: true, done: true, doneOn: "2026-11-10", said: "Rest" },
      { id: "v2", personId: "me", date: "", doctor: "", reason: "Back pain", range: "since", ai: "", showAi: true, done: false, form: "broken" },
    ],
    settings: { aiKey: "vk_made_up_key", balance: 1200, theme: "light" },
  };
  const mem = memStorage();
  mem.setItem("dv", JSON.stringify(old));
  const st = St.createStore("dv", mem);
  assert.equal(st.data.entries[0].text, "old note");
  assert.equal(st.data.settings.theme, "light");
  assert.ok(!("aiKey" in st.data.settings) && !("balance" in st.data.settings));
  for (const v of st.data.visits) for (const k of ["ai", "aiAt", "aiText", "showAi"]) assert.ok(!(k in v), k);
  assert.equal(st.data.visits[0].said, "Rest");
  assert.equal(st.data.visits[0].reason, "Old reason", "the visit's own words stay");
  assert.ok(!("form" in st.data.visits[1]), "a broken form is dropped, not crashed on");
  assert.doesNotMatch(st.backupText("Doctor Visit Life"), /vk_made_up_key|aiKey|Old AI text/);
  // An old backup file restores the same way.
  const st2 = St.createStore("dv2", memStorage());
  st2.restore(JSON.stringify({ app: "Doctor Visit Life", kind: "victis-care-backup", data: old }), "Doctor Visit Life");
  assert.ok(!("aiKey" in st2.data.settings));
  assert.equal(st2.data.visits.length, 2);
  // The old reason becomes the first answer of the new form, ready to edit.
  const d = st2.data, b = S.build(d, "me", { from: "2026-11-11", to: "2026-12-04", now: new Date(2026, 11, 4) });
  const pre = R.prefill(d, "me", b.sum, { from: b.from, to: b.to, now: b.now, reason: d.visits[1].reason });
  assert.equal(R.paragraphs(R.resolve(d.visits[1].form, pre))[0][0], "I'm here about back pain.");
});

test("ice: only ticked lines go on the lock screen", () => {
  const c = I.clean({ name: "Pat", dob: "1980", allergies: "Penicillin", contacts: [{ name: "Sam", relation: "brother", phone: "555" }], show: { allergies: false } });
  const lock = I.lines(c, true).map((l) => l.label);
  assert.ok(lock.includes("Name"));
  assert.ok(!lock.includes("Born")); // off by default
  assert.ok(!lock.includes("Allergies")); // turned off
  assert.ok(lock.includes("Call (brother)"));
  assert.equal(I.lines(c, false).length, 4);
  assert.ok(I.isEmpty(I.clean({})));
  assert.equal(I.clean({ contacts: [1, 2, 3, 4, 5].map((n) => ({ name: "c" + n })) }).contacts.length, 3);
});

test("summary page draws a chart for each symptom and shows last visit's notes", () => {
  const d = sample();
  const b = S.build(d, "me", { from: "2026-11-20", to: "2026-12-04", now: new Date(2026, 11, 4) });
  const head = b.sum.symptoms.find((x) => x.name.toLowerCase() === "headache");
  assert.equal(head.series.length, 6);
  assert.equal(head.series[0].day, "2026-11-21");
  assert.equal(head.series[5].max, 8);
  const page = S.html(b, { lastVisit: { date: "2026-11-15", doctor: "Dr. Lee", said: "Cut back on coffee", next: "Blood test" } });
  assert.match(page, /<svg class="vc-spark"/);
  assert.match(page, /aria-label="How bad each day it was logged: 3, 4, 5, 6, 7, 8 out of 10"/);
  assert.match(page, /Last visit/);
  assert.match(page, /Cut back on coffee/);
  assert.match(page, /Blood test/);
  assert.doesNotMatch(S.text(b), /coffee/, "what the log shows never carries the doctor's notes");
  assert.doesNotMatch(S.html(b, {}), /Last visit/);
});

test("a locked backup opens only with its password", async () => {
  const st = St.createStore("t-lock", memStorage());
  L.add(st.data, { kind: "note", text: "private note", at: new Date().toISOString() });
  const plain = st.backupText("Doctor Visit Life");
  assert.equal(K.checkPassword("abc"), "Use at least 6 characters.");
  assert.equal(K.checkPassword("abcdef", "abcdeg"), "The two passwords don't match.");
  assert.equal(K.checkPassword("abcdef", "abcdef"), "");
  await assert.rejects(K.lock(plain, "abc", "Doctor Visit Life"), /at least 6/);
  const locked = await K.lock(plain, "correct horse", "Doctor Visit Life");
  assert.ok(K.isLocked(locked));
  assert.ok(!K.isLocked(plain));
  assert.doesNotMatch(locked, /private note/);
  assert.equal(K.peek(locked).app, "Doctor Visit Life");
  await assert.rejects(K.unlock(locked, "wrong password"), /doesn't open this backup/);
  const back = await K.unlock(locked, "correct horse");
  assert.equal(back, plain);
  const st2 = St.createStore("t-lock2", memStorage());
  st2.restore(back, "Doctor Visit Life");
  assert.equal(st2.data.entries[0].text, "private note");
  const tampered = JSON.parse(locked); tampered.data = tampered.data.slice(0, -4) + "AAAA";
  await assert.rejects(K.unlock(JSON.stringify(tampered), "correct horse"), /doesn't open/);
});

test("a plain date is that day wherever the phone is (no day-early dates west of London)", () => {
  assert.equal(U.dayKey("2026-12-04"), "2026-12-04");
  assert.equal(U.fmtDay("2026-12-04", new Date(2026, 11, 1)), "Fri, Dec 4");
  assert.equal(U.fmtRange("2026-11-20", "2026-12-04", new Date(2026, 11, 1)), "Nov 20 to Dec 4");
  assert.equal(U.dayKey(U.addDays("2026-12-31", 1)), "2027-01-01");
  const d = St.blank();
  L.add(d, { kind: "symptom", name: "Cough", severity: 4, at: new Date(2026, 11, 4, 23, 30).toISOString() });
  const b = S.build(d, "me", { from: "2026-12-01", to: "2026-12-04", now: new Date(2026, 11, 5) });
  assert.equal(b.sum.symptoms[0].series[0].day, "2026-12-04", "a late-evening entry stays on its own day");
  const page = S.html(b, { visitDate: "2026-12-08", lastVisit: { date: "2026-11-15", said: "x" } });
  assert.match(page, /Visit: Tue, Dec 8/);
  assert.match(page, /Dec 1 to Dec 4/);
  assert.match(page, /Sun, Nov 15/);
});

// ---- The visit report: a form filled in, written up in plain code ----------------------------------------------

const NOW = new Date(2026, 11, 4, 12);
function reportFor(d, form, extra) {
  const b = S.build(d, "me", { from: "2026-11-21", to: "2026-12-04", now: NOW });
  const pre = R.prefill(d, "me", b.sum, Object.assign({ from: b.from, to: b.to, now: b.now }, extra || {}));
  return { b, pre, answers: R.resolve(form, pre) };
}
const FULL = {
  concern: "Headaches that keep coming back",
  started: "about three weeks ago",
  often: "most mornings",
  bad: "about a 6 out of 10",
  worse: "when I'm at my desk all day",
  better: "when I lie down in a dark room",
  tried: "ibuprofen, which helps for a few hours.",
  others: "seen an eye doctor in October",
  changes: "I started a new job and I'm sleeping less",
  meds: "Testamine 10 mg\nVitamin D 1000 IU",
  missed: "Testamine 10 mg on Dec 2",
  allergies: "Penicillin",
  want: "to understand what's going on and what to do next",
};

test("report: a full form reads as plain first-person sentences", () => {
  const { answers } = reportFor(sample(), FULL);
  const p = R.paragraphs(answers, { lastVisit: true });
  assert.deepEqual(p, [
    ["I'm here about headaches that keep coming back.", "It started about three weeks ago.", "It happens most mornings.",
      "It's usually about a 6 out of 10.", "It gets worse when I'm at my desk all day.", "It gets better when I lie down in a dark room."],
    ["I've tried ibuprofen, which helps for a few hours.", "I've also seen an eye doctor in October.",
      "Since my last visit, I started a new job and I'm sleeping less."],
    ["I take Testamine 10 mg and Vitamin D 1000 IU.", "I missed Testamine 10 mg on Dec 2.", "I'm allergic to Penicillin."],
    ["From this visit, I'd like to understand what's going on and what to do next."],
  ]);
  assert.deepEqual(R.progress(answers, 1), { done: 11, total: 11 });
});

test("report: empty answers leave nothing behind, and short answers still read well", () => {
  const d = St.blank();
  const { answers } = reportFor(d, { concern: "  ", started: "Since October.", tried: "none", missed: "No", allergies: "none", changes: "nothing", want: "I want a referral" });
  const p = R.paragraphs(answers, { lastVisit: false });
  assert.deepEqual(p, [
    ["It started since October."],
    ["I haven't tried anything for it yet.", "Nothing else has changed lately."],
    ["I didn't miss any doses.", "I don't know of any allergies."],
    ["I want a referral."],
  ]);
  const page = S.html(S.build(d, "me", { from: "2026-12-01", to: "2026-12-04", now: NOW }), { words: p });
  const plain = S.plain(S.build(d, "me", { from: "2026-12-01", to: "2026-12-04", now: NOW }), { words: p });
  for (const out of [page, plain, JSON.stringify(p)]) assert.doesNotMatch(out, /undefined|null|NaN|\[object|: \.|I'm here about \./);
  assert.deepEqual(R.paragraphs(R.resolve({}, {})), [], "an empty form writes nothing");
  assert.doesNotMatch(S.html(S.build(d, "me", { from: "2026-12-01", to: "2026-12-04", now: NOW }), { words: [] }), /In my words/);
  assert.deepEqual(R.progress(R.resolve({}, {}), 0), { done: 0, total: 11 });
});

test("report: the log fills in what it knows, and the person's own words win", () => {
  const d = sample();
  const { pre, answers } = reportFor(d, {}, { allergies: "Penicillin" });
  assert.equal(pre.symptom.toLowerCase(), "headache");
  assert.equal(pre.started, "on or before Nov 21, the first day I logged it");
  assert.equal(pre.often, "on 6 of the 14 days from Nov 21 to Dec 4");
  assert.equal(pre.bad, "about 5.5 out of 10, and 8 out of 10 at its worst");
  assert.equal(pre.meds, "Testamine 10 mg");
  assert.equal(pre.missed, "Testamine 10 mg on Dec 2");
  assert.equal(pre.allergies, "Penicillin");
  const p = R.paragraphs(answers);
  assert.equal(p[0].join(" "), "It started on or before Nov 21, the first day I logged it. It happens on 6 of the 14 days from Nov 21 to Dec 4. It's usually about 5.5 out of 10, and 8 out of 10 at its worst.");
  assert.equal(p[1].join(" "), "I take Testamine 10 mg. I missed Testamine 10 mg on Dec 2. I'm allergic to Penicillin.");
  // Typed answers replace the prefill; a cleared answer stays cleared.
  const mine = R.resolve({ meds: "Testamine 10 mg\nIron", missed: "" }, pre);
  assert.equal(mine.meds, "Testamine 10 mg\nIron");
  assert.equal(R.sentence("missed", mine.missed), "");
  assert.equal(R.sentence("meds", mine.meds), "I take Testamine 10 mg and Iron.");
  // With no regular medicines saved, the ones logged as taken are used.
  const d2 = St.blank();
  L.add(d2, { kind: "med", name: "Ibuprofen", dose: "200 mg", at: at("2026-12-01", 8) });
  assert.equal(reportFor(d2, {}).pre.meds, "Ibuprofen 200 mg");
  assert.equal(reportFor(St.blank(), {}).pre.meds, undefined);
});

test("report: never diagnoses, names causes or suggests treatment", () => {
  const BANNED = /diagnos|caused by|because of|due to|you should|you may|you might|we recommend|recommend|consider|likely|probably|treatment|prescri|condition is|sounds like|could be|might be|see a doctor|stop taking|increase|decrease|dose change/i;
  // Every fixed piece of wording the report can add: sentence starts, "none" answers, and the prefills.
  const fixed = [];
  for (const [k, f] of Object.entries(R.FIELDS)) {
    for (const lv of [true, false]) {
      fixed.push(typeof f.lead === "function" ? f.lead({ lastVisit: lv }) : f.lead);
      if (f.none) fixed.push(typeof f.none === "function" ? f.none({ lastVisit: lv }) : f.none);
    }
    fixed.push(R.sentence(k, "x", { lastVisit: true }).replace(/x\.$/, ""));
  }
  const { pre } = reportFor(sample(), {}, { allergies: "Penicillin" });
  fixed.push(...Object.values(pre));
  for (const t of fixed) assert.doesNotMatch(t, BANNED, t);
  // A full report holds the person's words and the fixed wording, nothing else.
  const words = R.paragraphs(reportFor(sample(), FULL).answers, { lastVisit: true }).flat().join(" ");
  assert.doesNotMatch(words, BANNED);
  let rest = words.toLowerCase();
  const pieces = Object.values(FULL).flatMap((v) => v.split("\n")).map((x) => x.replace(/\.$/, ""))
    .concat(fixed.map((t) => t.trim())).filter(Boolean).map((x) => x.toLowerCase()).sort((a, b) => b.length - a.length);
  for (const x of pieces) rest = rest.split(x).join("");
  assert.match(rest.replace(/\s+/g, ""), /^(\.|and)*$/, "only joining words and full stops are added: " + rest);
});

test("report: no names leak, and another person's log stays out", () => {
  const d = sample();
  I.set(d, "me", { name: "Pat Example", dob: "Jan 1, 1980", doctor: "Dr. Made Up", allergies: "Penicillin", contacts: [{ name: "Sam Sample", phone: "555-0100" }] });
  d.people.push({ id: "mom", name: "Mom" });
  L.add(d, { kind: "symptom", personId: "mom", name: "Dizzy", severity: 9, at: at("2026-12-02", 10) });
  const mm = L.addMed(d, "mom", "Otherine", "5 mg");
  L.add(d, { kind: "med", personId: "mom", medId: mm.id, name: mm.name, dose: mm.dose, missed: true, at: at("2026-12-02", 8) });
  L.add(d, { kind: "question", personId: "mom", text: "Mom's question", at: at("2026-12-02", 8) });
  const card = I.get(d, "me");
  const { b, pre, answers } = reportFor(d, {}, { allergies: card.allergies });
  const words = R.paragraphs(answers).flat().join(" ");
  assert.doesNotMatch(JSON.stringify(pre) + words, /Pat|1980|Sam|555|Made Up|Dizzy|Otherine|Mom/);
  // The page shows the name only when the person ticks it, and never the contacts or another person's log.
  const extra = { words: R.paragraphs(answers), meds: [], allergies: "", conditions: card.conditions };
  for (const out of [S.html(b, extra), S.plain(b, extra), S.text(b)]) assert.doesNotMatch(out, /Pat|1980|Sam|555|Made Up|Dizzy|Otherine|Mom/);
  const named = S.plain(b, Object.assign({ name: card.name, dob: card.dob }, extra));
  assert.match(named, /^My visit report\nPat Example, born Jan 1, 1980\n/);
  assert.doesNotMatch(named, /Sam|555|Dizzy|Otherine/);
  // Mom's own report has only Mom's log.
  const bm = S.build(d, "mom", { from: "2026-11-21", to: "2026-12-04", now: NOW });
  const pm = R.prefill(d, "mom", bm.sum, { from: bm.from, to: bm.to, now: bm.now });
  assert.equal(pm.missed, "Otherine 5 mg on Dec 2");
  assert.doesNotMatch(JSON.stringify(pm), /Testamine|eadache/);
});

test("report: the page and the copied text carry the words, the numbers and the questions", () => {
  const d = sample();
  const { b, answers } = reportFor(d, { concern: "<b>headaches</b> & more" });
  const extra = { words: R.paragraphs(answers), visitDate: "2026-12-08", doctor: "Dr. Lee", lastVisit: { date: "2026-11-15", said: "Rest", next: "" } };
  const page = S.html(b, extra);
  assert.match(page, /<h2>In my words<\/h2><p>I&#39;m here about &lt;b&gt;headaches&lt;\/b&gt; &amp; more\./);
  assert.doesNotMatch(page, /<b>headaches/);
  assert.match(page, /usual|Usual/);
  assert.match(page, /Could the pills make me tired\?/);
  const t = S.plain(b, extra);
  assert.match(t, /^My visit report\nVisit: Tue, Dec 8 · With: Dr\. Lee\n\nIn my words\nI'm here about <b>headaches<\/b> & more\./);
  assert.match(t, /Last visit \(Sun, Nov 15\)\nThe doctor said: Rest/);
  assert.match(t, /What my log shows\nPeriod: Nov 21 to Dec 4/);
  assert.match(t, /Headache: logged 6 times on 6 days; usually 5\.5\/10, worst 8\/10 on Dec 3; worse in the second half\./);
  assert.match(t, /My questions:\n- Could the pills make me tired\?/);
  assert.doesNotMatch(t, /undefined|null/);
});

test("report: a saved form is tidied (only known answers, as text, not too long)", () => {
  const f = R.clean({ concern: 42, nope: "x", meds: "a".repeat(900), want: null });
  assert.deepEqual(Object.keys(f).sort(), ["concern", "meds"]);
  assert.equal(f.concern, "42");
  assert.equal(f.meds.length, 500);
  assert.deepEqual(R.clean("junk"), {});
  assert.equal(R.tidy("a\n\nb;c", true), "a, b and c");
  assert.equal(R.sentence("concern", "Dr. Lee's advice"), "I'm here about Dr. Lee's advice.");
  assert.equal(R.sentence("started", "October"), "It started October.");
  assert.equal(R.sentence("concern", "I keep getting dizzy"), "I keep getting dizzy.");
  assert.equal(R.sentence("concern", "Is this normal?"), "I'm here about is this normal?");
});

test("nothing in the app can reach the internet but Report a bug (no fetch, XHR, WebSocket or beacon)", () => {
  const root = path.join(__dirname, "..");
  const files = ["index.html", "android-app/web-extra/victis-android.js"];
  const walk = (dir) => fs.readdirSync(path.join(root, dir)).forEach((f) => {
    const rel = path.join(dir, f);
    if (fs.statSync(path.join(root, rel)).isDirectory()) walk(rel); else if (/\.(js|html)$/.test(f)) files.push(rel);
  });
  walk("js");
  const NET = /\bfetch\s*\(|XMLHttpRequest|\bWebSocket\b|EventSource|sendBeacon|navigator\.connection|https?:\/\/[^"'\s)]*\/api\b|systems-api|victis\.systems\/api/;
  // The Report a bug kit (an unchanged copy of the shared kit) is the one thing that goes online, and only to the bug intake.
  const kit = fs.readFileSync(path.join(root, "js", "victis-report-bug.js"), "utf8");
  assert.deepEqual([...new Set(kit.match(/https?:\/\/[a-z0-9.-]+/gi))], ["https://bugs.victis.systems"]);
  for (const f of files) {
    if (f.replace(/\\/g, "/") === "js/victis-report-bug.js") continue;
    const text = fs.readFileSync(path.join(root, f), "utf8");
    text.split("\n").forEach((line, i) => {
      // The Android glue reads the page's own blob: links with fetch() to save files; nothing else.
      if (f.endsWith("victis-android.js") && /fetch\(href\)/.test(line)) return;
      assert.doesNotMatch(line, NET, f + ":" + (i + 1) + " " + line.trim().slice(0, 100));
    });
  }
  assert.ok(!fs.existsSync(path.join(root, "js", "core", "brain.js")), "the AI block's code is gone");
  const manifest = fs.readFileSync(path.join(root, "android-app/android/app/src/main/AndroidManifest.xml"), "utf8");
  // Internet stays only for Report a bug.
  assert.match(manifest, /<uses-permission android:name="android\.permission\.INTERNET" \/>/);
  assert.match(manifest, /only to send a bug report/);
  assert.match(fs.readFileSync(path.join(root, "android-app/allowed-permissions.txt"), "utf8"), /^android\.permission\.INTERNET\r?$/m);
});

// ---- The undo copy kept before "Delete everything" and other big deletes ----------------------------------------
function filled(mem, key) {
  const st = St.createStore(key || "t-undo", mem || memStorage());
  L.add(st.data, { kind: "note", text: "Made-up note one", at: at("2026-12-01", 9) });
  L.add(st.data, { kind: "symptom", name: "Example ache", severity: 4, at: at("2026-12-02", 9) });
  st.data.ice.me = { name: "Pat Example", allergies: "Example dust" };
  st.data.settings.theme = "light";
  st.save();
  return st;
}

test("undo: delete everything, then bring it all back", () => {
  const mem = memStorage();
  const st = filled(mem);
  const before = JSON.parse(JSON.stringify(st.data));
  const kept = st.wipe("Everything in the app");
  assert.ok(kept && kept.at && kept.label === "Everything in the app");
  assert.equal(st.data.entries.length, 0);
  const list = st.undoList();
  assert.equal(list.length, 1);
  st.undo(0);
  assert.deepEqual(st.data.entries, before.entries);
  assert.deepEqual(st.data.ice, before.ice);
  assert.equal(st.data.settings.theme, "light");
  // It was saved, and the copy that was used is gone (nothing was in the app, so no new copy was made).
  assert.equal(St.createStore("t-undo", mem).data.entries.length, 2);
  assert.equal(st.undoList().length, 0);
});

test("undo: bringing a copy back over new things keeps the new things as a copy", () => {
  const st = filled();
  st.wipe();
  L.add(st.data, { kind: "note", text: "Written after the delete", at: at("2026-12-03", 9) });
  st.undo(0);
  assert.equal(st.data.entries.length, 2);
  const list = st.undoList();
  assert.equal(list.length, 1);
  assert.equal(list[0].data.entries[0].text, "Written after the delete");
});

test("undo: at most 3 copies, and not past 30 days", () => {
  const mem = memStorage();
  const st = filled(mem);
  for (let i = 1; i <= 5; i++) {
    L.add(st.data, { kind: "note", text: "note " + i, at: at("2026-12-03", 9) });
    st.snapshot("Copy " + i);
  }
  const list = st.undoList();
  assert.equal(list.length, St.UNDO_MAX);
  assert.equal(St.UNDO_MAX, 3);
  assert.deepEqual(list.map((x) => x.label), ["Copy 5", "Copy 4", "Copy 3"]);
  // 31 days on, they're gone, and gone from the phone too.
  const later = new Date(Date.now() + 31 * 86400000);
  assert.equal(st.undoList(later).length, 0);
  assert.equal(mem.getItem("t-undo.undo"), null);
  // An old copy written directly is dropped as well; a 29-day-old one stays.
  mem.setItem("t-undo.undo", JSON.stringify([
    { at: new Date(Date.now() - 29 * 86400000).toISOString(), label: "Recent", data: St.blank() },
    { at: new Date(Date.now() - 31 * 86400000).toISOString(), label: "Old", data: St.blank() },
  ]));
  assert.deepEqual(st.undoList().map((x) => x.label), ["Recent"]);
  st.clearUndo();
  assert.equal(st.undoList().length, 0);
  assert.equal(mem.getItem("t-undo.undo"), null);
});

test("undo: an old copy that still holds an AI key loses it when brought back", () => {
  const mem = memStorage();
  const st = St.createStore("t-undo", mem);
  const old = St.blank();
  old.settings.aiKey = "vk_old_key"; old.settings.balance = 1234;
  L.add(old, { kind: "note", text: "From before 1.3.0", at: at("2026-12-01", 9) });
  mem.setItem("t-undo.undo", JSON.stringify([{ at: new Date().toISOString(), label: "Old copy", data: old }]));
  st.undo(0);
  assert.equal(st.data.entries[0].text, "From before 1.3.0");
  assert.ok(!("aiKey" in st.data.settings) && !("balance" in st.data.settings));
  assert.doesNotMatch(mem.getItem("t-undo"), /vk_old_key|1234/);
});

test("undo: backups never hold the undo copy", () => {
  const st = filled();
  L.add(st.data, { kind: "note", text: "Deleted before the backup", at: at("2026-12-03", 9) });
  st.snapshot("Something deleted");
  st.data.entries = st.data.entries.filter((x) => x.text !== "Deleted before the backup");
  const backup = st.backupText("Test App");
  assert.doesNotMatch(backup, /Deleted before the backup|Something deleted|undo/i);
  const parsed = JSON.parse(backup);
  assert.deepEqual(Object.keys(parsed).sort(), ["app", "data", "kind", "savedAt"]);
});

test("undo: when the copy can't be kept, nothing is deleted", () => {
  const mem = memStorage();
  const st = filled(mem);
  const full = { getItem: mem.getItem, removeItem: mem.removeItem, setItem: (k, v) => { if (k.endsWith(".undo")) throw new Error("QuotaExceededError"); mem.setItem(k, v); } };
  const st2 = St.createStore("t-undo", full);
  assert.throws(() => st2.wipe("Everything in the app"), /room on this phone/);
  assert.equal(st2.data.entries.length, 2);
  assert.throws(() => St.createStore("x", null).snapshot("Anything"), /nothing was deleted/);
  // With nothing written, Delete everything needs no copy.
  const empty = St.createStore("t-empty", memStorage());
  assert.equal(empty.wipe(), null);
  assert.equal(empty.undoList().length, 0);
  assert.equal(st.data.entries.length, 2);
});

test("a part delete leaves the rest of the history", () => {
  const st = filled();
  const ids = st.data.entries.map((x) => x.id);
  assert.ok(L.remove(st.data, ids[0]));
  assert.deepEqual(st.data.entries.map((x) => x.id), [ids[1]]);
  assert.equal(st.data.ice.me.name, "Pat Example");
  assert.equal(st.undoList().length, 0); // one entry has its own Undo; no whole copy needed
});

test("undo: an empty visit page the app set up doesn't count as something to keep", () => {
  const st = St.createStore("t-blankvisit", memStorage());
  st.data.visits.push({ id: "v1", personId: "me", date: "", doctor: "", form: { concern: "  " }, done: false });
  assert.equal(st.hasContent(), false);
  assert.equal(st.wipe(), null);
  st.data.visits.push({ id: "v2", personId: "me", date: "", doctor: "", form: { concern: "Headaches" }, done: false });
  assert.equal(st.hasContent(), true);
});
