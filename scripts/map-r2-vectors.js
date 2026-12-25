#!/usr/bin/env node
"use strict";
// Maps the 39 review fixtures of round 2 (test/fixtures/ARW-R2-Vectors.json)
// onto the fields the specification defines, and adds cases for the ABI of
// the resolver, references, the place template and the descriptor document.
// Writes assets/erc-8584/vectors/arw-vectors.json.
//
// The review fixtures fixed the expected behaviour before any field had a
// name. Their own field names are not a wire format. docs/vector-mapping.md
// lists how each one was carried over.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.join(__dirname, "..");
const r2 = JSON.parse(fs.readFileSync(path.join(root, "test/fixtures/ARW-R2-Vectors.json"), "utf8"));

const env = {};
for (const [name, e] of Object.entries(r2.environments)) {
  env[name] = { chainId: String(e.chainId), resolver: e.resolver, environmentId: e.environmentId };
}

const cases = [];

for (const c of r2.cases) {
  const i = c.input;
  const x = c.expected;
  if (c.rule === "start") {
    cases.push({
      id: c.id,
      rule: "wake",
      input: {
        wakeOpportunity: "local-tick",
        assignedObjectives: i.instructions,
        budgetRemaining: i.remaining,
        decision: i.decide,
      },
      expected: { outcome: x.state },
    });
  } else if (c.rule === "end") {
    const expected =
      x.state === "NORMAL_EMPTY_RETURN"
        ? { end: "ENDED_BY_CHOICE", normal: true, emptyReturn: true }
        : { end: "ENTRY_FAILURE", normal: false, emptyReturn: false };
    cases.push({
      id: c.id,
      rule: "end",
      input: {
        opened: i.opened,
        observations: i.observations,
        discovery: i.discovery,
        contact: i.contact,
        reward: i.reward,
        stop: i.stop,
      },
      expected,
    });
  } else if (c.rule === "local") {
    cases.push({
      id: c.id,
      rule: "local-selection",
      input: {
        at: i.at,
        allPlaces: i.universe,
        links: i.edges,
        excluded: i.exclude,
        interest: i.interest,
        epsilon: i.epsilon,
        draws: i.draws,
      },
      expected: { candidates: Object.keys(x.distribution).sort(), distribution: x.distribution, chosen: x.chosen },
    });
  } else if (c.rule === "view") {
    let pages;
    if (i.coverage === "page") {
      // The fixture gives the concatenated links and one view id per page.
      // Links are attached to the first page; whether the last page announces
      // a further page is `hasNext`.
      pages = i.viewIds.map((id, n) => ({
        view: {
          id,
          coverage: "page",
          fromStart: n === 0 ? i.fromStart : false,
          next: n < i.viewIds.length - 1 ? "page-" + (n + 2) : i.hasNext ? "page-" + (n + 2) : null,
        },
        links: n === 0 ? i.links : [],
      }));
    } else {
      pages = [{ view: { id: "v1", coverage: i.coverage }, links: i.links }];
    }
    const input = { pages };
    if (i.visible) input.observation = { visibility: i.visible, body: i.body };
    const complete =
      i.coverage === "complete" ||
      (i.coverage === "page" && i.fromStart === true && i.hasNext === false && new Set(i.viewIds).size === 1);
    cases.push({ id: c.id, rule: "exit-view", input, expected: { conclusion: x.conclusion, complete } });
  } else if (c.rule === "cross") {
    const [target, localId] = i.target.split("/");
    const input = { from: i.fromEnv, to: { env: target, localId }, resolverStatus: 1, descriptor: "valid", place: "OK" };
    if (i.reply === "admission_required") input.place = "ADMISSION_REQUIRED";
    else if (i.reply === "unavailable") input.place = "UNAVAILABLE";
    else if (i.reply === "not_found") input.place = "NOT_FOUND";
    else if (i.reply === "descriptor_mismatch") input.descriptor = "mismatch";
    else if (i.reply === "retired") input.resolverStatus = 3;
    const request = {
      OPEN_EXACT_PLACE: "OK",
      NO_AUTO_APPLY: "ADMISSION_REQUIRED",
      TEMPORARY_FAILURE: "UNAVAILABLE",
      INVALID_DESCRIPTION: "INVALID_DESCRIPTION",
      RETIRED: "RETIRED",
      NOT_FOUND: "NOT_FOUND",
    }[x.state];
    cases.push({
      id: c.id,
      rule: "cross-environment",
      input,
      expected: {
        resolved: x.resolve,
        request,
        arrived: request === "OK",
        carriedPermissions: x.inheritPermission,
        autoApplied: false,
        fellBackToEntry: false,
      },
    });
  } else if (c.rule === "action") {
    const input = { action: i.request, grants: i.allow, localAuthorization: i.localAllows };
    if (i.interactionHint) input.hints = [{ action: i.request }];
    if (i.previousAllow) input.previousGrants = i.previousAllow;
    if (i.sourceExport) input.sourceExport = i.sourceExport;
    cases.push({ id: c.id, rule: "action", input, expected: { eligible: x.eligible } });
  } else if (c.rule === "reachability") {
    cases.push({
      id: c.id,
      rule: "reachability",
      input: { start: i.start, before: { [i.start]: i.before }, after: { [i.start]: i.after } },
      expected: { before: x.before, after: x.after },
    });
  } else {
    throw new Error("unmapped rule " + c.rule);
  }
}

