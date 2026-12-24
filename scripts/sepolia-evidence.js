#!/usr/bin/env node
"use strict";
// Publishes the four static environments on Sepolia and walks one entry
// through its whole life, recording every transaction.
//
//   SEPOLIA_RPC_URL=<url> DEPLOYER_PK=<key A> SECOND_PK=<key B> node scripts/sepolia-evidence.js
//
// Key A deploys resolver 1 and controls m1 and m2. Key B deploys resolver 2
// and controls m3 and m4; it is funded by A. The addresses of both resolvers
// are fixed by the two accounts (their first transactions), and the static
// files under environments/ already name them, so both accounts must be
// unused when the run starts. The run can be repeated: steps that are already
// on chain are skipped. Before the first transaction the script checks that
// key A can pay for what is left, and tops key B up for its share.
//
// Writes deployments/sepolia.json. Gas limits come from live estimates.

const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const root = path.join(__dirname, "..");
const out = path.join(root, "deployments", "sepolia.json");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "environments", "manifest.json"), "utf8"));
const artifact = JSON.parse(
  fs.readFileSync(path.join(root, "artifacts/assets/erc-9999/contracts/ARWEntryResolver.sol/ARWEntryResolver.json"), "utf8")
);
const id32 = (n) => "0x" + n.toString(16).padStart(64, "0");
const STATUS = ["UNSET", "ACTIVE", "SUSPENDED", "RETIRED"];

