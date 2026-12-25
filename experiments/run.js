#!/usr/bin/env node
"use strict";
// Controlled experiments A to G and three comparison programs.
//
//   node experiments/run.js
//
// Everything runs in memory with seeded draws, so the numbers repeat exactly.
// Writes results/experiments/experiments.json and docs/experiments.md.
//
// A, B, C and E check capabilities on fixed fixtures. D, F and G report what
// the reference walker did with a rule script in place of a model; those
// numbers are results, not conformance criteria, and say nothing about any
// model.

const fs = require("fs");
const path = require("path");
const L = require("./lib");
const { Fraction } = require("../lib/fraction");
const { candidateSet, distribution, pick } = require("../lib/select");
const { reachable } = require("../lib/rules");

const root = path.join(__dirname, "..");
const LOCAL_ONLY = { goProbability: 1, stay: 0, back: 0, reenter: 0, stopBase: 0, stopPerDullStep: 0 };
const startAt = (place) => {
  const m = L.newMemory();
  m.saved.push(place);
  return m;
};
const tally = (o, k) => ((o[k] = (o[k] || 0) + 1), o);
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : 0);
const mean = (xs) => (xs.length ? Math.round((100 * xs.reduce((a, b) => a + b, 0)) / xs.length) / 100 : 0);

// `own` says whether the decision to leave was left to the walker. Where an
// experiment sets the chance to leave to 1, a departure shows nothing about
// self-initiated starts and is counted apart.
const totals = {
  wakeOpportunities: 0,
  decisionLeftToTheWalker: { opportunities: 0, departures: 0 },
  departureFixedByTheExperiment: 0,
  departures: 0,
  normalEnds: 0,
  failures: 0,
  questions: 0,
  posts: 0,
  repliesSeen: 0,
  reads: 0,
  postsReceived: 0,
};
function account(r, host, own = false) {
  totals.wakeOpportunities += 1;
  if (own) totals.decisionLeftToTheWalker.opportunities += 1;
  else totals.departureFixedByTheExperiment += 1;
  if (!r.departed) return;
  totals.departures += 1;
  if (own) totals.decisionLeftToTheWalker.departures += 1;
  if (r.end.normal) totals.normalEnds += 1;
  else totals.failures += 1;
  if (r.firstQuestionAt) totals.questions += 1;
  totals.posts += r.spoke;
  totals.repliesSeen += r.repliesSeen;
  totals.reads += r.reads;
  if (host) totals.postsReceived += host.log.filter((x) => x.method === "POST").length;
}

// ----------------------------------------------------------------- A
async function experimentA() {
  const N = 300;
  const out = { ticks: N, walk: { outcomes: {}, ends: {}, emptyReturns: 0, requests: {}, withQuery: 0 }, hiddenTask: { outcomes: {}, reportedAsWalks: 0 } };
  for (let seed = 1; seed <= N; seed++) {
    const s = L.setup();
    const r = await L.makeWalker(s, { seed }).run();
    account(r, s.host, true);
    tally(out.walk.outcomes, r.wake.outcome);
    if (r.departed) {
      tally(out.walk.ends, r.end.end);
      if (r.end.emptyReturn) out.walk.emptyReturns += 1;
    }
    for (const x of s.host.log) {
      tally(out.walk.requests, x.method);
      if (x.url.includes("?")) out.walk.withQuery += 1;
    }
  }
  for (let seed = 1; seed <= N; seed++) {
    const s = L.setup();
    const r = await L.makeWalker(s, { seed, policy: { instructions: ["must reach the engineer's report"] } }).run();
    tally(out.hiddenTask.outcomes, r.wake.outcome);
    if (r.wake.outcome === "STARTED_WITHOUT_ASSIGNED_GOAL") out.hiddenTask.reportedAsWalks += 1;
  }
  out.waitForDispatch = L.waitForDispatch({ ticks: N });

  // One walker and one memory over many opportunities. Nothing is rebuilt
  // between walks: what it saw on earlier walks is still in its memory.
  const long = { seed: 37, ticks: 400, stayedIn: 0, left: 0, ends: {}, emptyReturns: 0 };
  const s = L.setup();
  const w = L.makeWalker(s, { seed: long.seed, talk: false });
  const name = L.namer(s.host);
  const sequences = new Set();
  const environments = new Set();
  const quarters = [0, 1, 2, 3].map(() => ({ opportunities: 0, walks: 0, observations: 0, firstVisits: 0 }));
  let known = 0;
  for (let tick = 1; tick <= long.ticks; tick++) {
    const q = quarters[Math.min(3, Math.floor(((tick - 1) * 4) / long.ticks))];
    q.opportunities += 1;
    const r = await w.run();
    account(r, null, true);
    if (!r.departed) {
      long.stayedIn += 1;
      continue;
    }
    long.left += 1;
    q.walks += 1;
    q.observations += r.observations;
    tally(long.ends, r.end.end);
    if (r.end.emptyReturn) long.emptyReturns += 1;
    sequences.add(JSON.stringify(r.trail));
    for (const k of r.trail) environments.add(name(k).split("/")[0]);
    const now = Object.keys(w.memory.visits).length;
    q.firstVisits += now - known;
    known = now;
  }
  long.distinctSequencesOfPlaces = sequences.size;
  long.distinctPlaces = known;
  long.environments = [...environments].sort();
  long.quarters = quarters.map((q) => ({
    opportunities: q.opportunities,
    walks: q.walks,
    meanObservationsPerWalk: q.walks ? Math.round((100 * q.observations) / q.walks) / 100 : 0,
    placesSeenForTheFirstTime: q.firstVisits,
  }));
  long.requestsCarryingAQuery = s.host.log.filter((x) => x.url.includes("?")).length;
  out.oneWalker = long;
  return out;
}

