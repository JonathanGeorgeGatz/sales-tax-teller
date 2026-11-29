# The Sales Tax Teller — SPEC (the law)

A single-file, offline HTML tool for any shop that collects sales tax at the register. It
takes the two lists the owner already has — the register's sales export and the shop's own
rate schedule (what the combined rate was, and since when) — and recomputes every row's
tax the way the state will: at the rate in effect on the day of the sale. It names every
row where the register collected too little or too much, prices the gap by filing period,
and refuses what it cannot read, line by line.

## 1. Inputs

Two CSV files, each with a header row; columns matched case-insensitively after trimming;
extra columns ignored; rows processed in file order. A leading UTF-8 BOM is ignored.
Line numbers in output are LOGICAL row numbers (the header is line 1, the first data row
line 2); no fixture or export this tool handles embeds newlines inside quoted fields.
Quoted fields (RFC-4180 style, `""` escaping) are supported.

- **Sales** (the register export): `Date`, `Order`, `Amount` (the taxable amount before
  tax), `Tax` (the tax the register collected), `Item` (optional), `Type` (optional:
  `sale` or `refund`, case-insensitive, empty means `sale`), `Exempt Ref` (optional: the
  exemption/resale certificate reference on file; empty means none).
- **Rates** (the owner's rate schedule): `Effective`, `Rate` (the combined percent in
  effect from that date, e.g. `8.25` or `8.25%`).

Required columns: Sales `Date`, `Order`, `Amount`, `Tax`; Rates `Effective`, `Rate`.

## 2. Row validation (refusals)

Money is held as INTEGER CENTS. Rates are held as integers in units of one millionth
(`8.25%` = 82500; a rate may have at most 4 decimal places in percent). Dates are strict: `YYYY-MM-DD` means zero-padded 4-2-2
(`2026-1-5` is `bad date`); `M/D/YYYY` allows 1–2 digit month and day with a 4-digit
year. Dates must be real calendar dates (leap rules apply).

A row is REFUSED, with its file, line number and a canonical reason, on the first failing
check in this order.

Rates rows:
1. `bad date` — Effective does not parse as above.
2. `bad rate` — Rate, after stripping one trailing `%` and whitespace: not a plain
   decimal number with at least one digit before the point (`.5` is refused), more than
   4 decimal places, negative, or greater than 25. Zero is allowed.
3. `duplicate effective date` — an earlier KEPT rates row has the same Effective date.

Sales rows:
1. `bad date` — Date does not parse.
2. `blank order` — Order empty after trimming.
3. `bad amount` — Amount does not parse: strip `$`, `,` and whitespace; a plain decimal
   number with at least one digit before the point and at most 2 decimal places;
   NEGATIVE is refused (refunds are positive rows marked by Type); zero is allowed.
4. `bad tax` — Tax does not parse (same parse as Amount); negative refused; zero allowed.
5. `bad type` — Type, after trimming and lowercasing, is not empty, `sale` or `refund`.
6. `no rate in effect` — the row's date is earlier than the earliest kept rates row's
   Effective date (checked after the rates file is fully validated).

If ALL rates rows are refused, every sales row is refused with `no rate in effect`.

## 3. Order key

Trim, collapse internal whitespace runs to one space, uppercase. `ord-1041 ` and
`Ord-1041` are the same order.

## 4. Duplicates (sales)

In file order: a sales row whose (order key, date, amount cents, tax cents, type) all
equal an earlier kept, not-already-held sales row's is HELD as a duplicate. Each earlier
row explains at most one held row, and the LATEST kept row with that signature is the
available explainer: of three identical rows, the second is held against the first and
the third is kept (becoming the explainer for a fourth). Held rows are excluded from all tax math; they are
listed with both line numbers. Rates rows are never held (a repeated date is refused
by §2).

## 5. The rate in effect

The rate in effect on day D is the Rate of the kept rates row with the latest Effective
date ≤ D. Rates rows never expire; each applies until the next Effective date.

## 6. Expected tax

`rateMicro` is the rate held in units of ONE MILLIONTH (`8.25%` → `0.0825` → rateMicro
`82_500`; `10.1881%` → `101_881`). For a non-exempt sale row the expected tax is amount ×
rate rounded HALF-UP to the cent, computed integer-exact:
`expectedCents = floor((amountCents × rateMicro + 500_000) / 1_000_000)`.

For a sale row with a non-empty Exempt Ref: `expectedCents = 0`.

For a refund row: the MATCHED SALE's date decides the rate. A refund row matches the
EARLIEST kept sale row (smallest line number) with the same order key. If the refund is
exempt-marked OR its matched sale is exempt-marked, expected refund tax is 0; otherwise
`expectedCents` is computed from the refund's own amount at the rate in effect on the
MATCHED SALE's date (same rounding). A refund with no matching kept sale row is an
ORPHAN REFUND: it is kept and listed, but excluded from all tax totals and findings
below. A refund row dated before its matched sale's date is still matched (the match is
by order key only).

**Over-refund:** per order key, walk kept refund rows in file order; a refund row that
would make the running refunded amount cents exceed the matched sale's amount cents is an
OVER-REFUND: listed, and excluded from tax totals and findings (the rows before it on
the same order stay counted). An over-refund row does NOT advance the running total:
only counted refund rows do, so a later small refund that still fits inside the sale is
counted normally.

## 7. Row findings

Each kept, counted sales row (sales and matched refunds; orphan refunds and over-refunds
are excluded) gets `diffCents`:

- sale: `diffCents = taxCents − expectedCents`
- refund: `diffCents = expectedCents − taxCents` (giving back MORE tax than expected
  shorts the drawer exactly like undercollecting a sale)

