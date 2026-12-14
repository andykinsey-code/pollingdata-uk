import json, os, re, time, urllib.request, urllib.parse
from concurrent.futures import ThreadPoolExecutor, as_completed

os.makedirs("data/boundaries", exist_ok=True)

def norm_name(s):
    s = str(s or "").lower().strip()
    s = s.replace("&", "and").replace(",", "").replace("'", "").replace("-", " ")
    return re.sub(r"\s+", " ", s)

def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "PollingData.uk/1.0 (https://pollingdata.uk)"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))

print("1. Fetching all 650 current MPs and constituencies from UK Parliament Members API...")
members_by_norm_seat = {}
skip = 0
take = 20

while True:
    url = f"https://members-api.parliament.uk/api/Members/Search?House=1&IsCurrentMember=true&skip={skip}&take={take}"
    data = fetch_json(url)
    items = data.get("items", [])
    if not items:
        break
    for item in items:
        val = item.get("value", {})
        membership = val.get("latestHouseMembership", {})
        seat_name = membership.get("membershipFrom", "")
        const_id = membership.get("membershipFromId")
        mp_id = val.get("id")
        if seat_name and mp_id:
            members_by_norm_seat[norm_name(seat_name)] = {
                "mp_id": mp_id,
                "mp_name": val.get("nameDisplayAs", ""),
                "mp_party": val.get("latestParty", {}).get("name", ""),
                "mp_party_abbr": val.get("latestParty", {}).get("abbreviation", ""),
                "mp_since": (membership.get("membershipStartDate") or "")[:10],
                "portrait_url": f"https://members-api.parliament.uk/api/Members/{mp_id}/Portrait?cropType=ThreeFour",
                "parliament_url": f"https://members.parliament.uk/member/{mp_id}/contact",
                "constituency_id": const_id
            }
    skip += take
    if skip >= data.get("totalResults", 0):
        break

print(f"   Fetched {len(members_by_norm_seat)} current MPs.")

with open("data/output/seats.json", "r", encoding="utf-8") as f:
    seats = json.load(f)

parliament_meta = {}
to_fetch_geom = []

for s in seats:
    nkey = norm_name(s["name"])
    info = members_by_norm_seat.get(nkey)
    if not info:
        # Fallback match if punctuation differs slightly
        for k, v in members_by_norm_seat.items():
            if k.replace(" ", "") == nkey.replace(" ", ""):
                info = v
                break
    if info:
        parliament_meta[s["slug"]] = info
        if info.get("constituency_id"):
            to_fetch_geom.append((s["slug"], info["constituency_id"]))

print(f"2. Downloading official boundary geometries for {len(to_fetch_geom)} constituencies...")

def download_boundary(slug, cid):
    out_path = f"data/boundaries/{slug}.json"
    if os.path.exists(out_path) and os.path.getsize(out_path) > 50:
        return True
    try:
        g_data = fetch_json(f"https://members-api.parliament.uk/api/Location/Constituency/{cid}/Geometry")
        val = g_data.get("value")
        if val:
            # Parliament Geometry returns a GeoJSON string or object
            geom_obj = json.loads(val) if isinstance(val, str) else val
            with open(out_path, "w", encoding="utf-8") as gf:
                json.dump(geom_obj, gf, separators=(",", ":"))
            return True
    except Exception:
        pass
    return False

ok_count = 0
with ThreadPoolExecutor(max_workers=12) as pool:
    futures = [pool.submit(download_boundary, slug, cid) for slug, cid in to_fetch_geom]
    for fut in as_completed(futures):
        if fut.result():
            ok_count += 1

with open("data/parliament_meta.json", "w", encoding="utf-8") as f:
    json.dump(parliament_meta, f, separators=(",", ":"))

print(f"SUCCESS: Saved data/parliament_meta.json ({len(parliament_meta)} MPs) and {ok_count} boundary GeoJSON files.")