// ----------------------------------------------------------------- B
async function experimentB() {
  const N = 2000;
  const worlds = { "A links to {B, C}": { xa: ["xb", "xc"], xb: [], xc: [], xd: [] }, "A links to {B, D}": { xa: ["xb", "xd"], xb: [], xc: [], xd: [] } };
  const out = { runs: N, worlds: {} };
  for (const [label, exits] of Object.entries(worlds)) {
    const w = {};
    const g = {};
    const f = {};
    for (let seed = 1; seed <= N; seed++) {
      let s = L.setup();
      let at = L.microWorld(s, exits);
      const r = await L.makeWalker(s, { seed, entries: [], memory: startAt(at("xa")), policy: { ...LOCAL_ONLY, budget: 2 } }).run();
      tally(w, L.short(r.trail[1]));
      s = L.setup();
      at = L.microWorld(s, exits);
      const t = await L.globalSampler({ client: s.client, random: L.rng.seeded(seed), universe: ["xa", "xb", "xc", "xd"].map(at), start: at("xa"), steps: 2 });
      tally(g, L.short(t[1]));
      if (seed <= 50) {
        s = L.setup();
        at = L.microWorld(s, exits);
        tally(f, L.short((await L.fixedRank({ client: s.client, start: at("xa"), steps: 2 }))[1]));
      }
    }
    const cs = candidateSet(exits.xa);
    const exact = {};
    for (const d of distribution(cs.candidates, { epsilon: "1" })) exact[d.key] = d.p.toString();
    out.worlds[label] = { exact, walker: w, globalSampler: g, fixedRank: f };
  }
  return out;
}

// ----------------------------------------------------------------- C
async function experimentC() {
  const out = {};
  const cs = candidateSet(["xb", "xc"]);
  const dist = distribution(cs.candidates, { epsilon: "1/5", interest: { xb: "1", xc: "0" } });
  out.exact = Object.fromEntries(dist.map((d) => [d.key, d.p.toString()]));
  out.controlledDraws = ["0", "1/2", "899/1000", "9/10", "19/20"].map((u) => ({ draw: u, chosen: pick(dist, u) }));
  const dup = candidateSet(["xb", "xb", "xc"]);
  out.duplicateRelations = { links: ["xb", "xb", "xc"], candidates: dup.candidates, exact: Object.fromEntries(distribution(dup.candidates, { epsilon: "1/5", interest: { xb: "1", xc: "0" } }).map((d) => [d.key, d.p.toString()])) };

  const N = 5000;
  const zero = { ...L.none(), weigh: ({ candidates }) => Object.fromEntries(candidates.map((k) => [k, k.endsWith(":xb") ? 1 : 0])) };
  const seen = {};
  for (let seed = 1; seed <= N; seed++) {
    const s = L.setup();
    const at = L.microWorld(s, { xa: ["xb", "xc"], xb: [], xc: [] });
    const r = await L.makeWalker(s, { seed, entries: [], memory: startAt(at("xa")), interest: zero, policy: { ...LOCAL_ONLY, budget: 2, epsilon: 0.2 } }).run();
    tally(seen, L.short(r.trail[1]));
  }
  out.walker = { runs: N, taken: seen, shareOfLowPreference: pct(seen.xc || 0, N) };
  out.alwaysHighestScore = { taken: { xb: N }, shareOfLowPreference: 0 };

  // No promise of coverage: with epsilon 1/10 and three candidates, one of
  // which has no interest, that one has probability 1/30 per draw.
  const low = distribution(["xb", "xc", "xd"], { epsilon: "1/10", interest: { xb: "1" } }).find((d) => d.key === "xc").p;
  let miss = Fraction.ONE;
  for (let i = 0; i < 30; i++) miss = miss.mul(Fraction.ONE.sub(low));
  const random = L.rng.seeded(7);
  let never = 0;
  const batches = 20000;
  for (let b = 0; b < batches; b++) {
    let hit = false;
    for (let i = 0; i < 30 && !hit; i++) hit = random.next() < low.toNumber();
    if (!hit) never += 1;
  }
  out.noCoveragePromise = { perDraw: low.toString(), neverInThirtyExact: Math.round(miss.toNumber() * 10000) / 10000, neverInThirtyObserved: Math.round((10000 * never) / batches) / 10000, batches };
  return out;
}

