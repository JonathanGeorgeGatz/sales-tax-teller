/* The Sales Tax Teller — engine (Build It With AI, Episode 45)
   Pure function: window.ENGINE.audit(salesCsv, ratesCsv, opts) per SPEC.md.
   Money in integer cents; rates in integer millionths. No DOM, no network. */
(function (root) {
  "use strict";

  // ---------- CSV ----------
  function parseCsv(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const rows = []; let field = "", row = [], inQ = false, i = 0;
    while (i < text.length) {
      const c = text[i];
      if (inQ) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue; } inQ = false; i++; continue; }
        field += c; i++; continue;
      }
      if (c === '"') { inQ = true; i++; continue; }
      if (c === ",") { row.push(field); field = ""; i++; continue; }
      if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        row.push(field); rows.push(row); field = ""; row = []; i++; continue;
      }
      field += c; i++;
    }
    row.push(field); rows.push(row);
    while (rows.length && rows[rows.length - 1].every(f => f.trim() === "")) rows.pop();
    return rows;
  }
  function headerIndex(header) {
    const idx = {};
    header.forEach((h, k) => { const key = h.trim().toLowerCase(); if (!(key in idx)) idx[key] = k; });
    return idx;
  }

  // ---------- parsing primitives ----------
  const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function leap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysIn(y, m) { return m === 2 && leap(y) ? 29 : DAYS[m - 1]; }
  // returns "YYYY-MM-DD" or null
  function parseDate(s) {
    s = (s || "").trim();
    let y, m, d, mm;
    if ((mm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s))) { y = +mm[1]; m = +mm[2]; d = +mm[3]; }
    else if ((mm = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) { m = +mm[1]; d = +mm[2]; y = +mm[3]; }
    else return null;
    if (m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return null;
    return y + "-" + String(m).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  }
  // cents or null; negatives returned as negative (caller refuses)
  function parseCents(s) {
    s = (s || "").replace(/[$,\s]/g, "");
    if (!/^-?\d+(\.\d{1,2})?$/.test(s)) return null;
    const neg = s[0] === "-"; if (neg) s = s.slice(1);
    const [w, f = ""] = s.split(".");
    const cents = parseInt(w, 10) * 100 + (f.length === 0 ? 0 : f.length === 1 ? +f * 10 : +f);
    return neg ? -cents : cents;
  }
  // rate in millionths or null; null on >4dp, non-numeric; negative/>25 returned for caller to refuse
  function parseRateMicro(s) {
    s = (s || "").trim();
    if (s.endsWith("%")) s = s.slice(0, -1).trim();
    if (!/^-?\d+(\.\d{1,4})?$/.test(s)) return null;
    const neg = s[0] === "-"; if (neg) s = s.slice(1);
    const [w, f = ""] = s.split(".");
    const micro = parseInt(w, 10) * 10000 + Math.round(+((f + "0000").slice(0, 4)));
    return { micro: neg ? -micro : micro };
  }
  function keyOf(s) { return (s || "").trim().replace(/\s+/g, " ").toUpperCase(); }
  function periodOf(date, cadence) {
    const y = date.slice(0, 4), m = +date.slice(5, 7);
    return cadence === "quarterly" ? y + "-Q" + (Math.floor((m - 1) / 3) + 1) : y + "-" + String(m).padStart(2, "0");
  }
  function expectedTax(amountCents, rateMicro) {
    return Math.floor((amountCents * rateMicro + 500000) / 1000000);
  }

  // ---------- the audit ----------
  function audit(salesCsv, ratesCsv, opts) {
    opts = opts || {};
    const tol = "toleranceCents" in opts ? opts.toleranceCents : 1;
    const spot = "spotlightCents" in opts ? opts.spotlightCents : 100;
    const cadence = opts.cadence || "monthly";

    if (!salesCsv || !salesCsv.trim()) return { error: "empty file: sales" };
    if (!ratesCsv || !ratesCsv.trim()) return { error: "empty file: rates" };

    const sRows = parseCsv(salesCsv), rRows = parseCsv(ratesCsv);
    const sIdx = headerIndex(sRows[0] || []), rIdx = headerIndex(rRows[0] || []);
    for (const col of ["Date", "Order", "Amount", "Tax"])
      if (!(col.toLowerCase() in sIdx)) return { error: "missing required column: " + col + " (sales)" };
    for (const col of ["Effective", "Rate"])
      if (!(col.toLowerCase() in rIdx)) return { error: "missing required column: " + col + " (rates)" };

    const refusals = [];
    const refuse = (file, line, reason) => refusals.push({ file, line, reason });

    // rates
    const keptRates = []; const seenEff = new Set();
    for (let i = 1; i < rRows.length; i++) {
      const line = i + 1, row = rRows[i];
      const get = c => (row[rIdx[c]] !== undefined ? row[rIdx[c]] : "");
      const eff = parseDate(get("effective"));
      if (!eff) { refuse("rates", line, "bad date"); continue; }
      const r = parseRateMicro(get("rate"));
      if (!r || r.micro < 0 || r.micro > 250000) { refuse("rates", line, "bad rate"); continue; }
      if (seenEff.has(eff)) { refuse("rates", line, "duplicate effective date"); continue; }
      seenEff.add(eff);
      keptRates.push({ line, effective: eff, rateMicro: r.micro });
    }
    keptRates.sort((a, b) => a.effective < b.effective ? -1 : a.effective > b.effective ? 1 : 0);
    const earliestEff = keptRates.length ? keptRates[0].effective : null;
    function rateOn(date) { // date >= earliestEff guaranteed by refusal
      let best = null;
      for (const r of keptRates) { if (r.effective <= date) best = r; else break; }
      return best;
    }

    // sales
    const kept = []; // kept sales rows (pre-dup)
    for (let i = 1; i < sRows.length; i++) {
      const line = i + 1, row = sRows[i];
      const get = c => (row[sIdx[c]] !== undefined ? row[sIdx[c]] : "");
      const date = parseDate(get("date"));
      if (!date) { refuse("sales", line, "bad date"); continue; }
      const order = get("order").trim();
      if (!order) { refuse("sales", line, "blank order"); continue; }
      const amount = parseCents(get("amount"));
      if (amount === null || amount < 0) { refuse("sales", line, "bad amount"); continue; }
      const tax = parseCents(get("tax"));
      if (tax === null || tax < 0) { refuse("sales", line, "bad tax"); continue; }
      const typeRaw = ("type" in sIdx ? get("type") : "").trim().toLowerCase();
      if (typeRaw !== "" && typeRaw !== "sale" && typeRaw !== "refund") { refuse("sales", line, "bad type"); continue; }
      if (earliestEff === null || date < earliestEff) { refuse("sales", line, "no rate in effect"); continue; }
      kept.push({
        line, date, order, key: keyOf(order), amountCents: amount, taxCents: tax,
        type: typeRaw === "refund" ? "refund" : "sale",
        exemptRef: ("exempt ref" in sIdx ? get("exempt ref") : "").trim(),
        item: ("item" in sIdx ? get("item") : "").trim()
      });
    }

    // duplicates
    const duplicates = []; const keptFinal = [];
    const dupMap = new Map(); // sig -> {line, used}
    for (const r of kept) {
      const sig = [r.key, r.date, r.amountCents, r.taxCents, r.type].join("|");
      const prev = dupMap.get(sig);
      if (prev && !prev.used) {
        prev.used = true;
        duplicates.push({ order: r.key, heldLine: r.line, matchedLine: prev.line, date: r.date, amountCents: r.amountCents });
        continue;
      }
      dupMap.set(sig, { line: r.line, used: false }); // this row is now the available explainer
      keptFinal.push(r);
    }

    // refund matching
    const firstSaleByKey = new Map();
    for (const r of keptFinal) if (r.type === "sale" && !firstSaleByKey.has(r.key)) firstSaleByKey.set(r.key, r);
    const orphanRefunds = [], overRefunds = [];
    const refundedByKey = new Map();
    const counted = [];
    for (const r of keptFinal) {
      if (r.type === "refund") {
        const sale = firstSaleByKey.get(r.key);
        if (!sale) { orphanRefunds.push({ line: r.line, order: r.key, date: r.date, amountCents: r.amountCents, taxCents: r.taxCents }); continue; }
        const run = refundedByKey.get(r.key) || 0;
        if (run + r.amountCents > sale.amountCents) {
          overRefunds.push({ line: r.line, order: r.key, date: r.date, amountCents: r.amountCents, taxCents: r.taxCents, saleLine: sale.line });
          continue;
        }
        refundedByKey.set(r.key, run + r.amountCents);
        r.matchedSale = sale;
      }
      counted.push(r);
    }

    // classification
    function classify(r) {
      let expected, rateRow;
      if (r.type === "sale") {
        rateRow = rateOn(r.date);
        expected = r.exemptRef ? 0 : expectedTax(r.amountCents, rateRow.rateMicro);
      } else {
        rateRow = rateOn(r.matchedSale.date);
        expected = (r.exemptRef || r.matchedSale.exemptRef) ? 0 : expectedTax(r.amountCents, rateRow.rateMicro);
      }
      const diff = r.type === "sale" ? r.taxCents - expected : expected - r.taxCents;
      let kind = null, gap = 0;
      if (diff < -tol) { kind = "under"; gap = -diff; }
      else if (diff > tol) { kind = "over"; gap = diff; }
      const untaxed = r.type === "sale" && r.taxCents === 0 && !r.exemptRef && expected > tol;
      const taxedExempt = r.type === "sale" && !!r.exemptRef && r.taxCents > tol;
      return { expected, diff, kind, gap, untaxed, taxedExempt, rateRow };
    }

    const findings = [];
    let owed = 0, collected = 0, under = 0, over = 0;
    let underCount = 0, overCount = 0, untaxedCount = 0, taxedExemptCount = 0, cleanCount = 0, underSpotlightCount = 0;
    const periodMap = new Map();
    let first = null, last = null;
    for (const r of counted) {
      const c = classify(r);
      const sign = r.type === "sale" ? 1 : -1;
      owed += sign * c.expected; collected += sign * r.taxCents;
      const p = periodOf(r.date, cadence);
      const pe = periodMap.get(p) || { period: p, owedCents: 0, collectedCents: 0, gapCents: 0, rowCount: 0 };
      pe.owedCents += sign * c.expected; pe.collectedCents += sign * r.taxCents; pe.rowCount++;
      periodMap.set(p, pe);
      if (first === null || r.date < first) first = r.date;
      if (last === null || r.date > last) last = r.date;
      if (c.kind === "under") { underCount++; under += c.gap; if (c.untaxed) untaxedCount++; }
      else if (c.kind === "over") { overCount++; over += c.gap; if (c.taxedExempt) taxedExemptCount++; }
      else { cleanCount++; continue; }
      if (c.gap >= spot) {
        findings.push({
          line: r.line, order: r.key, date: r.date, type: r.type,
          amountCents: r.amountCents, taxCents: r.taxCents, expectedCents: c.expected,
          gapCents: c.gap, kind: c.kind, untaxed: c.untaxed, taxedExempt: c.taxedExempt,
          rateMicro: c.rateRow.rateMicro, rateDate: c.rateRow.effective
        });
      } else underSpotlightCount++;
    }
    const periods = [...periodMap.values()].sort((a, b) => a.period < b.period ? -1 : 1);
    periods.forEach(p => { p.gapCents = p.owedCents - p.collectedCents; });
    const gap = owed - collected;

    findings.sort((a, b) => b.gapCents - a.gapCents || a.line - b.line);
    refusals.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file === "rates" ? -1 : 1));
    orphanRefunds.sort((a, b) => a.line - b.line);
    overRefunds.sort((a, b) => a.line - b.line);
    duplicates.sort((a, b) => a.order < b.order ? -1 : a.order > b.order ? 1 : a.heldLine - b.heldLine);

    const absGap = Math.abs(gap);
    const gapPct = owed > 0 ? Math.floor((absGap * 2000 + owed) / (2 * owed)) / 10 : 0;
    const banner = owed > 0 && absGap * 100 > owed;

    // ---- self-audit ----
    const totalRows = (sRows.length - 1) + (rRows.length - 1);
    const refusedN = refusals.length, heldN = duplicates.length;
    const checks = [];
    checks.push({ name: "refusal rate <= 10%", pass: refusedN * 10 <= totalRows });
    {
      let po = 0, pc = 0, pg = true;
      for (const p of periods) { po += p.owedCents; pc += p.collectedCents; if (p.gapCents !== p.owedCents - p.collectedCents) pg = false; }
      checks.push({ name: "money conservation", pass: po === owed && pc === collected && pg && gap === owed - collected });
    }
    {
      let ok = true;
      let o2 = 0, c2 = 0, u2 = 0, v2 = 0, uc = 0, oc2 = 0, cc = 0;
      for (let i = counted.length - 1; i >= 0; i--) {
        const r = counted[i]; const c = classify(r);
        const sign = r.type === "sale" ? 1 : -1;
        o2 += sign * c.expected; c2 += sign * r.taxCents;
        if (c.kind === "under") { uc++; u2 += c.gap; }
        else if (c.kind === "over") { oc2++; v2 += c.gap; }
        else cc++;
      }
      ok = o2 === owed && c2 === collected && u2 === under && v2 === over &&
           uc === underCount && oc2 === overCount && cc === cleanCount;
      checks.push({ name: "recount", pass: ok });
    }
    {
      const used = new Set(); let ok = true;
      const lines = new Set(keptFinal.map(r => r.line));
      for (const d of duplicates) {
        if (!lines.has(d.matchedLine) || d.matchedLine === d.heldLine || used.has(d.matchedLine)) { ok = false; break; }
        used.add(d.matchedLine);
      }
      checks.push({ name: "duplicate explainers", pass: ok });
    }
    const pass = checks.every(c => c.pass);

    const out = {
      rows: { total: totalRows, kept: totalRows - refusedN - heldN, refused: refusedN, held: heldN },
      refusals,
      rates: keptRates.map(r => ({ line: r.line, effective: r.effective, rateMicro: r.rateMicro })),
      findings, periods, orphanRefunds, overRefunds, duplicates,
      totals: {
        owedCents: owed, collectedCents: collected, gapCents: gap,
        underCents: under, overCents: over,
        underCount, overCount, untaxedCount, taxedExemptCount, cleanCount,
        underSpotlightCount, gapPct
      },
      banner,
      selfAudit: { pass, checks },
      span: { first, last }
    };
    if (!pass) {
      out.findings = []; out.periods = []; out.orphanRefunds = []; out.overRefunds = []; out.duplicates = [];
      out.totals = null; out.banner = false; out.withheld = true;
    }
    return out;
  }

  const ENGINE = { audit };
  if (typeof module !== "undefined" && module.exports) module.exports = ENGINE;
  else root.ENGINE = ENGINE;
})(typeof window !== "undefined" ? window : globalThis);
