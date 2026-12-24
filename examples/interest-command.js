#!/usr/bin/env node
"use strict";
// An example of the external interest protocol (walker/interest/external.js).
//
// It reads one JSON object from standard input and writes one to standard
// output. This example holds no model: it remembers lines of the form
// "Key: Value" in the note it is handed back each time, and raises a question
// when the same key turns up with another value. Replace the body of `decide`
// with a call to any model you like. The walker neither knows nor records
// what stands behind the command.
//
//   node walker/cli.js ... --interest "cmd:node examples/interest-command.js"

function decide(input) {
  let facts = {};
  try {
    facts = JSON.parse(input.memory.note || "{}");
  } catch (e) {
    facts = {};
  }
  const out = { weights: {} };
  for (const item of input.observation.content || []) {
    if (item.mediaType !== "text/plain" || typeof item.data !== "string") continue;
    for (const line of item.data.split("\n")) {
      const m = /^(Grid [^:]{1,40}):\s*(.+)$/.exec(line);
      if (!m) continue;
      const key = m[1];
      const value = m[2].trim();
      if (facts[key] === undefined) facts[key] = value;
      else if (facts[key] !== value && !facts["asked:" + key]) {
        out.surprise = true;
        out.dwell = 1;
        out.question = key + " is given as \u201c" + facts[key] + "\u201d in one place and \u201c" + value + "\u201d in another. Why?";
        if ((input.interaction || []).some((h) => h.action === "post")) {
          out.speak = { action: "post", text: out.question };
          facts["asked:" + key] = true;
        }
      }
    }
  }
  // a mild preference for links that somebody contributed
  for (const exit of input.exits || []) out.weights[exit.key] = exit.origin === "contributed" ? 3 : 1;
  out.note = JSON.stringify(facts);
  return out;
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  let input;
  try {
    input = JSON.parse(raw);
  } catch (e) {
    process.exit(1);
  }
  process.stdout.write(JSON.stringify(decide(input)) + "\n");
});
