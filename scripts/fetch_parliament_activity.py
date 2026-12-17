"""Build static per-constituency MP activity files from the UK Parliament APIs.

Runs twice a day (midnight and noon UK time) from GitHub Actions. Rather than
polling all 650 MPs, it only pulls what is new since the previous run:

  * Commons divisions since the last cursor. One detail call per division gives
    the vote of every MP who took part, plus party splits for rebellion flags.
  * Commons Hansard spoken contributions since the last cursor, paged by date
    and grouped per MP per debate.
  * Contact details, refreshed weekly (they rarely change).

MPs with no stored history (first run, by-elections) are backfilled with
per-member calls.

Input:  data/parliament_meta.json            (slug -> current MP, from enrich_parliament.py)
State:  data/state/parliament_activity.json  (cursors + rolling per-MP history)
Output: data/output/mp/{slug}.json           (read by constituency.html, no live API calls)
"""

import json
import os
import re
import sys
import threading
import time
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

import requests

META_PATH = "data/parliament_meta.json"
STATE_PATH = "data/state/parliament_activity.json"
OUT_DIR = "data/output/mp"

VOTES_API = "https://commonsvotes-api.parliament.uk/data"
HANSARD_API = "https://hansard-api.parliament.uk/search/contributions/Spoken.json"
MEMBERS_API = "https://members-api.parliament.uk/api/Members"

STATE_VERSION = 1
KEEP_VOTES = 10
KEEP_SPEECHES = 10
BOOTSTRAP_DAYS = 90          # division look-back on the very first run
DIVISION_RESCAN_DAYS = 2     # re-check recent days for late-published divisions
HANSARD_RESCAN_DAYS = 2      # Hansard publishes with a lag and is corrected; re-scan recent days
CONTACT_MAX_AGE_DAYS = 7
HANSARD_PAGE = 100           # API maximum for date scans
BACKFILL_SPEECH_TAKE = 40    # lighter payload for one-off per-MP backfill
DIVISION_PAGE = 25
MAX_PAGES = 400
WORKERS = 8
KEEP_PROCESSED_DIVISIONS = 3000
NON_WHIPPED = {"", "Ind", "Spk", "Speaker"}

_tls = threading.local()


def get_session():
    s = getattr(_tls, "session", None)
    if s is None:
        s = requests.Session()
        s.headers.update({
            "User-Agent": "PollingData.uk/1.0 (+https://pollingdata.uk)",
            "Accept": "application/json",
        })
        _tls.session = s
    return s


def log(msg):
    print(msg, flush=True)


def get_json(url, params=None, retries=4):
    last_err = None
    for attempt in range(retries):
        try:
            r = get_session().get(url, params=params, timeout=30)
            if r.status_code == 200:
                return r.json()
            if r.status_code == 404:
                return None
            last_err = RuntimeError(f"HTTP {r.status_code} for {r.url}")
        except (requests.RequestException, ValueError) as err:
            last_err = err
        time.sleep(2 * (2 ** attempt))
    raise RuntimeError(f"GET failed: {url} ({last_err})")


def parallel(fn, items):
    """Map fn over items concurrently; a failing item yields None instead of aborting the batch."""
    def safe(item):
        try:
            return fn(item)
        except Exception as err:
            log(f"WARNING: {fn.__name__}({item!r}) failed: {err}")
            return None
    with ThreadPoolExecutor(max_workers=WORKERS) as pool:
        return list(pool.map(safe, items))


def utc_now():
    return datetime.now(timezone.utc)


def day(value):
    return str(value or "")[:10]


def clean_text(value, limit):
    text = re.sub(r"<[^>]+>", "", str(value or ""))
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= limit:
        return text
    return text[:limit].rsplit(" ", 1)[0].rstrip(",;:.") + "…"