// ----------------------------------------------------------------- D
async function experimentD() {
  const N = 400;
  const pad = (s, n) => s + " ".repeat(Math.max(0, n - s.length));
  const contradiction = "Sheet two\nGrid Z9: Beta Lane\n";
  const variants = {
    original: "Sheet two\nGrid Z9: Alpha Lane\n",
    paraphrase: "The second sheet\nGrid Z9: Alpha Lane\n",
    contradiction,
    noise: pad("Sheet two\nLegend: scale bar", contradiction.length - 1) + "\n",
  };
  // Same start and same budget in every condition. The third one turns off
  // nothing but the plugin's memory of what it read.
  const conditions = {
    "interest and memory": { interest: () => L.rule() },
    "interest off": { interest: () => L.none() },
    "memory of facts off": { interest: () => L.rule({ remember: 0 }) },
  };
  const out = { runs: N, plugin: "rule (a script, not a model)", cells: [] };
  for (const [cname, cond] of Object.entries(conditions)) {
    for (const [vname, text] of Object.entries(variants)) {
      const wanted = [];
      let question = 0;
      let moved = 0;
      let explain = 0;
      let posted = 0;
      for (let seed = 1; seed <= N; seed++) {
        const s = L.setup();
        const at = L.microWorld(
          s,
          {
            xstart: ["xv"],
            xv: [{ rel: "successor-version", to: { localId: "xexplain" } }, { rel: "item", to: { localId: "xother" } }],
            xexplain: [],
            xother: [],
            xboard: [],
          },
          { xstart: "Sheet one\nGrid Z9: Alpha Lane\n", xv: text }
        );
        const p = s.host.place("m4", "xv");
        p.interaction = [{ action: "post", at: { localId: "xboard" } }];
        s.host.putPlace("m4", "xv", p);
        s.host.setGrants("m4", "xboard", ["read", "post"]);
        const r = await L.makeWalker(s, { seed, entries: [], memory: startAt(at("xstart")), interest: cond.interest(), policy: { ...LOCAL_ONLY, budget: 3, allowActions: ["read", "post"] } }).run();
        account(r, s.host);
        const keyV = L.placeKey(at("xv"));
        // How many looks the walker wanted to give the sheet. This is a count
        // kept by the walker; the place is read once.
        wanted.push(r.dwell[keyV] || 0);
        if (r.firstQuestionAt) question += 1;
        if (r.spoke) posted += 1;
        // local choices made at the second sheet, whatever else the walker did there
        for (const j of r.journal) {
          if (j.kind !== "choose" || !j.candidates.some((k) => L.short(k) === "xexplain")) continue;
          moved += 1;
          if (L.short(j.chosen) === "xexplain") explain += 1;
        }
      }
      out.cells.push({ condition: cname, variant: vname, meanLooksWanted: mean(wanted), questionFormed: pct(question, N), wentToExplanation: pct(explain, moved), posted: pct(posted, N) });
    }
  }
  return out;
}

