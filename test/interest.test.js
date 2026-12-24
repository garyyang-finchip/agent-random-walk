// The interest plugin is replaceable. A walker runs with none, with the rule
// script, or with any program behind a command.
const { expect } = require("chai");
const path = require("path");
const L = require("../experiments/lib");
const external = require("../walker/interest/external");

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