def hansard_url(sitting_date, debate_ext_id, title, contribution_ext_id=""):
    if not (sitting_date and debate_ext_id):
        return ""
    slug = re.sub(r"[^A-Za-z0-9]", "", title.title()) or "Debate"
    url = f"https://hansard.parliament.uk/Commons/{sitting_date}/debates/{debate_ext_id}/{slug}"
    return f"{url}#contribution-{contribution_ext_id}" if contribution_ext_id else url


def merge_items(existing, incoming, key, sort_key, keep):
    by_key = {key(x): x for x in existing}
    for item in incoming:
        by_key[key(item)] = item
    return sorted(by_key.values(), key=sort_key, reverse=True)[:keep]


def vote_key(v):
    return v["division_id"]


def vote_sort(v):
    return (v.get("date", ""), v.get("time", ""), v["division_id"])


def speech_key(s):
    return s["debate_id"]


def speech_sort(s):
    return (s.get("date", ""), s.get("last_time", ""))


# --------------------------------------------------------------------------- state

def load_members():
    with open(META_PATH, encoding="utf-8") as f:
        meta = json.load(f)
    members = {}
    for slug, info in meta.items():
        mid = str(info.get("mp_id") or "")
        if mid:
            members[mid] = {"slug": slug, "name": info.get("mp_name", ""), "party": info.get("mp_party", "")}
    return members


def load_state():
    state = {}
    if os.path.exists(STATE_PATH):
        with open(STATE_PATH, encoding="utf-8") as f:
            state = json.load(f)
    if state.get("version") != STATE_VERSION:
        state = {}
    state["version"] = STATE_VERSION
    state.setdefault("cursors", {})
    state.setdefault("processed_divisions", {})
    state.setdefault("members", {})
    return state


def member_state(state, mid):
    return state["members"].setdefault(mid, {
        "votes": [], "speeches": [], "contacts": [],
        "contacts_fetched_at": None, "backfilled": False,
    })


def save_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, path)


# --------------------------------------------------------------------------- votes

def search_divisions(start_date):
    out, skip = [], 0
    for _ in range(MAX_PAGES):
        page = get_json(f"{VOTES_API}/divisions.json/search", {
            "queryParameters.startDate": start_date,
            "queryParameters.skip": skip,
            "queryParameters.take": DIVISION_PAGE,
        }) or []
        out.extend(page)
        if len(page) < DIVISION_PAGE:
            break
        skip += DIVISION_PAGE
    return out


def votes_from_division(d):
    voters = []
    for field, side, teller in (("Ayes", "Aye", False), ("Noes", "No", False),
                                ("AyeTellers", "Aye", True), ("NoTellers", "No", True)):
        for m in d.get(field) or []:
            voters.append((m, side, teller))

    party_sides = defaultdict(lambda: {"Aye": 0, "No": 0})
    for m, side, _ in voters:
        party_sides[m.get("PartyAbbreviation") or m.get("Party") or ""][side] += 1

    ayes, noes = d.get("AyeCount") or 0, d.get("NoCount") or 0
    base = {
        "division_id": d["DivisionId"],
        "number": d.get("Number"),
        "title": clean_text(d.get("Title"), 200) or "Commons division",
        "date": day(d.get("Date")),
        "time": str(d.get("Date") or "")[11:16],
        "ayes": ayes,
        "noes": noes,
        "passed": ayes > noes,
    }

    records = {}
    for m, side, teller in voters:
        mid = str(m.get("MemberId") or "")
        if not mid or mid in records:
            continue
        party = m.get("PartyAbbreviation") or m.get("Party") or ""
        counts = party_sides[party]
        majority = None
        if party not in NON_WHIPPED and counts["Aye"] + counts["No"] >= 3 and counts["Aye"] != counts["No"]:
            majority = "Aye" if counts["Aye"] > counts["No"] else "No"
        records[mid] = dict(base, vote=side, teller=teller, proxy=bool(m.get("ProxyName")),
                            party_majority=majority, rebel=bool(majority and side != majority))
    return records


