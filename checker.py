#!/usr/bin/env python3
"""The Sales Tax Teller — rival checker implementation (spec-only, blind).

CLI:
  python3 checker.py <sales.csv> <rates.csv> [toleranceCents] [spotlightCents] [cadence]

Prints exactly one line: canonical JSON of the audit result.
"""
import sys
import json
import re
import bisect
from datetime import date as Date


# ---------------------------------------------------------------- CSV parsing

def strip_bom(text):
    if text.startswith('﻿'):
        return text[1:]
    return text


def split_lines(text):
    text = strip_bom(text)
    lines = text.split('\n')
    lines = [l[:-1] if l.endswith('\r') else l for l in lines]
    # trailing blank lines ignored
    while lines and lines[-1].strip() == '':
        lines.pop()
    return lines


def parse_record(line):
    """RFC-4180 style single-line record parser with "" escaping."""
    fields = []
    cur = []
    i = 0
    n = len(line)
    inq = False
    while i < n:
        c = line[i]
        if inq:
            if c == '"':
                if i + 1 < n and line[i + 1] == '"':
                    cur.append('"')
                    i += 2
                else:
                    inq = False
                    i += 1
            else:
                cur.append(c)
                i += 1
        else:
            if c == '"':
                inq = True
                i += 1
            elif c == ',':
                fields.append(''.join(cur))
                cur = []
                i += 1
            else:
                cur.append(c)
                i += 1
    fields.append(''.join(cur))
    return fields


# ---------------------------------------------------------------- field parsing

