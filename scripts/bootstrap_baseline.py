import os
import io
import requests
import pandas as pd

BASELINE_PATH = "data/baseline_2024.csv"
HOC_2024_URL = "https://researchbriefings.files.parliament.uk/documents/CBP-10009/HoC-GE2024-results-by-constituency.csv"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
}

def bootstrap():
    if os.path.exists(BASELINE_PATH):
        existing = pd.read_csv(BASELINE_PATH)
        if len(existing) >= 650:
            print(f"Baseline already contains {len(existing)} constituencies. Skipping download.")
            return

    print("Downloading official 2024 General Election constituency dataset from House of Commons Library...")
    resp = requests.get(HOC_2024_URL, headers=HEADERS, timeout=30)
    resp.raise_for_status()
    raw = pd.read_csv(io.StringIO(resp.text))

    col_lookup = {c.lower().strip(): c for c in raw.columns}
    print("Detected HoC CSV columns:", list(raw.columns))

    def get_col(candidates):
        for cand in candidates:
            if cand in col_lookup:
                return raw[col_lookup[cand]]
        raise KeyError(f"Could not find any of {candidates} in {list(raw.columns)}")

    valid_votes = pd.to_numeric(get_col(['valid votes']), errors='coerce').replace(0, 1)

    out = pd.DataFrame({
        'ons_id': get_col(['ons id']),
        'constituency_name': get_col(['constituency name']),
        'region': get_col(['region name']),
        'winner_2024': get_col(['first party']).astype(str).str.upper().str.strip(),
        'LAB_2024': (pd.to_numeric(get_col(['lab']), errors='coerce').fillna(0) / valid_votes * 100).round(2),
        'CON_2024': (pd.to_numeric(get_col(['con']), errors='coerce').fillna(0) / valid_votes * 100).round(2),
        'REF_2024': (pd.to_numeric(get_col(['ruk', 'ref']), errors='coerce').fillna(0) / valid_votes * 100).round(2),
        'LD_2024': (pd.to_numeric(get_col(['ld']), errors='coerce').fillna(0) / valid_votes * 100).round(2),
        'GRN_2024': (pd.to_numeric(get_col(['green', 'grn']), errors='coerce').fillna(0) / valid_votes * 100).round(2),
        'SNP_2024': (pd.to_numeric(get_col(['snp']), errors='coerce').fillna(0) / valid_votes * 100).round(2),
        'PC_2024': (pd.to_numeric(get_col(['pc']), errors='coerce').fillna(0) / valid_votes * 100).round(2),
    })

    out['winner_2024'] = out['winner_2024'].replace({
        'RUK': 'REF', 'GREEN': 'GRN', 'SPK': 'OTH', 'IND': 'OTH', 'SF': 'OTH', 'DUP': 'OTH', 'SDLP': 'OTH', 'UUP': 'OTH', 'APNI': 'OTH', 'TUV': 'OTH'
    })
    known_sum = out[['LAB_2024', 'CON_2024', 'REF_2024', 'LD_2024', 'GRN_2024', 'SNP_2024', 'PC_2024']].sum(axis=1)
    out['OTH_2024'] = (100.0 - known_sum).clip(lower=0).round(2)
    out['degree_zscore'] = 0.0

    out = out.dropna(subset=['constituency_name'])
    assert len(out) == 650, f"Expected 650 constituencies, got {len(out)}"
    out.to_csv(BASELINE_PATH, index=False)
    print(f"Successfully saved all {len(out)} constituencies to {BASELINE_PATH}.")

if __name__ == "__main__":
    bootstrap()