def update_votes(state, members, today):
    cursor = state["cursors"].get("divisions_since")
    start = (date.fromisoformat(cursor) - timedelta(days=DIVISION_RESCAN_DAYS)) if cursor \
        else today - timedelta(days=BOOTSTRAP_DAYS)
    summaries = search_divisions(start.isoformat())
    processed = state["processed_divisions"]
    todo = [s for s in summaries
            if processed.get(str(s["DivisionId"])) != (s.get("PublicationUpdated") or "")]
    log(f"Votes: {len(summaries)} divisions since {start}, {len(todo)} new or updated")

    def fetch_division(s):
        return get_json(f"{VOTES_API}/division/{s['DivisionId']}.json")

    details = parallel(fetch_division, todo)
    incoming = defaultdict(list)
    for summary, detail in zip(todo, details):
        if not detail:
            continue
        for mid, rec in votes_from_division(detail).items():
            if mid in members:
                incoming[mid].append(rec)
        processed[str(summary["DivisionId"])] = summary.get("PublicationUpdated") or ""

    for mid, recs in incoming.items():
        m = member_state(state, mid)
        m["votes"] = merge_items(m["votes"], recs, vote_key, vote_sort, KEEP_VOTES)

    if len(processed) > KEEP_PROCESSED_DIVISIONS:
        keep = sorted(processed, key=int, reverse=True)[:KEEP_PROCESSED_DIVISIONS]
        state["processed_divisions"] = {k: processed[k] for k in keep}

    latest = max([day(s.get("Date")) for s in summaries] + [cursor or start.isoformat()])
    state["cursors"]["divisions_since"] = latest
    log(f"Votes: updated {len(incoming)} MPs, cursor now {latest}")


def backfill_votes(mid):
    rows = get_json(f"{VOTES_API}/divisions.json/membervoting", {
        "queryParameters.memberId": mid,
        "queryParameters.take": KEEP_VOTES,
    }) or []
    out = []
    for row in rows:
        d = row.get("PublishedDivision") or {}
        if not d.get("DivisionId"):
            continue
        ayes, noes = d.get("AyeCount") or 0, d.get("NoCount") or 0
        out.append({
            "division_id": d["DivisionId"],
            "number": d.get("Number"),
            "title": clean_text(d.get("Title"), 200) or "Commons division",
            "date": day(d.get("Date")),
            "time": str(d.get("Date") or "")[11:16],
            "ayes": ayes, "noes": noes, "passed": ayes > noes,
            "vote": "Aye" if row.get("MemberVotedAye") else "No",
            "teller": bool(row.get("MemberWasTeller")),
            "proxy": False, "party_majority": None, "rebel": None,
        })
    return out


# --------------------------------------------------------------------------- speeches

def debates_from_contributions(rows):
    groups = {}
    for r in rows:
        mid = str(r.get("MemberId") or "")
        if not mid or (r.get("House") and r.get("House") != "Commons"):
            continue
        sitting = day(r.get("SittingDate"))
        title = clean_text(r.get("DebateSection"), 160) or "Commons debate"
        debate_ext = r.get("DebateSectionExtId") or ""
        dkey = debate_ext or f"{sitting}:{title}"
        tc = str(r.get("Timecode") or "")
        text = r.get("ContributionTextFull") or r.get("ContributionText") or ""
        g = groups.get((mid, dkey))
        if g is None:
            g = groups[(mid, dkey)] = {
                "debate_id": dkey, "debate_ext_id": debate_ext, "title": title, "date": sitting,
                "section": r.get("Section") or "", "contributions": 0,
                "first_time": tc, "last_time": tc,
                "contribution_id": r.get("ContributionExtId") or "", "snippet": "", "_len": -1,
            }
        g["contributions"] += 1
        if tc and tc > g["last_time"]:
            g["last_time"] = tc
        if tc and (not g["first_time"] or tc < g["first_time"]):
            g["first_time"] = tc
            g["contribution_id"] = r.get("ContributionExtId") or g["contribution_id"]
        if len(text) > g["_len"]:
            g["_len"] = len(text)
            g["snippet"] = clean_text(text, 240)

    by_member = defaultdict(list)
    for (mid, _), g in groups.items():
        g.pop("_len")
        g["url"] = hansard_url(g["date"], g.pop("debate_ext_id"), g["title"], g["contribution_id"])
        by_member[mid].append(g)
    return by_member