// ---------------------------------------------------------------- additions

const word = (hex) => hex.replace(/^0x/, "").padStart(64, "0");
const abiString = (s) => {
  const b = Buffer.from(s, "utf8");
  return word(b.length.toString(16)) + b.toString("hex").padEnd(Math.ceil(b.length / 32) * 64, "0");
};
const encodeResolve = (status, version, digest, uri) =>
  "0x" + word(status.toString(16)) + word(BigInt(version).toString(16)) + word(digest) + word("80") + abiString(uri);

const DIGEST = "0x" + crypto.createHash("sha256").update("descriptor A").digest("hex");
const URI = "https://example.org/arw/a/descriptor.json";

cases.push(
  {
    id: "A01",
    rule: "abi",
    input: { returnData: encodeResolve(1, 1, DIGEST, URI) },
    expected: { status: 1, version: "1", descriptorDigest: DIGEST, descriptorURI: URI },
  },
  {
    id: "A02",
    rule: "abi",
    input: { returnData: encodeResolve(0, 0, "0x0", "") },
    expected: { status: 0, version: "0", descriptorDigest: "0x" + "00".repeat(32), descriptorURI: "" },
  },
  {
    id: "A03",
    rule: "abi",
    input: { returnData: encodeResolve(3, "18446744073709551615", "0x0", "") },
    expected: { status: 3, version: "18446744073709551615", descriptorDigest: "0x" + "00".repeat(32), descriptorURI: "" },
  },
  { id: "A04", rule: "abi", input: { returnData: "0x" + word("1") + word("1") }, expected: { error: true } },
  {
    id: "A05",
    rule: "abi",
    input: { returnData: "0x" + word("1") + word("1") + word(DIGEST) + word("a0") + abiString(URI) },
    expected: { error: true },
  }
);

cases.push(
  {
    id: "R01",
    rule: "reference",
    input: { a: { chainId: 1, resolver: "0x" + "AB".repeat(20), environmentId: "0x" + "0".repeat(63) + "1" } },
    expected: { normalized: { chainId: "1", resolver: "0x" + "ab".repeat(20), environmentId: "0x" + "0".repeat(63) + "1" } },
  },
  {
    id: "R02",
    rule: "reference",
    input: { a: env.m2, b: env.m3 },
    expected: { same: false },
  },
  {
    id: "R03",
    rule: "reference",
    input: { a: env.m1, b: { chainId: 1, resolver: env.m1.resolver.toUpperCase().replace("0X", "0x"), environmentId: env.m1.environmentId } },
    expected: { same: true },
  },
  { id: "R04", rule: "reference", input: { a: { chainId: "01", resolver: env.m1.resolver, environmentId: env.m1.environmentId } }, expected: { normalized: null } },
  { id: "R05", rule: "reference", input: { a: { chainId: "1", resolver: "0x1234", environmentId: env.m1.environmentId } }, expected: { normalized: null } }
);

const TEMPLATE = "https://example.org/arw/place/{localId}.json";
cases.push(
  { id: "T01", rule: "place-template", input: { template: TEMPLATE, localId: "sample-street" }, expected: { url: "https://example.org/arw/place/sample-street.json" } },
  { id: "T02", rule: "place-template", input: { template: TEMPLATE, localId: "a b/\u00fc" }, expected: { url: "https://example.org/arw/place/a%20b%2F%C3%BC.json" } },
  { id: "T03", rule: "place-template", input: { template: TEMPLATE, localId: "~._-" }, expected: { url: "https://example.org/arw/place/~._-.json" } }
);