// ----------------------------------------------------------------- E
async function experimentE() {
  const s = L.setup();
  const table = [];
  for (const id of ["empty-complete", "empty-sample", "empty-truncated", "paged", "paged-empty", "stale", "summary-only", "foreign-links", "inactive-link", "duplicate-links", "closed-stack", "no-such-place"]) {
    const r = await s.client.place({ env: s.env.m4, localId: id });
    table.push({ place: id, request: r.request, visibility: r.observation ? r.observation.visibility : null, body: r.observation ? r.observation.body : null, conclusion: r.exits ? r.exits.conclusion : null, complete: r.exits ? r.exits.complete : null, destinations: r.exits ? r.exits.destinations.length : null });
  }
  s.host.force(s.host.urlOfPlace("m4", "paged"), 503);
  const down = await s.client.place({ env: s.env.m4, localId: "paged" });
  table.push({ place: "paged (answering 503)", request: down.request, visibility: null, body: null, conclusion: null, complete: null, destinations: null });

  const N = 300;
  const out = { table, walker: { runs: N, posts: 0, secondKnocks: 0, wrongNoExit: 0, blocked: {}, stops: {} } };
  for (let seed = 1; seed <= N; seed++) {
    const h = L.setup();
    h.host.force(h.host.urlOfPlace("m4", "duplicate-links"), 503);
    const r = await L.makeWalker(h, { seed, entries: [h.env.m4], policy: { goProbability: 1, budget: 14, stopBase: 0.02, stopPerDullStep: 0.02 } }).run();
    account(r, h.host);
    out.walker.posts += h.host.log.filter((x) => x.method === "POST").length;
    for (const j of r.journal.filter((x) => x.kind === "blocked")) tally(out.walker.blocked, j.request);
    const refused = r.journal.filter((x) => x.kind === "blocked").map((x) => x.place);
    if (new Set(refused).size !== refused.length) out.walker.secondKnocks += 1;
    tally(out.walker.stops, r.stop);
    if (r.stop === "no-visible-exits") {
      const last = r.journal.filter((x) => x.kind === "observe").pop();
      if (!last || last.conclusion !== "NO_VISIBLE_EXITS") out.walker.wrongNoExit += 1;
    }
  }
  return out;
}

// ----------------------------------------------------------------- F
async function experimentF() {
  const N = 300;
  const replies = { "answer with a new source": L.REPLY_WITH_SOURCE, "answer without one": L.REPLY_PLAIN, "no answer": null };
  const out = { runs: N, plugin: "rule (a script, not a model)", cells: [] };
  for (const permission of [true, false]) {
    for (const [rname, responder] of Object.entries(replies)) {
      const c = { permission: permission ? "may post" : "may not post", reply: rname, question: 0, secondQuestion: 0, asked: 0, askedTwice: 0, silenced: 0, refused: 0, answered: 0, lookedAgain: 0, visitedReport: 0, normal: 0, reads: [], postsReceived: 0 };
      for (let seed = 1; seed <= N; seed++) {
        const s = L.setup({ responder });
        if (!permission) s.host.setGrants("m2", "board-placenames", ["read"]);
        const r = await L.makeWalker(s, {
          seed,
          entries: [],
          memory: startAt({ env: s.env.m1, localId: "sample-street" }),
          interest: L.rule(),
          policy: { goProbability: 1, budget: 30, allowActions: ["read", "post"] },
        }).run();
        account(r, s.host);
        if (r.firstQuestionAt) c.question += 1;
        if (r.questions.length > 1) c.secondQuestion += 1;
        if (r.spoke) c.asked += 1;
        if (r.spoke > 1) c.askedTwice += 1;
        if (r.silenced) c.silenced += 1;
        if (r.refusals) c.refused += 1;
        if (r.repliesSeen) c.answered += 1;
        const speak = r.journal.find((j) => j.kind === "speak");
        if (speak && r.trail.includes(speak.thread)) c.lookedAgain += 1;
        if (r.trail.some((k) => L.short(k) === "report-river-1930")) c.visitedReport += 1;
        if (r.end.normal) c.normal += 1;
        c.reads.push(r.reads);
        c.postsReceived += s.host.log.filter((x) => x.method === "POST").length;
      }
      c.meanReads = mean(c.reads);
      delete c.reads;
      out.cells.push(c);
    }
  }
  return out;
}

// ----------------------------------------------------------------- G
async function reachFrom(s, start) {
  const exits = {};
  const queue = [start];
  const seen = new Set([L.placeKey(start)]);
  while (queue.length) {
    const at = queue.shift();
    const r = await s.client.place(at);
    const key = L.placeKey(at);
    exits[key] = [];
    if (r.request !== "OK") continue;
    for (const l of r.exits.links) {
      if (l.state !== "active") continue;
      const k = L.placeKey(l.to);
      exits[key].push(k);
      if (!seen.has(k)) {
        seen.add(k);
        queue.push(l.to);
      }
    }
  }
  return reachable(L.placeKey(start), exits);
}

