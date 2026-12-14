import re
import io
import requests
import pandas as pd

WIKI_URL = "https://en.wikipedia.org/wiki/Opinion_polling_for_the_next_United_Kingdom_general_election"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
}

def clean_pct(val):
    if pd.isna(val):
        return None
    s = re.sub(r'\[.*?\]', '', str(val)).replace('%', '').strip()
    try:
        v = float(s)
        return v if 0.0 <= v <= 80.0 else None
    except ValueError:
        return None

def clean_sample(val):
    if pd.isna(val):
        return 1500
    s = re.sub(r'[^\d]', '', str(val))
    n = int(s) if s else 1500
    return n if 200 <= n <= 50000 else 1500

def fetch_latest_polls():
    resp = requests.get(WIKI_URL, headers=HEADERS, timeout=30)
    resp.raise_for_status()
    
    tables = pd.read_html(io.StringIO(resp.text))
    all_polls = []

    for df in tables:
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = [' '.join(str(c) for c in col).strip() for col in df.columns.values]
        
        cols = [str(c).lower() for c in df.columns]
        # Must have Pollster, Sample, Lab, Con, and Ref (filters out regional sub-tables)
        has_pollster = any('pollster' in c for c in cols)
        has_sample = any('sample' in c for c in cols)
        has_lab = any('lab' in c for c in cols)
        has_con = any('con' in c for c in cols)
        has_ref = any('ref' in c for c in cols)

        if not (has_pollster and has_sample and has_lab and has_con and has_ref):
            continue

        col_map = {}
        for c in df.columns:
            cl = str(c).lower()
            if 'date' in cl and 'date' not in col_map: col_map['date'] = c
            elif 'pollster' in cl and 'pollster' not in col_map: col_map['pollster'] = c
            elif 'sample' in cl and 'sample' not in col_map: col_map['sample'] = c
            elif 'lab' in cl and 'LAB' not in col_map: col_map['LAB'] = c
            elif 'con' in cl and 'CON' not in col_map: col_map['CON'] = c
            elif 'ref' in cl and 'REF' not in col_map: col_map['REF'] = c
            elif ('lib' in cl or 'ld' in cl) and 'LD' not in col_map: col_map['LD'] = c
            elif ('grn' in cl or 'green' in cl) and 'GRN' not in col_map: col_map['GRN'] = c
            elif 'snp' in cl and 'SNP' not in col_map: col_map['SNP'] = c
            elif ('pc' in cl or 'plaid' in cl) and 'PC' not in col_map: col_map['PC'] = c
            elif 'oth' in cl and 'OTH' not in col_map: col_map['OTH'] = c

        for _, row in df.iterrows():
            pollster = re.sub(r'\[.*?\]', '', str(row.get(col_map.get('pollster', ''), ''))).strip()
            if not pollster or 'election' in pollster.lower() or pollster.lower() == 'nan':
                continue

            lab = clean_pct(row.get(col_map.get('LAB')))
            con = clean_pct(row.get(col_map.get('CON')))
            ref = clean_pct(row.get(col_map.get('REF')))
            ld = clean_pct(row.get(col_map.get('LD')))
            grn = clean_pct(row.get(col_map.get('GRN')))
            snp = clean_pct(row.get(col_map.get('SNP'))) or 0.0
            pc = clean_pct(row.get(col_map.get('PC'))) or 0.0
            oth = clean_pct(row.get(col_map.get('OTH'))) or 0.0

            if None in (lab, con, ref, ld, grn):
                continue

            # Sanity check: GB poll totals must sum between 95% and 105%
            total_pct = lab + con + ref + ld + grn + snp + pc + oth
            if not (95.0 <= total_pct <= 105.0):
                continue

            raw_date = re.sub(r'\[.*?\]', '', str(row.get(col_map.get('date', ''), ''))).strip()
            
            poll_entry = {
                "pollster": pollster,
                "raw_date": raw_date,
                "sample_size": clean_sample(row.get(col_map.get('sample'))),
                "LAB": lab,
                "CON": con,
                "REF": ref,
                "LD": ld,
                "GRN": grn,
                "SNP": snp,
                "PC": pc,
                "OTH": oth,
            }
            all_polls.append(poll_entry)

    seen = set()
    unique_polls = []
    for p in all_polls:
        key = (p['pollster'], p['raw_date'], p['LAB'], p['CON'], p['REF'])
        if key not in seen:
            seen.add(key)
            unique_polls.append(p)

    print(f"Validated {len(unique_polls)} national GB polls.")
    return unique_polls[:200]
