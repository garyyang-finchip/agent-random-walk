#!/usr/bin/env node
"use strict";
// Command line for the JavaScript reading client.
//
//   node clients/js/cli.js --rpc <chainId>=<url> [--allow-loopback-http] --script steps.json
//
// steps.json is {"steps": [{"op": "resolve"|"describe"|"entry", "env": {...}} or
// {"op": "place", "place": {...}}, ...]}. Prints the list of results as JSON.

const fs = require("fs");
const { ArwClient } = require("./arw-client");

async function main(argv) {
  const rpc = {};
  let allowLoopbackHttp = false;
  let script = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--rpc") {
      const [chain, ...rest] = argv[++i].split("=");
      rpc[chain] = rest.join("=");
    } else if (argv[i] === "--allow-loopback-http") allowLoopbackHttp = true;
    else if (argv[i] === "--script") script = argv[++i];
    else throw new Error("unknown argument " + argv[i]);
  }
  if (!script) throw new Error("--script is required");
  const client = new ArwClient({ rpc, allowLoopbackHttp });
  const steps = JSON.parse(fs.readFileSync(script, "utf8")).steps;
  const out = [];
  for (const step of steps) {
    if (step.op === "resolve") out.push(await client.resolve(step.env));
    else if (step.op === "describe") out.push(await client.describe(step.env));
    else if (step.op === "entry") out.push(await client.entry(step.env));
    else if (step.op === "place") out.push(await client.place(step.place));
    else throw new Error("unknown op " + step.op);
  }
  process.stdout.write(JSON.stringify(out, null, 1) + "\n");
}

main(process.argv.slice(2)).catch((e) => {
  console.error(e.message);
  process.exit(1);
});
