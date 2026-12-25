"use strict";
// A rule-based stand-in for an interest model. It needs no model.
//
// It is a script. A run with this plugin shows that the walker's state
// transitions work (a contradiction becomes a question, a question may be
// asked where that is permitted, an answer changes the candidate set). It is
// not evidence that a model became curious on its own.
//
// Adjustable inputs, each a crude proxy:
//   novelty     places not visited before weigh more
//   surprise    a line "Key: Value" whose key was read elsewhere with another
//               value; only keys matching `keyPattern` are compared
//   difficulty  longer content earns one more look
//   memory      while a question is open, relations that tend to explain weigh
//               more; a link that an answer brought weighs more until it was
//               followed or the walk ends
//   state       an open question makes stopping a little less likely
//   remember    0 turns the memory of what was read off, so that nothing can
//               contradict anything
//
// Questions. The plugin carries one question at a time, and it keeps doing so
// over many walks with one memory:
//   - a question forms when something it reads contradicts what it remembers;
//   - it is asked at most once, where a hint says it could be;
//   - it is filed when it was answered, when asking was not permitted or not
//     accepted, and when the walker gave up waiting or the walk ended without
//     an answer. After that the next question can form;
//   - a question that was asked is never formed again, whatever came of it.
//     No follow-up is made on a refusal or on silence;
//   - while a question is out and waiting for an answer, a new contradiction
//     is noticed as a surprise but forms no second question. One that was
//     never asked gives way to a newer one met at another place; of two
//     contradictions at one place the first is kept;
//   - an answer that turns up later on a thread the walker had given up on is
//     still recognised when it passes there again.

const { placeKey } = require("../../lib/refs");

const EXPLAINS = ["predecessor-version", "successor-version", "replies", "via", "related"];
const FILED_MAX = 64; // questions kept on file; older ones are forgotten

module.exports = function rule(options = {}) {
  const cfg = {
    keyPattern: "^Grid\\s",
    novelty: 1,
    surprise: 1,
    difficulty: 1,
    memory: 1,
    state: 1,
    remember: 1,
    ...options,
  };
  const keyRe = new RegExp(cfg.keyPattern);

  function file(s, status) {
    const q = s.question;
    if (!q) return;
    s.filed.push({ key: q.key, text: q.text, status, thread: q.thread || null });
    if (s.filed.length > FILED_MAX) s.filed.splice(0, s.filed.length - FILED_MAX);
    s.question = null;
  }

  function state(memory) {
    if (!memory.plugin.rule) memory.plugin.rule = { facts: {}, question: null, filed: [], leads: [], replies: {} };
    const s = memory.plugin.rule;
    // memory written by an earlier version of this plugin
    if (!s.filed) s.filed = [];
    if (!s.leads) s.leads = [];
    if (!s.replies) s.replies = {};
    if (s.question && s.question.answered) file(s, "answered");
    return s;
  }

  // A question on this key was asked before: answered, refused or given up.
  const closed = (s, key) => s.filed.some((f) => f.key === key && f.status !== "set-aside");

  return {
    name: "rule",
    kind: "script",

    observe({ place, observation, exits, memory, firstVisit }) {
      const s = state(memory);
      const here = placeKey(place);
      const out = { novel: !!firstVisit, surprise: false, question: null, replySeen: false, dwell: 0 };
      s.leads = s.leads.filter((k) => k !== here); // a lead that was followed is used up
      let length = 0;
      let replies = 0;
      for (const item of observation.content || []) {
        if (item.mediaType !== "text/plain" || typeof item.data !== "string") continue;
        length += item.data.length;
        for (const line of item.data.split("\n")) {
          if (/^Reply:/.test(line)) replies += 1;
          const m = /^([^:]{1,60}):\s*(.+)$/.exec(line);
          if (!m || !keyRe.test(m[1])) continue;
          if (!(cfg.remember > 0)) continue;
          const key = m[1].trim();
          const value = m[2].trim();
          const known = s.facts[key];
          if (!known) {
            s.facts[key] = { value, place: here, label: observation.summary || place.localId };
          } else if (known.value !== value && known.place !== here && cfg.surprise > 0) {
            out.surprise = true;
            // The question it carries keeps its place if it is about this very
            // key, if it is out and waiting for an answer, or if it formed at
            // this same place; otherwise an unasked one gives way.
            const keeps = s.question && (s.question.key === key || s.question.asked || s.question.at === here);
            if (!keeps && !closed(s, key)) {
              if (s.question) file(s, "set-aside");
              s.question = {
                key,
                text:
                  '"' + key + '" reads "' + known.value + '" in one source (' + known.label + ') and "' + value +
                  '" in another (' + (observation.summary || place.localId) + "). Which is right, and why do they differ?",
                at: here,
                asked: false,
                thread: null,
              };
              out.question = s.question.text;
            }
          }
        }
      }
      // An answer on a thread the walker opened: the one it is waiting on, or
      // one it had given up on.
      const current = s.question && s.question.thread === here ? s.question : null;
      const late = current ? null : s.filed.find((f) => f.thread === here && f.status === "expired");
      if (current || late) {
        const before = s.replies[here] || 0;
        if (replies > before) {
          out.replySeen = true;
          s.leads = (exits.links || []).filter((l) => l.origin === "contributed" && l.state === "active").map((l) => placeKey(l.to));
          if (current) file(s, "answered");
          else late.status = "answered";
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
        if (cfg.memory > 0) {
          if (s.question) {
            const rels = (links || []).filter((l) => placeKey(l.to) === key).map((l) => l.rel);
            if (rels.some((r) => EXPLAINS.includes(r))) x *= 1 + cfg.memory;
          }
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

    // Asking was not permitted or not accepted. The question is filed and not
    // asked again: no automatic follow-up.
    refused({ memory }) {
      file(state(memory), "refused");
    },

    // The walker gave up waiting for an answer.
    expired({ memory }) {
      const s = state(memory);
      if (s.question && s.question.asked) file(s, "expired");
    },

    // A walk ended. A question that is out without an answer is given up; one
    // that was never asked stays with the walker. Leads do not outlast a walk.
    ended({ memory }) {
      const s = state(memory);
      if (s.question && s.question.asked) file(s, "expired");
      s.leads = [];
    },

    mood({ memory }) {
      const s = state(memory);
      return { stop: s.question ? -0.04 * cfg.state : 0 };
    },
  };
};
