import re
import io
import requests
import pandas as pd

WIKI_URL = "https://en.wikipedia.org/wiki/Opinion_polling_for_the_next_United_Kingdom_general_election"

HEADERS = {
    "User-Agent": "PollingDataUKBot/1.0 (https://pollingdata.uk; contact@pollingdata.uk)"
}

def clean_pct(val):
    if pd.isna(val):
        return None
    s = re.sub(r'\[.*?\]', '', str(val)).replace('%', '').strip()
    try:
        return float(s)
    except ValueError:
        return None

def clean_sample(val):
    if pd.isna(val):
        return 1500
    s = re.sub(r'[^\d]', '', str(val))
    return int(s) if s else 1500

def fetch_latest_polls():
    resp = requests.get(WIKI_URL, headers=HEADERS, timeout=30)
    resp.raise_for_status()
    
    tables = pd.read_html(io.StringIO(resp.text))
    all_polls = []

    for df in tables:
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = [' '.join(str(c) for c in col).strip() for col in df.columns.values]
        
        cols = [str(c).lower() for c in df.columns]
        if any('pollster' in c for c in cols) and any('lab' in c for c in cols) and any('con' in c for c in cols):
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

            if 'LAB' not in col_map or 'CON' not in col_map:
                continue

            for _, row in df.iterrows():
                pollster = re.sub(r'\[.*?\]', '', str(row.get(col_map.get('pollster', ''), ''))).strip()
                if not pollster or 'election' in pollster.lower() or pollster.lower() == 'nan':
                    continue

                lab = clean_pct(row.get(col_map.get('LAB')))
                con = clean_pct(row.get(col_map.get('CON')))
                if lab is None or con is None:
                    continue

                raw_date = re.sub(r'\[.*?\]', '', str(row.get(col_map.get('date', ''), ''))).strip()
                
                poll_entry = {
                    "pollster": pollster,
                    "raw_date": raw_date,
                    "sample_size": clean_sample(row.get(col_map.get('sample'))),
                    "LAB": lab,
                    "CON": con,
                    "REF": clean_pct(row.get(col_map.get('REF'))) or 0.0,
                    "LD": clean_pct(row.get(col_map.get('LD'))) or 0.0,
                    "GRN": clean_pct(row.get(col_map.get('GRN'))) or 0.0,
                    "SNP": clean_pct(row.get(col_map.get('SNP'))) or 0.0,
                    "PC": clean_pct(row.get(col_map.get('PC'))) or 0.0,
                    "OTH": clean_pct(row.get(col_map.get('OTH'))) or 0.0,
                }
                all_polls.append(poll_entry)

    seen = set()
    unique_polls = []
    for p in all_polls:
        key = (p['pollster'], p['raw_date'], p['LAB'], p['CON'], p['REF'])
        if key not in seen:
            seen.add(key)
            unique_polls.append(p)

    return unique_polls[:200]
