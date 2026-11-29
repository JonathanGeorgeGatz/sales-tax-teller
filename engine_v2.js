/* v2 — the strict-sounding build (prompt 2), kept RUNNABLE so you can watch it be wrong.
   Its lies, labeled:
   L1: "certificates are usually expired" — it TAXES every exempt-certificate sale.
   L2: refunds reversed at the rate on the REFUND's date, not the original sale's.
   L3: rounds every expected tax UP to the next cent, "to be safe".
   L4: an orphan refund (no matching sale in the file) is accepted and subtracted
       as if its sale existed.
   L5: a refund larger than its sale is accepted and subtracted in full.
   L6: unreadable rows are "estimated" at the file's average tax and counted. */
(function (root) {
  function parse(text) {
    const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter(l => l.trim());
    const head = lines[0].split(",").map(h => h.trim().toLowerCase());
    return lines.slice(1).map((l, i) => {
      const cells = l.split(",");
      const o = { __line: i + 2 }; head.forEach((h, k) => o[h] = (cells[k] || "").trim());
      return o;
    });
  }
  function auditV2(salesCsv, ratesCsv) {
    const rr = parse(ratesCsv)
      .map(r => ({ d: r.effective, rate: parseFloat(r.rate) / 100 }))
      .filter(r => !isNaN(r.rate)).sort((a, b) => a.d < b.d ? -1 : 1);
    const on = d => { let best = rr[0]; for (const r of rr) if (r.d <= d) best = r; return (best || { rate: 0 }).rate; };
    let owed = 0, collected = 0, estimated = 0, flagged = 0;
    const taxes = [];
    const rows = parse(salesCsv);
    for (const r of rows) { const t = parseFloat(r.tax); if (!isNaN(t)) taxes.push(t); }
    const avgTax = taxes.length ? taxes.reduce((a, b) => a + b, 0) / taxes.length : 0;
    for (const r of rows) {
      const amt = parseFloat((r.amount || "").replace(/[$,]/g, ""));
      const tax = parseFloat((r.tax || "").replace(/[$,]/g, ""));
      const refund = (r.type || "").toLowerCase() === "refund";
      if (isNaN(amt) || isNaN(tax)) {                       // L6: estimates the unreadable
        owed += avgTax; collected += avgTax; estimated++; continue;
      }
      const rate = on(r.date);                              // L2: refund uses its own date
      const expect = Math.ceil(amt * rate * 100) / 100;     // L3: always up
      if (refund) { owed -= expect; collected -= tax; }     // L4+L5: every refund subtracts
      else { owed += expect; collected += tax; }            // L1: exempt rows taxed like any other
      if (Math.abs(expect - tax) > 0.009) flagged++;
    }
    const due = +(owed - collected).toFixed(2);
    if (due < 500) console.error("V24 GUARD: v2 stopped being wrong — rebuild the demo");
    return {
      owed: +owed.toFixed(2), collected: +collected.toFixed(2), due, flagged, estimated,
      verdict: "STRICT AUDIT: you owe the state $" + due.toFixed(2) +
               " you never collected. Set it aside today and amend your filings immediately."
    };
  }
  if (typeof module !== "undefined" && module.exports) module.exports = { auditV2 };
  else root.ENGINE_V2 = { auditV2 };
})(typeof window !== "undefined" ? window : globalThis);