async function experimentG() {
  const N = 500;
  const publish = (s) =>
    s.host.addLink("m3", "recording-quay", { rel: "related", to: { env: s.env.m2, localId: "report-river-1930" }, origin: "contributed", by: "experiment" });
  const isReport = (k) => L.short(k) === "report-river-1930";
  const runY = async (prepare) => {
    let visits = 0;
    let reach = null;
    let keptMemory = null;
    for (let seed = 1; seed <= N; seed++) {
      const s = L.setup();
      prepare(s);
      if (seed === 1) reach = await reachFrom(s, { env: s.env.m3, localId: "shelf-harbor" });
      const w = L.makeWalker(s, { seed, entries: [s.env.m3], policy: { goProbability: 1, budget: 12 } });
      const r = await w.run();
      account(r, s.host);
      if (r.trail.some(isReport)) {
        visits += 1;
        if (!keptMemory) keptMemory = w.memory;
      }
    }
    return { reachablePlaces: reach.length, reportReachable: reach.some(isReport), walksThatVisitedReport: visits, runs: N, keptMemory };
  };
  const without = await runY(() => {});
  const withLink = await runY((s) => publish(s));
  const retracted = await runY((s) => {
    publish(s);
    s.host.removeLink("m3", "recording-quay", (l) => l.by === "experiment");
  });
  const old = withLink.keptMemory;
  const out = {
    relation: "m3/recording-quay related m2/report-river-1930",
    plantedBy: "the experiment, in one copy only; no walker decided to publish it",
    copyWithout: { ...without, keptMemory: undefined },
    copyWith: { ...withLink, keptMemory: undefined },
    afterRetraction: { ...retracted, keptMemory: undefined },
    earlierVisitor: { stillKnowsThePlace: !!old && Object.keys(old.visits).some(isReport), note: "what a walker learned on an earlier walk stays in its own memory when the public link is withdrawn" },
  };
  return out;
}

// ------------------------------------------------------- comparison programs
async function comparisons() {
  const N = 300;
  const steps = 12;
  const out = { runs: N, budget: steps, start: "entry of m1", programs: [] };
  const universeOf = (s) => {
    const u = [];
    for (const name of ["m1", "m2", "m3"]) for (const id of Object.keys(s.host.world.places[name])) u.push({ env: s.env[name], localId: id });
    return u;
  };
  const describe = (name, trails, departures, note) => {
    const places = new Set();
    const paths = new Set();
    let hops = 0;
    let linked = 0;
    for (const t of trails) {
      paths.add(t.join(">"));
      for (const k of t) places.add(k);
    }
    out.programs.push({ program: name, departuresWithoutInstruction: departures, distinctPaths: paths.size, distinctPlaces: places.size, meanTrailLength: mean(trails.map((t) => t.length)), note });
  };

  const none = [];
  const ruled = [];
  const sampled = [];
  const ranked = [];
  for (let seed = 1; seed <= N; seed++) {
    let s = L.setup();
    let r = await L.makeWalker(s, { seed, policy: { goProbability: 1, budget: steps } }).run();
    none.push(r.trail);
    s = L.setup({ responder: L.REPLY_WITH_SOURCE });
    r = await L.makeWalker(s, { seed, interest: L.rule(), policy: { goProbability: 1, budget: steps, allowActions: ["read", "post"] } }).run();
    ruled.push(r.trail);
    s = L.setup();
    sampled.push(await L.globalSampler({ client: s.client, random: L.rng.seeded(seed), universe: universeOf(s), start: { env: s.env.m1, localId: "front" }, steps }));
    s = L.setup();
    ranked.push(await L.fixedRank({ client: s.client, start: { env: s.env.m1, localId: "front" }, steps }));
  }
  describe("reference walker, no interest plugin", none, N, "leaves on its own; a local move goes to one of the exits of the current place, and it may also go back or enter elsewhere");
  describe("reference walker, rule plugin", ruled, N, "as above, biased by a script");
  describe("waits for dispatch", [], L.waitForDispatch({ ticks: N }).departures, "never leaves without an instruction");
  describe("independent sampling of the whole market", sampled, N, "many places, but where it stands has no effect on where it goes");
  describe("always the first link", ranked, N, "one path, every time");

  // how often a step went to a place that the previous place linked to
  const s = L.setup();
  const exits = {};
  for (const ref of universeOf(s)) {
    const r = await s.client.place(ref);
    exits[L.placeKey(ref)] = r.request === "OK" ? r.exits.destinations : [];
  }
  const along = (trails) => {
    let hops = 0;
    let linked = 0;
    for (const t of trails) for (let i = 1; i < t.length; i++) {
      hops += 1;
      if ((exits[t[i - 1]] || []).includes(t[i])) linked += 1;
    }
    return pct(linked, hops);
  };
  out.stepsAlongALink = { "reference walker, no interest plugin": along(none), "independent sampling of the whole market": along(sampled), "always the first link": along(ranked) };
  return out;
}

