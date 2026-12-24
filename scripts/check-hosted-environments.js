#!/usr/bin/env node
"use strict";
// Compares the files under environments/ with what a host serves.
//
//   node scripts/check-hosted-environments.js [--base <url>]
//
// Without --base the base URL of environments/manifest.json is used. Every
// file is fetched and compared byte for byte, and each served descriptor is
// checked against the digest the manifest lists for publication. Exits
// non-zero on any difference. Run it after the files were uploaded and before
// anything is published onchain: a host or an upload tool that changes a
// single byte of a descriptor makes its entry INVALID_DESCRIPTION.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const dir = path.join(__dirname, "..", "environments");
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const at = process.argv.indexOf("--base");
const base = (at > 0 ? process.argv[at + 1] : manifest.base).replace(/\/+$/, "");

function list(d, prefix = "") {
  const out = [];
  for (const name of fs.readdirSync(d).sort()) {
    const full = path.join(d, name);
    if (fs.statSync(full).isDirectory()) out.push(...list(full, prefix + name + "/"));
    else out.push(prefix + name);
  }
  return out;
}

async function main() {
  const files = list(dir);
  const digests = {};
  for (const [name, m] of Object.entries(manifest.environments)) digests[name + "/descriptor.json"] = m.descriptorDigest;
  const problems = [];
  let same = 0;
  for (const rel of files) {
    const local = fs.readFileSync(path.join(dir, rel));
    let served;
    try {
      const res = await fetch(base + "/" + rel, { redirect: "manual" });
      if (res.status !== 200) {
        problems.push(rel + ": HTTP " + res.status);
        continue;
      }
      served = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      problems.push(rel + ": " + (e.cause ? e.cause.message : e.message));
      continue;
    }
    if (!served.equals(local)) {
      problems.push(rel + ": served bytes differ from the local file (" + served.length + " against " + local.length + " bytes)");
      continue;
    }
    if (digests[rel] && "0x" + crypto.createHash("sha256").update(served).digest("hex") !== digests[rel]) {
      problems.push(rel + ": digest differs from the one in manifest.json");
      continue;
    }
    same += 1;
  }
  console.log(base);
  console.log(files.length + " files, " + same + " identical, " + problems.length + " problems");
  for (const p of problems) console.log("  " + p);
  if (problems.length) process.exit(1);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
