# The Sales Tax Teller — free tool (Build It With AI, Episode 45)

Open `Sales_Tax_Teller.html` in any browser. It runs entirely on your computer: no
uploads, no account, no network. Load your register's sales export and your own rate
schedule, or press **Try the sample business** to watch it count the drawer at
Pennywhistle Toy &amp; Hobby, the fictional shop every number in the episode comes from.

## Files

- `Sales_Tax_Teller.html` — the tool. One file, offline.
- `sample/sales.csv`, `sample/rates.csv` — Pennywhistle's register export and rate
  history (fictional).
- `sample/wrecked_sales.csv` — the mangled copy that makes the tool refuse the job.
- `v1.html`, `v2.html` — the two wrong builds, kept RUNNABLE with their lies annotated in
  the source, so you can watch them be wrong.
- `SPEC.md` — the law the final build implements.
- `PROMPTS.md` — the three prompts, exactly as sent.
- `checker.py` — the rival implementation, written blind from the spec by a separate
  session; run `python3 checker.py sample/sales.csv sample/rates.csv` and compare.
- `engine.js`, `engine_v1.js`, `engine_v2.js` — the engines on their own.

## Your own books

Export your register's sales and rename the columns to match:

- Sales: `Date, Order, Item, Amount, Tax, Type, Exempt Ref` (Item, Type and Exempt Ref
  are optional; Amount is the pre-tax amount; Type is `sale` or `refund`).
- Rates: `Effective, Rate` — your own note of the combined rate and the date each one
  took effect. Your state's revenue site has the history; so does your old paperwork.

Dates as `2026-03-05` or `3/5/2026`. The order ids just have to match between a sale and
its refund — the Teller is forgiving about case and spacing, strict about everything else.

## The numbers behind the episode

On the frozen sample at the default dials: the state will count $6,600.34 · the register
collected $6,292.69 · set aside $307.65 = 4.7% → DO NOT FILE FROM THE POS TOTAL ·
147 rows collected the wrong tax (70 of a dollar or more) · 25 never taxed at all · one
exempt-certificate order charged $56.10 it shouldn't have been · third-quarter return
alone $201.22 short · one orphan refund, one over-refund, one pasted-twice row held ·
7 of 401 rows refused by name.

It counts arithmetic, not law: which items are taxable in your state, and what you file,
stays between you and your accountant. Not tax, legal or financial advice.
