#!/usr/bin/env python3
"""Builds the package for a pull request to ethereum/ERCs.

    python3 scripts/make-filing-package.py

Writes ercs-pr-package/ERCS/erc-<N>.md and ercs-pr-package/assets/erc-<N>/,
then checks what it wrote. Needs Node.js for the example documents.

N is the assigned number, 8584. `--number` writes the package under another
number; that is only of use if the number is ever changed.

The JavaScript reference files are CommonJS modules, and the package carries
them with the extension .cjs. The review bot of ethereum/ERCs gives a pull
request that contains a file ending in .js, .html or .css the title of a
website change, whatever else the pull request contains.
"""

import argparse
import os
import re
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

NUMBER = "8584"

REFERENCE = [
    ("lib/select.js", "select.cjs"),
    ("lib/rules.js", "rules.cjs"),
    ("lib/refs.js", "refs.cjs"),
    ("lib/fraction.js", "fraction.cjs"),
    ("clients/js/arw-client.js", "arw-client.cjs"),
    ("clients/py/arw_client.py", "arw_client.py"),
    ("walker/walker.js", "walker.cjs"),
    ("walker/rng.js", "rng.cjs"),
    ("walker/interest/none.js", "interest-none.cjs"),
]

# The files are flattened into one directory and renamed, so the lines that
# name another file are rewritten. Nothing else in a file is changed.
REWRITE = [
    ('require("../lib/select")', 'require("./select.cjs")'),
    ('require("../lib/rules")', 'require("./rules.cjs")'),
    ('require("../lib/refs")', 'require("./refs.cjs")'),
    ('require("./interest/none")', 'require("./interest-none.cjs")'),
    ('require("./fraction")', 'require("./fraction.cjs")'),
    ('require("./refs")', 'require("./refs.cjs")'),
    ("Same rule as lib/rules.js", "Same rule as rules.cjs"),
]

# Extensions by which the review bot of ethereum/ERCs takes a pull request for
# a change to the website.
WEBSITE_EXTENSIONS = (".js", ".html", ".css")


def fail(message):
    print("FAILED: " + message)
    sys.exit(1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--number", default=NUMBER)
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
    with open(os.path.join(ROOT, "ERCS", "erc-" + NUMBER + ".md"), "r", encoding="utf-8") as fh:
        text = fh.read()
    if not text.startswith("---\neip: " + NUMBER + "\n"):
        fail("the ERC text does not begin with eip: " + NUMBER)
    text = text.replace("eip: " + NUMBER, "eip: " + number, 1).replace("eip-" + NUMBER, "eip-" + number)
    erc_path = os.path.join(out, "ERCS", "erc-" + number + ".md")
    with open(erc_path, "w", encoding="utf-8", newline="\n") as fh:
        fh.write(text)

    # contracts, schemas, vectors
    for part in ("contracts", "schemas", "vectors"):
        shutil.copytree(os.path.join(ROOT, "assets", "erc-" + NUMBER, part), os.path.join(assets, part))

    # example documents
    subprocess.run(["node", os.path.join(ROOT, "scripts", "build-examples.js"), os.path.join(assets, "examples")],
                   check=True, stdout=subprocess.DEVNULL)

    # reference code, flattened into one directory
    os.makedirs(os.path.join(assets, "reference"))
    packaged = set(dst for _src, dst in REFERENCE)
    for src, dst in REFERENCE:
        with open(os.path.join(ROOT, src), "r", encoding="utf-8") as fh:
            body = fh.read()
        for old, new in REWRITE:
            body = body.replace(old, new)
        if "../lib/" in body or "./interest/" in body or "lib/rules.js" in body:
            fail("unresolved import in " + src)
        for target in re.findall(r'require\("(\.[^"]*)"\)', body):
            if not target.startswith("./") or target[2:] not in packaged:
                fail(src + " imports " + target + ", which the package does not carry under that name")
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
        if rel.lower().endswith(WEBSITE_EXTENSIONS):
            fail(rel + " has an extension by which the pull request would be taken for a website change")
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
        if number != NUMBER and NUMBER in body and not rel.endswith(".json"):
            fail(rel + " still mentions " + NUMBER)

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
    if not re.search(r"^discussions-to: https://ethereum-magicians\.org/t/[^/\s]+/[0-9]+$", text, re.M):
        fail("discussions-to is not a thread URL of the form the EIP linter accepts")

    # the flattened reference code loads and agrees with the vectors
    check = r"""
const p = process.argv[1];
const sel = require(p + "/reference/select.cjs");
const rules = require(p + "/reference/rules.cjs");
require(p + "/reference/walker.cjs");
require(p + "/reference/arw-client.cjs");
require(p + "/reference/rng.cjs");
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
  } else if (c.rule === "wake") {
    if (rules.classifyWake(c.input) !== c.expected.outcome) throw new Error(c.id);
    n++;
  } else if (c.rule === "end") {
    if (JSON.stringify(rules.classifyEnd(c.input)) !== JSON.stringify(c.expected)) throw new Error(c.id);
    n++;
  } else if (c.rule === "entry-batch") {
    const complete = rules.concludeExits(c.input.pages.map((p) => ({ view: p.view, links: [] }))).complete;
    const places = [...new Set(c.input.pages.flatMap((p) => p.places.map((r) => r.localId)))];
    const r = rules.entryOutcome({ complete, places, excluded: c.input.excluded });
    if (complete !== c.expected.complete || r.outcome !== c.expected.outcome) throw new Error(c.id);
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


if __name__ == "__main__":
    main()
