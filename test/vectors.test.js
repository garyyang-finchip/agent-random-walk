// Runs the review fixtures of round 2 as they were handed over, and the
// formal vectors derived from them (assets/erc-8584/vectors/arw-vectors.json).
const { expect } = require("chai");
const fs = require("fs");
const path = require("path");

const { Fraction } = require("../lib/fraction");
const { candidateSet, distribution, pick, distributionFloat, pickFloat } = require("../lib/select");
const rules = require("../lib/rules");
const refs = require("../lib/refs");
const { ArwClient, decodeResolve, expandPlaceTemplate, normalizeEnv, envKey, concludeExits } = require("../clients/js/arw-client");

const root = path.join(__dirname, "..");
const r2 = JSON.parse(fs.readFileSync(path.join(root, "test/fixtures/ARW-R2-Vectors.json"), "utf8"));
const formal = JSON.parse(fs.readFileSync(path.join(root, "assets/erc-8584/vectors/arw-vectors.json"), "utf8"));

function selection(links, excluded, interest, epsilon, draws) {
  const cs = candidateSet(links, excluded);
  const dist = distribution(cs.candidates, { epsilon, interest });
  const table = {};
  for (const d of dist) table[d.key] = d.p.toString();
  return { candidates: cs.candidates, distribution: table, chosen: draws.map((u) => pick(dist, u)), dist };
}

describe("review fixtures of round 2 (39 cases, original field names)", function () {
  it("has 39 cases", function () {
    expect(r2.cases.length).to.equal(39);
  });

  for (const c of r2.cases) {
    it(c.id + " " + c.rule, function () {
      const i = c.input;
      const x = c.expected;
      if (c.rule === "start") {
        expect(rules.classifyWake({ assignedObjectives: i.instructions, budgetRemaining: i.remaining, decision: i.decide })).to.equal(x.state);
      } else if (c.rule === "end") {
        const e = rules.classifyEnd(i);
        if (x.state === "NORMAL_EMPTY_RETURN") expect(e).to.deep.equal({ end: "ENDED_BY_CHOICE", normal: true, emptyReturn: true });
        else if (x.state === "ENTRY_FAILURE") expect(e).to.deep.equal({ end: "ENTRY_FAILURE", normal: false, emptyReturn: false });
        else throw new Error("unexpected state " + x.state);
      } else if (c.rule === "local") {
        const s = selection(i.edges, i.exclude, i.interest, i.epsilon, i.draws);
        expect(s.distribution).to.deep.equal(x.distribution);
        expect(s.chosen).to.deep.equal(x.chosen);
        // a destination outside the links is never a candidate, whatever else exists
        for (const k of s.candidates) expect(i.edges).to.include(k);
      } else if (c.rule === "view") {
        let pages;
        if (i.coverage === "page") {
          pages = i.viewIds.map((id, n) => ({
            view: { id, coverage: "page", fromStart: n === 0 ? i.fromStart : false, next: n < i.viewIds.length - 1 || i.hasNext ? "next" : null },
            links: n === 0 ? i.links : [],
          }));
        } else pages = [{ view: { id: "v1", coverage: i.coverage }, links: i.links }];
        expect(rules.concludeExits(pages).conclusion).to.equal(x.conclusion);
      } else if (c.rule === "cross") {
        const input = { resolverStatus: 1, descriptor: "valid", place: "OK" };
        if (i.reply === "admission_required") input.place = "ADMISSION_REQUIRED";
        if (i.reply === "unavailable") input.place = "UNAVAILABLE";
        if (i.reply === "not_found") input.place = "NOT_FOUND";
        if (i.reply === "descriptor_mismatch") input.descriptor = "mismatch";
        if (i.reply === "retired") input.resolverStatus = 3;
        const o = rules.crossOutcome(input);
        const state = {
          OK: "OPEN_EXACT_PLACE",
          ADMISSION_REQUIRED: "NO_AUTO_APPLY",
          UNAVAILABLE: "TEMPORARY_FAILURE",
          INVALID_DESCRIPTION: "INVALID_DESCRIPTION",
          RETIRED: "RETIRED",
          NOT_FOUND: "NOT_FOUND",
        }[o.request];
        expect(state).to.equal(x.state);
        expect(o.carriedPermissions).to.equal(x.inheritPermission);
        expect(o.autoApplied).to.equal(false);
        expect(o.fellBackToEntry).to.equal(false);
        expect(i.target.split("/")[0]).to.equal(x.resolve);
      } else if (c.rule === "action") {
        expect(
          rules.eligible({ action: i.request, grants: i.allow, localAuthorization: i.localAllows, sourceExport: i.sourceExport === "allowed" ? "allowed" : i.sourceExport })
        ).to.equal(x.eligible);
      } else if (c.rule === "reachability") {
        expect(rules.reachable(i.start, { [i.start]: i.before })).to.deep.equal(x.before);
        expect(rules.reachable(i.start, { [i.start]: i.after })).to.deep.equal(x.after);
      } else {
        throw new Error("unknown rule " + c.rule);
      }
    });
  }
});