With the TOLERANCE dial `t` (cents):
- `|diffCents| ≤ t` → the row is CLEAN.
- `diffCents < −t` → the row is UNDERCOLLECTED, `gapCents = −diffCents`.
- `diffCents > t` → the row is OVERCOLLECTED, `gapCents = diffCents`.
- Additionally, a SALE row with `taxCents = 0`, no Exempt Ref, and
  `expectedCents > t` is marked UNTAXED (it is an undercollected row; `untaxed: true`).
- A SALE row with a non-empty Exempt Ref and `taxCents > t` is marked TAXED-EXEMPT
  (it is an overcollected row; `taxedExempt: true`).

**Tolerance dial** — 0¢, 1¢ or 2¢; DEFAULT 1¢.

**Spotlight dial** — $0, $1 or $5 (0 / 100 / 500 cents); DEFAULT $1: a finding row
appears in the `findings` list only when `gapCents ≥` the spotlight; rows under the
spotlight are left out of `findings`, counted in `totals.underSpotlightCount`, and still
count in every total.

## 8. Filing periods

**Cadence dial** — `monthly` or `quarterly`; DEFAULT monthly. A counted row's period is
its date's calendar month (`YYYY-MM`) or calendar quarter (`YYYY-Q1`..`YYYY-Q4`).

Per period, in cents (sales add, refunds subtract):
- `owedCents` = Σ expected of counted sale rows − Σ expected of counted refund rows.
- `collectedCents` = Σ tax of counted sale rows − Σ tax of counted refund rows.
- `gapCents = owedCents − collectedCents` (positive: the drawer is short).
Periods appear when they have at least one counted row; sorted ascending.

## 9. Totals and the banner

- `owedCents`, `collectedCents`, `gapCents` — the same sums over all counted rows.
- `underCents` — Σ gapCents of undercollected rows. `overCents` — Σ gapCents of
  overcollected rows. (Note `underCents − overCents` need NOT equal `gapCents`: rows
  within tolerance still carry their pennies into owed vs collected.)
- `gapPct` = |gapCents| / owedCents × 100, rounded half-up to one decimal, computed
  integer-exact as `floor((|gap| × 2000 + owed) / (2 × owed)) / 10`; 0 when
  `owedCents ≤ 0`.

**Banner: when |gapCents| × 100 > owedCents (the net gap exceeds 1.0% of what is owed,
integer-exact) and owedCents > 0, the page prints DO NOT FILE FROM THE POS TOTAL.**

## 10. Self-audit (trust pass)

ALL must hold, or the page prints **DO NOT TRUST THIS AUDIT** and withholds every finding
(refusals stay visible). Withheld output shape: `findings`, `periods`, `orphanRefunds`,
`overRefunds`, `duplicates` emptied to `[]`, `totals` null, `banner` false,
`withheld: true`; `rows`, `refusals`, `selfAudit`, `rates`, `span` stay.
1. Refused rows ≤ 10% of all data rows (both files combined).
2. Money conservation: Σ period owedCents = totals.owedCents, Σ period collectedCents =
   totals.collectedCents, every period's gapCents = its owed − collected, and
   totals.gapCents = totals.owedCents − totals.collectedCents.
3. Recount: every counted row re-classified in REVERSE file order, rates looked up from
   scratch; every row class and every total must come out identical.
4. Every held duplicate's explaining row exists, is distinct, used at most once.

## 11. Output

Pure function:
`audit(salesCsv, ratesCsv, {toleranceCents, spotlightCents, cadence})` →

```
{
  rows: {total, kept, refused, held},   // total = all data rows in both files;
                                        // kept = total - refused - held
  refusals: [{file: "sales"|"rates", line, reason}],
  rates: [{line, effective, rateMicro}],          // kept rates rows, by effective asc
  findings: [{line, order, date, type,            // "sale"|"refund"
              amountCents, taxCents, expectedCents, gapCents,
              kind,                               // "under"|"over"
              untaxed, taxedExempt,               // booleans
              rateMicro, rateDate}],              // the rate applied and its row's
                                                  // effective date
  periods: [{period, owedCents, collectedCents, gapCents, rowCount}],
  orphanRefunds: [{line, order, date, amountCents, taxCents}],
  overRefunds: [{line, order, date, amountCents, taxCents, saleLine}],
  duplicates: [{order, heldLine, matchedLine, date, amountCents}],
  totals: {owedCents, collectedCents, gapCents, underCents, overCents,
           underCount, overCount, untaxedCount, taxedExemptCount, cleanCount,
           underSpotlightCount, gapPct},
  banner: true|false,
  selfAudit: {pass, checks: [{name, pass}]},
  span: {first, last}                  // first/last counted row dates, "YYYY-MM-DD",
                                       // null/null when no counted rows
}
```

`underCount`/`overCount` count ALL under/overcollected rows (spotlight ignored);
`cleanCount` the clean counted rows; `underSpotlightCount` the finding rows (under OR
over) left out of `findings` by the spotlight.

Sorting: refusals by (file: rates first, then sales; line); findings by gapCents desc,
then line; periods by period asc; orphanRefunds and overRefunds by line; duplicates by
order key, then heldLine. Dates in output as `YYYY-MM-DD`. Self-audit check names,
exactly: `refusal rate <= 10%`, `money conservation`, `recount`,
`duplicate explainers`.

Errors: `{"error": "empty file: <which>"}` for an empty/whitespace-only input
("sales" or "rates"), `{"error": "missing required column: <Name> (<which>)"}` for
the first missing column, checking Sales' (Date, Order, Amount, Tax) then Rates'
(Effective, Rate).

## 12. No network, no accounts

One HTML file, fully offline; the test suite runs it with the network blocked.