def scan_hansard(start, end):
    rows, skip = [], 0
    for _ in range(MAX_PAGES):
        data = get_json(HANSARD_API, {
            "queryParameters.house": "Commons",
            "queryParameters.startDate": start,
            "queryParameters.endDate": end,
            "queryParameters.take": HANSARD_PAGE,
            "queryParameters.skip": skip,
        }) or {}
        page = data.get("Results") or []
        rows.extend(page)
        if len(page) < HANSARD_PAGE:
            break
        skip += HANSARD_PAGE
    return rows


def update_speeches(state, members, today):
    cursor = state["cursors"].get("hansard_through")
    if not cursor:
        # First run: per-member backfill covers history; start incremental scans from today.
        state["cursors"]["hansard_through"] = today.isoformat()
        log("Speeches: no cursor yet, relying on per-member backfill")
        return
    start = date.fromisoformat(cursor) - timedelta(days=HANSARD_RESCAN_DAYS)
    rows = scan_hansard(start.isoformat(), today.isoformat())
    grouped = debates_from_contributions(rows)
    updated = 0
    for mid, items in grouped.items():
        if mid not in members:
            continue
        m = member_state(state, mid)
        merged = merge_items(m["speeches"], items, speech_key, speech_sort, KEEP_SPEECHES)
        if merged != m["speeches"]:
            m["speeches"] = merged
            updated += 1
    latest = max([day(r.get("SittingDate")) for r in rows if r.get("SittingDate")] + [cursor])
    state["cursors"]["hansard_through"] = latest
    log(f"Speeches: {len(rows)} contributions {start}..{today}, updated {updated} MPs, cursor now {latest}")


def backfill_speeches(mid):
    data = get_json(HANSARD_API, {
        "queryParameters.memberId": mid,
        "queryParameters.house": "Commons",
        "queryParameters.take": BACKFILL_SPEECH_TAKE,
    }) or {}
    items = debates_from_contributions(data.get("Results") or []).get(mid, [])
    return sorted(items, key=speech_sort, reverse=True)[:KEEP_SPEECHES]


# --------------------------------------------------------------------------- contacts

def fetch_contacts(mid):
    data = get_json(f"{MEMBERS_API}/{mid}/Contact") or {}
    out = []
    for c in data.get("value") or []:
        lines = [str(x).strip() for x in (c.get("line1"), c.get("line2"), c.get("line3"),
                                          c.get("line4"), c.get("line5")) if x]
        url_line = next((l for l in lines if re.match(r"^(https?://|www\.)", l, re.I)), "")
        site = str(c.get("website") or "").strip() or (lines[0] if c.get("isWebAddress") and lines else url_line)
        if site and not re.match(r"^https?://", site, re.I):
            site = "https://" + site
        address = [] if c.get("isWebAddress") else [l for l in lines if not re.match(r"^(https?://|www\.)", l, re.I)]
        if c.get("postcode") and not c.get("isWebAddress"):
            address.append(str(c["postcode"]).strip())
        out.append({
            "type": c.get("type") or "Office",
            "email": c.get("email") or "",
            "phone": c.get("phone") or "",
            "website": site,
            "address": ", ".join(address),
        })
    return out


def contacts_stale(m, now):
    ts = m.get("contacts_fetched_at")
    if not ts:
        return True
    fetched = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    return now - fetched > timedelta(days=CONTACT_MAX_AGE_DAYS)