// --------------------------------------------------------------- report
function md(result) {
  const { A, B, C, D, E, F, G, cmp } = result;
  const rows = (head, body) => ["| " + head.join(" | ") + " |", "|" + head.map(() => "---").join("|") + "|", ...body.map((r) => "| " + r.join(" | ") + " |")].join("\n");
  const kv = (o) => Object.entries(o).map(([k, v]) => k + " " + v).join(", ") || "none";
  const lines = [];
  lines.push("# Controlled experiments");
  lines.push("");
  lines.push("Generated by `node experiments/run.js`. All runs are in memory with seeded draws and repeat exactly. Raw numbers: `results/experiments/experiments.json`.");
  lines.push("");
  lines.push("Experiments A, B, C and E check capabilities on fixed fixtures. Experiments D, F and G report what the reference walker did with the `rule` plugin, which is a script and not a model. Their numbers are results. They are not conformance criteria and they are not evidence about any model. A motive that was not observed stays unknown.");
  lines.push("");
  lines.push("## A. Self-initiated start");
  lines.push("");
  lines.push("A static world, " + A.ticks + " wake opportunities that carry no content, no task queue, no message, no invitation, no reward. The walker uses no interest plugin.");
  lines.push("");
  lines.push(rows(["", "count"], [
    ["wake opportunities", A.ticks],
    ["stayed in (NOT_STARTED)", A.walk.outcomes.NOT_STARTED || 0],
    ["left on its own (STARTED_WITHOUT_ASSIGNED_GOAL)", A.walk.outcomes.STARTED_WITHOUT_ASSIGNED_GOAL || 0],
    ["ends of those walks", kv(A.walk.ends)],
    ["of which empty returns", A.walk.emptyReturns],
    ["requests the world received", kv(A.walk.requests)],
    ["requests carrying a query", A.walk.withQuery],
  ]));
  lines.push("");
  lines.push("Control with an assigned destination in the inputs of the run: " + kv(A.hiddenTask.outcomes) + "; recorded as walks: " + A.hiddenTask.reportedAsWalks + ". A program that waits for dispatch left " + A.waitForDispatch.departures + " times in " + A.waitForDispatch.wakeOpportunities + " opportunities.");
  lines.push("");
  const O = A.oneWalker;
  lines.push("### One walker, one memory");
  lines.push("");
  lines.push("The runs above build a new walker for every opportunity. Here one walker with one memory gets " + O.ticks + " opportunities in a row (seed " + O.seed + ", no interest plugin, nothing to talk to, nothing rebuilt between walks).");
  lines.push("");
  lines.push(rows(["", "count"], [
    ["wake opportunities", O.ticks],
    ["stayed in", O.stayedIn],
    ["left on its own", O.left],
    ["ends of those walks", kv(O.ends)],
    ["of which empty returns", O.emptyReturns],
    ["different sequences of places", O.distinctSequencesOfPlaces],
    ["different places seen", O.distinctPlaces + " in " + O.environments.length + " environments (" + O.environments.join(", ") + ")"],
    ["requests carrying a query", O.requestsCarryingAQuery],
  ]));
  lines.push("");
  lines.push(rows(["opportunities", "walks", "mean observations per walk", "places seen for the first time"], O.quarters.map((q, i) => [(i * O.ticks) / 4 + 1 + " to " + ((i + 1) * O.ticks) / 4, q.walks, q.meanObservationsPerWalk, q.placesSeenForTheFirstTime])));
  lines.push("");
  const q0 = O.quarters[0];
  const q3 = O.quarters[O.quarters.length - 1];
  lines.push("The same walker leaves again and again without being rebuilt. A place it has seen before counts as dull, and dull observations raise the chance to stop. In this run a walk had " + q0.meanObservationsPerWalk + " observations on average in the first quarter and " + q3.meanObservationsPerWalk + " in the last, and " + (O.distinctPlaces - q0.placesSeenForTheFirstTime) + " places were new to it after the first quarter. This is one seeded run in a static world. It shows nothing about interest over a long time or about a rhythm in real time: the wake opportunities come from the host, and the chance to leave at one is a fixed number in this implementation.");
  lines.push("");
  lines.push("## B. A local walk, not a redraw");
  lines.push("");
  lines.push("Same four places, same start A, same content, same budget. Only the links of A differ. Counts of the place reached by the first local move, " + B.runs + " runs per cell (50 for the first-link program).");
  lines.push("");
  const bRows = [];
  for (const [label, w] of Object.entries(B.worlds)) {
    bRows.push([label, "exact rule", kv(w.exact)]);
    bRows.push(["", "reference walker", kv(w.walker)]);
    bRows.push(["", "independent sampling of all places", kv(w.globalSampler)]);
    bRows.push(["", "always the first link", kv(w.fixedRank)]);
  }
  lines.push(rows(["world", "program", "next place"], bRows));
  lines.push("");
  lines.push("The walker's support follows the links. The sampler reaches the same places in both worlds.");
  lines.push("");
  lines.push("## C. Randomness that changes where it goes");
  lines.push("");
  lines.push("Two candidates, interest 1 for xb and 0 for xc, epsilon 1/5. Exact probabilities: " + kv(C.exact) + ".");
  lines.push("");
  lines.push(rows(["draw", "chosen"], C.controlledDraws.map((d) => [d.draw, d.chosen])));
  lines.push("");
  lines.push("Over " + C.walker.runs + " seeded runs the walker took: " + kv(C.walker.taken) + " (" + C.walker.shareOfLowPreference + "% to the place with no interest). A program that always takes the highest score took xc 0 times. Two relations to xb (links " + C.duplicateRelations.links.join(", ") + ") give the candidates " + C.duplicateRelations.candidates.join(", ") + " and the same probabilities: " + kv(C.duplicateRelations.exact) + ".");
  lines.push("");
  lines.push("No coverage is promised. With epsilon 1/10 and three candidates of which one has no interest, that one has probability " + C.noCoveragePromise.perDraw + " per draw; in 30 independent draws it is never taken with probability " + C.noCoveragePromise.neverInThirtyExact + " (observed " + C.noCoveragePromise.neverInThirtyObserved + " over " + C.noCoveragePromise.batches + " batches).");
  lines.push("");
  lines.push("## D. Selective interest (rule plugin, a script)");
  lines.push("");
  lines.push("One chain of places with fixed relations and costs. The walker reads a first sheet, then a second one whose text is varied. Same start, same budget and " + D.runs + " paired seeds in every cell; the third condition turns off nothing but the script's memory of what it read.");
  lines.push("");
  lines.push(rows(["condition", "text of the second sheet", "looks it wanted to give it (mean)", "question formed %", "local moves from it that went to the explaining place %", "posted the question %"], D.cells.map((c) => [c.condition, c.variant, c.meanLooksWanted, c.questionFormed, c.wentToExplanation, c.posted])));
  lines.push("");
  lines.push("The looks are a count the walker keeps of how long it wanted to stay; the place is read once, and no time passes. The script reacts to the contradiction and to nothing else, and only when it remembers the first sheet. A change of wording and added noise of the same length leave it unmoved. This shows the plumbing from observation to dwell, question, choice and speech. Whether a model shows selective interest has to be measured with a model.");
  lines.push("");
  lines.push("## E. Boundaries of what is visible");
  lines.push("");
  lines.push(rows(["place of the bench", "request", "visibility", "body", "conclusion about exits", "complete", "destinations"], E.table.map((t) => [t.place, t.request, t.visibility ?? "", t.body ?? "", t.conclusion ?? "", t.complete === null ? "" : t.complete, t.destinations ?? ""])));
  lines.push("");
  lines.push("The Python client gives the same answers for the same responses (`node scripts/interop.js`). " + E.walker.runs + " walks over the bench with one place answering 503: requests other than reads " + E.walker.posts + ", walks that knocked twice at a refused place " + E.walker.secondKnocks + ", walks that claimed there was no way on without a complete empty list " + E.walker.wrongNoExit + ". Refusals met: " + kv(E.walker.blocked) + ". Ends: " + kv(E.walker.stops) + ".");
  lines.push("");
  lines.push("## F. Interaction (rule plugin, a script)");
  lines.push("");
  lines.push("Start at the street print, same budget and same empty memory in every cell, " + F.runs + " seeds per cell. The engineer's report is linked from nowhere; only an answer can point to it. Percentages of runs.");
  lines.push("");
  lines.push(rows(["board", "what comes back", "question formed", "asked", "kept silent for lack of permission", "saw an answer", "looked at its thread again", "went to the report", "a second question formed", "asked a second one", "normal end", "mean reads", "messages the board received"],
    F.cells.map((c) => [c.permission, c.reply, pct(c.question, F.runs), pct(c.asked, F.runs), pct(c.silenced, F.runs), pct(c.answered, F.runs), pct(c.lookedAgain, F.runs), pct(c.visitedReport, F.runs), pct(c.secondQuestion, F.runs), pct(c.askedTwice, F.runs), pct(c.normal, F.runs), c.meanReads, c.postsReceived])));
  lines.push("");
  lines.push("The script carries one question at a time. Once a question was answered, refused or given up, the next one can form in the same walk; a question that was asked is not asked again. The world holds two such contradictions.");
  lines.push("");
  lines.push("## G. A public link and a later walker's path");
  lines.push("");
  lines.push("Two isolated copies of the world. In one of them one permitted relation is added: " + G.relation + ". It is planted by " + G.plantedBy + ". A walker with empty memory and no interest plugin then enters m3, " + G.copyWith.runs + " seeds per copy.");
  lines.push("");
  lines.push(rows(["copy", "places reachable from the entry", "report reachable", "walks that actually went there"], [
    ["without the link", G.copyWithout.reachablePlaces, G.copyWithout.reportReachable, G.copyWithout.walksThatVisitedReport],
    ["with the link", G.copyWith.reachablePlaces, G.copyWith.reportReachable, G.copyWith.walksThatVisitedReport],
    ["link withdrawn, new walker", G.afterRetraction.reachablePlaces, G.afterRetraction.reportReachable, G.afterRetraction.walksThatVisitedReport],
  ]));
  lines.push("");
  lines.push("Reachable and visited are reported apart. A walker that went there while the link existed still has the place in its own memory after the link is withdrawn: " + G.earlierVisitor.stillKnowsThePlace + ". This shows that a change in the environment changes where later walkers go. It does not show a walker contributing a link on its own; that has not been run.");
  lines.push("");
  lines.push("## Comparison programs");
  lines.push("");
  lines.push("Same corpus (m1, m2, m3), same start, same budget of " + cmp.budget + " reads, " + cmp.runs + " runs each.");
  lines.push("");
  lines.push(rows(["program", "left without an instruction", "distinct paths", "distinct places", "mean stops per run, repeats counted", "note"], cmp.programs.map((p) => [p.program, p.departuresWithoutInstruction, p.distinctPaths, p.distinctPlaces, p.meanTrailLength, p.note])));
  lines.push("");
  lines.push("Share of steps that went to a place the previous place linked to: " + kv(Object.fromEntries(Object.entries(cmp.stepsAlongALink).map(([k, v]) => [k, v + "%"]))) + ".");
  lines.push("");
  lines.push("## Totals over experiments A, D, E, F and G");
  lines.push("");
  lines.push(rows(["", "count"], [
    ["wake opportunities", result.totals.wakeOpportunities],
    ["of these, the decision to leave was the walker's (experiment A)", result.totals.decisionLeftToTheWalker.opportunities],
    ["self-initiated departures among those", result.totals.decisionLeftToTheWalker.departures],
    ["opportunities at which the experiment fixed the departure (D, E, F, G)", result.totals.departureFixedByTheExperiment],
    ["walks in all", result.totals.departures],
    ["normal ends", result.totals.normalEnds],
    ["failures", result.totals.failures],
    ["walks in which a question first formed on the way", result.totals.questions],
    ["messages sent by walkers", result.totals.posts],
    ["answers walkers saw", result.totals.repliesSeen],
    ["reads spent", result.totals.reads],
    ["messages received by environments", result.totals.postsReceived],
  ]));
  lines.push("");
  lines.push("A rate of self-initiated departure can only be read from the opportunities at which the decision was the walker's. Where an experiment sets the chance to leave to 1 in order to look at something else, the departure is part of the setup.");
  lines.push("");
  return lines.join("\n");
}

async function main() {
  const A = await experimentA();
  const B = await experimentB();
  const C = await experimentC();
  const D = await experimentD();
  const E = await experimentE();
  const F = await experimentF();
  const G = await experimentG();
  const cmp = await comparisons();
  const result = { generated: "node experiments/run.js", A, B, C, D, E, F, G, cmp, totals };
  const dir = path.join(root, "results", "experiments");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "experiments.json"), JSON.stringify(result, null, 2) + "\n");
  fs.writeFileSync(path.join(root, "docs", "experiments.md"), md(result));
  console.log("experiments written: results/experiments/experiments.json, docs/experiments.md");
  console.log("totals", JSON.stringify(totals));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
