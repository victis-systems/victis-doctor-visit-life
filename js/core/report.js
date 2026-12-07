/*
 * Victis Care core: the visit report, filled in from a form. Plain code, offline, no AI.
 *
 * It works like filling in a PDF form. Each answer is a blank at the end of a sentence that is already written
 * ("I'm here about ...", "It started ..."), so the report reads in the person's own voice, in the first person.
 * The app never adds a cause, a diagnosis, advice or a treatment: every sentence is one of the fixed sentence
 * starts below plus what the person typed, or what their own log already holds. Empty answers are left out.
 *
 *   FIELDS / STEPS    the questions, one screen per step
 *   prefill()         answers the log already has (medicines, missed doses, allergies, how often, how bad)
 *   resolve()         what each answer is now: the person's own words, or the prefill while they haven't changed it
 *   paragraphs()      the written report: a few short paragraphs of plain sentences
 *   progress()        how many steps have an answer
 *   clean()           tidies a saved form (from the phone or a backup)
 *
 * The form is kept on each visit (visit.form), so it belongs to one person and goes into backups with the visits.
 */
(function (root) {
  "use strict";
  var VC = (root.VictisCare = root.VictisCare || {});
  var U = VC.util;

  var MAX = 500;

  /**
   * One blank each. lead is the start of the sentence the answer finishes. own: an answer that starts with "I"
   * is already a whole sentence, so it is used as it is. keepCase: names (medicines, allergies) keep their capitals.
   * list: one item per line, joined as "a, b and c". none: the sentence for an answer of "no" or "none".
   */
  var FIELDS = {
    concern: { lead: "I'm here about ", own: true, placeholder: "headaches that keep coming back" },
    started: { lead: "It started ", own: true, placeholder: "about three weeks ago" },
    often: { lead: "It happens ", own: true, placeholder: "most mornings" },
    bad: { lead: "It's usually ", own: true, placeholder: "about a 5 out of 10" },
    worse: { lead: "It gets worse ", own: true, placeholder: "when I'm at my desk all day", none: "Nothing I've noticed makes it worse." },
    better: { lead: "It gets better ", own: true, placeholder: "when I lie down in a dark room", none: "Nothing I've found makes it better." },
    tried: { lead: "I've tried ", own: true, placeholder: "ibuprofen, which helps for a few hours", none: "I haven't tried anything for it yet." },
    others: { lead: "I've also ", own: true, placeholder: "seen an eye doctor in October", none: "I haven't seen anyone else or had other tests for this." },
    changes: { lead: function (ctx) { return ctx.lastVisit ? "Since my last visit, " : "Lately, "; }, placeholder: "I started a new job and I'm sleeping less",
      none: function (ctx) { return ctx.lastVisit ? "Nothing else has changed since my last visit." : "Nothing else has changed lately."; } },
    meds: { lead: "I take ", own: true, keepCase: true, list: true, placeholder: "Vitamin D 1000 IU", none: "I don't take any medicines right now." },
    missed: { lead: "I missed ", own: true, keepCase: true, list: true, placeholder: "my evening dose twice last week", none: "I didn't miss any doses." },
    allergies: { lead: "I'm allergic to ", own: true, keepCase: true, list: true, placeholder: "penicillin", none: "I don't know of any allergies." },
    want: { lead: "From this visit, I'd like ", own: true, placeholder: "to understand what's going on and what to do next" },
  };
  var KEYS = Object.keys(FIELDS);

  /** The form, one screen per step. "questions" is the log's own open questions, not a typed field. */
  var STEPS = [
    { id: "concern", title: "What do you most want help with?", help: "One thing is fine. Write it the way you'd say it.", fields: ["concern"] },
    { id: "started", title: "When did it start?", fields: ["started"] },
    { id: "pattern", title: "How often does it happen, and how bad is it?", help: "0 is none and 10 is the worst you can imagine.", fields: ["often", "bad"] },
    { id: "triggers", title: "What makes it better or worse?", fields: ["worse", "better"] },
    { id: "tried", title: "What have you tried for it?", help: "Medicines, rest, changes to food or sleep, anything. Say if it helped.", fields: ["tried"] },
    { id: "changes", title: "Has anything changed?", help: "New medicines, a new job, a move, a fall, anything big.", fields: ["changes"] },
    { id: "meds", title: "Your medicines", help: "One per line. Vitamins and things from the pharmacy count too.", fields: ["meds", "missed"] },
    { id: "allergies", title: "Any allergies?", help: "To medicines, foods or anything else. Type \"none\" if you have none.", fields: ["allergies"] },
    { id: "others", title: "Other doctors or tests", help: "Anyone else you've seen for this, or tests you've had.", fields: ["others"] },
    { id: "want", title: "What do you want from this visit?", fields: ["want"] },
    { id: "questions", title: "Your questions", help: "These come from your log. They go on the report with a box to tick.", fields: [] },
  ];

  /** Which answers go together in one paragraph of the report. */
  var PARAGRAPHS = [
    ["concern", "started", "often", "bad", "worse", "better"],
    ["tried", "others", "changes"],
    ["meds", "missed", "allergies"],
    ["want"],
  ];

  // Words kept with a capital letter at the start of an answer.
  var KEEP_CAPS = ["I", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November",
    "December", "Jan", "Feb", "Mar", "Apr", "Jun", "Jul", "Aug", "Sep", "Sept", "Oct", "Nov", "Dec", "Monday", "Tuesday", "Wednesday",
    "Thursday", "Friday", "Saturday", "Sunday", "Christmas", "Easter", "Thanksgiving"];
  var NONE = /^(no|none|nope|nothing|n\/a|na|not really|not that i know of|none that i know of)$/i;

  function str(v) { return String(v == null ? "" : v); }

  /** Tidies one answer: trims, drops empty lines and the full stop at the end. Lists become "a, b and c". */
  function tidy(raw, list) {
    var lines = str(raw).split(/\r?\n/).map(function (l) { return l.replace(/\s+/g, " ").trim(); }).filter(Boolean);
    if (list) lines = lines.join(";").split(";").map(function (l) { return l.trim(); }).filter(Boolean);
    lines = lines.map(function (l) { return l.replace(/[\s.,;:]+$/, ""); }).filter(Boolean);
    if (!lines.length) return "";
    if (!list) return lines.join("; ");
    if (lines.length === 1) return lines[0];
    return lines.slice(0, -1).join(", ") + " and " + lines[lines.length - 1];
  }

  function lowerFirst(t) {
    var w = t.split(/\s/)[0];
    if (!/^[A-Z][a-z]+$/.test(w) || KEEP_CAPS.indexOf(w) >= 0) return t;
    return t.charAt(0).toLowerCase() + t.slice(1);
  }

  function finish(t) {
    t = t.charAt(0).toUpperCase() + t.slice(1);
    return /[.!?]$/.test(t) ? t : t + ".";
  }

  /**
   * One answer as one sentence, or "" when it's empty.
   * @param {string} key one of FIELDS
   * @param {string} raw what was typed (or prefilled)
   * @param {{ lastVisit?: boolean }} [ctx]
   */
  function sentence(key, raw, ctx) {
    var f = FIELDS[key];
    ctx = ctx || {};
    if (!f) return "";
    var t = tidy(raw, f.list);
    if (!t) return "";
    if (f.none && NONE.test(t.replace(/[.!]+$/, ""))) return typeof f.none === "function" ? f.none(ctx) : f.none;
    if (f.own && /^I(\s|'|’)/.test(t)) return finish(t);
    var lead = typeof f.lead === "function" ? f.lead(ctx) : f.lead;
    return finish(lead + (f.keepCase ? t : lowerFirst(t)));
  }

  /** The words for a medicine: "Name 10 mg". */
  function medName(m) { return m.dose ? m.name + " " + m.dose : m.name; }

  /**
   * What the log already says, ready to drop into the blanks. Only the person's own log and their own allergies:
   * never their name, birth date, contacts, doctor or anyone else's entries.
   * @param {object} data the store's data
   * @param {string} personId
   * @param {object} sum VictisCare.log.summarize() for the period
   * @param {{ from: string, to: string, now?: Date, allergies?: string, reason?: string }} opts
   * @returns {{ concern?, started?, often?, bad?, meds?, missed?, allergies?, symptom?: string }}
   */
  function prefill(data, personId, sum, opts) {
    var out = {}, now = opts.now || new Date();
    if (opts.reason) out.concern = str(opts.reason).trim();
    var top = sum.symptoms[0];
    if (top) {
      out.symptom = top.name;
      var first = null, name = top.name.toLowerCase();
      data.entries.forEach(function (e) {
        if (e.personId === personId && e.kind === "symptom" && e.name.toLowerCase() === name && (!first || e.at < first)) first = e.at;
      });
      if (first) out.started = "on or before " + U.fmtDate(first, now) + ", the first day I logged it";
      var span = Math.round((U.startOfDay(opts.to) - U.startOfDay(opts.from)) / 86400000) + 1;
      out.often = "on " + top.days + " of the " + U.plural(span, "day") + " from " + U.fmtRange(opts.from, opts.to, now);
      out.bad = top.usual === top.worst ? "about " + top.usual + " out of 10" : "about " + top.usual + " out of 10, and " + top.worst + " out of 10 at its worst";
    }
    var regular = data.meds.filter(function (m) { return m.personId === personId && m.active !== false; }).map(medName);
    if (!regular.length) regular = sum.meds.filter(function (m) { return m.taken > 0; }).map(medName);
    if (regular.length) out.meds = regular.join("\n");
    var missed = sum.meds.filter(function (m) { return m.missed > 0; }).map(function (m) {
      var days = m.missedDays.filter(function (d, i, a) { return a.indexOf(d) === i; }).map(function (d) { return U.fmtDate(d, now); });
      return medName(m) + " on " + (days.length > 1 ? days.slice(0, -1).join(", ") + " and " + days[days.length - 1] : days[0]);
    });
    if (missed.length) out.missed = missed.join("\n");
    if (opts.allergies) out.allergies = str(opts.allergies).trim();
    return out;
  }

  /** Tidies a saved form: known answers only, as text, not too long. An answer that was never touched stays absent. */
  function clean(form) {
    var out = {};
    if (!form || typeof form !== "object") return out;
    KEYS.forEach(function (k) { if (form[k] != null) out[k] = str(form[k]).slice(0, MAX); });
    return out;
  }

  /** Each answer as it stands: what the person typed (even if they cleared it), or else what the log prefills. */
  function resolve(form, pre) {
    form = form || {};
    pre = pre || {};
    var out = {};
    KEYS.forEach(function (k) { out[k] = form[k] != null ? str(form[k]) : str(pre[k] || ""); });
    return out;
  }

  /**
   * The written report: paragraphs, each a list of sentences. Empty answers leave nothing behind.
   * @param {object} answers from resolve()
   * @param {{ lastVisit?: boolean }} [ctx]
   * @returns {string[][]}
   */
  function paragraphs(answers, ctx) {
    return PARAGRAPHS.map(function (keys) {
      return keys.map(function (k) { return sentence(k, answers[k], ctx); }).filter(Boolean);
    }).filter(function (p) { return p.length; });
  }

  /** How many steps have an answer. The questions step counts when there are open questions. */
  function progress(answers, questionCount) {
    var done = 0;
    STEPS.forEach(function (s) {
      if (s.id === "questions") { if (questionCount) done++; return; }
      if (s.fields.some(function (k) { return tidy(answers[k], FIELDS[k].list); })) done++;
    });
    return { done: done, total: STEPS.length };
  }

  VC.report = {
    FIELDS: FIELDS, KEYS: KEYS, STEPS: STEPS, prefill: prefill, clean: clean, resolve: resolve, sentence: sentence,
    paragraphs: paragraphs, progress: progress, tidy: tidy,
  };
})(typeof window !== "undefined" ? window : globalThis);