describe("formal vectors (" + formal.cases.length + " cases, fields of the specification)", function () {
  it("carries over every review fixture under the same identifier", function () {
    const ids = new Set(formal.cases.map((c) => c.id));
    for (const c of r2.cases) expect(ids.has(c.id), c.id).to.equal(true);
  });

  for (const c of formal.cases) {
    it(c.id + " " + c.rule, async function () {
      const i = c.input;
      const x = c.expected;
      switch (c.rule) {
        case "wake":
          expect(rules.classifyWake(i)).to.equal(x.outcome);
          break;
        case "end":
          expect(rules.classifyEnd(i)).to.deep.equal(x);
          break;
        case "entry-batch": {
          // completeness is judged as for a list of exits
          const complete = rules.concludeExits(i.pages.map((p) => ({ view: p.view, links: [] }))).complete;
          const places = [...new Set(i.pages.flatMap((p) => p.places.map((r) => r.localId)))];
          const r = rules.entryOutcome({ complete, places, excluded: i.excluded });
          const end = r.stop === null ? null : rules.classifyEnd({ opened: true, observations: 0, discovery: false, contact: false, reward: 0, stop: r.stop }).end;
          expect({ complete, offered: places.length, outcome: r.outcome, end }).to.deep.equal(x);
          break;
        }
        case "local-selection": {
          const s = selection(i.links, i.excluded, i.interest, i.epsilon, i.draws);
          expect(s.candidates).to.deep.equal(x.candidates);
          expect(s.distribution).to.deep.equal(x.distribution);
          expect(s.chosen).to.deep.equal(x.chosen);
          // probabilities sum to one, and every candidate keeps a positive share
          if (s.dist.length) {
            expect(s.dist.reduce((a, d) => a.add(d.p), Fraction.ZERO).eq(Fraction.ONE)).to.equal(true);
            for (const d of s.dist) expect(Fraction.ZERO.lt(d.p), d.key).to.equal(true);
          }
          // the floating point rule used by running walkers agrees
          const weights = {};
          for (const [k, v] of Object.entries(i.interest)) weights[k] = Fraction.of(v).toNumber();
          const fd = distributionFloat(s.candidates, Fraction.of(i.epsilon).toNumber(), weights);
          fd.forEach((d, n) => expect(Math.abs(d.p - s.dist[n].p.toNumber())).to.be.lessThan(1e-12));
          i.draws.forEach((u, n) => {
            const uf = Fraction.of(u).toNumber();
            // skip draws that sit exactly on a bin edge, where rounding may differ
            let acc = Fraction.ZERO;
            const onEdge = s.dist.some((d) => ((acc = acc.add(d.p)), acc.eq(Fraction.of(u))));
            if (!onEdge) expect(pickFloat(fd, uf)).to.equal(x.chosen[n]);
          });
          break;
        }
        case "exit-view": {
          const a = rules.concludeExits(i.pages);
          expect(a.conclusion).to.equal(x.conclusion);
          expect(a.complete).to.equal(x.complete);
          // the copy of the rule inside the JavaScript client agrees
          const pages = i.pages.map((p) => ({
            view: { id: p.view.id, coverage: p.view.coverage, fromStart: p.view.fromStart === true, next: p.view.next || null },
            links: p.links,
          }));
          const b = concludeExits(pages);
          expect(b.conclusion).to.equal(x.conclusion);
          expect(b.complete).to.equal(x.complete);
          break;
        }
        case "cross-environment": {
          const o = rules.crossOutcome(i);
          expect(i.to.env).to.equal(x.resolved);
          expect(o.request).to.equal(x.request);
          expect(o.arrived).to.equal(x.arrived);
          expect(o.carriedPermissions).to.equal(x.carriedPermissions);
          expect(o.autoApplied).to.equal(x.autoApplied);
          expect(o.fellBackToEntry).to.equal(x.fellBackToEntry);
          break;
        }
        case "action":
          expect(rules.eligible(i)).to.equal(x.eligible);
          break;
        case "reachability":
          expect(rules.reachable(i.start, i.before)).to.deep.equal(x.before);
          expect(rules.reachable(i.start, i.after)).to.deep.equal(x.after);
          break;
        case "abi":
          if (x.error) expect(() => decodeResolve(i.returnData)).to.throw();
          else expect(decodeResolve(i.returnData)).to.deep.equal(x);
          break;
        case "reference":
          if ("normalized" in x) {
            expect(normalizeEnv(i.a)).to.deep.equal(x.normalized);
            expect(refs.normalizeEnv(i.a)).to.deep.equal(x.normalized);
          } else {
            expect(envKey(normalizeEnv(i.a)) === envKey(normalizeEnv(i.b))).to.equal(x.same);
            expect(refs.sameEnv(refs.normalizeEnv(i.a), refs.normalizeEnv(i.b))).to.equal(x.same);
          }
          break;
        case "place-template":
          expect(expandPlaceTemplate(i.template, i.localId)).to.equal(x.url);
          break;
        case "descriptor": {
          const client = new ArwClient({ resolveFn: async () => i.resolver, fetchFn: async () => ({ status: 500, bytes: Buffer.alloc(0) }) });
          const d = await client.describe(i.environment);
          expect(d.request).to.equal(x.request);
          expect(d.detail).to.equal(x.detail);
          break;
        }
        default:
          throw new Error("unknown rule " + c.rule);
      }
    });
  }
});
