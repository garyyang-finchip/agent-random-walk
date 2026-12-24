// The static files under environments/ are what a public static host serves.
// They must match their manifest byte for byte, must be reproducible from the
// generator, and must be walkable with nothing but those files.
const { expect } = require("chai");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { buildWorld, materialize } = require("../sim/world");
const { ArwClient, envKey } = require("../clients/js/arw-client");
const { Walker } = require("../walker/walker");
const { seeded } = require("../walker/rng");

const dir = path.join(__dirname, "..", "environments");
const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
const E = manifest.environments;

// Serves the directory under the base URL of the manifest, like a static host.
function diskFetch(log) {
  return async (url) => {
    if (log) log.push(url);
    if (!url.startsWith(manifest.base + "/")) return { status: 404, bytes: Buffer.alloc(0) };
    const file = path.join(dir, url.slice(manifest.base.length + 1));
    if (!file.startsWith(dir) || !fs.existsSync(file)) return { status: 404, bytes: Buffer.alloc(0) };
    return { status: 200, bytes: fs.readFileSync(file) };
  };
}

function client(log) {
  const table = {};
  for (const m of Object.values(E)) table[envKey(m.env)] = { status: 1, version: "1", descriptorDigest: m.descriptorDigest, descriptorURI: m.descriptorURI };
  return new ArwClient({
    resolveFn: async (env) => table[envKey(env)] || { status: 0, version: "0", descriptorDigest: "0x" + "00".repeat(32), descriptorURI: "" },
    fetchFn: diskFetch(log),
  });
}

describe("static environments", function () {
  it("match the digests of their manifest", function () {
    for (const [name, m] of Object.entries(E)) {
      const bytes = fs.readFileSync(path.join(dir, name, "descriptor.json"));
      const digest = "0x" + crypto.createHash("sha256").update(bytes).digest("hex");
      expect(digest, name).to.equal(m.descriptorDigest);
      expect(m.descriptorURI).to.equal(manifest.base + "/" + name + "/descriptor.json");
    }
  });

  it("are exactly what the generator writes", function () {
    const world = buildWorld({
      chainId: manifest.chainId,
      r1: E.m1.env.resolver,
      r2: E.m3.env.resolver,
      bases: Object.fromEntries(Object.keys(E).map((n) => [n, manifest.base + "/" + n])),
    });
    const { files } = materialize(world);
    let n = 0;
    for (const [url, bytes] of files) {
      const onDisk = fs.readFileSync(path.join(dir, url.slice(manifest.base.length + 1)));
      expect(onDisk.equals(bytes), url).to.equal(true);
      n += 1;
    }
    const count = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((s, e) => s + (e.isDirectory() ? count(path.join(d, e.name)) : 1), 0);
    expect(count(dir)).to.equal(n + 1); // plus manifest.json
  });

  it("are plain UTF-8 JSON with LF line ends and no byte order mark", function () {
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    for (const f of walk(dir)) {
      const b = fs.readFileSync(f);
      expect(b[0] === 0xef && b[1] === 0xbb, f).to.equal(false);
      expect(b.includes(Buffer.from("\r")), f).to.equal(false);
      JSON.parse(b.toString("utf8"));
    }
  });

  it("refer to each other across environments and resolvers", async function () {
    const c = client();
    const street = await c.place({ env: E.m1.env, localId: "sample-street" });
    const toMap = street.exits.links.find((l) => l.rel === "via").to;
    expect(envKey(toMap.env)).to.equal(envKey(E.m2.env));
    const map = await c.place(toMap);
    expect(map.request).to.equal("OK");
    expect(map.exits.links.some((l) => envKey(l.to.env) === envKey(E.m1.env) && l.to.localId === "sample-street")).to.equal(true);
    const sheet = await c.place({ env: E.m2.env, localId: "map-1931" });
    const toSound = sheet.exits.links.find((l) => l.rel === "related").to;
    expect(toSound.env.resolver).to.equal(E.m3.env.resolver);
    expect(toSound.env.resolver).to.not.equal(E.m2.env.resolver);
    expect(toSound.env.environmentId).to.equal(E.m2.env.environmentId); // same identifier, other resolver
    expect((await c.place(toSound)).place.localId).to.equal("recording-quay");
  });

  it("serve every place and every page a link points to", async function () {
    const c = client();
    const seen = new Set();
    const queue = [];
    for (const m of Object.values(E)) {
      const e = await c.entry(m.env);
      expect(e.request).to.equal("OK");
      queue.push(...e.places);
    }
    const allowedMisses = new Set(["no-such-place"]);
    let read = 0;
    while (queue.length) {
      const p = queue.shift();
      const key = envKey(p.env) + ":" + p.localId;
      if (seen.has(key)) continue;
      seen.add(key);
      const r = await c.place(p);
      read += 1;
      if (r.request === "NOT_FOUND") {
        expect(allowedMisses.has(p.localId), key).to.equal(true);
        continue;
      }
      if (r.request === "ADMISSION_REQUIRED") continue;
      expect(r.request, key).to.equal("OK");
      expect(r.exits.pageError, key).to.equal(null);
      for (const l of r.exits.links) queue.push(l.to);
    }
    expect(read).to.be.at.least(30);
  });

  it("can be walked by the reference walker with nothing but the static files", async function () {
    const log = [];
    const w = new Walker({ client: client(log), rng: seeded(11), entries: [E.m1.env], policy: { goProbability: 1 } });
    const r = await w.run();
    expect(r.departed).to.equal(true);
    expect(r.observations).to.be.greaterThan(0);
    expect(r.end.normal).to.equal(true);
    expect(r.spoke).to.equal(0);
    for (const url of log) expect(url).to.not.include("?");
  });

  it("give no hint where to ask for permission, so a walker stays silent there", async function () {
    const c = client();
    const board = await c.place({ env: E.m2.env, localId: "board-placenames" });
    expect(board.interaction.length).to.equal(1);
    expect(board.interaction[0].ask).to.equal(null);
  });
});
