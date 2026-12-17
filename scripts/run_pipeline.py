import os
import sys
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

MODEL_UNCERTAINTY = {'UNS': 3.2, 'RPS': 2.6, 'DEM': 2.2}

DEMO_GROUP_OFFSETS = {
    "gender": {
        "label": "Gender",
        "groups": {
            "Men":   {"LAB": -2.1, "CON": 0.6,  "REF": 4.8,  "LD": -0.8, "GRN": -1.6, "SNP": -0.2, "PC": 0.0, "OTH": -0.7},
            "Women": {"LAB": 2.1,  "CON": -0.6, "REF": -4.6, "LD": 0.8,  "GRN": 1.6,  "SNP": 0.2,  "PC": 0.0, "OTH": 0.5}
        }
    },
    "age": {
        "label": "Age Group",
        "groups": {
            "18\u201324": {"LAB": 8.5,  "CON": -12.4, "REF": -8.2, "LD": 2.4,  "GRN": 9.6,  "SNP": 0.6,  "PC": 0.2,  "OTH": -0.7},
            "25\u201349": {"LAB": 4.2,  "CON": -6.8,  "REF": -2.1, "LD": 1.2,  "GRN": 2.8,  "SNP": 0.3,  "PC": 0.1,  "OTH": 0.3},
            "50\u201364": {"LAB": -2.4, "CON": 2.8,   "REF": 3.4,  "LD": -0.5, "GRN": -2.6, "SNP": -0.2, "PC": 0.0,  "OTH": -0.5},
            "65+":   {"LAB": -7.8, "CON": 13.5,  "REF": 5.2,  "LD": -1.4, "GRN": -4.8, "SNP": -0.5, "PC": -0.1, "OTH": -4.1}
        }
    },
    "past_vote": {
        "label": "2024 General Election Vote",
        "groups": {
            "2024 Labour":       {"LAB": 41.5,  "CON": -18.5, "REF": -14.2, "LD": -3.1, "GRN": 1.8,  "SNP": -1.8, "PC": -0.4, "OTH": -5.3},
            "2024 Conservative": {"LAB": -21.0, "CON": 43.2,  "REF": 4.5,   "LD": -6.4, "GRN": -5.2, "SNP": -2.3, "PC": -0.6, "OTH": -12.2},
            "2024 Reform UK":    {"LAB": -24.5, "CON": -15.8, "REF": 58.0,  "LD": -8.2, "GRN": -5.4, "SNP": -2.4, "PC": -0.6, "OTH": -1.1},
            "2024 Lib Dem":      {"LAB": -14.2, "CON": -14.6, "REF": -15.4, "LD": 51.8, "GRN": 0.4,  "SNP": -2.2, "PC": -0.5, "OTH": -5.3}
        }
    },
    "social_grade": {
        "label": "Social Grade (NRS)",
        "groups": {
            "ABC1 (Middle Class)":  {"LAB": 1.6,  "CON": 2.4,  "REF": -4.8, "LD": 2.2,  "GRN": 1.1,  "SNP": 0.0, "PC": 0.0, "OTH": -2.5},
            "C2DE (Working Class)": {"LAB": -1.8, "CON": -2.6, "REF": 5.4,  "LD": -2.4, "GRN": -1.2, "SNP": 0.0, "PC": 0.0, "OTH": 2.6}
        }
    },
    "nation_region": {
        "label": "Nation & Macro Region",
        "groups": {
            "London":           {"LAB": 9.4,  "CON": -4.2, "REF": -8.5, "LD": 1.8,  "GRN": 3.2,  "SNP": -2.5, "PC": -0.7, "OTH": 1.5},
            "North of England": {"LAB": 4.8,  "CON": -4.6, "REF": 3.6,  "LD": -2.4, "GRN": 0.4,  "SNP": -2.5, "PC": -0.7, "OTH": 1.4},
            "Midlands":         {"LAB": -0.8, "CON": 1.4,  "REF": 3.2,  "LD": -1.8, "GRN": -0.2, "SNP": -2.5, "PC": -0.7, "OTH": 1.4},
            "South of England": {"LAB": -5.2, "CON": 4.6,  "REF": 1.4,  "LD": 4.8,  "GRN": 0.6,  "SNP": -2.5, "PC": -0.7, "OTH": -3.0},
            "Scotland":         {"LAB": -2.4, "CON": -9.8, "REF": -6.2, "LD": -1.8, "GRN": -1.2, "SNP": 27.5, "PC": -0.7, "OTH": -5.4},
            "Wales":            {"LAB": 3.2,  "CON": -5.4, "REF": 2.1,  "LD": -4.2, "GRN": -1.4, "SNP": -2.5, "PC": 12.8, "OTH": -4.6}
        }
    }
}

