import json, os, re, urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

os.makedirs("data/boundaries", exist_ok=True)
os.makedirs("images/mps", exist_ok=True)

def norm_name(s):
    s = str(s or "").lower().strip()
    s = s.replace("&", "and").replace(",", "").replace("'", "").replace("-", " ")
    return re.sub(r"\s+", " ", s)

def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "PollingData.uk/1.0 (https://pollingdata.uk)"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))

print("1. Fetching all 650 current MPs from UK Parliament Members API...")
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
                "remote_portrait_url": val.get("thumbnailUrl") or f"https://members-api.parliament.uk/api/Members/{mp_id}/Portrait?cropType=ThreeFour",
                "portrait_url": f"/images/mps/{mp_id}.jpg",
                "parliament_url": f"https://members.parliament.uk/member/{mp_id}/contact",
                "constituency_id": const_id,
                "official_roles": []
            }
    skip += take
    if skip >= data.get("totalResults", 0):
        break

print(f"   Fetched {len(members_by_norm_seat)} current MPs.")

def fetch_mp_roles(mp_id):
    roles = []
    try:
        bio = fetch_json(f"https://members-api.parliament.uk/api/Members/{mp_id}/Biography")
        val = bio.get("value", {})
        for category in ("governmentPosts", "oppositionPosts", "otherPosts"):
            for post in val.get(category, []) or []:
                if not post.get("endDate"):
                    name = (post.get("name") or "").strip()
                    if name and name not in roles:
                        roles.append(name)
    except Exception:
        pass
    return roles

print("2. Fetching current Government, Opposition & Parliamentary roles...")
all_mp_ids = [info["mp_id"] for info in members_by_norm_seat.values()]
roles_by_id = {}

with ThreadPoolExecutor(max_workers=14) as pool:
    future_map = {pool.submit(fetch_mp_roles, mid): mid for mid in all_mp_ids}
    for fut in as_completed(future_map):
        mid = future_map[fut]
        roles_by_id[mid] = fut.result()

role_count = 0
for info in members_by_norm_seat.values():
    r = roles_by_id.get(info["mp_id"], [])
    info["official_roles"] = r
    if r:
        role_count += 1

print(f"   Found active official posts for {role_count} MPs.")

with open("data/output/seats.json", "r", encoding="utf-8") as f:
    seats = json.load(f)

parliament_meta = {}
to_fetch_geom = []

for s in seats:
    nkey = norm_name(s["name"])
    info = members_by_norm_seat.get(nkey)
    if not info:
        for k, v in members_by_norm_seat.items():
            if k.replace(" ", "") == nkey.replace(" ", ""):
                info = v
                break
    if info:
        parliament_meta[s["slug"]] = info
        if info.get("constituency_id"):
            to_fetch_geom.append((s["slug"], info["constituency_id"]))

print(f"3. Verifying boundary geometries for {len(to_fetch_geom)} constituencies...")

def download_boundary(slug, cid):
    out_path = f"data/boundaries/{slug}.json"
    if os.path.exists(out_path) and os.path.getsize(out_path) > 50:
        return True
    try:
        g_data = fetch_json(f"https://members-api.parliament.uk/api/Location/Constituency/{cid}/Geometry")
        val = g_data.get("value")
        if val:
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


def download_portrait(mp_id, url):
    out_path = f"images/mps/{mp_id}.jpg"
    if os.path.exists(out_path) and os.path.getsize(out_path) > 500:
        return True
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = resp.read()
            if len(data) > 500:
                with open(out_path, "wb") as img_f:
                    img_f.write(data)
                return True
    except Exception:
        pass
    return False

print("4. Downloading official MP portraits to images/mps/...")
mp_ok = 0
with ThreadPoolExecutor(max_workers=14) as pool:
    futs = [pool.submit(download_portrait, info["mp_id"], info["remote_portrait_url"]) for info in parliament_meta.values()]
    for fut in as_completed(futs):
        if fut.result():
            mp_ok += 1
print(f"   Downloaded {mp_ok} MP portraits.")

with open("data/parliament_meta.json", "w", encoding="utf-8") as f:
    json.dump(parliament_meta, f, separators=(",", ":"))

print(f"SUCCESS: Saved data/parliament_meta.json ({len(parliament_meta)} MPs, {role_count} with active official roles) & {ok_count} boundaries.")