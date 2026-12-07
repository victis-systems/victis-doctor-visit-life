/*
 * Victis Care core: the one-page visit report, built on the phone from the log and the visit form. Plain code, no AI.
 *
 * text()   what the log shows, as plain lines. It never holds the person's name, birth date, contacts or doctor.
 * plain()  the whole report as plain text, for "Copy as text".
 * html()   the printable page, for the printer, a PDF, or showing the screen at the visit.
 *
 * The written part ("In my words") comes from VictisCare.report: sentences the person filled in on the form.
 */
(function (root) {
  "use strict";
  var VC = (root.VictisCare = root.VictisCare || {});
  var U = VC.util, L = VC.log;

  var MAX_NOTES = 6;

  function trendWords(t) {
    return t === "worse" ? "worse in the second half" : t === "better" ? "better in the second half" : t === "about the same" ? "about the same throughout" : "";
  }

  /**
   * A small chart of how bad a symptom was each day it was logged, across the whole period. Plain SVG in dark grey,
   * so it prints in black and white. 0 is the bottom line, 10 the top.
   */
  function spark(series, fromDay, toDay) {
    var W = 120, H = 30, pad = 3;
    var from = U.startOfDay(fromDay).getTime(), span = Math.max(1, Math.round((U.startOfDay(toDay).getTime() - from) / 86400000));
    var pts = series.map(function (p) {
      var i = Math.round((U.startOfDay(p.day).getTime() - from) / 86400000);
      var x = pad + (W - 2 * pad) * Math.min(1, Math.max(0, i / span));
      var y = H - pad - (H - 2 * pad) * (p.max / 10);
      return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    });
    var label = "How bad each day it was logged: " + series.map(function (p) { return p.max; }).join(", ") + " out of 10";
    var h = '<svg class="vc-spark" viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + U.esc(label) + '">' +
      '<line x1="' + pad + '" y1="' + (H - pad) + '" x2="' + (W - pad) + '" y2="' + (H - pad) + '" stroke="#bbb" stroke-width="1"/>';
    if (pts.length > 1) h += '<polyline fill="none" stroke="#333" stroke-width="1.5" points="' + pts.map(function (p) { return p.join(","); }).join(" ") + '"/>';
    pts.forEach(function (p) { h += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="2" fill="#333"/>'; });
    return h + "</svg>";
  }

  function symptomLine(s, now) {
    var parts = ["logged " + U.plural(s.count, "time") + " on " + U.plural(s.days, "day")];
    parts.push("usually " + s.usual + "/10, worst " + s.worst + "/10 on " + U.fmtDate(s.worstAt, now));
    var tw = trendWords(s.trend);
    if (tw) parts.push(tw);
    return s.name + ": " + parts.join("; ") + ".";
  }

  function medLine(m, now) {
    var t = (m.dose ? m.name + " " + m.dose : m.name) + ": ";
    var bits = [];
    if (m.taken) bits.push("taken " + U.plural(m.taken, "time"));
    if (m.missed) bits.push("missed " + U.plural(m.missed, "time") + " (" + m.missedDays.map(function (d) { return U.fmtDate(d, now); }).join(", ") + ")");
    return t + bits.join("; ") + ".";
  }

  function moodLine(mo, now) {
    var t = U.plural(mo.count, "check-in") + ", average " + mo.avg + " of 5 (1 is very low, 5 is very good)";
    if (mo.lowDays.length) t += "; low on " + mo.lowDays.slice(0, 8).map(function (d) { return U.fmtDate(d, now); }).join(", ");
    return t + ".";
  }

  /**
   * @param {object} data the store's data
   * @param {string} personId
   * @param {{ from: string, to: string, now?: Date }} opts days as "YYYY-MM-DD"
   */
  function build(data, personId, opts) {
    var now = opts.now || new Date();
    return { sum: L.summarize(data, personId, opts.from, opts.to), from: opts.from, to: opts.to, now: now };
  }

  /** Plain lines: what the log shows, with the numbers. Nothing that names the person. */
  function text(b) {
    var s = b.sum, now = b.now, out = [];
    out.push("Period: " + U.fmtRange(b.from, b.to, now) + ". Logged on " + U.plural(s.days, "day") + ".");
    if (s.symptoms.length) {
      out.push("Symptoms (severity 0 to 10):");
      s.symptoms.forEach(function (x) {
        out.push("- " + symptomLine(x, now));
        x.notes.slice(-2).forEach(function (n) { out.push("  " + U.fmtDate(n.at, now) + " note: " + n.note); });
      });
    } else out.push("Symptoms: none logged.");
    if (s.mood) out.push("Mood: " + moodLine(s.mood, now));
    if (s.meds.length) {
      out.push("Medicines marked taken or missed:");
      s.meds.forEach(function (m) { out.push("- " + medLine(m, now)); });
    }
    if (s.questions.length) {
      out.push("My questions:");
      s.questions.forEach(function (q) { out.push("- " + q.text); });
    }
    if (s.notes.length) {
      out.push("My notes:");
      s.notes.slice(-MAX_NOTES).forEach(function (n) { out.push("- " + U.fmtDate(n.at, now) + ": " + n.text); });
    }
    return out.join("\n");
  }

  /**
   * The printable page.
   * @param {object} b from build()
   * @param {{ name?, dob?, allergies?, conditions?, meds?: Array<{name,dose}>, visitDate?, doctor?, words?: string[][], lastVisit?: {date, doctor, said, next}, app? }} extra
   *   words: the paragraphs from VictisCare.report.paragraphs(), in the person's own voice.
   */
  function html(b, extra) {
    extra = extra || {};
    var s = b.sum, now = b.now, e = U.esc, h = [];
    h.push('<article class="vc-summary">');
    h.push('<header><h1>My visit report</h1><p class="vc-who">' +
      [extra.name ? e(extra.name) : "", extra.dob ? "Born " + e(extra.dob) : ""].filter(Boolean).join(" · ") + "</p>");
    h.push('<p class="vc-meta">' + [
      extra.visitDate ? "Visit: " + e(U.fmtDay(extra.visitDate, now)) : "",
      extra.doctor ? "With: " + e(extra.doctor) : "",
      "Log: " + e(U.fmtRange(b.from, b.to, now)) + " (" + U.plural(s.days, "day") + " logged)",
    ].filter(Boolean).join(" · ") + "</p></header>");
    var words = (extra.words || []).filter(function (p) { return p && p.length; });
    if (words.length) h.push('<section class="vc-words"><h2>In my words</h2>' + words.map(function (p) { return "<p>" + e(p.join(" ")) + "</p>"; }).join("") + "</section>");
    var lv = extra.lastVisit;
    if (lv && (lv.said || lv.next)) {
      h.push('<section><h2>Last visit <small>(' + e(U.fmtDay(lv.date, now)) + (lv.doctor ? ", " + e(lv.doctor) : "") + ")</small></h2>" +
        (lv.said ? "<p><b>The doctor said:</b> " + e(lv.said) + "</p>" : "") +
        (lv.next ? "<p><b>Next steps:</b> " + e(lv.next) + "</p>" : "") + "</section>");
    }
    h.push("<section><h2>What my log shows: symptoms</h2>");
    if (s.symptoms.length) {
      h.push('<table><thead><tr><th>Symptom</th><th>Days</th><th>Usual</th><th>Worst</th><th>Over the period</th></tr></thead><tbody>');
      s.symptoms.forEach(function (x) {
        h.push("<tr><td>" + e(x.name) + "</td><td>" + x.days + "</td><td>" + x.usual + "/10</td><td>" + x.worst + "/10 (" +
          e(U.fmtDate(x.worstAt, now)) + ")</td><td>" + (x.series && x.series.length ? spark(x.series, b.from, b.to) : "") +
          (x.trend ? '<div class="vc-trend">' + e(x.trend) + "</div>" : "") + "</td></tr>");
      });
      h.push("</tbody></table>");
      var sn = [];
      s.symptoms.forEach(function (x) { x.notes.slice(-2).forEach(function (n) { sn.push(x.name + ", " + U.fmtDate(n.at, now) + ": " + n.note); }); });
      if (sn.length) h.push('<ul class="vc-notes">' + sn.slice(0, MAX_NOTES).map(function (l) { return "<li>" + e(l) + "</li>"; }).join("") + "</ul>");
    } else h.push("<p>None logged.</p>");
    h.push("</section>");
    if (s.mood) h.push("<section><h2>Mood</h2><p>" + e(moodLine(s.mood, now)) + "</p></section>");
    var meds = extra.meds || [];
    if (meds.length || s.meds.length) {
      h.push("<section><h2>Medicines</h2>");
      if (meds.length) h.push("<p><b>I take:</b> " + meds.map(function (m) { return e(m.dose ? m.name + " " + m.dose : m.name); }).join("; ") + "</p>");
      if (s.meds.length) h.push("<ul>" + s.meds.map(function (m) { return "<li>" + e(medLine(m, now)) + "</li>"; }).join("") + "</ul>");
      h.push("</section>");
    }
    if (extra.allergies || extra.conditions) {
      h.push("<section><h2>Health basics</h2>" +
        (extra.allergies ? "<p><b>Allergies:</b> " + e(extra.allergies) + "</p>" : "") +
        (extra.conditions ? "<p><b>Conditions:</b> " + e(extra.conditions) + "</p>" : "") + "</section>");
    }
    if (s.questions.length) {
      h.push('<section><h2>My questions</h2><ul class="vc-qs">' + s.questions.map(function (q) {
        return "<li>☐ " + e(q.text) + "</li>";
      }).join("") + "</ul></section>");
    }
    if (s.notes.length) {
      h.push("<section><h2>My notes</h2><ul>" + s.notes.slice(-MAX_NOTES).map(function (n) {
        return "<li>" + e(U.fmtDate(n.at, now)) + ": " + e(n.text) + "</li>";
      }).join("") + "</ul></section>");
    }
    h.push('<footer>Made with ' + e(extra.app || "Doctor Visit Life") + " on " + e(U.fmtDate(now, now)) +
      " from my own log. It records what I noted; it isn't a diagnosis.</footer>");
    h.push("</article>");
    return h.join("");
  }

  /** The page's own styles, shared by the screen preview, the printout and the PDF. */
  var CSS =
    ".vc-summary{font:14px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#111;background:#fff;padding:24px;max-width:760px;margin:0 auto}" +
    ".vc-summary h1{font-size:22px;margin:0}.vc-summary h2{font-size:15px;margin:14px 0 4px;border-bottom:1px solid #ccc;padding-bottom:2px}" +
    ".vc-summary h2 small{font-weight:normal;color:#555;font-size:12px}" +
    ".vc-summary p{margin:4px 0}.vc-summary ul{margin:4px 0;padding-left:20px}.vc-summary .vc-qs{list-style:none;padding-left:4px}" +
    ".vc-summary table{border-collapse:collapse;width:100%;font-size:13px}.vc-summary th,.vc-summary td{text-align:left;border-bottom:1px solid #e3e3e3;padding:3px 6px 3px 0}" +
    ".vc-summary .vc-who{font-size:16px;font-weight:600}.vc-summary .vc-meta{color:#444}.vc-summary .vc-words p{margin:6px 0}" +
    ".vc-summary .vc-spark{display:block;max-width:100%;height:auto}.vc-summary .vc-trend{font-size:11px;color:#444}" +
    ".vc-summary .vc-notes{color:#333;font-size:13px}.vc-summary footer{margin-top:14px;color:#666;font-size:11px}" +
    "@media print{.vc-summary{padding:0}@page{margin:14mm}}";

  /** A whole HTML document of the page, for the Android printer or a saved file. */
  function documentHtml(b, extra) {
    return '<!doctype html><html><head><meta charset="utf-8"><title>My visit report</title><style>body{margin:0;background:#fff}' + CSS +
      "</style></head><body>" + html(b, extra) + "</body></html>";
  }

  /** The whole report as plain text, for pasting into a message or a patient portal. Same parts as the page. */
  function plain(b, extra) {
    extra = extra || {};
    var now = b.now, out = ["My visit report"];
    if (extra.name) out.push(extra.name + (extra.dob ? ", born " + extra.dob : ""));
    var meta = [extra.visitDate ? "Visit: " + U.fmtDay(extra.visitDate, now) : "", extra.doctor ? "With: " + extra.doctor : ""].filter(Boolean);
    if (meta.length) out.push(meta.join(" · "));
    var words = (extra.words || []).filter(function (p) { return p && p.length; });
    if (words.length) {
      out.push("", "In my words");
      words.forEach(function (p, i) { if (i) out.push(""); out.push(p.join(" ")); });
    }
    var lv = extra.lastVisit;
    if (lv && (lv.said || lv.next)) {
      out.push("", "Last visit (" + U.fmtDay(lv.date, now) + (lv.doctor ? ", " + lv.doctor : "") + ")");
      if (lv.said) out.push("The doctor said: " + lv.said);
      if (lv.next) out.push("Next steps: " + lv.next);
    }
    out.push("", "What my log shows", text(b));
    var meds = extra.meds || [];
    if (meds.length) out.push("I take: " + meds.map(function (m) { return m.dose ? m.name + " " + m.dose : m.name; }).join("; "));
    if (extra.allergies) out.push("Allergies: " + extra.allergies);
    if (extra.conditions) out.push("Conditions: " + extra.conditions);
    out.push("", "Made with " + (extra.app || "Doctor Visit Life") + " from my own log. It records what I noted; it isn't a diagnosis.");
    return out.join("\n");
  }

  VC.summary = { build: build, text: text, plain: plain, html: html, documentHtml: documentHtml, CSS: CSS, spark: spark };
})(typeof window !== "undefined" ? window : globalThis);
