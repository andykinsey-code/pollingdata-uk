import os
import json
import math
import pandas as pd
import numpy as np
from datetime import datetime, timezone
from fetch_polls import fetch_latest_polls

PARTIES = ['LAB', 'CON', 'REF', 'LD', 'GRN', 'SNP', 'PC', 'OTH']

PARTY_FULL_NAMES = {
    'LAB': 'Labour', 'CON': 'Conservatives', 'REF': 'Reform UK',
    'LD': 'Lib Dems', 'GRN': 'Greens', 'SNP': 'SNP',
    'PC': 'Plaid Cymru', 'OTH': 'Others'
}

NAT_2024 = {
    'LAB': 33.7, 'CON': 23.7, 'REF': 14.3, 'LD': 12.2,
    'GRN': 6.4, 'SNP': 2.5, 'PC': 0.7, 'OTH': 6.5
}

DEMO_ELASTICITY = {
    'LAB': 0.04, 'CON': -0.02, 'REF': -0.14, 'LD': 0.08,
    'GRN': 0.12, 'SNP': 0.01, 'PC': 0.02, 'OTH': 0.0
}

MODEL_UNCERTAINTY = {
    'UNS': 3.2,
    'RPS': 2.6,
    'DEM': 2.2
}

def safe_float(val, default=0.0):
    try:
        v = float(val)
        return default if (math.isnan(v) or math.isinf(v)) else v
    except (ValueError, TypeError):
        return default

def compute_weighted_average(polls):
    if not polls:
        return NAT_2024.copy()
    
    weights = []
    for idx, p in enumerate(polls[:30]):
        recency = 0.90 ** idx
        size = np.sqrt(min(safe_float(p.get('sample_size'), 1500), 10000) / 1500.0)
        weights.append(recency * size)
    
    total_w = sum(weights) or 1.0
    avg = {}
    for party in PARTIES:
        avg[party] = round(sum(safe_float(polls[i].get(party), 0.0) * weights[i] for i in range(len(weights))) / total_w, 1)
    return avg

def generate_projections(baseline_df, current_avg):
    seats_output = []
    seat_counts = {m: {p: 0 for p in PARTIES} for m in ['UNS', 'RPS', 'DEM', 'COMBO']}

    for _, row in baseline_df.iterrows():
        name = str(row.get('constituency_name', '')).strip()
        if not name or name.lower() == 'nan':
            continue

        models = {'UNS': {}, 'RPS': {}, 'DEM': {}}

        for p in PARTIES:
            base = safe_float(row.get(f'{p}_2024'), 0.0)
            nat_base = NAT_2024.get(p, 1.0)
            nat_curr = current_avg.get(p, nat_base)

            # 1. Uniform National Swing (UNS)
            models['UNS'][p] = max(0.0, base + (nat_curr - nat_base))

            # 2. Proportional Swing (RPS)
            if nat_curr >= nat_base and nat_base > 0:
                models['RPS'][p] = base * (nat_curr / nat_base)
            else:
                drop_ratio = (nat_base - nat_curr) / max(nat_base, 1.0)
                models['RPS'][p] = base * (1.0 - drop_ratio)

            # 3. Demographic / MRP-Lite (DEM)
            deg_z = safe_float(row.get('degree_zscore'), 0.0)
            factor = 1.0 + (deg_z * DEMO_ELASTICITY.get(p, 0.0))
            models['DEM'][p] = max(0.0, models['RPS'][p] * factor)

        for m in ['UNS', 'RPS', 'DEM']:
            s = sum(models[m].values()) or 1.0
            models[m] = {p: round((v / s) * 100, 1) for p, v in models[m].items()}

        combo = {
            p: round((models['UNS'][p] + models['RPS'][p] + models['DEM'][p]) / 3.0, 1)
            for p in PARTIES
        }

        ranges = {'UNS': {}, 'RPS': {}, 'DEM': {}, 'COMBO': {}}
        for p in PARTIES:
            vals = [models['UNS'][p], models['RPS'][p], models['DEM'][p]]
            c_low = max(0.0, round(min(vals) - 1.5, 1))
            c_high = min(100.0, round(max(vals) + 1.5, 1))
            ranges['COMBO'][p] = [c_low, c_high]

            for m in ['UNS', 'RPS', 'DEM']:
                band = MODEL_UNCERTAINTY[m] if models[m][p] > 0.5 else 0.5
                m_low = max(0.0, round(models[m][p] - band, 1))
                m_high = min(100.0, round(models[m][p] + band, 1))
                ranges[m][p] = [m_low, m_high]

        winners = {m: max(models[m], key=models[m].get) for m in ['UNS', 'RPS', 'DEM']}
        winners['COMBO'] = max(combo, key=combo.get)

        for m in ['UNS', 'RPS', 'DEM', 'COMBO']:
            seat_counts[m][winners[m]] += 1

        incumbent = str(row.get('winner_2024', 'OTH')).strip().upper()
        if incumbent not in PARTIES:
            incumbent = 'OTH'

        proj_w = winners['COMBO']
        sorted_c = sorted(combo.items(), key=lambda x: x[1], reverse=True)
        margin = round(sorted_c[0][1] - sorted_c[1][1], 1)
        is_split = len({winners['UNS'], winners['RPS'], winners['DEM']}) > 1

        if proj_w == incumbent:
            blurb = f"{incumbent} HOLD: Projected to retain {name} with {sorted_c[0][1]}% (range {ranges['COMBO'][proj_w][0]}–{ranges['COMBO'][proj_w][1]}%), ahead of {sorted_c[1][0]} ({sorted_c[1][1]}%) by {margin} pts."
        else:
            blurb = f"{proj_w} GAIN from {incumbent}: Projected to win {name} with {sorted_c[0][1]}% (range {ranges['COMBO'][proj_w][0]}–{ranges['COMBO'][proj_w][1]}%) vs {sorted_c[1][0]} on {sorted_c[1][1]}%."
        
        if is_split:
            blurb += f" Battleground alert: models diverge (UNS: {winners['UNS']}, RPS: {winners['RPS']}, DEM: {winners['DEM']})."

        baseline_shares = {p: round(safe_float(row.get(f'{p}_2024'), 0.0), 1) for p in PARTIES}

        seats_output.append({
            "id": str(row.get('ons_id', '')).strip(),
            "slug": name.lower().replace(' ', '-').replace(',', '').replace("'", ""),
            "name": name,
            "region": str(row.get('region', 'UK')).strip(),
            "winner_2024": incumbent,
            "baseline_2024": baseline_shares,
            "is_tossup": is_split,
            "models": {
                "UNS": {"winner": winners['UNS'], "shares": models['UNS'], "ranges": ranges['UNS']},
                "RPS": {"winner": winners['RPS'], "shares": models['RPS'], "ranges": ranges['RPS']},
                "DEM": {"winner": winners['DEM'], "shares": models['DEM'], "ranges": ranges['DEM']},
                "COMBO": {"winner": winners['COMBO'], "shares": combo, "ranges": ranges['COMBO']}
            },
            "commentary": blurb
        })

    return seats_output, seat_counts

