// The interest plugin is replaceable. A walker runs with none, with the rule
// script, or with any program behind a command.
const { expect } = require("chai");
const path = require("path");
const L = require("../experiments/lib");
const external = require("../walker/interest/external");
const rule = require("../walker/interest/rule");

const command = "node " + JSON.stringify(path.join(__dirname, "..", "examples", "interest-command.js"));
const LOCAL_ONLY = { goProbability: 1, stay: 0, back: 0, reenter: 0, stopBase: 0, stopPerDullStep: 0 };

function world(s) {
  const at = L.microWorld(
    s,
    { xa: ["xb"], xb: ["xa", "xboard"], xboard: ["xb"] },
    { xa: "Grid Z9: Alpha Lane\n", xb: "Grid Z9: Beta Lane\n", xboard: "Board\n" }
  );
  const p = s.host.place("m4", "xb");
  p.interaction = [{ action: "post", at: { localId: "xboard" } }];
  s.host.putPlace("m4", "xb", p);
  s.host.setGrants("m4", "xboard", ["read", "post"]);
  const m = L.newMemory();
  m.saved.push(at("xa"));
  return m;
}

describe("interest plugins", function () {
  it("walks with no plugin at all", async function () {
    const s = L.setup();
    const memory = world(s);
    const r = await L.makeWalker(s, { seed: 1, entries: [], memory, policy: { ...LOCAL_ONLY, budget: 4, allowActions: ["read", "post"] } }).run();
    expect(r.observations).to.equal(4);
    expect(r.question).to.equal(null);
    expect(r.spoke).to.equal(0);
  });

  it("walks with a program behind a command, which may raise a question and ask it", async function () {
    this.timeout(60000);
    const s = L.setup();
    const memory = world(s);
    const plugin = external(command);
    const r = await L.makeWalker(s, { seed: 1, entries: [], memory, interest: plugin, policy: { ...LOCAL_ONLY, budget: 4, allowActions: ["read", "post"] } }).run();
    expect(plugin.failures()).to.equal(0);
    expect(r.question).to.include("Grid Z9");
    expect(r.firstQuestionAt.observation).to.equal(2);
    expect(r.spoke).to.equal(1);
    expect(s.host.posts.length).to.equal(1);
    // the walker's own authorization still decides
    const s2 = L.setup();
    const m2 = world(s2);
    const r2 = await L.makeWalker(s2, { seed: 1, entries: [], memory: m2, interest: external(command), policy: { ...LOCAL_ONLY, budget: 4, allowActions: ["read"] } }).run();
    expect(r2.spoke).to.equal(0);
    expect(s2.host.posts.length).to.equal(0);
  });

  it("goes on as if it had no plugin when the command fails", async function () {
    this.timeout(60000);
    const s = L.setup();
    const memory = world(s);
    const plugin = external("node -e \"process.exit(3)\"");
    const r = await L.makeWalker(s, { seed: 1, entries: [], memory, interest: plugin, policy: { ...LOCAL_ONLY, budget: 3 } }).run();
    expect(plugin.failures()).to.be.greaterThan(0);
    expect(r.observations).to.equal(3);
    expect(r.end.normal).to.equal(true);
  });

  describe("with a model endpoint behind the command (example adapter, mock endpoint)", function () {
    const { spawn, spawnSync } = require("child_process");
    const adapter = path.join(__dirname, "..", "examples", "interest-chat-endpoint.js");
    let mock;
    let port;
    const saved = {};
    const VARS = ["ARW_CHAT_URL", "ARW_CHAT_KEY", "ARW_CHAT_MODEL", "ARW_CHAT_TEMPERATURE", "ARW_CHAT_LOG"];

    before(async function () {
      // The mock runs in a process of its own: the plugin calls its command
      // synchronously, so this process cannot answer HTTP meanwhile.
      mock = spawn("node", [path.join(__dirname, "fixtures", "mock-chat-endpoint.js")], { stdio: ["ignore", "pipe", "inherit"] });
      port = await new Promise((resolve) => mock.stdout.once("data", (d) => resolve(Number(String(d).trim()))));
      for (const v of VARS) saved[v] = process.env[v];
    });
    after(function () {
      mock.kill();
      for (const v of VARS) {
        if (saved[v] === undefined) delete process.env[v];
        else process.env[v] = saved[v];
      }
    });

    const call = (urlPath, input, key = "test-key") =>
      spawnSync("node", [adapter], {
        input: JSON.stringify(input),
        encoding: "utf8",
        env: { ...process.env, ARW_CHAT_URL: "http://127.0.0.1:" + port + urlPath, ARW_CHAT_KEY: key, ARW_CHAT_MODEL: "mock-1", ARW_CHAT_LOG: "" },
      });
    const env = { chainId: "1", resolver: "0x" + "11".repeat(20), environmentId: "0x" + "00".repeat(31) + "01" };
    const keyB = "1:0x" + "11".repeat(20) + ":0x" + "00".repeat(31) + "01:xb";
    const input = (localId, note) => ({
      arwInterest: "1",
      place: { env, localId },
      observation: { visibility: "full", summary: "Place " + localId, content: [{ mediaType: "text/plain", data: "Grid Z9: Alpha Lane\n" }] },
      exits: [{ key: keyB, rel: "related" }],
      interaction: [{ action: "post" }],
      memory: { recent: [], visited: 0, note },
    });

    it("tells the model what was seen, maps its exit ids back, and keeps a short memory", function () {
      this.timeout(60000);
      const first = call("/", input("xa", null));
      expect(first.status, first.stderr).to.equal(0);
      const a = JSON.parse(first.stdout);
      expect(a.weights).to.deep.equal({ [keyB]: 5 }); // the unknown id e99 is dropped
      expect(a.dwell).to.equal(1);
      expect(a.question).to.equal(undefined);
      const note = JSON.parse(a.note);
      expect(note.own).to.equal("was at xa after 0 places; model mock-1");
      expect(note.seen).to.deep.equal([{ place: "xa", saw: "Place xa\nGrid Z9: Alpha Lane" }]);
      const second = call("/", input("xb", a.note));
      const b = JSON.parse(second.stdout);
      expect(b.question).to.equal("What links xa and xb?");
      expect(JSON.parse(b.note).seen.map((x) => x.place)).to.deep.equal(["xa", "xb"]);
    });

    it("accepts an empty answer and fails cleanly on prose, on an error and on a refused key", function () {
      this.timeout(60000);
      const empty = call("/empty", input("xa", null));
      expect(empty.status).to.equal(0);
      expect(Object.keys(JSON.parse(empty.stdout))).to.deep.equal(["note"]);
      expect(call("/prose", input("xa", null)).status).to.not.equal(0);
      expect(call("/fail", input("xa", null)).status).to.not.equal(0);
      const refused = call("/", input("xa", null), "wrong-key");
      expect(refused.status).to.not.equal(0);
      expect(refused.stdout + refused.stderr).to.not.include("wrong-key");
    });

    it("walks with it, and still walks when the endpoint is down", async function () {
      this.timeout(120000);
      process.env.ARW_CHAT_URL = "http://127.0.0.1:" + port + "/";
      process.env.ARW_CHAT_KEY = "test-key";
      process.env.ARW_CHAT_MODEL = "mock-1";
      delete process.env.ARW_CHAT_TEMPERATURE;
      delete process.env.ARW_CHAT_LOG;
      const s = L.setup();
      const memory = world(s);
      const plugin = external("node " + JSON.stringify(adapter));
      const r = await L.makeWalker(s, { seed: 1, entries: [], memory, interest: plugin, policy: { ...LOCAL_ONLY, budget: 3 } }).run();
      expect(plugin.failures()).to.equal(0);
      expect(r.observations).to.equal(3);
      expect(r.firstQuestionAt.observation).to.equal(2);
      expect(r.spoke).to.equal(0); // the mock never asks to speak

      process.env.ARW_CHAT_URL = "http://127.0.0.1:" + port + "/fail";
      const s2 = L.setup();
      const m2 = world(s2);
      const down = external("node " + JSON.stringify(adapter));
      const r2 = await L.makeWalker(s2, { seed: 1, entries: [], memory: m2, interest: down, policy: { ...LOCAL_ONLY, budget: 3 } }).run();
      expect(down.failures()).to.equal(3);
      expect(r2.observations).to.equal(3);
      expect(r2.question).to.equal(null);
      expect(r2.end.normal).to.equal(true);
    });
  });

  describe("the rule plugin over many questions", function () {
    const env = { chainId: "1", resolver: "0x" + "11".repeat(20), environmentId: "0x" + "00".repeat(31) + "01" };
    const at = (localId) => ({ env, localId });
    const key = (localId) => L.placeKey(at(localId));
    const look = (plugin, memory, localId, text, links = []) =>
      plugin.observe({
        place: at(localId),
        observation: { visibility: "full", summary: "Place " + localId, content: [{ mediaType: "text/plain", data: text }] },
        exits: { links },
        memory,
        firstVisit: !memory.visits[key(localId)],
      });
    const board = [{ action: "post", at: at("board") }];
    const fresh = () => ({ plugin: rule(), memory: L.newMemory() });
    const filed = (memory) => memory.plugin.rule.filed.map((f) => f.key + " " + f.status);

    it("files an answered question and forms the next one", function () {
      const { plugin, memory } = fresh();
      look(plugin, memory, "a", "Grid Z1: Alpha\n");
      const first = look(plugin, memory, "b", "Grid Z1: Beta\n");
      expect(first.question).to.include("Grid Z1");
      expect(plugin.speak({ interaction: board, memory }).text).to.equal(first.question);
      plugin.spoke({ memory, thread: at("thread-1") });
      expect(plugin.speak({ interaction: board, memory })).to.equal(null); // asked once

      // while the question is out, a new contradiction is a surprise and no second question
      look(plugin, memory, "c", "Grid Z2: Gamma\n");
      const meanwhile = look(plugin, memory, "d", "Grid Z2: Delta\n");
      expect(meanwhile.surprise).to.equal(true);
      expect(meanwhile.question).to.equal(null);

      // the answer arrives and brings a link
      const lead = { rel: "related", to: at("report"), origin: "contributed", state: "active" };
      const answer = look(plugin, memory, "thread-1", "Thread\nReply: see the report\n", [lead]);
      expect(answer.replySeen).to.equal(true);
      expect(filed(memory)).to.deep.equal(["Grid Z1 answered"]);
      expect(memory.plugin.rule.question).to.equal(null);
      expect(plugin.mood({ memory }).stop).to.equal(0);

      // now the next question can form, and it is a new one
      const second = look(plugin, memory, "e", "Grid Z2: Epsilon\n");
      expect(second.question).to.include("Grid Z2");
      // the answered one is not formed again, however often the contradiction is seen
      const again = look(plugin, memory, "f", "Grid Z1: Zeta\n");
      expect(again.surprise).to.equal(true);
      expect(again.question).to.equal(null);
    });

    it("weighs a link an answer brought until it was followed, and nothing of a closed question after that", function () {
      const { plugin, memory } = fresh();
      look(plugin, memory, "a", "Grid Z1: Alpha\n");
      look(plugin, memory, "b", "Grid Z1: Beta\n");
      plugin.spoke({ memory, thread: at("thread-1") });
      const links = [
        { rel: "related", to: at("report"), origin: "contributed", state: "active" },
        { rel: "replies", to: at("board"), origin: "environment", state: "active" },
      ];
      const candidates = [key("board"), key("report")];
      memory.visits[key("board")] = 1;
      // open question: a relation that tends to explain weighs double
      expect(plugin.weigh({ candidates, links, memory })).to.deep.equal({ [key("board")]: 2, [key("report")]: 4 });
      look(plugin, memory, "thread-1", "Thread\nReply: see the report\n", links);
      // answered: only the lead is still favoured (new place 2, lead 5)
      expect(plugin.weigh({ candidates, links, memory })).to.deep.equal({ [key("board")]: 1, [key("report")]: 10 });
      memory.visits[key("report")] = 1;
      look(plugin, memory, "report", "The report\n");
      expect(plugin.weigh({ candidates, links, memory })).to.deep.equal({ [key("board")]: 1, [key("report")]: 1 });
    });

    it("does not follow up a refusal, gives up after silence, and still knows a late answer", function () {
      const { plugin, memory } = fresh();
      look(plugin, memory, "a", "Grid Z1: Alpha\n");
      look(plugin, memory, "b", "Grid Z1: Beta\n");
      plugin.refused({ memory });
      expect(filed(memory)).to.deep.equal(["Grid Z1 refused"]);
      expect(plugin.speak({ interaction: board, memory })).to.equal(null);
      expect(look(plugin, memory, "c", "Grid Z1: Gamma\n").question).to.equal(null);

      look(plugin, memory, "d", "Grid Z2: Delta\n");
      expect(look(plugin, memory, "e", "Grid Z2: Epsilon\n").question).to.include("Grid Z2");
      plugin.spoke({ memory, thread: at("thread-2") });
      look(plugin, memory, "thread-2", "Thread\n");
      plugin.expired({ memory, thread: at("thread-2") });
      expect(filed(memory)).to.deep.equal(["Grid Z1 refused", "Grid Z2 expired"]);

      // a question that was never asked stays over the end of a walk, and gives way to a newer one
      look(plugin, memory, "f", "Grid Z3: Zeta\n");
      expect(look(plugin, memory, "g", "Grid Z3: Eta\n").question).to.include("Grid Z3");
      plugin.ended({ memory });
      expect(memory.plugin.rule.question.key).to.equal("Grid Z3");
      look(plugin, memory, "h", "Grid Z4: Theta\n");
      expect(look(plugin, memory, "i", "Grid Z4: Iota\n").question).to.include("Grid Z4");
      expect(filed(memory)).to.deep.equal(["Grid Z1 refused", "Grid Z2 expired", "Grid Z3 set-aside"]);

      // one that is out when the walk ends is given up
      plugin.spoke({ memory, thread: at("thread-4") });
      plugin.ended({ memory });
      expect(filed(memory).slice(-1)).to.deep.equal(["Grid Z4 expired"]);

      // the answer to the second question turns up after the walker had let it go
      const late = look(plugin, memory, "thread-2", "Thread\nReply: here you are\n");
      expect(late.replySeen).to.equal(true);
      expect(filed(memory)[1]).to.equal("Grid Z2 answered");
    });

    it("keeps the first of two contradictions met at one place, and comes to the other later", function () {
      const { plugin, memory } = fresh();
      look(plugin, memory, "a", "Grid Z1: Alpha\nGrid Z2: Gamma\n");
      const both = look(plugin, memory, "b", "Grid Z1: Beta\nGrid Z2: Delta\n");
      expect(both.question).to.include("Grid Z1");
      expect(memory.plugin.rule.question.key).to.equal("Grid Z1");
      expect(filed(memory)).to.deep.equal([]);
      plugin.spoke({ memory, thread: at("thread-1") });
      look(plugin, memory, "thread-1", "Thread\nReply: an answer\n");
      const later = look(plugin, memory, "c", "Grid Z1: Beta\nGrid Z2: Delta\n");
      expect(later.question).to.include("Grid Z2");
    });

    it("forgets nothing it read but compares nothing when its memory of facts is off", function () {
      const plugin = rule({ remember: 0 });
      const memory = L.newMemory();
      look(plugin, memory, "a", "Grid Z1: Alpha\n");
      const b = look(plugin, memory, "b", "Grid Z1: Beta\n");
      expect(b.surprise).to.equal(false);
      expect(b.question).to.equal(null);
    });

    it("lets one walker ask a second question after the first was answered", async function () {
      // First a walk in the demonstration world in which a question is asked
      // and answered; then, with the same walker and the same memory, two
      // sheets that contradict each other on another matter.
      let seed = 0;
      let s;
      let w;
      let first;
      do {
        seed += 1;
        s = L.setup({ responder: L.REPLY_WITH_SOURCE });
        w = L.makeWalker(s, { seed, interest: rule(), policy: { goProbability: 1, budget: 30, allowActions: ["read", "post"] } });
        first = await w.run();
      } while (!(first.spoke && first.repliesSeen) && seed < 300);
      expect(first.spoke, "no seed up to 300 asked and was answered").to.be.greaterThan(0);
      expect(first.repliesSeen).to.be.greaterThan(0);

      const sheet = L.microWorld(s, { west: ["east"], east: [] }, { west: "Grid Z9: Alpha Lane\n", east: "Grid Z9: Beta Lane\n" });
      w.memory.saved = [sheet("west")];
      w.memory.lastPlace = null;
      w.entries = [];
      Object.assign(w.policy, { ...LOCAL_ONLY, budget: 3, allowActions: ["read"] });
      w.rng = require("../walker/rng").seeded(44);
      const second = await w.run();
      expect(second.trail.map(L.short)).to.deep.equal(["west", "east"]);
      expect(second.question).to.include("Grid Z9");
      expect(second.questions.length).to.equal(1);
    });
  });

  it("passes no objective to the command", async function () {
    this.timeout(60000);
    const fs = require("fs");
    const os = require("os");
    const dump = path.join(os.tmpdir(), "arw-interest-input-" + process.pid + ".json");
    const spy = "node -e " + JSON.stringify("let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{require('fs').writeFileSync(" + JSON.stringify(dump) + ",d);console.log('{}')})");
    const s = L.setup();
    const memory = world(s);
    await L.makeWalker(s, { seed: 1, entries: [], memory, interest: external(spy), policy: { ...LOCAL_ONLY, budget: 1 } }).run();
    const input = JSON.parse(fs.readFileSync(dump, "utf8"));
    fs.unlinkSync(dump);
    expect(Object.keys(input).sort()).to.deep.equal(["arwInterest", "exits", "interaction", "memory", "observation", "place"]);
    expect(JSON.stringify(input)).to.not.match(/objective|instruction|goal|reward|task/i);
  });
});
