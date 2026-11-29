/* v1 — the naive build (prompt 1), kept RUNNABLE so you can watch it be wrong.
   Its lies, labeled:
   L1: applies the NEWEST rate in the rates file to every sale, whatever its date —
       a rate change mid-year makes every earlier row look wrong.
   L2: floating-point dollars and toFixed rounding, not integer cents.
   L3: refund rows are added like sales (it never reads the Type column).
   L4: the Exempt Ref column is never read — certificate sales look "undertaxed".
   L5: rows it cannot parse DISSOLVE silently — no refusals, no line numbers.
   L6: a pasted-twice row counts twice. */
(function (root) {
  function parse(text) {
    const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter(l => l.trim());
    const head = lines[0].split(",").map(h => h.trim().toLowerCase());
    return lines.slice(1).map(l => {
      const cells = l.split(",");          // L5: no quoted-field handling either
      const o = {}; head.forEach((h, i) => o[h] = (cells[i] || "").trim());
      return o;
    });
  }
  function auditV1(salesCsv, ratesCsv) {
    const rates = parse(ratesCsv).map(r => parseFloat(r.rate)).filter(x => !isNaN(x));
    const rate = rates.length ? rates[rates.length - 1] / 100 : 0;   // L1: newest rate for everything
    let shouldHave = 0, collected = 0, wrongRows = 0, rowsRead = 0;
    for (const r of parse(salesCsv)) {
      const amt = parseFloat((r.amount || "").replace(/[$,]/g, ""));
      const tax = parseFloat((r.tax || "").replace(/[$,]/g, ""));
      if (isNaN(amt) || isNaN(tax)) continue;                        // L5: dissolves
      rowsRead++;                                                     // L3+L6: refunds and dups add
      const expect = +(amt * rate).toFixed(2);                        // L2+L4
      shouldHave += expect; collected += tax;
      if (Math.abs(expect - tax) > 0.009) wrongRows++;
    }
    const gap = +(shouldHave - collected).toFixed(2);
    if (gap <= 0) console.error("V24 GUARD: v1 stopped being wrong — rebuild the demo");
    return {
      rate, rowsRead, wrongRows,
      shouldHave: +shouldHave.toFixed(2), collected: +collected.toFixed(2), gap,
      verdict: "Your register undercollected $" + gap.toFixed(2) +
               " across " + wrongRows + " sales. It has been shorting you all year — raise it with your POS company."
    };
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { auditV1 };
  else root.ENGINE_V1 = { auditV1 };
})(typeof window !== "undefined" ? window : globalThis);
