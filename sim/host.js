"use strict";
// A host for the demonstration world. It serves the static documents of the
// environments from memory, optionally over HTTP on a loopback port, and adds
// what a static host cannot show: temporary failures, changing permissions and
// a notice board that accepts a question and may answer it.
//
// The notice board ("talk") and the permission question ("grants") are part of
// this simulation only. Agent Random Walk does not define how messages are
// exchanged or how permissions are granted.

const http = require("http");
const { buildWorld, materialize, placeDocument, serialize } = require("./world");

const ADDR_R1 = "0x1111111111111111111111111111111111111111";
const ADDR_R2 = "0x2222222222222222222222222222222222222222";

class SimHost {
  // config: { chainId, r1, r2, bases: { m1, m2, m3, m4 } }
  // opts.responder: ({ env, at, text, thread }) => null | { text, links: [{ rel, to }], delay }
  constructor(config, opts = {}) {
    this.world = buildWorld(config);
    const m = materialize(this.world);
    this.files = m.files;
    this.manifest = m.manifest;
    this.log = [];
    this.forced = new Map();
    this.grants = new Map();
    this.clock = 0;
    this.pending = [];
    this.posts = [];
    this.threadSeq = 0;
    this.responder = opts.responder || null;
    this.server = null;
    this.setGrants("m2", "board-placenames", ["read", "post"]);
    this.setGrants("m2", "thread-lantern-row", ["read", "reply"]);
    for (const name of Object.keys(this.world.env)) {
      for (const localId of Object.keys(this.world.places[name])) this._publish(name, localId);
    }
  }

  // A host that only lives in memory. Use host.fetch as the client's fetchFn.
  static inMemory(opts = {}) {
    const root = "https://sim.invalid";
    return new SimHost(
      {
        chainId: opts.chainId || 31337,
        r1: opts.r1 || ADDR_R1,
        r2: opts.r2 || ADDR_R2,
        bases: { m1: root + "/m1", m2: root + "/m2", m3: root + "/m3", m4: root + "/m4" },
      },
      opts
    );
  }

