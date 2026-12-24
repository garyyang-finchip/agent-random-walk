#!/usr/bin/env node
"use strict";
// Reads the published environments from their onchain entries with both
// clients and compares the results.
//
//   SEPOLIA_RPC_URL=<url> node scripts/public-read.js
//
// Needs the entries of deployments/sepolia.json on chain and the files of
// environments/ served at the base URL of environments/manifest.json. Writes
// results/public/*.json and exits non-zero if the two clients differ.
//
// For a rehearsal against a local chain and a local static host, set
// ARW_ALLOW_LOOPBACK_HTTP=1; plain HTTP is accepted for loopback addresses only.

const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { ArwClient } = require("../clients/js/arw-client");
const { Walker } = require("../walker/walker");
const rng = require("../walker/rng");

const root = path.join(__dirname, "..");
const out = path.join(root, "results", "public");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "environments", "manifest.json"), "utf8"));
const id32 = (n) => "0x" + n.toString(16).padStart(64, "0");

async function main() {
  const rpc = process.env.SEPOLIA_RPC_URL;
  if (!rpc) throw new Error("set SEPOLIA_RPC_URL");
  fs.mkdirSync(out, { recursive: true });
  const E = manifest.environments;
  const steps = [];
  for (const m of Object.values(E)) steps.push({ op: "resolve", env: m.env }, { op: "describe", env: m.env }, { op: "entry", env: m.env });
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const [name, m] of Object.entries(E)) {
    for (const f of walk(path.join(root, "environments", name, "place"))) {
      const base = path.basename(f, ".json");
      if (base.includes(".exits.")) continue;
      steps.push({ op: "place", place: { env: m.env, localId: base } });
    }
    steps.push({ op: "place", place: { env: m.env, localId: "no-such-place" } });
  }
  // the entry that went through its whole life, and the one with a wrong digest
  for (const n of [16, 17, 99]) {
    const env = { ...E.m1.env, environmentId: id32(n) };
    steps.push({ op: "resolve", env }, { op: "entry", env });
  }
  const script = path.join(out, "steps.json");
  fs.writeFileSync(script, JSON.stringify({ steps }, null, 1) + "\n");
  const loopback = process.env.ARW_ALLOW_LOOPBACK_HTTP === "1";
  const args = ["--rpc", manifest.chainId + "=" + rpc, "--script", script, ...(loopback ? ["--allow-loopback-http"] : [])];
  const js = spawnSync("node", [path.join(root, "clients/js/cli.js"), ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
  if (js.status !== 0) throw new Error("JavaScript client failed: " + js.stderr);
  const py = spawnSync("python3", [path.join(root, "clients/py/arw_client.py"), ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
  if (py.status !== 0) throw new Error("Python client failed: " + py.stderr);
  const a = JSON.parse(js.stdout);
  const b = JSON.parse(py.stdout);
  fs.writeFileSync(path.join(out, "read-js.json"), JSON.stringify(a, null, 1) + "\n");
  fs.writeFileSync(path.join(out, "read-py.json"), JSON.stringify(b, null, 1) + "\n");
  let same = 0;
  const hist = {};
  for (let i = 0; i < steps.length; i++) {
    assert.deepStrictEqual(a[i], b[i], "step " + i + " differs: " + JSON.stringify(steps[i]));
    same += 1;
    hist[a[i].request] = (hist[a[i].request] || 0) + 1;
  }

  // one walk of the reference walker from the published entry of m1
  const names = {};
  for (const [name, m] of Object.entries(E)) names[[m.env.chainId, m.env.resolver, m.env.environmentId].join(":").toLowerCase()] = name;
  const label = (key) => {
    const parts = key.split(":");
    const env = parts.slice(0, 3).join(":");
    return (names[env.toLowerCase()] || env) + "/" + parts.slice(3).join(":");
  };
  const walker = new Walker({ client: new ArwClient({ rpc: { [manifest.chainId]: rpc }, allowLoopbackHttp: loopback }), rng: rng.seeded(1), entries: [E.m1.env], policy: { goProbability: 1 } });
  const r = await walker.run();
  const summary = {
    chainId: manifest.chainId,
    base: manifest.base,
    reads: steps.length,
    identical: same,
    requests: hist,
    walk: { seed: 1, outcome: r.wake.outcome, end: r.end, reads: r.reads, trail: r.trail.map(label) },
  };
  fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log("public read: " + same + " of " + steps.length + " results identical", JSON.stringify(hist));
  console.log("walk: " + summary.walk.trail.join(" > "));
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
