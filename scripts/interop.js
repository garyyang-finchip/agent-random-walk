#!/usr/bin/env node
"use strict";
// Two independent reading clients, one chain, one set of environments.
//
// Starts a local chain, deploys two entry resolvers, publishes the four
// demonstration environments (served over HTTP on a loopback port) plus a few
// deliberately broken entries, and lets the JavaScript client and the Python
// client read all of it from the onchain entries. The two results have to be
// identical. Then it changes resolver and host state step by step (update,
// suspension, handover of control, retirement, a temporary failure, a change
// of permission) and compares again after every step.
//
//   node scripts/interop.js          (needs `npx hardhat compile` first)
//
// Writes results/interop/*.json and exits non-zero on any difference.

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { ethers } = require("ethers");
const { SimHost } = require("../sim/host");
const { id32, sha256Hex } = require("../sim/world");

const root = path.join(__dirname, "..");
const out = path.join(root, "results", "interop");
const PORT = 18545 + (process.pid % 500);
const RPC = "http://127.0.0.1:" + PORT;

async function rpcUp() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(RPC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      });
      if (r.ok) return;
    } catch (e) {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("local chain did not start");
}

// The host answers from this process, so the clients must not block it.
function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(stdout) : reject(new Error(cmd + " exited with " + code + ": " + stderr))));
  });
}