// Descriptor documents, carried in data: URIs so that the cases need no network.
const descriptor = (over = {}) => ({
  arw: "1",
  environment: env.m1,
  name: "Example",
  transports: [{ type: "https-json", version: "1", entry: "https://example.org/arw/entry.json", place: TEMPLATE }],
  ...over,
});
const dataUri = (bytes) => "data:application/json;base64," + bytes.toString("base64");
const sha = (bytes) => "0x" + crypto.createHash("sha256").update(bytes).digest("hex");
const dcase = (id, bytes, digest, expected, target = env.m1) => ({
  id,
  rule: "descriptor",
  input: { environment: target, resolver: { status: 1, version: "1", descriptorDigest: digest || sha(bytes), descriptorURI: dataUri(bytes) } },
  expected,
});
const ok = Buffer.from(JSON.stringify(descriptor()), "utf8");
cases.push(
  dcase("D01", ok, null, { request: "OK", detail: null }),
  dcase("D02", ok, "0x" + "11".repeat(32), { request: "INVALID_DESCRIPTION", detail: "descriptor-digest-mismatch" }),
  dcase("D03", ok, null, { request: "INVALID_DESCRIPTION", detail: "descriptor-self-reference-mismatch" }, env.m2),
  dcase("D04", Buffer.from(JSON.stringify(descriptor({ arw: "2" })), "utf8"), null, { request: "UNAVAILABLE", detail: "unsupported-version" }),
  dcase(
    "D05",
    Buffer.from(JSON.stringify(descriptor({ transports: [{ type: "carrier-pigeon", version: "1" }] })), "utf8"),
    null,
    { request: "UNAVAILABLE", detail: "no-supported-transport" }
  ),
  dcase("D06", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), ok]), null, { request: "INVALID_DESCRIPTION", detail: "descriptor-not-json" }),
  dcase("D07", Buffer.from("not json", "utf8"), null, { request: "INVALID_DESCRIPTION", detail: "descriptor-not-json" }),
  dcase(
    "D08",
    Buffer.from(JSON.stringify(descriptor({ future: { anything: true }, transports: [{ type: "carrier-pigeon", version: "9" }, ...descriptor().transports] })), "utf8"),
    null,
    { request: "OK", detail: null }
  ),
  {
    id: "D09",
    rule: "descriptor",
    input: { environment: env.m1, resolver: { status: 2, version: "4", descriptorDigest: sha(ok), descriptorURI: dataUri(ok) } },
    expected: { request: "UNAVAILABLE", detail: "resolver-suspended" },
  },
  {
    id: "D10",
    rule: "descriptor",
    input: { environment: env.m1, resolver: { status: 3, version: "5", descriptorDigest: "0x" + "00".repeat(32), descriptorURI: "" } },
    expected: { request: "RETIRED", detail: "resolver-retired" },
  },
  {
    id: "D11",
    rule: "descriptor",
    input: { environment: env.m1, resolver: { status: 0, version: "0", descriptorDigest: "0x" + "00".repeat(32), descriptorURI: "" } },
    expected: { request: "NOT_FOUND", detail: "resolver-unset" },
  }
);

// Entry batches (section 4.5) and a walk that ends at one (section 3.8). A
// batch is not a list of exits: only a complete, empty batch shows that the
// entry offers nothing.
const whole = { id: "v1", selection: "showcase", coverage: "complete" };
const batch = (id, pages, excluded, expected) => ({ id, rule: "entry-batch", input: { pages, excluded }, expected });
cases.push(
  batch("B01", [{ view: whole, places: [] }], [], { complete: true, offered: 0, outcome: "NOTHING_OFFERED", end: "NO_VISIBLE_EXITS" }),
  batch("B02", [{ view: { id: "v1", selection: "sample", coverage: "sample" }, places: [] }], [], { complete: false, offered: 0, outcome: "VIEW_INCOMPLETE", end: "ENDED_BY_CHOICE" }),
  batch("B03", [{ view: { id: "v1", selection: "recent", coverage: "truncated" }, places: [] }], [], { complete: false, offered: 0, outcome: "VIEW_INCOMPLETE", end: "ENDED_BY_CHOICE" }),
  batch("B04", [{ view: { id: "v1", selection: "showcase", coverage: "page", fromStart: true, next: "page-2" }, places: [] }], [], { complete: false, offered: 0, outcome: "VIEW_INCOMPLETE", end: "ENDED_BY_CHOICE" }),
  batch(
    "B05",
    [
      { view: { id: "v1", selection: "showcase", coverage: "page", fromStart: true, next: "page-2" }, places: [] },
      { view: { id: "v1", selection: "showcase", coverage: "page", fromStart: false, next: null }, places: [] },
    ],
    [],
    { complete: true, offered: 0, outcome: "NOTHING_OFFERED", end: "NO_VISIBLE_EXITS" }
  ),
  batch("B06", [{ view: whole, places: [{ localId: "front" }] }], ["front"], { complete: true, offered: 1, outcome: "ALL_REMOVED_BY_WALKER", end: "ENDED_BY_CHOICE" }),
  batch("B07", [{ view: whole, places: [{ localId: "front" }, { localId: "quay" }] }], ["front"], { complete: true, offered: 2, outcome: "HAS_PLACE", end: null }),
  {
    id: "B08",
    rule: "end",
    input: { opened: true, observations: 0, discovery: false, contact: false, reward: 0, stop: "choice" },
    expected: { end: "ENDED_BY_CHOICE", normal: true, emptyReturn: false },
  }
);

const out = {
  title: "Agent Random Walk test vectors",
  version: "0.1.2",
  note:
    "Cases W, L, N, X, I and G carry over the 39 review fixtures of round 2 with the field names of the specification. Cases A, R, T and D were added for the resolver ABI, references, the place template and the descriptor document, and cases B for entry batches and for a walk that ends at one. Fractions are exact. Draws lie in [0, 1); a bin includes its left edge and excludes its right edge.",
  environments: env,
  cases,
};

const file = path.join(root, "assets/erc-8584/vectors/arw-vectors.json");
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
const byRule = {};
for (const c of cases) byRule[c.rule] = (byRule[c.rule] || 0) + 1;
console.log("wrote", path.relative(root, file), cases.length, "cases", JSON.stringify(byRule));