def main():
    os.makedirs("data/output", exist_ok=True)
    
    print("Fetching latest polls...")
    polls = fetch_latest_polls()
    with open("data/polls.json", "w") as f:
        json.dump(polls, f, indent=2, allow_nan=False)

    current_avg = compute_weighted_average(polls)
    baseline_df = pd.read_csv("data/baseline_2024.csv").fillna(0)
    
    seats_output, seat_counts = generate_projections(baseline_df, current_avg)

    latest_poll = polls[0] if polls else {}
    combo_seats = seat_counts['COMBO']
    top_party = max(combo_seats, key=combo_seats.get)
    top_party_name = PARTY_FULL_NAMES.get(top_party, top_party)
    top_seats = combo_seats[top_party]
    total_seats = sum(combo_seats.values())
    majority_margin = top_seats - 325

    if majority_margin > 0:
        outcome_headline = f"Projected Outcome: {top_party_name} Majority ({top_seats} of {total_seats} seats, overall majority of {majority_margin})."
    elif majority_margin == 0:
        outcome_headline = f"Projected Outcome: Hung Parliament — Exact Tie ({top_party_name} on {top_seats} seats, 1 short of a 326 majority)."
    else:
        outcome_headline = f"Projected Outcome: Hung Parliament ({top_party_name} largest party on {top_seats} seats, {326 - top_seats} short of a 326 majority)."

    party_summary = (
        f"Labour on {current_avg['LAB']}% ({combo_seats['LAB']} seats), "
        f"Conservatives on {current_avg['CON']}% ({combo_seats['CON']} seats), "
        f"Reform UK on {current_avg['REF']}% ({combo_seats['REF']} seats), "
        f"Lib Dems on {current_avg['LD']}% ({combo_seats['LD']} seats), "
        f"and Greens on {current_avg['GRN']}% ({combo_seats['GRN']} seats)."
    )

    macro_body = (
        f"Following the latest {latest_poll.get('pollster', 'BPC')} survey ({latest_poll.get('raw_date', 'recent')}), "
        f"our rolling polling average and Combo Consensus model put {party_summary}"
    )

    national_summary = {
        "updated_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "total_constituencies": total_seats,
        "latest_poll": latest_poll,
        "polling_average": current_avg,
        "seat_projections": seat_counts,
        "macro_body": macro_body,
        "macro_outcome": outcome_headline,
        "macro_commentary": f"{macro_body} {outcome_headline}",
        "recent_polls": polls[:25]
    }

    with open("data/output/national.json", "w") as f:
        json.dump(national_summary, f, indent=2, allow_nan=False)

    with open("data/output/seats.json", "w") as f:
        json.dump(seats_output, f, indent=2, allow_nan=False)

    print(f"Done! Processed {len(polls)} polls across {len(seats_output)} constituencies.")

if __name__ == "__main__":
    main()