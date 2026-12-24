"use strict";
// A rule-based stand-in for an interest model. It needs no model.
//
// It is a script. A run with this plugin shows that the walker's state
// transitions work (a contradiction becomes a question, a question may be
// asked where that is permitted, an answer changes the candidate set). It is
// not evidence that a model became curious on its own.
//
// Five adjustable inputs, each a crude proxy:
//   novelty     places not visited before weigh more
//   surprise    a line "Key: Value" whose key was read elsewhere with another
//               value; only keys matching `keyPattern` are compared
//   difficulty  longer content earns one more look
//   memory      while a question is open, relations that tend to explain weigh
//               more, and so do links that an answer brought
//   state       an open question makes stopping a little less likely

const { placeKey } = require("../../lib/refs");

const EXPLAINS = ["predecessor-version", "successor-version", "replies", "via", "related"];

module.exports = function rule(options = {}) {
  const cfg = {
    keyPattern: "^Grid\\s",
    novelty: 1,
    surprise: 1,
    difficulty: 1,
    memory: 1,
    state: 1,
    ...options,
  };
  const keyRe = new RegExp(cfg.keyPattern);

  function state(memory) {
    if (!memory.plugin.rule) memory.plugin.rule = { facts: {}, question: null, leads: [], replies: {} };
    return memory.plugin.rule;
  }

  return {
    name: "rule",
    kind: "script",

    observe({ place, observation, exits, memory, firstVisit }) {
      const s = state(memory);
      const here = placeKey(place);
      const out = { novel: !!firstVisit, surprise: false, question: null, replySeen: false, dwell: 0 };
      let length = 0;
      let replies = 0;
      for (const item of observation.content || []) {
        if (item.mediaType !== "text/plain" || typeof item.data !== "string") continue;
        length += item.data.length;
        for (const line of item.data.split("\n")) {
          if (/^Reply:/.test(line)) replies += 1;
          const m = /^([^:]{1,60}):\s*(.+)$/.exec(line);
          if (!m || !keyRe.test(m[1])) continue;
          const key = m[1].trim();
          const value = m[2].trim();
          const known = s.facts[key];
          if (!known) {
            s.facts[key] = { value, place: here, label: observation.summary || place.localId };
          } else if (known.value !== value && known.place !== here && cfg.surprise > 0) {
            out.surprise = true;
            if (!s.question) {
              s.question = {
                key,
                text:
                  '"' + key + '" reads "' + known.value + '" in one source (' + known.label + ') and "' + value +
                  '" in another (' + (observation.summary || place.localId) + "). Which is right, and why do they differ?",
                asked: false,
                answered: false,
                thread: null,
              };
              out.question = s.question.text;
            }
          }
        }
      }
      // an answer on the thread the walker opened
      if (s.question && s.question.thread && s.question.thread === here) {
        const before = s.replies[here] || 0;
        if (replies > before) {
          out.replySeen = true;
          s.question.answered = true;
          s.leads = (exits.links || []).filter((l) => l.origin === "contributed" && l.state === "active").map((l) => placeKey(l.to));
        }
        s.replies[here] = replies;
      }
      if (out.surprise) out.dwell += 1;
      if (cfg.difficulty > 0 && length > 160) out.dwell += 1;
      return out;
    },

    weigh({ candidates, links, memory }) {
      const s = state(memory);
      const w = {};
      for (const key of candidates) {
        let x = 1;
        if (!memory.visits[key]) x *= 1 + cfg.novelty;
        if (s.question && cfg.memory > 0) {
          const rels = (links || []).filter((l) => placeKey(l.to) === key).map((l) => l.rel);
          if (rels.some((r) => EXPLAINS.includes(r))) x *= 1 + cfg.memory;
          if (s.leads.includes(key)) x *= 1 + 4 * cfg.memory;
        }
        w[key] = x;
      }
      return w;
    },

    speak({ interaction, memory }) {
      const s = state(memory);
      if (!s.question || s.question.asked) return null;
      const hint = (interaction || []).find((h) => h.action === "post");
      if (!hint) return null;
      return { action: "post", text: s.question.text, hint };
    },

    spoke({ thread, memory }) {
      const s = state(memory);
      if (s.question) {
        s.question.asked = true;
        s.question.thread = thread ? placeKey(thread) : null;
      }
    },

    // The question is not asked again after a refusal: no automatic follow-up.
    refused({ memory }) {
      const s = state(memory);
      if (s.question) s.question.asked = true;
    },

    mood({ memory }) {
      const s = state(memory);
      return { stop: s.question && !s.question.answered ? -0.04 * cfg.state : 0 };
    },
  };
};
