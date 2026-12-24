"use strict";
// Hands the question "what do you make of this place?" to a program outside
// the walker, which may be backed by any model. The walker does not know or
// record which one.
//
// After every observation the command is run once. It receives one JSON
// object on standard input:
//
//   { "arwInterest": "1",
//     "place":       { "env": {...}, "localId": "..." },
//     "observation": { "visibility", "summary", "content": [...] },
//     "exits":       [ { "key", "rel", "origin" } ],
//     "interaction": [ { "action" } ],
//     "memory":      { "recent": [ { "place", "summary" } ], "visited": <count>, "note": <string or null> } }
//
// No objective is passed. It answers with one JSON object on standard output;
// every member is optional:
//
//   { "question": "<a question that came up here>",
//     "surprise": true,
//     "dwell": 1,
//     "weights": { "<exit key>": <non-negative number> },
//     "speak": { "action": "post", "text": "..." },
//     "stop": <added to the chance of stopping, may be negative>,
//     "replySeen": true,
//     "note": "<what the program wants to be reminded of next time, at most 8000 characters>" }
//
// "replySeen" says that the place shows an answer to something the program
// said earlier; the walker then stops waiting for one.
//
// Weights only bias the choice. The walker always mixes in a uniform draw
// over the candidates, so that an exit with weight zero can still be taken.
// If the command fails or answers with something else, the walker goes on as
// if it had no interest plugin.

const { spawnSync } = require("child_process");
const { placeKey } = require("../../lib/refs");

module.exports = function external(command, options = {}) {
  if (!command) throw new Error("external interest plugin needs a command");
  const timeout = options.timeoutMs || 60000;
  let last = {};
  let failures = 0;

  function state(memory) {
    if (!memory.plugin.external) memory.plugin.external = { recent: [], note: null, asked: {} };
    return memory.plugin.external;
  }

  return {
    name: "external",
    kind: "external",
    failures: () => failures,

    observe({ place, observation, exits, interaction, memory }) {
      const s = state(memory);
      const input = {
        arwInterest: "1",
        place,
        observation: { visibility: observation.visibility, summary: observation.summary, content: observation.content },
        exits: (exits.links || []).filter((l) => l.state === "active").map((l) => ({ key: placeKey(l.to), rel: l.rel, origin: l.origin })),
        interaction: (interaction || []).map((h) => ({ action: h.action })),
        memory: { recent: s.recent.slice(-8), visited: Object.keys(memory.visits).length, note: s.note },
      };
      last = {};
      const run = spawnSync(command, { input: JSON.stringify(input), shell: true, timeout, encoding: "utf8", maxBuffer: 1 << 20 });
      if (run.status === 0) {
        try {
          const j = JSON.parse(run.stdout);
          if (j && typeof j === "object" && !Array.isArray(j)) last = j;
        } catch (e) {
          failures += 1;
        }
      } else {
        failures += 1;
      }
      s.recent.push({ place: placeKey(place), summary: observation.summary });
      if (typeof last.note === "string") s.note = last.note.slice(0, 8000);
      return {
        surprise: last.surprise === true,
        question: typeof last.question === "string" && last.question.length > 0 ? last.question.slice(0, 1000) : null,
        dwell: Number.isInteger(last.dwell) && last.dwell > 0 ? Math.min(last.dwell, 3) : 0,
        replySeen: last.replySeen === true,
      };
    },

    weigh({ candidates }) {
      if (!last.weights || typeof last.weights !== "object") return null;
      const w = {};
      for (const key of candidates) w[key] = Number.isFinite(last.weights[key]) && last.weights[key] > 0 ? last.weights[key] : 0;
      return w;
    },

    speak({ interaction, memory, place }) {
      const s = state(memory);
      const want = last.speak;
      if (!want || typeof want.text !== "string" || want.text.length === 0) return null;
      const action = want.action === "reply" ? "reply" : "post";
      const hint = (interaction || []).find((h) => h.action === action);
      const here = placeKey(place) + ":" + action;
      if (!hint || s.asked[here]) return null;
      return { action, text: want.text.slice(0, 1000), hint };
    },

    spoke({ memory, at, action }) {
      state(memory).asked[placeKey(at) + ":" + action] = true;
    },

    refused({ memory, at, action }) {
      state(memory).asked[placeKey(at) + ":" + action] = true;
    },

    mood() {
      return { stop: Number.isFinite(last.stop) ? Math.max(-0.5, Math.min(0.5, last.stop)) : 0 };
    },
  };
};