async function main() {
  const { SEPOLIA_RPC_URL, DEPLOYER_PK, SECOND_PK } = process.env;
  if (!SEPOLIA_RPC_URL || !DEPLOYER_PK || !SECOND_PK) throw new Error("set SEPOLIA_RPC_URL, DEPLOYER_PK and SECOND_PK");
  const provider = new ethers.JsonRpcProvider(SEPOLIA_RPC_URL, undefined, { cacheTimeout: -1 });
  const net = await provider.getNetwork();
  if (net.chainId !== 11155111n) throw new Error("not Sepolia: chain " + net.chainId);
  if (manifest.chainId !== "11155111") throw new Error("environments/ were not built for Sepolia");
  // The nonce managers keep count locally, so that consecutive transactions
  // of one account do not depend on how fast a node reports the last one.
  const walletA = new ethers.Wallet(DEPLOYER_PK, provider);
  const walletB = new ethers.Wallet(SECOND_PK, provider);
  const A = new ethers.NonceManager(walletA);
  const B = new ethers.NonceManager(walletB);
  A.address = walletA.address;
  B.address = walletB.address;
  const E = manifest.environments;
  const r1Expected = ethers.getAddress(E.m1.env.resolver);
  const r2Expected = ethers.getAddress(E.m3.env.resolver);
  if (ethers.getCreateAddress({ from: A.address, nonce: 0 }) !== r1Expected) throw new Error("environments/ name another resolver 1 than key A deploys");
  if (ethers.getCreateAddress({ from: B.address, nonce: 0 }) !== r2Expected) throw new Error("environments/ name another resolver 2 than key B deploys");

  const record = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, "utf8")) : { chainId: "11155111", transactions: [] };
  const save = () => {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(record, null, 2) + "\n");
  };
  const log = async (step, txPromise) => {
    const tx = await txPromise;
    const rc = await tx.wait();
    record.transactions.push({ step, from: tx.from, to: rc.to || rc.contractAddress, hash: tx.hash, block: rc.blockNumber, gasUsed: rc.gasUsed.toString() });
    save();
    console.log(step.padEnd(34), tx.hash, "block", rc.blockNumber);
    return rc;
  };
  const factory = (signer) => new ethers.ContractFactory(artifact.abi, artifact.bytecode, signer);
  const hasCode = async (a) => (await provider.getCode(a)) !== "0x";

  const r1 = new ethers.Contract(r1Expected, artifact.abi, A);
  const r2 = new ethers.Contract(r2Expected, artifact.abi, B);
  const version = async (r, id) => ((await hasCode(r.target)) ? Number((await r.resolve(id))[1]) : 0);
  const life = id32(16);
  const broken = id32(17);

  // What is still to do, and what it may cost at the current fee. The gas
  // figures are upper bounds for this budget only (a deployment used about
  // 0.75 million gas on a local chain, a publication under 0.25 million, any
  // other change under 0.1 million); every transaction takes its own gas
  // limit from a live estimate.
  const GAS = { deploy: 1200000n, publish: 400000n, change: 150000n, transfer: 21000n };
  const lifeDone = await version(r1, life);
  let gasA = 0n;
  let gasB = 0n;
  if (!(await hasCode(r1Expected))) gasA += GAS.deploy;
  if (!(await hasCode(r2Expected))) gasB += GAS.deploy;
  for (const n of ["m1", "m2"]) if ((await version(r1, E[n].env.environmentId)) === 0) gasA += GAS.publish;
  for (const n of ["m3", "m4"]) if ((await version(r2, E[n].env.environmentId)) === 0) gasB += GAS.publish;
  if (lifeDone < 1) gasA += GAS.publish;
  if (lifeDone < 2) gasA += GAS.publish;
  gasA += GAS.change * BigInt(Math.max(0, 5 - Math.max(lifeDone, 2)));
  gasB += GAS.change * BigInt(Math.max(0, 7 - Math.max(lifeDone, 5)));
  if ((await version(r1, broken)) === 0) gasA += GAS.publish;
  const fee = await provider.getFeeData();
  const perGas = fee.maxFeePerGas ?? fee.gasPrice;
  const needB = gasB * perGas;
  const balanceB = await provider.getBalance(B.address);
  const topUp = balanceB < needB ? needB - balanceB : 0n;
  if (topUp > 0n) gasA += GAS.transfer;
  const needA = gasA * perGas + topUp;
  const balanceA = await provider.getBalance(A.address);
  if (balanceA < needA) {
    throw new Error("key A holds " + ethers.formatEther(balanceA) + " ETH; up to " + ethers.formatEther(needA) + " ETH may be needed at the current fee");
  }

  if (!(await hasCode(r1Expected))) {
    if ((await provider.getTransactionCount(A.address)) !== 0) throw new Error("key A has been used; resolver 1 would land at another address");
    await log("deploy resolver 1", factory(A).deploy().then((c) => c.deploymentTransaction()));
  }
  if (topUp > 0n) await log("fund key B", A.sendTransaction({ to: B.address, value: topUp }));
  if (!(await hasCode(r2Expected))) {
    if ((await provider.getTransactionCount(B.address)) !== 0) throw new Error("key B has been used; resolver 2 would land at another address");
    await log("deploy resolver 2", factory(B).deploy().then((c) => c.deploymentTransaction()));
  }

  for (const [name, r] of [["m1", r1], ["m2", r1], ["m3", r2], ["m4", r2]]) {
    const m = E[name];
    if ((await version(r, m.env.environmentId)) === 0) await log("publish " + name, r.create(m.env.environmentId, m.descriptorDigest, m.descriptorURI));
  }

  // one entry through its whole life
  const steps = [
    ["life: create", () => r1.create(life, E.m1.descriptorDigest, E.m1.descriptorURI)],
    ["life: update", () => r1.update(life, E.m2.descriptorDigest, E.m2.descriptorURI)],
    ["life: suspend", () => r1.suspend(life)],
    ["life: resume", () => r1.resume(life)],
    ["life: hand control to key B", () => r1.transferControl(life, B.address)],
    ["life: key B takes it over", () => r1.connect(B).resume(life)],
    ["life: key B retires it", () => r1.connect(B).retire(life)],
  ];
  for (let v = await version(r1, life); v < steps.length; v++) await log(steps[v][0], steps[v][1]());

  // an entry whose digest does not match its descriptor
  if ((await version(r1, broken)) === 0) {
    await log("publish an entry with a wrong digest", r1.create(broken, ethers.sha256(ethers.toUtf8Bytes("not the descriptor")), E.m1.descriptorURI));
  }

  // what the chain says now
  const read = async (r, id) => {
    const [status, ver, digest, uri] = await r.resolve(id);
    return { status: STATUS[Number(status)], version: Number(ver), descriptorDigest: digest, descriptorURI: uri, controller: await r.controllerOf(id) };
  };
  record.deployer = A.address;
  record.second = B.address;
  record.resolvers = { r1: r1Expected, r2: r2Expected };
  record.interfaces = {
    r1: { erc165: await r1.supportsInterface("0x01ffc9a7"), resolver: await r1.supportsInterface("0x8e97da7e"), manager: await r1.supportsInterface("0x02ee7353") },
    r2: { erc165: await r2.supportsInterface("0x01ffc9a7"), resolver: await r2.supportsInterface("0x8e97da7e"), manager: await r2.supportsInterface("0x02ee7353") },
  };
  record.environments = {};
  for (const [name, r] of [["m1", r1], ["m2", r1], ["m3", r2], ["m4", r2]]) record.environments[name] = { reference: E[name].env, entry: await read(r, E[name].env.environmentId) };
  record.lifecycle = { environmentId: life, entry: await read(r1, life), history: [] };
  const events = await r1.queryFilter(r1.filters.EntryChanged(life), record.transactions[0] ? record.transactions[0].block : 0);
  for (const e of events) record.lifecycle.history.push({ version: Number(e.args.version), status: STATUS[Number(e.args.status)], controller: e.args.controller, block: e.blockNumber });
  record.wrongDigest = { environmentId: broken, entry: await read(r1, broken) };
  record.blocks = { first: Math.min(...record.transactions.map((t) => t.block)), last: Math.max(...record.transactions.map((t) => t.block)) };
  save();
  console.log("recorded " + record.transactions.length + " transactions in deployments/sepolia.json");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
