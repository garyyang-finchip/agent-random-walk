#!/usr/bin/env python3
"""Runs the formal vectors that concern a reading client against the Python
implementation: resolver ABI, references, place template, descriptor checks
and the conclusions drawn from exit lists.

    python3 clients/py/run_vectors.py assets/erc-9999/vectors/arw-vectors.json
"""

import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import arw_client as arw  # noqa: E402


def run(case):
    rule, i, x = case["rule"], case["input"], case["expected"]
    if rule == "abi":
        if x.get("error"):
            try:
                arw.decode_resolve(i["returnData"])
            except Exception:
                return True
            return False
        return arw.decode_resolve(i["returnData"]) == x
    if rule == "reference":
        if "normalized" in x:
            return arw.normalize_env(i["a"]) == x["normalized"]
        return (arw.env_key(arw.normalize_env(i["a"])) == arw.env_key(arw.normalize_env(i["b"]))) == x["same"]
    if rule == "place-template":
        return arw.expand_place_template(i["template"], i["localId"]) == x["url"]
    if rule == "descriptor":
        client = arw.ArwClient(resolve_fn=lambda env: i["resolver"], fetch_fn=lambda *a, **k: (500, b""))
        d = client.describe(i["environment"])
        return d["request"] == x["request"] and d["detail"] == x["detail"]
    if rule == "exit-view":
        pages = []
        for p in i["pages"]:
            v = p["view"]
            pages.append({
                "view": {"id": v["id"], "coverage": v["coverage"], "fromStart": v.get("fromStart") is True, "next": v.get("next")},
                "links": p["links"],
            })
        conclusion, complete, _ = arw.conclude_exits(pages)
        return conclusion == x["conclusion"] and complete == x["complete"]
    return None  # not a client rule


def main(path):
    with open(path, "r", encoding="utf-8") as fh:
        cases = json.load(fh)["cases"]
    ran, failed = 0, []
    for case in cases:
        result = run(case)
        if result is None:
            continue
        ran += 1
        if not result:
            failed.append(case["id"])
    print("python client vectors: %d run, %d failed%s" % (ran, len(failed), (" " + ",".join(failed)) if failed else ""))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
