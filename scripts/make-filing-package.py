#!/usr/bin/env python3
"""Builds the package for a pull request to ethereum/ERCs.

    python3 scripts/make-filing-package.py                 placeholder number 9999
    python3 scripts/make-filing-package.py --number 1234   after a number is assigned

Writes ercs-pr-package/ERCS/erc-<N>.md and ercs-pr-package/assets/erc-<N>/,
then checks what it wrote. Needs Node.js for the example documents.
"""

import argparse
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

REFERENCE = [
    ("lib/select.js", "select.js"),
    ("lib/rules.js", "rules.js"),
    ("lib/refs.js", "refs.js"),
    ("lib/fraction.js", "fraction.js"),
    ("clients/js/arw-client.js", "arw-client.js"),
    ("clients/py/arw_client.py", "arw_client.py"),
    ("walker/walker.js", "walker.js"),
    ("walker/rng.js", "rng.js"),
    ("walker/interest/none.js", "interest-none.js"),
]

REWRITE = [
    ('require("../lib/select")', 'require("./select")'),
    ('require("../lib/rules")', 'require("./rules")'),
    ('require("../lib/refs")', 'require("./refs")'),
    ('require("./interest/none")', 'require("./interest-none")'),
]


def fail(message):
    print("FAILED: " + message)
    sys.exit(1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--number", default="9999")
    ap.add_argument("--out", default=os.path.join(ROOT, "ercs-pr-package"))
    args = ap.parse_args()
    number = args.number
    if not re.fullmatch(r"[1-9][0-9]*", number):
        fail("the number must be a positive integer")

    out = os.path.abspath(args.out)
    shutil.rmtree(out, ignore_errors=True)
    assets = os.path.join(out, "assets", "erc-" + number)
    os.makedirs(os.path.join(out, "ERCS"))

    # the ERC text
    with open(os.path.join(ROOT, "ERCS", "erc-9999.md"), "r", encoding="utf-8") as fh:
        text = fh.read()
    text = text.replace("eip: 9999", "eip: " + number, 1).replace("eip-9999", "eip-" + number)
    erc_path = os.path.join(out, "ERCS", "erc-" + number + ".md")
    with open(erc_path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)

    # contracts, schemas, vectors
    for part in ("contracts", "schemas", "vectors"):
        shutil.copytree(os.path.join(ROOT, "assets", "erc-9999", part), os.path.join(assets, part))

    # example documents
    subprocess.run(["node", os.path.join(ROOT, "scripts", "build-examples.js"), os.path.join(assets, "examples")],
                   check=True, stdout=subprocess.DEVNULL)

    # reference code, flattened into one directory
    os.makedirs(os.path.join(assets, "reference"))
    for src, dst in REFERENCE:
        with open(os.path.join(ROOT, src), "r", encoding="utf-8") as fh:
            body = fh.read()
        for old, new in REWRITE:
            body = body.replace(old, new)
        if "../lib/" in body or "./interest/" in body:
            fail("unresolved import in " + src)
        with open(os.path.join(assets, "reference", dst), "w", encoding="utf-8", newline="\n") as fh:
            fh.write(body)

    # ------------------------------------------------------------ checks
    files = []
    for base, _dirs, names in os.walk(out):
        for name in names:
            files.append(os.path.join(base, name))
    files.sort()

    for path in files:
        with open(path, "rb") as fh:
            data = fh.read()
        rel = os.path.relpath(path, out)
        if b"\r" in data:
            fail(rel + " has CR line ends")
        try:
            body = data.decode("utf-8")
        except UnicodeDecodeError:
            fail(rel + " is not UTF-8")
        if re.search(r"[\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]", body):
            fail(rel + " contains CJK characters")
        if re.search(r"co-authored-by|generated with", body, re.I):
            fail(rel + " carries an attribution line")
        if number != "9999" and "9999" in body and not rel.endswith(".json"):
            fail(rel + " still mentions 9999")

    # links from the ERC text into the assets resolve, and are written eip-<N>
    for target in re.findall(r"\]\((\.\./assets/[^)#]+)\)", text):
        if not target.startswith("../assets/eip-" + number + "/"):
            fail("asset link not written as ../assets/eip-" + number + "/: " + target)
        local = os.path.join(out, "assets", "erc-" + number, target.split("/", 3)[3])
        if not os.path.isfile(local):
            fail("asset link does not resolve: " + target)
    fenced = False
    for line in text.split("\n"):
        if line.startswith("```"):
            fenced = not fenced
            continue
        if fenced:
            continue
        for span in line.split("`")[1::2]:
            if re.search(r"\b(?:eip|erc)-[0-9]+", span, re.I):
                fail("a proposal number inside a code span: " + span)
    if "](../assets/erc-" in text:
        fail("asset links must be written ../assets/eip-<N>/")
    desc = re.search(r"^description: (.*)$", text, re.M).group(1)
    if len(desc) > 140 or ":" in desc:
        fail("description too long or contains a colon")
    title = re.search(r"^title: (.*)$", text, re.M).group(1)
    if len(title) > 44:
        fail("title too long")
    placeholder = "ethereum-magicians.org/t/PLACEHOLDER" in text

    # the flattened reference code loads and agrees with the vectors
    check = r"""
const p = process.argv[1];
const sel = require(p + "/reference/select.js");
const rules = require(p + "/reference/rules.js");
require(p + "/reference/walker.js");
require(p + "/reference/arw-client.js");
const v = require(p + "/vectors/arw-vectors.json");
let n = 0;
for (const c of v.cases) {
  if (c.rule === "local-selection") {
    const cs = sel.candidateSet(c.input.links, c.input.excluded);
    const d = sel.distribution(cs.candidates, { epsilon: c.input.epsilon, interest: c.input.interest });
    const got = c.input.draws.map((u) => sel.pick(d, u));
    if (JSON.stringify(got) !== JSON.stringify(c.expected.chosen)) throw new Error(c.id);
    n++;
  } else if (c.rule === "exit-view") {
    if (rules.concludeExits(c.input.pages).conclusion !== c.expected.conclusion) throw new Error(c.id);
    n++;
  } else if (c.rule === "action") {
    if (rules.eligible(c.input) !== c.expected.eligible) throw new Error(c.id);
    n++;
  }
}
console.log(n);
"""
    done = subprocess.run(["node", "-e", check, assets], capture_output=True, text=True)
    if done.returncode != 0:
        fail("the packaged reference code does not run: " + done.stderr.strip())
    py = subprocess.run([sys.executable, os.path.join(ROOT, "clients", "py", "run_vectors.py"),
                         os.path.join(assets, "vectors", "arw-vectors.json")], capture_output=True, text=True,
                        env=dict(os.environ, PYTHONDONTWRITEBYTECODE="1"))
    if py.returncode != 0:
        fail("the Python client does not pass the packaged vectors: " + py.stdout.strip())

    print("filing package for number %s: %d files in %s" % (number, len(files), os.path.relpath(out, ROOT)))
    print("  packaged reference code ran %s vector cases; %s" % (done.stdout.strip(), py.stdout.strip()))
    if placeholder:
        print("  NOTE: discussions-to is still the placeholder. Put the Magicians URL into line 6 of the ERC file before opening the pull request.")


if __name__ == "__main__":
    main()
