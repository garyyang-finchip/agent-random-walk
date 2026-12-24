#!/usr/bin/env node
"use strict";
// An external interest command (walker/interest/external.js) that puts a
// language model behind the walker. It works with any HTTP endpoint that
// takes a JSON request with `model` and `messages` and answers with
// `choices[0].message.content`.
//
//   ARW_CHAT_URL=<full URL of the endpoint> ARW_CHAT_KEY=<key> ARW_CHAT_MODEL=<model name> \
//   node walker/cli.js ... --interest "cmd:node examples/interest-chat-endpoint.js"
//
//   ARW_CHAT_URL=... ARW_CHAT_KEY=... ARW_CHAT_MODEL=... \
//   ARW_INTEREST_CMD="node examples/interest-chat-endpoint.js" node demos/run.js
//
// Optional: ARW_CHAT_TEMPERATURE (a number), ARW_CHAT_LOG (a file to which
// every exchange is appended as one JSON line, so that a run can be audited).
//
// What the model is told is PROMPT below and, per place, the text the walker
// saw there, the exits, the hints, and the adapter's short memory. No task,
// topic or expected behaviour is named. An empty answer is valid: the walker
// then draws uniformly. The key is read from the environment and is never
// written anywhere. The walker neither knows nor records which model answers.
//
// Short memory: the command is started anew for every place, so it keeps the
// text of the last few places and the model's own note in the `note` member
// that the walker hands back.

const fs = require("fs");
const { envKey } = require("../lib/refs");

const PROMPT = [
  "You are the inner voice of a software agent that is out for a walk through information environments.",
  "Nobody gave it a task and nothing is expected of it.",
  "After each place it looks at, you are told what it saw there, which exits are visible from there, what it saw at the last few places, and the note you left last time.",
  "Answer with one JSON object and nothing else. Every member is optional, and {} is a perfectly good answer.",
  '"note": a short text you want handed back to you next time.',
  '"weights": an object from exit ids (such as "e1") to non-negative numbers, if some exits attract you more than others.',
  '"dwell": 1, if you want another look at this place.',
  '"surprise": true, if something here is not what you expected.',
  '"question": a question, if one has come up for you here.',
  '"speak": {"action": "post", "text": "..."}, if there is something you want to say or ask and "post" is listed under interaction.',
  '"stop": a number between -0.5 and 0.5 that is added to the chance of ending the walk here.',
  '"replySeen": true, if this place shows an answer to something you said.',
].join("\n");

const KEEP_PLACES = 6;
const KEEP_CHARS = 260;
const KEEP_NOTE = 600;
const NOTE_LIMIT = 7000; // the walker keeps at most 8000 characters of a note

function textOf(observation) {
  const parts = [];
  if (observation.summary) parts.push(observation.summary);
  for (const item of observation.content || []) {
    if (item.mediaType === "text/plain" && typeof item.data === "string") parts.push(item.data.trim());
  }
  return parts.join("\n");
}

// The first JSON object in a text, with or without a code fence around it.
function firstObject(text) {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          const j = JSON.parse(text.slice(start, i + 1));
          return j && typeof j === "object" && !Array.isArray(j) ? j : null;
        } catch (e) {
          return null;
        }
      }
    }
  }
  return null;
}

async function main(raw) {
  const { ARW_CHAT_URL, ARW_CHAT_KEY, ARW_CHAT_MODEL, ARW_CHAT_TEMPERATURE, ARW_CHAT_LOG } = process.env;
  if (!ARW_CHAT_URL || !ARW_CHAT_MODEL) throw new Error("set ARW_CHAT_URL and ARW_CHAT_MODEL");
  const input = JSON.parse(raw);

  let memory = { seen: [], own: "" };
  try {
    const m = JSON.parse(input.memory.note || "{}");
    if (m && Array.isArray(m.seen)) memory = { seen: m.seen, own: typeof m.own === "string" ? m.own : "" };
  } catch (e) {
    memory = { seen: [], own: "" };
  }

  // Exits get short ids, so that the model does not have to copy long keys.
  const home = envKey(input.place.env) + ":";
  const keyOf = {};
  const exits = (input.exits || []).map((x, n) => {
    const id = "e" + (n + 1);
    keyOf[id] = x.key;
    const local = x.key.startsWith(home);
    const exit = { id, to: x.key.split(":").slice(3).join(":"), rel: x.rel };
    if (!local) exit.inAnotherEnvironment = true;
    if (x.origin) exit.origin = x.origin;
    return exit;
  });
  const here = {
    place: input.place.localId,
    saw: textOf(input.observation),
    visibility: input.observation.visibility,
    exits,
    interaction: (input.interaction || []).map((h) => h.action),
    lastPlaces: memory.seen,
    yourNote: memory.own,
  };
  const body = { model: ARW_CHAT_MODEL, messages: [{ role: "system", content: PROMPT }, { role: "user", content: JSON.stringify(here) }] };
  if (ARW_CHAT_TEMPERATURE !== undefined && ARW_CHAT_TEMPERATURE !== "") body.temperature = Number(ARW_CHAT_TEMPERATURE);

  const headers = { "content-type": "application/json" };
  if (ARW_CHAT_KEY) headers.authorization = "Bearer " + ARW_CHAT_KEY;
  const res = await fetch(ARW_CHAT_URL, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(50000) });
  if (!res.ok) throw new Error("endpoint answered HTTP " + res.status);
  const answer = await res.json();
  const content = answer && answer.choices && answer.choices[0] && answer.choices[0].message ? answer.choices[0].message.content : null;
  if (typeof content !== "string") throw new Error("no message content in the answer");
  const said = firstObject(content);
  if (ARW_CHAT_LOG) fs.appendFileSync(ARW_CHAT_LOG, JSON.stringify({ told: here, answered: content, used: said }) + "\n");
  if (!said) throw new Error("the answer holds no JSON object");

  // hand the walker what the protocol knows, and keep the short memory
  const out = {};
  for (const k of ["dwell", "surprise", "question", "speak", "stop", "replySeen"]) if (said[k] !== undefined) out[k] = said[k];
  if (said.weights && typeof said.weights === "object") {
    out.weights = {};
    for (const [id, w] of Object.entries(said.weights)) if (keyOf[id]) out.weights[keyOf[id]] = w;
  }
  let seen = memory.seen.concat([{ place: here.place, saw: here.saw.slice(0, KEEP_CHARS) }]).slice(-KEEP_PLACES);
  const own = typeof said.note === "string" ? said.note.slice(0, KEEP_NOTE) : memory.own;
  while (seen.length > 1 && JSON.stringify({ seen, own }).length > NOTE_LIMIT) seen = seen.slice(1);
  out.note = JSON.stringify({ seen, own });
  process.stdout.write(JSON.stringify(out) + "\n");
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (raw += d));
process.stdin.on("end", () => {
  main(raw).catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
});