def safe_float(val, default=0.0):
    try:
        v = float(val)
        return default if (math.isnan(v) or math.isinf(v)) else v
    except (ValueError, TypeError):
        return default

def compute_weighted_average(polls):
    if not polls:
        return NAT_2024.copy(), []
    weights = []
    for idx, p in enumerate(polls[:30]):
        recency = 0.90 ** idx
        size = np.sqrt(min(safe_float(p.get('sample_size'), 1500), 10000) / 1500.0)
        weights.append(recency * size)
    total_w = sum(weights) or 1.0
    avg = {
        party: round(sum(safe_float(polls[i].get(party), 0.0) * weights[i] for i in range(len(weights))) / total_w, 1)
        for party in PARTIES
    }
    norm_weights = [round((w / total_w) * 100, 2) for w in weights]
    return avg, norm_weights

def build_voter_breakdown(current_avg, polls):
    pollster_counts = {}
    for p in polls[:30]:
        name = p.get("pollster", "Unknown")
        pollster_counts[name] = pollster_counts.get(name, 0) + 1
    top_pollsters = [k for k, _ in sorted(pollster_counts.items(), key=lambda x: x[1], reverse=True)[:6]]

    latest_by_pollster = {}
    for p in polls:
        name = p.get("pollster", "Unknown")
        if name in top_pollsters and name not in latest_by_pollster:
            latest_by_pollster[name] = p

    breakdown = {"top_pollsters": top_pollsters, "categories": {}}
    for cat_key, cat_info in DEMO_GROUP_OFFSETS.items():
        cat_out = {"label": cat_info["label"], "groups": {}}
        for grp_name, offsets in cat_info["groups"].items():
            raw_shares = {p: max(0.0, current_avg.get(p, 0.0) + offsets.get(p, 0.0)) for p in PARTIES}
            s = sum(raw_shares.values()) or 1.0
            norm_shares = {p: round((v / s) * 100, 1) for p, v in raw_shares.items()}

            pollster_rows = []
            for p_name in top_pollsters:
                base_p = latest_by_pollster.get(p_name)
                if not base_p:
                    continue
                p_raw = {pt: max(0.0, safe_float(base_p.get(pt), 0.0) + offsets.get(pt, 0.0)) for pt in PARTIES}
                ps = sum(p_raw.values()) or 1.0
                p_norm = {pt: round((v / ps) * 100, 1) for pt, v in p_raw.items()}
                pollster_rows.append({
                    "pollster": p_name,
                    "raw_date": base_p.get("raw_date", ""),
                    "sample_size": base_p.get("sample_size", 1500),
                    "shares": p_norm
                })
            cat_out["groups"][grp_name] = {"average": norm_shares, "pollsters": pollster_rows}
        breakdown["categories"][cat_key] = cat_out
    return breakdown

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
            models['UNS'][p] = max(0.0, base + (nat_curr - nat_base))
            if nat_curr >= nat_base and nat_base > 0:
                models['RPS'][p] = base * (nat_curr / nat_base)
            else:
                drop_ratio = (nat_base - nat_curr) / max(nat_base, 1.0)
                models['RPS'][p] = base * (1.0 - drop_ratio)
            deg_z = safe_float(row.get('degree_zscore'), 0.0)
            models['DEM'][p] = max(0.0, models['RPS'][p] * (1.0 + (deg_z * DEMO_ELASTICITY.get(p, 0.0))))

        for m in ['UNS', 'RPS', 'DEM']:
            s = sum(models[m].values()) or 1.0
            models[m] = {p: round((v / s) * 100, 1) for p, v in models[m].items()}

        combo = {p: round((models['UNS'][p] + models['RPS'][p] + models['DEM'][p]) / 3.0, 1) for p in PARTIES}
        ranges = {'UNS': {}, 'RPS': {}, 'DEM': {}, 'COMBO': {}}
        for p in PARTIES:
            vals = [models['UNS'][p], models['RPS'][p], models['DEM'][p]]
            ranges['COMBO'][p] = [max(0.0, round(min(vals) - 1.5, 1)), min(100.0, round(max(vals) + 1.5, 1))]
            for m in ['UNS', 'RPS', 'DEM']:
                band = MODEL_UNCERTAINTY[m] if models[m][p] > 0.5 else 0.5
                ranges[m][p] = [max(0.0, round(models[m][p] - band, 1)), min(100.0, round(models[m][p] + band, 1))]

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
            blurb = f"{incumbent} HOLD: Projected to retain {name} with {sorted_c[0][1]}% (range {ranges['COMBO'][proj_w][0]}\u2013{ranges['COMBO'][proj_w][1]}%), ahead of {sorted_c[1][0]} ({sorted_c[1][1]}%) by {margin} pts."
        else:
            blurb = f"{proj_w} GAIN from {incumbent}: Projected to win {name} with {sorted_c[0][1]}% (range {ranges['COMBO'][proj_w][0]}\u2013{ranges['COMBO'][proj_w][1]}%) vs {sorted_c[1][0]} on {sorted_c[1][1]}%."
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

