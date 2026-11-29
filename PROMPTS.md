# The three prompts, exactly as sent (Build It With AI — Episode 45)

## Prompt 1 — the opening ask (produces v1.html, kept in this kit)

> Here are two CSV files from my toy and hobby shop. sales.csv is the register export:
> every order with its date, what it was, the amount before tax, the tax the register
> collected, whether it was a sale or a refund, and the exemption certificate on file if
> there was one. rates.csv is my own note of the combined sales tax rate here and the date
> each rate took effect. Build me a single HTML page I can open in a browser that reads
> both files and tells me which rows collected the wrong tax.

## Prompt 2 — spelling it out (produces v2.html, kept in this kit)

> That's wrong: it taxed the whole year at the newest rate and a quarter of my file just
> vanished. Rebuild it properly. The rate that applies to a sale is the one in effect on
> that sale's date; a refund hands back the tax its original sale carried; a certificate
> on file means no tax was due; and every row you cannot read gets reported to me, not
> skipped. Total what the drawer is short or over by filing period, and be strict.

## Prompt 3 — the law (produces Sales_Tax_Teller.html, the shipped tool)

> Still wrong — now it's strict about rules nobody made. Throw it away and build it to
> this exact law, no improvising:
>
> [the full SPEC.md was pasted here — it ships in this kit as SPEC.md]
>
> Money in integer cents, rates in integer millionths, strict calendar dates, the rate in
> effect on the sale's own day, refunds reversed at their sale's rate, duplicates held not
> counted, orphan and over-refunds parked loud, the tolerance / spotlight / cadence dials,
> the banner past one percent, and the self-audit that withholds every finding when its
> checks fail. Single offline HTML file, no network, stable element ids, and the engine as
> a pure function the test suite can call.