async function runClients(name, steps) {
  const script = path.join(out, name + ".steps.json");
  fs.writeFileSync(script, JSON.stringify({ steps }, null, 1) + "\n");
  const args = ["--rpc", "31337=" + RPC, "--allow-loopback-http", "--script", script];
  const a = JSON.parse(await run("node", [path.join(root, "clients/js/cli.js"), ...args]));
  const b = JSON.parse(await run("python3", [path.join(root, "clients/py/arw_client.py"), ...args]));
  fs.writeFileSync(path.join(out, name + ".read-js.json"), JSON.stringify(a, null, 1) + "\n");
  fs.writeFileSync(path.join(out, name + ".read-py.json"), JSON.stringify(b, null, 1) + "\n");
  assert.strictEqual(a.length, steps.length);
  assert.strictEqual(b.length, steps.length);
  const differences = [];
  for (let i = 0; i < steps.length; i++) {
    try {
      assert.deepStrictEqual(a[i], b[i]);
    } catch (e) {
      differences.push({ step: i, op: steps[i], js: a[i], py: b[i] });
    }
  }
  return { results: a, differences };
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  const node = spawn("npx", ["hardhat", "node", "--port", String(PORT)], { cwd: root, stdio: "ignore" });
  let host;
  const summary = { chainId: 31337, phases: [] };
  try {
    await rpcUp();
    const provider = new ethers.JsonRpcProvider(RPC, 31337, { staticNetwork: true, cacheTimeout: -1 });
    const owner = await provider.getSigner(0);
    const other = await provider.getSigner(1);
    const artifact = JSON.parse(
      fs.readFileSync(path.join(root, "artifacts/assets/erc-8584/contracts/ARWEntryResolver.sol/ARWEntryResolver.json"), "utf8")
    );
    const deploy = async (signer) => {
      const c = await new ethers.ContractFactory(artifact.abi, artifact.bytecode, signer).deploy();
      await c.waitForDeployment();
      return c;
    };
    const r1 = await deploy(owner);
    const r2 = await deploy(other);
    const a1 = (await r1.getAddress()).toLowerCase();
    const a2 = (await r2.getAddress()).toLowerCase();
    host = await SimHost.listening({ chainId: 31337, r1: a1, r2: a2 });
    const M = host.manifest;
    const send = async (tx) => (await tx).wait();

    await send(r1.create(M.m1.env.environmentId, M.m1.descriptorDigest, M.m1.descriptorURI));
    await send(r1.create(M.m2.env.environmentId, M.m2.descriptorDigest, M.m2.descriptorURI));
    await send(r2.create(M.m3.env.environmentId, M.m3.descriptorDigest, M.m3.descriptorURI));
    await send(r2.create(M.m4.env.environmentId, M.m4.descriptorDigest, M.m4.descriptorURI));

    // deliberately broken or withdrawn entries on resolver 1
    const E = (n) => ({ chainId: "31337", resolver: a1, environmentId: id32(n) });
    await send(r1.create(id32(10), sha256Hex(Buffer.from("something else")), M.m1.descriptorURI)); // wrong digest
    await send(r1.create(id32(11), M.m1.descriptorDigest, M.m1.descriptorURI)); // descriptor names another environment
    await send(r1.create(id32(12), M.m2.descriptorDigest, M.m2.descriptorURI));
    await send(r1.suspend(id32(12))); // suspended
    await send(r1.create(id32(13), M.m2.descriptorDigest, M.m2.descriptorURI));
    await send(r1.retire(id32(13))); // retired
    // id32(14) is never published
    await send(r1.create(id32(15), M.m1.descriptorDigest, host.root + "/nowhere/descriptor.json")); // descriptor not served

    // ---- phase 1: read everything
    const steps = [];
    for (const name of ["m1", "m2", "m3", "m4"]) {
      const env = host.world.env[name];
      steps.push({ op: "resolve", env }, { op: "describe", env }, { op: "entry", env });
      for (const localId of Object.keys(host.world.places[name])) steps.push({ op: "place", place: { env, localId } });
      steps.push({ op: "place", place: { env, localId: "no-such-place" } });
    }
    for (const n of [10, 11, 12, 13, 14, 15]) {
      steps.push({ op: "resolve", env: E(n) }, { op: "describe", env: E(n) }, { op: "entry", env: E(n) });
      steps.push({ op: "place", place: { env: E(n), localId: "front" } });
    }
    // the same environment identifier on the other resolver is another environment
    steps.push({ op: "entry", env: { chainId: "31337", resolver: a2, environmentId: id32(1) } });
    // a reference written with a numeric chain id and upper-case hex
    steps.push({ op: "place", place: { env: { chainId: 31337, resolver: a1.toUpperCase().replace("0X", "0x"), environmentId: id32(1) }, localId: "sample-street" } });
    // an invalid reference
    steps.push({ op: "place", place: { env: { chainId: "31337", resolver: "0x12", environmentId: id32(1) }, localId: "front" } });

    const phase = (name, r, note) => {
      const hist = {};
      for (const x of r.results) hist[x.request] = (hist[x.request] || 0) + 1;
      summary.phases.push({ phase: name, note, steps: r.results.length, identical: r.results.length - r.differences.length, requests: hist });
      if (r.differences.length) {
        fs.writeFileSync(path.join(out, name + ".differences.json"), JSON.stringify(r.differences, null, 1) + "\n");
        throw new Error(name + ": " + r.differences.length + " differences between the two clients");
      }
      return r.results;
    };

    const all = phase("read-all", await runClients("read-all", steps), "every entry and place of the four environments, six broken or withdrawn entries, reference edge cases");

    // cross-environment: the link from m1 leads to the exact place in m2, and back
    const street = all.find((x) => x.place && x.place.localId === "sample-street" && x.request === "OK");
    const toMap = street.exits.links.find((l) => l.rel === "via").to;
    assert.strictEqual(toMap.localId, "map-1908");
    assert.deepStrictEqual(toMap.env, host.world.env.m2);
    const map = all.find((x) => x.place && x.place.localId === "map-1908" && x.request === "OK");
    assert.ok(map.exits.links.some((l) => l.to.localId === "sample-street" && l.to.env.environmentId === id32(1)));
    summary.crossEnvironment = { from: "m1/sample-street", rel: "via", to: "m2/map-1908", back: "m2/map-1908 related m1/sample-street", exact: true };

    // ---- phase 2: the resolver changes
    const probe = (name) => {
      const env = host.world.env[name];
      return [{ op: "resolve", env }, { op: "entry", env }, { op: "place", place: { env, localId: host.world.entries[name].places[0] } }];
    };
    const expectAll = (res, request) => res.forEach((x) => assert.strictEqual(x.request, request, JSON.stringify(x)));

    await send(r1.update(M.m1.env.environmentId, M.m1.descriptorDigest, M.m1.descriptorURI));
    let res = phase("after-update", await runClients("after-update", probe("m1")), "m1 republished: version 2, still readable");
    expectAll(res, "OK");
    assert.strictEqual(res[0].version, "2");

    await send(r1.suspend(M.m2.env.environmentId));
    res = phase("after-suspend", await runClients("after-suspend", probe("m2")), "m2 suspended: not offered");
    expectAll(res, "UNAVAILABLE");
    await send(r1.resume(M.m2.env.environmentId));
    res = phase("after-resume", await runClients("after-resume", probe("m2")), "m2 resumed");
    expectAll(res, "OK");

    await send(r2.transferControl(M.m3.env.environmentId, await owner.getAddress()));
    res = phase("after-transfer", await runClients("after-transfer", probe("m3")), "m3 handed to another controller: suspended until taken over");
    expectAll(res, "UNAVAILABLE");
    await send(r2.connect(owner).resume(M.m3.env.environmentId));
    res = phase("after-takeover", await runClients("after-takeover", probe("m3")), "m3 taken over by the new controller with the same descriptor");
    expectAll(res, "OK");

    // a descriptor that no longer matches its entry
    const d4 = M.m4.descriptorURI;
    const original = host.files.get(d4);
    host.files.set(d4, Buffer.concat([original, Buffer.from(" ")]));
    res = phase("after-descriptor-change", await runClients("after-descriptor-change", probe("m4")), "m4 descriptor altered without a new entry: rejected");
    assert.strictEqual(res[0].request, "OK");
    assert.strictEqual(res[1].request, "INVALID_DESCRIPTION");
    assert.strictEqual(res[2].request, "INVALID_DESCRIPTION");
    host.files.set(d4, original);

    await send(r2.retire(M.m4.env.environmentId));
    res = phase("after-retire", await runClients("after-retire", probe("m4")), "m4 retired for good");
    expectAll(res, "RETIRED");

    // ---- phase 3: the host changes
    const env2 = host.world.env.m2;
    const mapUrl = host.urlOfPlace("m2", "map-1931");
    const one = [{ op: "place", place: { env: env2, localId: "map-1931" } }];
    host.force(mapUrl, 503);
    res = phase("temporary-failure", await runClients("temporary-failure", one), "a place answers 503");
    expectAll(res, "UNAVAILABLE");
    host.force(mapUrl, 403);
    res = phase("permission-withdrawn", await runClients("permission-withdrawn", one), "the same place answers 403");
    expectAll(res, "ADMISSION_REQUIRED");
    host.force(mapUrl, null);
    res = phase("restored", await runClients("restored", one), "the same place answers normally again");
    expectAll(res, "OK");

    summary.resolvers = { r1: a1, r2: a2 };
    summary.result = "identical";
    fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
    const total = summary.phases.reduce((s, p) => s + p.steps, 0);
    console.log("interop: " + summary.phases.length + " phases, " + total + " reads, JavaScript and Python results identical");
    for (const p of summary.phases) console.log("  " + p.phase.padEnd(26) + String(p.steps).padStart(4) + " reads  " + JSON.stringify(p.requests));
  } finally {
    if (host) await host.close();
    node.kill();
  }
}

main().catch((e) => {
  console.error("interop failed:", e.message);
  process.exit(1);
});