  // A host that also answers HTTP on 127.0.0.1.
  static async listening(opts = {}) {
    const server = http.createServer();
    await new Promise((resolve) => server.listen(opts.port || 0, "127.0.0.1", resolve));
    const root = "http://127.0.0.1:" + server.address().port;
    const host = new SimHost(
      {
        chainId: opts.chainId || 31337,
        r1: opts.r1 || ADDR_R1,
        r2: opts.r2 || ADDR_R2,
        bases: { m1: root + "/m1", m2: root + "/m2", m3: root + "/m3", m4: root + "/m4" },
      },
      opts
    );
    host.server = server;
    host.root = root;
    server.on("request", (req, res) => {
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", async () => {
        const out = await host.fetch(root + req.url, { method: req.method, headers: req.headers, body: Buffer.concat(chunks) });
        res.writeHead(out.status, { "content-type": "application/json" });
        res.end(out.bytes);
      });
    });
    return host;
  }

  async close() {
    if (this.server) await new Promise((resolve) => this.server.close(resolve));
  }

  // The onchain entries this world expects, as a resolver would return them.
  resolverTable() {
    const table = {};
    for (const [name, m] of Object.entries(this.manifest)) {
      table[m.env.chainId + ":" + m.env.resolver + ":" + m.env.environmentId] = {
        name,
        status: 1,
        version: "1",
        descriptorDigest: m.descriptorDigest,
        descriptorURI: m.descriptorURI,
      };
    }
    return table;
  }

  // A resolveFn for clients that skip JSON-RPC in local runs.
  resolveFn() {
    const table = this.resolverTable();
    return async (env) => {
      const e = table[env.chainId + ":" + env.resolver + ":" + env.environmentId];
      return e || { status: 0, version: "0", descriptorDigest: "0x" + "00".repeat(32), descriptorURI: "" };
    };
  }

  envName(env) {
    for (const [name, e] of Object.entries(this.world.env)) {
      if (e.chainId === env.chainId && e.resolver === env.resolver && e.environmentId === env.environmentId) return name;
    }
    return null;
  }

  place(name, localId) {
    return this.world.places[name][localId];
  }

  setGrants(name, localId, allow) {
    this.grants.set(name + ":" + localId, allow.slice());
  }

  grantsOf(name, localId) {
    return this.grants.get(name + ":" + localId) || ["read"];
  }

  // Makes a URL answer with an HTTP status instead of its document.
  force(url, status) {
    if (status === null || status === undefined) this.forced.delete(url);
    else this.forced.set(url, status);
  }

  urlOfPlace(name, localId) {
    return this.world.bases[name] + "/place/" + localId + ".json";
  }

  _publish(name, localId) {
    const p = this.world.places[name][localId];
    const doc = placeDocument(this.world.env[name], localId, p);
    if (doc.interaction) {
      doc.interaction = doc.interaction.map((h) => ({
        ...h,
        ask: this.world.bases[name] + "/grants?place=" + encodeURIComponent(h.at.localId),
      }));
    }
    this.files.set(this.urlOfPlace(name, localId), serialize(doc));
  }

  // Adds or replaces a place and publishes it.
  putPlace(name, localId, place) {
    this.world.places[name][localId] = place;
    this._publish(name, localId);
  }

  // Adds a link to the exits of a place. Returns the link.
  addLink(name, localId, link) {
    const p = this.world.places[name][localId];
    p.exits.links.push(link);
    p.version = String(Number(p.version || "1") + 1);
    this._publish(name, localId);
    return link;
  }

  removeLink(name, localId, predicate) {
    const p = this.world.places[name][localId];
    p.exits.links = p.exits.links.filter((l) => !predicate(l));
    p.version = String(Number(p.version || "1") + 1);
    this._publish(name, localId);
  }

  // Advances the clock of the simulation and delivers answers that are due.
  tick(n = 1) {
    this.clock += n;
    const due = this.pending.filter((r) => r.visibleAt <= this.clock);
    this.pending = this.pending.filter((r) => r.visibleAt > this.clock);
    for (const r of due) this._deliver(r);
  }

  _deliver(r) {
    const p = this.world.places[r.env][r.thread];
    p.observation.content[0].data += "Reply: " + r.text + "\n";
    p.observation.summary += " One reply.";
    for (const l of r.links || []) {
      const i = l.to.indexOf(":");
      const to = i < 0 ? { localId: l.to } : { env: this.world.env[l.to.slice(0, i)], localId: l.to.slice(i + 1) };
      if (i >= 0 && l.to.slice(0, i) === r.env) delete to.env;
      p.exits.links.push({ rel: l.rel, to, origin: "contributed", by: "responder" });
    }
    p.version = String(Number(p.version || "1") + 1);
    this._publish(r.env, r.thread);
    const post = this.posts.find((x) => x.thread === r.thread);
    if (post) post.answered = true;
  }

  _talk(name, body) {
    let msg;
    try {
      msg = JSON.parse(body.toString("utf8"));
    } catch (e) {
      return { status: 400, json: { accepted: false, reason: "not-json" } };
    }
    const { action, at, text } = msg;
    const target = this.world.places[name][at];
    if (!target || typeof text !== "string" || text.length === 0 || text.length > 2000) {
      return { status: 400, json: { accepted: false, reason: "invalid" } };
    }
    if (!this.grantsOf(name, at).includes(action)) return { status: 403, json: { accepted: false, reason: "not-permitted" } };
    if (action === "post") {
      const thread = "thread-q" + ++this.threadSeq;
      const short = text.length > 90 ? text.slice(0, 87) + "..." : text;
      this.world.places[name][thread] = {
        observation: {
          visibility: "full",
          summary: "Thread: " + short,
          content: [{ mediaType: "text/plain", data: "Question: " + text + "\n" }],
        },
        exits: { view: { id: "v1", coverage: "complete" }, links: [{ rel: "up", to: { localId: at } }] },
        interaction: [{ action: "reply", at: { localId: thread } }],
      };
      this.setGrants(name, thread, ["read", "reply"]);
      this._publish(name, thread);
      this.addLink(name, at, { rel: "item", to: { localId: thread }, origin: "contributed", by: "visitor" });
      const post = { env: name, at, thread, text, clock: this.clock, answered: false };
      this.posts.push(post);
      if (this.responder) {
        const r = this.responder({ env: name, at, text, thread });
        if (r) this.pending.push({ env: name, thread, text: r.text, links: r.links || [], visibleAt: this.clock + (r.delay || 1) });
      }
      return { status: 200, json: { accepted: true, thread: { localId: thread } } };
    }
    if (action === "reply") {
      target.observation.content[0].data += "Reply: " + text + "\n";
      target.version = String(Number(target.version || "1") + 1);
      this._publish(name, at);
      this.posts.push({ env: name, at, thread: at, text, clock: this.clock, answered: false, reply: true });
      return { status: 200, json: { accepted: true, thread: { localId: at } } };
    }
    return { status: 400, json: { accepted: false, reason: "unknown-action" } };
  }

  // The fetch function of the host: (url, { method, headers, body }) -> { status, bytes }
  async fetch(url, opts = {}) {
    const method = (opts.method || "GET").toUpperCase();
    const headers = {};
    for (const [k, v] of Object.entries(opts.headers || {})) headers[k.toLowerCase()] = v;
    this.log.push({ url, method, headers, clock: this.clock });
    if (this.forced.has(url)) return { status: this.forced.get(url), bytes: Buffer.alloc(0) };
    const json = (status, obj) => ({ status, bytes: Buffer.from(JSON.stringify(obj), "utf8") });
    for (const [name, base] of Object.entries(this.world.bases)) {
      if (url === base + "/talk" && method === "POST") {
        const r = this._talk(name, Buffer.isBuffer(opts.body) ? opts.body : Buffer.from(opts.body || "", "utf8"));
        return json(r.status, r.json);
      }
      if (url.startsWith(base + "/grants?place=") && method === "GET") {
        const localId = decodeURIComponent(url.slice((base + "/grants?place=").length));
        return json(200, { allow: this.grantsOf(name, localId) });
      }
    }
    if (method !== "GET") return { status: 405, bytes: Buffer.alloc(0) };
    const bytes = this.files.get(url);
    if (!bytes) return { status: 404, bytes: Buffer.alloc(0) };
    return { status: 200, bytes };
  }
}

module.exports = { SimHost, ADDR_R1, ADDR_R2 };