def parse_date(s):
    s = s.strip()
    m = re.fullmatch(r'(\d{4})-(\d{2})-(\d{2})', s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    else:
        m = re.fullmatch(r'(\d{1,2})/(\d{1,2})/(\d{4})', s)
        if not m:
            return None
        mo, d, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
    try:
        return Date(y, mo, d)
    except ValueError:
        return None


def parse_money(s):
    """Strip $, commas, whitespace; plain decimal, >=1 digit before point,
    <=2 decimal places. Returns signed integer cents or None."""
    t = re.sub(r'[\s$,]', '', s)
    m = re.fullmatch(r'(-?)(\d+)(?:\.(\d{0,2}))?', t)
    if not m:
        return None
    frac = (m.group(3) or '').ljust(2, '0')
    cents = int(m.group(2)) * 100 + int(frac)
    if m.group(1):
        cents = -cents
    return cents


def parse_rate(s):
    """Returns rateMicro (int, units of one millionth) or None if bad."""
    t = s.strip()
    if t.endswith('%'):
        t = t[:-1]
    t = t.strip()
    m = re.fullmatch(r'(-?)(\d+)(?:\.(\d*))?', t)
    if not m:
        return None
    frac = m.group(3) if m.group(3) is not None else ''
    if len(frac) > 4:
        return None
    intpart = int(m.group(2))
    if frac:
        micro = intpart * 10000 + int(frac.ljust(4, '0'))
    else:
        micro = intpart * 10000
    if m.group(1) and micro != 0:
        return None  # negative
    if micro > 250000:
        return None  # greater than 25
    return micro


def order_key(s):
    return ' '.join(s.split()).upper()


def iso(d):
    return '%04d-%02d-%02d' % (d.year, d.month, d.day)


def period_key(d, cadence):
    if cadence == 'quarterly':
        return '%04d-Q%d' % (d.year, (d.month - 1) // 3 + 1)
    return '%04d-%02d' % (d.year, d.month)


# ---------------------------------------------------------------- the audit

def audit(sales_csv, rates_csv, opts=None):
    opts = opts or {}
    tol = opts.get('toleranceCents', 1)
    spot = opts.get('spotlightCents', 100)
    cadence = opts.get('cadence', 'monthly')

    # error: empty files
    if strip_bom(sales_csv).strip() == '':
        return {"error": "empty file: sales"}
    if strip_bom(rates_csv).strip() == '':
        return {"error": "empty file: rates"}

    s_recs = [parse_record(l) for l in split_lines(sales_csv)]
    r_recs = [parse_record(l) for l in split_lines(rates_csv)]

    def build_cols(header):
        cols = {}
        for i, h in enumerate(header):
            k = h.strip().lower()
            if k not in cols:
                cols[k] = i
        return cols

    s_cols = build_cols(s_recs[0]) if s_recs else {}
    r_cols = build_cols(r_recs[0]) if r_recs else {}

    # error: missing required columns — Sales first, then Rates
    for name in ('Date', 'Order', 'Amount', 'Tax'):
        if name.lower() not in s_cols:
            return {"error": "missing required column: %s (sales)" % name}
    for name in ('Effective', 'Rate'):
        if name.lower() not in r_cols:
            return {"error": "missing required column: %s (rates)" % name}

    def fld(rec, cols, name):
        i = cols.get(name.lower())
        if i is None or i >= len(rec):
            return ''
        return rec[i]

    refusals = []

    # ----- rates validation
    kept_rates = []
    seen_eff = set()
    for idx in range(1, len(r_recs)):
        line = idx + 1
        rec = r_recs[idx]
        d = parse_date(fld(rec, r_cols, 'Effective'))
        if d is None:
            refusals.append({'file': 'rates', 'line': line, 'reason': 'bad date'})
            continue
        micro = parse_rate(fld(rec, r_cols, 'Rate'))
        if micro is None:
            refusals.append({'file': 'rates', 'line': line, 'reason': 'bad rate'})
            continue
        if d in seen_eff:
            refusals.append({'file': 'rates', 'line': line,
                             'reason': 'duplicate effective date'})
            continue
        seen_eff.add(d)
        kept_rates.append({'line': line, 'date': d, 'micro': micro})

    rs_sorted = sorted(kept_rates, key=lambda r: r['date'])
    r_dates = [r['date'] for r in rs_sorted]
    min_eff = r_dates[0] if r_dates else None

    def rate_for(d):
        i = bisect.bisect_right(r_dates, d) - 1
        return rs_sorted[i]

    # ----- sales validation
    valid = []
    for idx in range(1, len(s_recs)):
        line = idx + 1
        rec = s_recs[idx]
        d = parse_date(fld(rec, s_cols, 'Date'))
        if d is None:
            refusals.append({'file': 'sales', 'line': line, 'reason': 'bad date'})
            continue
        okey = order_key(fld(rec, s_cols, 'Order'))
        if okey == '':
            refusals.append({'file': 'sales', 'line': line, 'reason': 'blank order'})
            continue
        amt = parse_money(fld(rec, s_cols, 'Amount'))
        if amt is None or amt < 0:
            refusals.append({'file': 'sales', 'line': line, 'reason': 'bad amount'})
            continue
        tax = parse_money(fld(rec, s_cols, 'Tax'))
        if tax is None or tax < 0:
            refusals.append({'file': 'sales', 'line': line, 'reason': 'bad tax'})
            continue
        ty = fld(rec, s_cols, 'Type').strip().lower()
        if ty == '':
            ty = 'sale'
        elif ty not in ('sale', 'refund'):
            refusals.append({'file': 'sales', 'line': line, 'reason': 'bad type'})
            continue
        if min_eff is None or d < min_eff:
            refusals.append({'file': 'sales', 'line': line,
                             'reason': 'no rate in effect'})
            continue
        exempt = fld(rec, s_cols, 'Exempt Ref').strip() != ''
        valid.append({'line': line, 'okey': okey, 'date': d, 'amt': amt,
                      'tax': tax, 'type': ty, 'exempt': exempt})

    # ----- duplicates (held)
    duplicates = []
    explain = {}  # signature -> line of available explainer, or None if used
    kept_rows = []
    for row in valid:
        sig = (row['okey'], row['date'], row['amt'], row['tax'], row['type'])
        ex = explain.get(sig)
        if ex:
            duplicates.append({'order': row['okey'], 'heldLine': row['line'],
                               'matchedLine': ex, 'date': iso(row['date']),
                               'amountCents': row['amt']})
            explain[sig] = None
        else:
            kept_rows.append(row)
            explain[sig] = row['line']

    # ----- refund matching, orphans, over-refunds
    first_sale = {}
    for row in kept_rows:
        if row['type'] == 'sale' and row['okey'] not in first_sale:
            first_sale[row['okey']] = row

    orphan_refunds = []
    over_refunds = []
    counted = []
    running = {}
    for row in kept_rows:
        if row['type'] == 'sale':
            counted.append(row)
        else:
            sale = first_sale.get(row['okey'])
            if sale is None:
                orphan_refunds.append({'line': row['line'], 'order': row['okey'],
                                       'date': iso(row['date']),
                                       'amountCents': row['amt'],
                                       'taxCents': row['tax']})
            else:
                tot = running.get(row['okey'], 0) + row['amt']
                if tot > sale['amt']:
                    # over-refund: excluded, does NOT advance the running total
                    over_refunds.append({'line': row['line'], 'order': row['okey'],
                                         'date': iso(row['date']),
                                         'amountCents': row['amt'],
                                         'taxCents': row['tax'],
                                         'saleLine': sale['line']})
                else:
                    running[row['okey']] = tot
                    row['sale'] = sale
                    counted.append(row)

    # ----- classification
    def classify(row):
        if row['type'] == 'sale':
            r = rate_for(row['date'])
            if row['exempt']:
                exp = 0
            else:
                exp = (row['amt'] * r['micro'] + 500000) // 1000000
            diff = row['tax'] - exp
        else:
            sale = row['sale']
            r = rate_for(sale['date'])
            if row['exempt'] or sale['exempt']:
                exp = 0
            else:
                exp = (row['amt'] * r['micro'] + 500000) // 1000000
            diff = exp - row['tax']
        untaxed = (row['type'] == 'sale' and row['tax'] == 0
                   and not row['exempt'] and exp > tol)
        taxed_exempt = (row['type'] == 'sale' and row['exempt']
                        and row['tax'] > tol)
        if diff < -tol:
            kind = 'under'
        elif diff > tol:
            kind = 'over'
        else:
            kind = 'clean'
        return {'exp': exp, 'diff': diff, 'kind': kind, 'untaxed': untaxed,
                'taxedExempt': taxed_exempt,
                'rateMicro': r['micro'], 'rateDate': iso(r['date'])}

    findings = []
    owed = 0
    collected = 0
    under_cents = 0
    over_cents = 0
    under_count = 0
    over_count = 0
    untaxed_count = 0
    taxed_exempt_count = 0
    clean_count = 0
    under_spot = 0
    periods = {}
    for row in counted:
        c = classify(row)
        row['_class'] = c
        sgn = 1 if row['type'] == 'sale' else -1
        owed += sgn * c['exp']
        collected += sgn * row['tax']
        pk = period_key(row['date'], cadence)
        p = periods.setdefault(pk, {'period': pk, 'owedCents': 0,
                                    'collectedCents': 0, 'rowCount': 0})
        p['owedCents'] += sgn * c['exp']
        p['collectedCents'] += sgn * row['tax']
        p['rowCount'] += 1
        if c['kind'] == 'clean':
            clean_count += 1
        else:
            gap = -c['diff'] if c['kind'] == 'under' else c['diff']
            if c['kind'] == 'under':
                under_count += 1
                under_cents += gap
            else:
                over_count += 1
                over_cents += gap
            if c['untaxed']:
                untaxed_count += 1
            if c['taxedExempt']:
                taxed_exempt_count += 1
            if gap >= spot:
                findings.append({'line': row['line'], 'order': row['okey'],
                                 'date': iso(row['date']), 'type': row['type'],
                                 'amountCents': row['amt'],
                                 'taxCents': row['tax'],
                                 'expectedCents': c['exp'], 'gapCents': gap,
                                 'kind': c['kind'], 'untaxed': c['untaxed'],
                                 'taxedExempt': c['taxedExempt'],
                                 'rateMicro': c['rateMicro'],
                                 'rateDate': c['rateDate']})
            else:
                under_spot += 1

    gap_total = owed - collected
    periods_list = sorted(periods.values(), key=lambda p: p['period'])
    for p in periods_list:
        p['gapCents'] = p['owedCents'] - p['collectedCents']

    if owed > 0:
        q = (abs(gap_total) * 2000 + owed) // (2 * owed)
        gap_pct = q // 10 if q % 10 == 0 else q / 10
    else:
        gap_pct = 0

    totals = {'owedCents': owed, 'collectedCents': collected,
              'gapCents': gap_total, 'underCents': under_cents,
              'overCents': over_cents, 'underCount': under_count,
              'overCount': over_count, 'untaxedCount': untaxed_count,
              'taxedExemptCount': taxed_exempt_count,
              'cleanCount': clean_count, 'underSpotlightCount': under_spot,
              'gapPct': gap_pct}

    banner = owed > 0 and abs(gap_total) * 100 > owed

    # ----- rows accounting
    total_rows = (len(s_recs) - 1) + (len(r_recs) - 1)
    refused = len(refusals)
    held = len(duplicates)
    kept = total_rows - refused - held

    # ----- span
    if counted:
        dates = [row['date'] for row in counted]
        span = {'first': iso(min(dates)), 'last': iso(max(dates))}
    else:
        span = {'first': None, 'last': None}

    # ----- self-audit
    checks = []
    c1 = refused * 10 <= total_rows
    checks.append({'name': 'refusal rate <= 10%', 'pass': c1})

    sum_owed = sum(p['owedCents'] for p in periods_list)
    sum_col = sum(p['collectedCents'] for p in periods_list)
    c2 = (sum_owed == owed and sum_col == collected
          and all(p['gapCents'] == p['owedCents'] - p['collectedCents']
                  for p in periods_list)
          and gap_total == owed - collected)
    checks.append({'name': 'money conservation', 'pass': c2})

    # recount: reverse order, rates from scratch
    c3 = True
    r_owed = r_col = 0
    r_under = r_over = r_clean = 0
    for row in reversed(counted):
        c = classify(row)
        if c != row['_class']:
            c3 = False
        sgn = 1 if row['type'] == 'sale' else -1
        r_owed += sgn * c['exp']
        r_col += sgn * row['tax']
        if c['kind'] == 'under':
            r_under += 1
        elif c['kind'] == 'over':
            r_over += 1
        else:
            r_clean += 1
    if (r_owed != owed or r_col != collected or r_under != under_count
            or r_over != over_count or r_clean != clean_count):
        c3 = False
    checks.append({'name': 'recount', 'pass': c3})

    kept_line_set = set(r['line'] for r in kept_rows)
    used = set()
    c4 = True
    for dup in duplicates:
        ml = dup['matchedLine']
        if ml not in kept_line_set or ml == dup['heldLine'] or ml in used:
            c4 = False
            break
        used.add(ml)
    checks.append({'name': 'duplicate explainers', 'pass': c4})

    sa_pass = c1 and c2 and c3 and c4

    # ----- sorting
    refusals_sorted = sorted(
        refusals, key=lambda r: (0 if r['file'] == 'rates' else 1, r['line']))
    findings.sort(key=lambda f: (-f['gapCents'], f['line']))
    orphan_refunds.sort(key=lambda r: r['line'])
    over_refunds.sort(key=lambda r: r['line'])
    duplicates_sorted = sorted(duplicates,
                               key=lambda d: (d['order'], d['heldLine']))
    rates_out = [{'line': r['line'], 'effective': iso(r['date']),
                  'rateMicro': r['micro']} for r in rs_sorted]

    result = {
        'rows': {'total': total_rows, 'kept': kept, 'refused': refused,
                 'held': held},
        'refusals': refusals_sorted,
        'rates': rates_out,
        'findings': findings,
        'periods': [{'period': p['period'], 'owedCents': p['owedCents'],
                     'collectedCents': p['collectedCents'],
                     'gapCents': p['gapCents'], 'rowCount': p['rowCount']}
                    for p in periods_list],
        'orphanRefunds': orphan_refunds,
        'overRefunds': over_refunds,
        'duplicates': duplicates_sorted,
        'totals': totals,
        'banner': banner,
        'selfAudit': {'pass': sa_pass, 'checks': checks},
        'span': span,
    }

    if not sa_pass:
        result['findings'] = []
        result['periods'] = []
        result['orphanRefunds'] = []
        result['overRefunds'] = []
        result['duplicates'] = []
        result['totals'] = None
        result['banner'] = False
        result['withheld'] = True

    return result


# ---------------------------------------------------------------- CLI

def main(argv):
    if len(argv) < 3:
        print(json.dumps({"error": "usage: checker.py <sales.csv> <rates.csv> "
                                   "[toleranceCents] [spotlightCents] [cadence]"},
                         sort_keys=True, separators=(',', ':')))
        return 2
    with open(argv[1], 'r', encoding='utf-8', newline='') as f:
        sales_csv = f.read()
    with open(argv[2], 'r', encoding='utf-8', newline='') as f:
        rates_csv = f.read()
    tol = int(argv[3]) if len(argv) > 3 else 1
    spot = int(argv[4]) if len(argv) > 4 else 100
    cadence = argv[5] if len(argv) > 5 else 'monthly'
    res = audit(sales_csv, rates_csv, {'toleranceCents': tol,
                                       'spotlightCents': spot,
                                       'cadence': cadence})
    print(json.dumps(res, sort_keys=True, separators=(',', ':')))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
