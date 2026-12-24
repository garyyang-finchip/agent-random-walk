#!/usr/bin/env node
"use strict";
// Writes a small set of example documents for the assets of the ERC, taken
// from the demonstration world with neutral addresses and URLs.
//
//   node scripts/build-examples.js <output directory>

const fs = require("fs");
const path = require("path");
const { buildWorld, materialize } = require("../sim/world");

const out = path.resolve(process.argv[2] || "examples-out");
const base = "https://example.org/arw";
const world = buildWorld({
  chainId: 1,
  r1: "0x1111111111111111111111111111111111111111",
  r2: "0x2222222222222222222222222222222222222222",
  bases: { m1: base + "/m1", m2: base + "/m2", m3: base + "/m3", m4: base + "/m4" },
});
const { files, manifest } = materialize(world);

const pick = [
  "m1/descriptor.json",
  "m1/entry.json",
  "m1/place/front.json",
  "m1/place/sample-street.json",
  "m1/place/artist-vale.json",
  "m1/place/artist-vale.exits.2.json",
  "m2/descriptor.json",
  "m2/entry.json",
  "m2/place/map-1908.json",
  "m2/place/reading-room.json",
  "m4/place/stale.json",
  "m4/place/stale.exits.2.json",
  "m4/place/empty-sample.json",
  "m4/place/closed-stack.json",
];

fs.rmSync(out, { recursive: true, force: true });
for (const rel of pick) {
  const bytes = files.get(base + "/" + rel);
  if (!bytes) throw new Error("missing " + rel);
  const file = path.join(out, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

const readme = `# Example documents

Documents of static environments as the transport \`https-json\`, version 1, serves them. All names, places and texts are invented.

| File | Shows |
|---|---|
| \`m1/descriptor.json\` | a descriptor document. Its SHA-256 digest is \`${manifest.m1.descriptorDigest}\` |
| \`m1/entry.json\` | a query-free entry: a showcase batch that is complete |
| \`m1/place/front.json\` | a place that only leads on |
| \`m1/place/sample-street.json\` | content, and a link into another environment |
| \`m1/place/artist-vale.json\`, \`m1/place/artist-vale.exits.2.json\` | a list of links in two pages of one view, and a relation type given as a URI |
| \`m2/descriptor.json\`, \`m2/entry.json\` | a second environment in the same resolver; its entry is a sample |
| \`m2/place/map-1908.json\` | the target of the link from \`m1\`, a link back, and a hint where to ask about posting |
| \`m2/place/reading-room.json\` | a readable summary, a restricted body and a visible exit together |
| \`m4/place/stale.json\`, \`m4/place/stale.exits.2.json\` | two pages that belong to different views: the list is discarded |
| \`m4/place/empty-sample.json\` | an empty sample: nothing can be concluded about exits |
| \`m4/place/closed-stack.json\` | a place that needs admission |

The environments \`m1\` and \`m2\` share a resolver. \`m4\` is published in another resolver.
`;
fs.writeFileSync(path.join(out, "README.md"), readme);
console.log("wrote " + (pick.length + 1) + " example files to " + out);