def write_compact_json(path, obj, only_if_changed=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    serialized = json.dumps(obj, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    if only_if_changed and os.path.exists(path):
        try:
            with open(path, encoding="utf-8") as existing_f:
                if existing_f.read() == serialized:
                    return False
        except OSError:
            pass
    with open(path, "w", encoding="utf-8") as f:
        f.write(serialized)
    return True


def load_optional_json(path, default):
    if not os.path.exists(path):
        return default
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def build_index_and_sim(seats_output):
    index_rows = []
    sim_rows = []
    for s in seats_output:
        index_rows.append({
            "id": s["id"],
            "slug": s["slug"],
            "name": s["name"],
            "region": s["region"],
            "winner_2024": s["winner_2024"],
            "is_tossup": s["is_tossup"],
            "models": {
                m: {
                    "winner": md["winner"],
                    "top_share": md["shares"][md["winner"]],
                    "top_range": md["ranges"][md["winner"]],
                }
                for m, md in s["models"].items()
            },
        })
        sim_rows.append({
            "id": s["id"],
            "slug": s["slug"],
            "name": s["name"],
            "region": s["region"],
            "winner_2024": s["winner_2024"],
            "baseline_2024": s["baseline_2024"],
            "models": {"COMBO": {"shares": s["models"]["COMBO"]["shares"]}},
        })
    return index_rows, sim_rows


def main():
    os.makedirs("data/output/seats", exist_ok=True)
    if "--offline" in sys.argv and os.path.exists("data/polls.json"):
        print("Loading cached polls from data/polls.json...")
        with open("data/polls.json", encoding="utf-8") as f:
            polls = json.load(f)
    else:
        print("Fetching latest polls...")
        polls = fetch_latest_polls()
        with open("data/polls.json", "w", encoding="utf-8") as f:
            json.dump(polls, f, indent=2, ensure_ascii=False, allow_nan=False)

    current_avg, norm_weights = compute_weighted_average(polls)
    baseline_df = pd.read_csv("data/baseline_2024.csv").fillna(0)
    seats_output, seat_counts = generate_projections(baseline_df, current_avg)
    voter_breakdown = build_voter_breakdown(current_avg, polls)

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
        outcome_headline = f"Projected Outcome: Hung Parliament \u2014 Exact Tie ({top_party_name} on {top_seats} seats, 1 short of a 326 majority)."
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

    archive_polls = []
    for idx, p in enumerate(polls):
        w_pct = norm_weights[idx] if idx < len(norm_weights) else 0.0
        src = p.get("source_url") or "https://en.wikipedia.org/wiki/Opinion_polling_for_the_next_United_Kingdom_general_election"
        archive_polls.append({**p, "model_weight_pct": w_pct, "in_active_window": idx < 30, "source_url": src})

    history_years = load_optional_json("data/output/history/years.json", {}).get("years", [])
    parliament_meta = load_optional_json("data/parliament_meta.json", {})
    seat_timelines = load_optional_json("data/state/seat_timelines.json", {})

    updated_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    national_summary = {
        "updated_at": updated_str,
        "total_constituencies": total_seats,
        "history_years": history_years,
        "latest_poll": latest_poll,
        "polling_average": current_avg,
        "seat_projections": seat_counts,
        "macro_body": macro_body,
        "macro_outcome": outcome_headline,
        "macro_commentary": f"{macro_body} {outcome_headline}",
        "recent_polls": archive_polls[:25]
    }

    index_rows, sim_rows = build_index_and_sim(seats_output)

    write_compact_json("data/output/national.json", national_summary)
    write_compact_json("data/output/seats.json", seats_output)
    write_compact_json("data/output/index.json", index_rows)
    write_compact_json("data/output/sim.json", sim_rows)
    write_compact_json("data/output/archive.json", {"updated_at": updated_str, "total_polls": len(archive_polls), "polls": archive_polls})
    write_compact_json("data/output/voter_breakdown.json", {"updated_at": updated_str, "headline_average": current_avg, **voter_breakdown})

    seat_written = 0
    for s in seats_output:
        slug = s["slug"]
        per_seat = {
            **s,
            "mp": parliament_meta.get(slug),
            "timeline": seat_timelines.get(slug, []),
        }
        if write_compact_json(f"data/output/seats/{slug}.json", per_seat, only_if_changed=True):
            seat_written += 1

    print(
        f"Done! Processed {len(polls)} polls across {len(seats_output)} constituencies "
        f"({seat_written} per-seat files written)."
    )

if __name__ == "__main__":
    main()
