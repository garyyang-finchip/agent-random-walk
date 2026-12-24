"use strict";
// Shared pieces for the tests, the demonstrations and the experiments: a
// world in memory, a walker on top of it, and the three comparison programs
// that are not walkers.

const { SimHost } = require("../sim/host");
const { ArwClient, placeKey } = require("../clients/js/arw-client");
const { Walker, simTalk, newMemory } = require("../walker/walker");
const rng = require("../walker/rng");
const none = require("../walker/interest/none");
const rule = require("../walker/interest/rule");

// A reply that names a source nobody had linked before.
const REPLY_WITH_SOURCE = () => ({
  text: "The engineer's report of 1930 covers this: the creek went into a culvert and the bank road was rebuilt.",
  links: [{ rel: "related", to: "report-river-1930" }],
  delay: 1,
});
// A polite reply that brings nothing new.
const REPLY_PLAIN = () => ({ text: "Old sheets often differ. Thank you for asking.", links: [], delay: 1 });

function setup(opts = {}) {
  const host = SimHost.inMemory({ responder: opts.responder || null });
  const fetchFn = (u, o) => host.fetch(u, o);
  const client = new ArwClient({ resolveFn: host.resolveFn(), fetchFn });
  return { host, client, fetchFn, env: host.world.env };
}

function makeWalker(s, opts = {}) {
  return new Walker({
    client: s.client,
    rng: opts.rng || rng.seeded(opts.seed === undefined ? 1 : opts.seed),
    entries: opts.entries === undefined ? [s.env.m1] : opts.entries,
    interest: opts.interest || none(),
    policy: opts.policy || {},
    memory: opts.memory || newMemory(),
    talk: opts.talk === false ? null : opts.talk || simTalk(s.fetchFn),
    onTick: () => s.host.tick(),
  });
}

// A tiny world of its own inside m4: places with plain text and the exits
// given, all lists complete.
function microWorld(s, exitsOf, contentOf = {}) {
  for (const [id, targets] of Object.entries(exitsOf)) {
    s.host.putPlace("m4", id, {
      observation: {
        visibility: "full",
        summary: "Place " + id,
        content: [{ mediaType: "text/plain", data: contentOf[id] || "Place " + id + "\n" }],
      },
      exits: { view: { id: "v1", coverage: "complete" }, links: targets.map((t) => (typeof t === "string" ? { rel: "related", to: { localId: t } } : t)) },
    });
  }
  return (id) => ({ env: s.env.m4, localId: id });
}

// The local identifier inside a place key.
const short = (key) => key.split(":").slice(3).join(":");

// Names a place key as "m2/map-1908".
function namer(host) {
  const names = {};
  for (const [name, e] of Object.entries(host.world.env)) names[e.chainId + ":" + e.resolver + ":" + e.environmentId] = name;
  return (key) => {
    const parts = key.split(":");
    return (names[parts.slice(0, 3).join(":")] || "?") + "/" + parts.slice(3).join(":");
  };
}

// ----------------------------------------------------------- comparisons

// Acts only when told to. Given wake opportunities and no instruction, it
// never leaves.
function waitForDispatch({ ticks, instructions = [] }) {
  return { wakeOpportunities: ticks, departures: instructions.length > 0 ? ticks : 0 };
}

// Draws every step from the whole set of places, wherever it stands. It
// produces surprises but does not walk: where it is has no effect on where it
// goes next.
async function globalSampler({ client, random, universe, start, steps }) {
  const trail = [];
  let at = start;
  for (let i = 0; i < steps; i++) {
    const r = await client.place(at);
    if (r.request === "OK") trail.push(placeKey(r.place));
    at = universe[Math.min(universe.length - 1, Math.floor(random.next() * universe.length))];
  }
  return trail;
}

// Always takes the first exit listed. Where it stands matters, chance does
// not: from the same start it walks the same path every time.
async function fixedRank({ client, start, steps }) {
  const trail = [];
  let at = start;
  for (let i = 0; i < steps; i++) {
    const r = await client.place(at);
    if (r.request !== "OK") break;
    trail.push(placeKey(r.place));
    const firstActive = r.exits.links.find((l) => l.state === "active");
    if (!firstActive) break;
    at = firstActive.to;
  }
  return trail;
}

module.exports = { setup, makeWalker, microWorld, namer, short, waitForDispatch, globalSampler, fixedRank, REPLY_WITH_SOURCE, REPLY_PLAIN, rng, none, rule, newMemory, placeKey };
