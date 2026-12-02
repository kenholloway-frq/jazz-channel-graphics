#!/usr/bin/env python3
"""
Copy the jazz facts from Airtable into site/data.json, which the on-air graphic reads.

    AIRTABLE_TOKEN=pat... AIRTABLE_BASE=app... python3 sync/airtable_sync.py

Settings (environment variables):
    AIRTABLE_TOKEN   personal access token with the data.records:read scope, for this base only (required)
    AIRTABLE_BASE    the base id, the "app..." part of the base's web address (required)
    AIRTABLE_TABLE   table name or id (default "Facts")
    AIRTABLE_VIEW    optional view name; the view then decides which facts air and in what order
    DATA_JSON        where to write (default: site/data.json next to this folder)

The table needs these fields (names are matched without regard to case or spaces):
    Subject   who or what the fact is about, e.g. "Miles Davis"      (single line text, up to 32 characters)
    Year      e.g. "1959" (optional)                                  (single line text, up to 12 characters)
    Fact      the fact itself                                         (long text, up to 170 characters)
    Off Air   tick to take a fact off air without deleting it         (checkbox, optional)
Any other fields (sources, notes, who checked it) are ignored.

Safety: the graphic never airs half a sentence. A fact that is too long or has no text is left out and reported.
If Airtable can't be reached or no fact passes, data.json is left exactly as it was, and the script exits with an error
so the scheduled job shows a failure. The token is never written anywhere.

Python 3.9 standard library only.
"""
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

LIMITS = {"subject": 32, "year": 12, "fact": 170}
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_OUT = os.path.join(os.path.dirname(HERE), "site", "data.json")


def norm_key(name):
    return re.sub(r"[^a-z0-9]", "", str(name).lower())


def clean(value):
    if value is None:
        return ""
    if isinstance(value, list):  # lookups and multi-selects arrive as lists
        value = ", ".join(str(v) for v in value)
    return re.sub(r"\s+", " ", str(value)).strip()


def fetch_records(token, base, table, view):
    records, offset = [], None
    while True:
        params = {"pageSize": "100"}
        if view:
            params["view"] = view
        if offset:
            params["offset"] = offset
        url = "https://api.airtable.com/v0/{}/{}?{}".format(
            urllib.parse.quote(base), urllib.parse.quote(table), urllib.parse.urlencode(params))
        req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                page = json.load(r)
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:300]
            hint = {401: "the token is wrong or expired",
                    403: "either there's no table called '{}' in this base (set AIRTABLE_TABLE to its real name), or the token "
                         "lacks the data.records:read scope or access to this base".format(table),
                    404: "the base id or table name is wrong", 429: "Airtable rate limit, try again shortly"}.get(e.code, "")
            raise SystemExit("Airtable answered {} {}: {}".format(e.code, hint, detail))
        except urllib.error.URLError as e:
            raise SystemExit("Couldn't reach Airtable: {}".format(e.reason))
        records.extend(page.get("records", []))
        offset = page.get("offset")
        if not offset:
            return records


def to_facts(records):
    facts, skipped = [], []
    for rec in records:
        f = {norm_key(k): v for k, v in rec.get("fields", {}).items()}
        if f.get("offair") is True:
            continue
        item = {"subject": clean(f.get("subject")), "year": clean(f.get("year")), "fact": clean(f.get("fact"))}
        label = item["subject"] or rec.get("id", "?")
        if not item["fact"]:
            skipped.append("{}: no fact text".format(label))
            continue
        too_long = [k for k, cap in LIMITS.items() if len(item[k]) > cap]
        if too_long:
            skipped.append("{}: {} too long ({})".format(
                label, " and ".join(too_long), ", ".join("{} of {} characters".format(len(item[k]), LIMITS[k]) for k in too_long)))
            continue
        facts.append(item)
    return facts, skipped


def main():
    token, base = os.environ.get("AIRTABLE_TOKEN", "").strip(), os.environ.get("AIRTABLE_BASE", "").strip()
    if not token or not base:
        raise SystemExit("Set AIRTABLE_TOKEN and AIRTABLE_BASE (see the top of this file).")
    table = os.environ.get("AIRTABLE_TABLE", "Facts").strip()
    view = os.environ.get("AIRTABLE_VIEW", "").strip()
    out = os.environ.get("DATA_JSON", DEFAULT_OUT)

    facts, skipped = to_facts(fetch_records(token, base, table, view))
    for s in skipped:
        print("Left out  " + s)
    if not facts:
        raise SystemExit("No fact passed the checks, so data.json was not changed.")

    try:
        with open(out, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        data = {}
    jazz = data.setdefault("jazz", {})
    jazz["facts"] = facts
    data["source"] = {"from": "Airtable", "table": table, "view": view or None, "facts": len(facts), "leftOut": len(skipped)}

    tmp = out + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    os.replace(tmp, out)  # all or nothing: the page never reads a half-written file
    print("Wrote {} facts to {} ({} left out)".format(len(facts), os.path.relpath(out), len(skipped)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