# --------------------------------------------------------------------------- main

def run_step(name, fn):
    try:
        fn()
        return True
    except Exception as err:  # keep other sources and previous data intact
        log(f"WARNING: {name} step failed: {err}")
        return False


def main():
    now = utc_now()
    now_iso = now.strftime("%Y-%m-%dT%H:%M:%SZ")
    today = now.date()
    members = load_members()
    state = load_state()
    prev_snapshot = json.dumps(
        (state["cursors"], state["processed_divisions"], state["members"]),
        sort_keys=True,
    )
    log(f"Loaded {len(members)} current MPs; {len(state['members'])} in state")

    ok_votes = run_step("votes", lambda: update_votes(state, members, today))
    ok_speeches = run_step("speeches", lambda: update_speeches(state, members, today))

    def do_backfill():
        pending = [mid for mid in members if not member_state(state, mid)["backfilled"]]
        if not pending:
            return
        log(f"Backfill: {len(pending)} MPs without history")

        def one(mid):
            m = state["members"][mid]
            speeches = backfill_speeches(mid)
            votes = backfill_votes(mid) if len(m["votes"]) < KEEP_VOTES else []
            return mid, speeches, votes

        for result in parallel(one, pending):
            if not result:
                continue  # retried on the next run
            mid, speeches, votes = result
            m = state["members"][mid]
            m["speeches"] = merge_items(speeches, m["speeches"], speech_key, speech_sort, KEEP_SPEECHES)
            # division-derived records (with rebellion data) win over per-member ones
            m["votes"] = merge_items(votes, m["votes"], vote_key, vote_sort, KEEP_VOTES)
            m["backfilled"] = True

    def do_contacts():
        stale = [mid for mid in members if contacts_stale(member_state(state, mid), now)]
        if not stale:
            return
        log(f"Contacts: refreshing {len(stale)} MPs")
        for mid, contacts in zip(stale, parallel(fetch_contacts, stale)):
            if contacts is None:
                continue
            state["members"][mid]["contacts"] = contacts
            state["members"][mid]["contacts_fetched_at"] = now_iso

    run_step("backfill", do_backfill)
    run_step("contacts", do_contacts)

    # Drop MPs who have left the Commons.
    state["members"] = {mid: m for mid, m in state["members"].items() if mid in members}
    next_snapshot = json.dumps(
        (state["cursors"], state["processed_divisions"], state["members"]),
        sort_keys=True,
    )
    if next_snapshot != prev_snapshot or not os.path.exists(STATE_PATH):
        state["updated_at"] = now_iso
        save_json(STATE_PATH, state)

    written = 0
    unchanged = 0
    for mid, info in members.items():
        m = state["members"].get(mid) or member_state(state, mid)
        out_path = os.path.join(OUT_DIR, f"{info['slug']}.json")
        payload = {
            "slug": info["slug"],
            "member_id": int(mid),
            "member_name": info["name"],
            "updated_at": now_iso,
            "votes_through": state["cursors"].get("divisions_since"),
            "speeches_through": state["cursors"].get("hansard_through"),
            "contacts": m["contacts"],
            "votes": m["votes"],
            "speeches": m["speeches"],
        }
        if os.path.exists(out_path):
            try:
                with open(out_path, encoding="utf-8") as f:
                    existing = json.load(f)
                same = all(
                    existing.get(k) == payload[k]
                    for k in ("slug", "member_id", "member_name", "contacts", "votes", "speeches")
                )
                if same:
                    unchanged += 1
                    continue
            except (OSError, ValueError):
                pass
        save_json(out_path, payload)
        written += 1
    log(f"Wrote {written} changed files to {OUT_DIR}/ ({unchanged} unchanged)")

    if not (ok_votes or ok_speeches):
        sys.exit(1)


if __name__ == "__main__":
    main()
