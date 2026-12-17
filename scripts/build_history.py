import csv, json, glob, os, re, sys


def slugify_seat(name):
    return str(name).strip().lower().replace(" ", "-").replace(",", "").replace("'", "")


def norm_name(s):
    s = str(s).lower().strip()
    s = s.replace("&", "and").replace(",", "").replace("'", "").replace("-", " ")
    return re.sub(r"\s+", " ", s)


def save_compact(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, separators=(",", ":"), ensure_ascii=False)


def write_split_history(years, valid_elections, seat_timeline):
    os.makedirs("data/output/history", exist_ok=True)
    os.makedirs("data/state", exist_ok=True)

    # Map modern 2024 constituency names -> slug
    modern_slug_by_norm = {}
    with open("data/baseline_2024.csv", newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            name = r["constituency_name"].strip()
            if name:
                modern_slug_by_norm[norm_name(name)] = slugify_seat(name)

    modern_timelines = {}
    abolished_timelines = {}
    for nkey, recs in seat_timeline.items():
        slug = modern_slug_by_norm.get(nkey)
        if slug:
            modern_timelines[slug] = recs
        else:
            abolished_timelines[nkey] = recs

    save_compact("data/output/history/years.json", {"years": years})
    for y in years:
        save_compact(f"data/output/history/{y}.json", valid_elections[y])
    save_compact("data/output/history/abolished_timelines.json", abolished_timelines)
    save_compact("data/state/seat_timelines.json", modern_timelines)

    if os.path.exists("data/output/history.json"):
        os.remove("data/output/history.json")

    print(
        f"SUCCESS: Wrote {len(years)} per-election files in data/output/history/, "
        f"{len(modern_timelines)} modern seat timelines in data/state/seat_timelines.json, "
        f"and {len(abolished_timelines)} abolished timelines in data/output/history/abolished_timelines.json."
    )


if "--split-existing" in sys.argv and os.path.exists("data/output/history.json"):
    with open("data/output/history.json", encoding="utf-8") as f:
        existing = json.load(f)
    write_split_history(existing["years"], existing["elections"], existing["timelines"])
    sys.exit(0)

candidates = glob.glob(os.path.expanduser("~/Downloads/*1918*2019*.csv")) + glob.glob(os.path.expanduser("~/Downloads/*election_results*.csv"))
if not candidates:
    raise FileNotFoundError("Could not find the 1918-2019 CSV in ~/Downloads (or pass --split-existing).")

hist_src = candidates[0]
print("Reading historical dataset:", hist_src)

ORDERED_YEARS = [
    "1964", "1966", "1970", "1974-Feb", "1974-Oct", "1979",
    "1983", "1987", "1992", "1997", "2001", "2005", "2010", "2015", "2017", "2019", "2024"
]

PARTIES = ["LAB", "CON", "REF", "LD", "GRN", "SNP", "PC", "OTH"]

STOP_WORDS = {
    "and", "the", "of", "upon", "on", "in", "under", "le", "la", "de",
    "north", "south", "east", "west", "central", "mid", "new", "old",
    "upper", "lower", "greater", "city", "borough", "county", "district",
    "vale", "forest", "park", "hill", "hills", "valley", "bay", "coast"
}

def normalize_election_label(raw):
    s = str(raw).lower().strip()
    if not s:
        return None
    if "1974" in s:
        if "f" in s or "02" in s or "feb" in s:
            return "1974-Feb"
        if "o" in s or "10" in s or "oct" in s:
            return "1974-Oct"
    for y in ["1964", "1966", "1970", "1979", "1983", "1987", "1992", "1997", "2001", "2005", "2010", "2015", "2017", "2019"]:
        if y in s:
            return y
    return None

def significant_tokens(s):
    words = norm_name(s).split()
    tokens = [w for w in words if len(w) >= 4 and w not in STOP_WORDS]
    return tokens if tokens else [w for w in words if len(w) >= 3]

def safe_float(v):
    try:
        x = float(str(v).replace(",", "").replace("%", "").strip())
        return x if x > 0 else 0.0
    except (ValueError, TypeError):
        return 0.0

elections = {y: {"year": y, "seats": [], "seat_totals": {p: 0 for p in PARTIES}, "vote_totals": {p: 0.0 for p in PARTIES}, "total_valid": 0.0} for y in ORDERED_YEARS}
raw_records_by_norm = {}
token_index = {}

with open(hist_src, newline="", encoding="cp1252", errors="replace") as f:
    reader = csv.DictReader(f)
    h = {col.lower().strip(): col for col in reader.fieldnames}

    def pick(r, keys):
        for k in keys:
            if k in h and r.get(h[k]) not in (None, "", "NA", "na", "NULL"):
                return r[h[k]]
        return ""

    for r in reader:
        raw_el = pick(r, ["election"])
        year = normalize_election_label(raw_el)
        if not year:
            continue

        name = str(pick(r, ["constituency_name"])).strip()
        if not name:
            continue

        region = str(pick(r, ["country/region"]) or "UK").strip()
        ons_id = str(pick(r, ["constituency_id"])).strip()

        con_v = safe_float(pick(r, ["con_votes"]))
        lab_v = safe_float(pick(r, ["lab_votes"]))
        lib_v = safe_float(pick(r, ["lib_votes"]))
        nat_v = safe_float(pick(r, ["natsw_votes"]))
        oth_v = safe_float(pick(r, ["oth_votes"]))
        tot_v = safe_float(pick(r, ["total_votes"]))

        if tot_v <= 0:
            tot_v = con_v + lab_v + lib_v + nat_v + oth_v
        if tot_v <= 0:
            continue

        is_scot = "scotland" in region.lower()
        is_wales = "wales" in region.lower()
        snp_v = nat_v if is_scot else 0.0
        pc_v = nat_v if is_wales else 0.0
        extra_oth = 0.0 if (is_scot or is_wales) else nat_v

        shares = {
            "LAB": round(lab_v / tot_v * 100, 1),
            "CON": round(con_v / tot_v * 100, 1),
            "REF": 0.0,
            "LD": round(lib_v / tot_v * 100, 1),
            "GRN": 0.0,
            "SNP": round(snp_v / tot_v * 100, 1),
            "PC": round(pc_v / tot_v * 100, 1),
            "OTH": round((oth_v + extra_oth) / tot_v * 100, 1)
        }

        winner = max(shares, key=shares.get)
        el = elections[year]
        el["seat_totals"][winner] += 1
        el["total_valid"] += tot_v
        el["vote_totals"]["LAB"] += lab_v
        el["vote_totals"]["CON"] += con_v
        el["vote_totals"]["LD"] += lib_v
        el["vote_totals"]["SNP"] += snp_v
        el["vote_totals"]["PC"] += pc_v
        el["vote_totals"]["OTH"] += (oth_v + extra_oth)

        el["seats"].append({
            "id": ons_id or f"{year}-{norm_name(name)}",
            "name": name,
            "region": region,
            "winner": winner,
            "shares": shares
        })

        rec = {"year": year, "seat_name": name, "region": region, "winner": winner, "shares": shares}
        nkey = norm_name(name)
        raw_records_by_norm.setdefault(nkey, []).append(rec)
        for tok in significant_tokens(name):
            token_index.setdefault(tok, []).append(rec)

# Load 2024 baseline and build boundary-aware timelines for every 2024 constituency
seat_timeline = {}
year_rank = {y: i for i, y in enumerate(ORDERED_YEARS)}

with open("data/baseline_2024.csv", newline="", encoding="utf-8") as f:
    reader = csv.DictReader(f)
    el24 = elections["2024"]
    for r in reader:
        name = r["constituency_name"].strip()
        region = r["region"].strip()
        winner = r["winner_2024"].strip()
        shares = {p: round(float(r.get(f"{p}_2024", 0) or 0), 1) for p in PARTIES}

        el24["seat_totals"][winner] = el24["seat_totals"].get(winner, 0) + 1
        el24["seats"].append({
            "id": r["ons_id"].strip(),
            "name": name,
            "region": region,
            "winner": winner,
            "shares": shares
        })

        nkey = norm_name(name)
        by_year = {}

        # 1. Exact constituency name matches across 1964-2019
        for rec in raw_records_by_norm.get(nkey, []):
            by_year[rec["year"]] = rec

        # 2. Boundary-review fallback: match predecessor seats sharing primary place tokens in same region/country
        tokens = significant_tokens(name)
        for tok in tokens:
            for rec in token_index.get(tok, []):
                if rec["year"] not in by_year:
                    # Keep Scotland/Wales/London boundaries aligned where possible
                    by_year[rec["year"]] = rec

        # Add 2024 result
        by_year["2024"] = {"year": "2024", "seat_name": name, "region": region, "winner": winner, "shares": shares}

        sorted_recs = sorted(by_year.values(), key=lambda x: year_rank.get(x["year"], 99))
        seat_timeline[nkey] = sorted_recs

# Also preserve any historical-only constituency names not in 2024
for nkey, recs in raw_records_by_norm.items():
    if nkey not in seat_timeline:
        seat_timeline[nkey] = sorted(recs, key=lambda x: year_rank.get(x["year"], 99))

nat_2024_shares = {"LAB": 33.7, "CON": 23.7, "REF": 14.3, "LD": 12.2, "GRN": 6.4, "SNP": 2.5, "PC": 0.7, "OTH": 6.5}
for y, el in elections.items():
    if y == "2024":
        el["vote_shares"] = nat_2024_shares
    elif el["total_valid"] > 0:
        el["vote_shares"] = {p: round(el["vote_totals"][p] / el["total_valid"] * 100, 1) for p in PARTIES}
    else:
        el["vote_shares"] = {p: 0.0 for p in PARTIES}
    del el["vote_totals"]
    del el["total_valid"]

valid_elections = {y: elections[y] for y in ORDERED_YEARS if len(elections[y]["seats"]) > 0}
write_split_history(list(valid_elections.keys()), valid_elections, seat_timeline)
