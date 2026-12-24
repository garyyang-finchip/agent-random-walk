#!/usr/bin/env node
"use strict";
// Lets the reference walker out, against real entries.
//
//   node walker/cli.js --rpc <chainId>=<JSON-RPC URL> \
//        --entry <chainId>:<resolver>:<environmentId> [--entry ...] \
//        [--ticks 3] [--seed 7] [--budget 12] [--epsilon 0.2] \
//        [--interest none | rule | "cmd:<command>"] [--journal walk.json]
//
// Each tick is a wake opportunity without content. The walker decides whether
// to go. It only reads: this command gives it no way to speak, so it never
// posts anything anywhere. Without --seed the draws come from the operating
// system and the run cannot be repeated.

const fs = require("fs");
const { ArwClient } = require("../clients/js/arw-client");
const { Walker, newMemory } = require("./walker");
const rng = require("./rng");

function parse(argv) {
  const o = { rpc: {}, entries: [], ticks: 1, interest: "none", policy: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => argv[++i];
    if (a === "--rpc") {
      const [chain, ...rest] = v().split("=");
      o.rpc[chain] = rest.join("=");
    } else if (a === "--entry") {
      const [chainId, resolver, environmentId] = v().split(":");
      o.entries.push({ chainId, resolver, environmentId });
    } else if (a === "--ticks") o.ticks = Number(v());
    else if (a === "--seed") o.seed = Number(v());
    else if (a === "--budget") o.policy.budget = Number(v());
    else if (a === "--epsilon") o.policy.epsilon = Number(v());
    else if (a === "--go") o.policy.goProbability = Number(v());
    else if (a === "--interest") o.interest = v();
    else if (a === "--journal") o.journal = v();
    else if (a === "--allow-loopback-http") o.allowLoopbackHttp = true;
    else throw new Error("unknown argument " + a);
  }
  if (o.entries.length === 0) throw new Error("at least one --entry is required");
  return o;
}

function plugin(name) {
  if (name === "none") return require("./interest/none")();
  if (name === "rule") return require("./interest/rule")();
  if (name.startsWith("cmd:")) return require("./interest/external")(name.slice(4));
  throw new Error("unknown interest plugin " + name);
}

async function main() {
  const o = parse(process.argv.slice(2));
  const client = new ArwClient({ rpc: o.rpc, allowLoopbackHttp: !!o.allowLoopbackHttp });
  const memory = newMemory();
  const random = o.seed === undefined ? rng.system() : rng.seeded(o.seed);
  const walker = new Walker({ client, rng: random, entries: o.entries, interest: plugin(o.interest), policy: o.policy, memory, talk: null });
  const short = (key) => key.split(":").slice(3).join(":") + " @" + key.split(":")[2].slice(-4);
  for (let tick = 1; tick <= o.ticks; tick++) {
    const r = await walker.run();
    if (!r.departed) {
      console.log("tick " + tick + ": " + r.wake.outcome);
      continue;
    }
    console.log("tick " + tick + ": " + r.wake.outcome + ", " + r.end.end + (r.end.emptyReturn ? " (empty return)" : "") + ", reads " + r.reads + " of " + r.budget);
    console.log("  " + (r.trail.map(short).join(" > ") || "(nothing observed)"));
    if (r.question) console.log("  a question formed at observation " + r.firstQuestionAt.observation + ": " + r.question);
  }
  if (o.journal) fs.writeFileSync(o.journal, JSON.stringify(walker.journal, null, 1) + "\n");
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
