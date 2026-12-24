// The "https-json" transport, version 1, as the JavaScript client reads it:
// status mapping, versions, paging, references across environments and the
// rule that nothing of one environment is carried into another.
const { expect } = require("chai");
const { SimHost } = require("../sim/host");
const { serialize, sha256Hex, id32 } = require("../sim/world");
const { ArwClient, envKey } = require("../clients/js/arw-client");

function setup(opts = {}) {
  const host = SimHost.inMemory();
  const fetchFn = (u, o) => host.fetch(u, o);
  const client = new ArwClient({ resolveFn: host.resolveFn(), fetchFn, ...opts });
  return { host, client, env: host.world.env, fetchFn };
}

describe("https-json transport", function () {
  it("enters without a query: no parameter, no body, no identity", async function () {
    const { host, client, env } = setup();
    const e = await client.entry(env.m1);
    expect(e.request).to.equal("OK");
    expect(e.view).to.deep.equal({ id: "v1", selection: "showcase", coverage: "complete" });
    expect(e.complete).to.equal(true);
    expect(e.places.map((p) => p.localId)).to.deep.equal(["front", "skill-colorize", "sample-harbor", "sample-street"]);
    for (const r of host.log) {
      expect(r.method).to.equal("GET");
      expect(r.url).to.not.include("?");
      expect(Object.keys(r.headers)).to.deep.equal(["accept"]);
    }
  });

  it("reports how an entry batch was selected and what it covers", async function () {
    const { client, env } = setup();
    const e = await client.entry(env.m2);
    expect(e.view.selection).to.equal("sample");
    expect(e.view.coverage).to.equal("sample");
    expect(e.complete).to.equal(false);
  });

  it("accepts an empty entry batch", async function () {
    const { host, client, env } = setup();
    const url = host.world.bases.m3 + "/entry.json";
    host.files.set(url, serialize({ arw: "1", status: "OK", environment: env.m3, view: { id: "v1", selection: "recent", coverage: "complete" }, places: [] }));
    const e = await client.entry(env.m3);
    expect(e.request).to.equal("OK");
    expect(e.places).to.deep.equal([]);
    expect(e.complete).to.equal(true);
  });

  it("reads a place with its observation and its exits in one response", async function () {
    const { client, env } = setup();
    const p = await client.place({ env: env.m1, localId: "sample-harbor" });
    expect(p.request).to.equal("OK");
    expect(p.place).to.deep.equal({ env: env.m1, localId: "sample-harbor", version: "1" });
    expect(p.observation.visibility).to.equal("full");
    expect(p.observation.content[0].mediaType).to.equal("text/plain");
    expect(p.exits.view).to.deep.equal({ id: "v1", coverage: "complete" });
    expect(p.exits.links.map((l) => l.rel + ">" + l.to.localId)).to.deep.equal(["via>album-harbor", "author>artist-vale", "related>skill-colorize"]);
  });

  it("distinguishes a navigation node from content", async function () {
    const { client, env } = setup();
    const p = await client.place({ env: env.m1, localId: "front" });
    expect(p.observation).to.deep.equal({ visibility: "none", navigationOnly: true, body: null, summary: null, content: [] });
    expect(p.exits.conclusion).to.equal("HAS_VISIBLE_EXIT");
  });

  it("keeps a readable summary, a restricted body and visible exits apart", async function () {
    const { client, env } = setup();
    const p = await client.place({ env: env.m2, localId: "reading-room" });
    expect(p.request).to.equal("OK");
    expect(p.observation.visibility).to.equal("summary");
    expect(p.observation.body).to.equal("admission_required");
    expect(p.exits.conclusion).to.equal("HAS_VISIBLE_EXIT");
  });

  it("maps HTTP status codes to request statuses", async function () {
    const { host, client, env } = setup();
    const url = host.urlOfPlace("m1", "sample-harbor");
    const cases = { 401: "ADMISSION_REQUIRED", 403: "ADMISSION_REQUIRED", 404: "NOT_FOUND", 410: "NOT_FOUND", 500: "UNAVAILABLE", 503: "UNAVAILABLE", 302: "UNAVAILABLE", 429: "UNAVAILABLE" };
    for (const [code, request] of Object.entries(cases)) {
      host.force(url, Number(code));
      const p = await client.place({ env: env.m1, localId: "sample-harbor" });
      expect(p.request, code).to.equal(request);
      expect(p.exits).to.equal(undefined);
    }
    host.force(url, null);
    expect((await client.place({ env: env.m1, localId: "sample-harbor" })).request).to.equal("OK");
  });

  it("treats a network failure as temporary", async function () {
    const { host, env } = setup();
    const client = new ArwClient({
      resolveFn: host.resolveFn(),
      fetchFn: async (u, o) => {
        if (u.includes("/place/")) throw new Error("connection reset");
        return host.fetch(u, o);
      },
    });
    const p = await client.place({ env: env.m1, localId: "front" });
    expect(p.request).to.equal("UNAVAILABLE");
    expect(p.detail).to.equal("network");
  });

  it("takes the status of the response body when one is given", async function () {
    const { client, env } = setup();
    const p = await client.place({ env: env.m4, localId: "closed-stack" });
    expect(p.request).to.equal("ADMISSION_REQUIRED");
    expect(p.detail).to.equal("response-status");
  });

  it("rejects responses of another version, of another environment, or with an unknown status", async function () {
    const { host, client, env } = setup();
    const url = host.urlOfPlace("m1", "front");
    const good = JSON.parse(host.files.get(url).toString("utf8"));
    const put = (doc) => host.files.set(url, serialize(doc));
    const read = () => client.place({ env: env.m1, localId: "front" });

    put({ ...good, arw: "2" });
    expect(await read()).to.include({ request: "UNAVAILABLE", detail: "unsupported-version" });
    put({ ...good, environment: env.m2 });
    expect(await read()).to.include({ request: "UNAVAILABLE", detail: "invalid-response" });
    put({ ...good, status: "MAYBE" });
    expect(await read()).to.include({ request: "UNAVAILABLE", detail: "unknown-status" });
    put({ ...good, place: { localId: "elsewhere" } });
    expect(await read()).to.include({ request: "UNAVAILABLE", detail: "invalid-response" });
    host.files.set(url, Buffer.from("<html>", "utf8"));
    expect(await read()).to.include({ request: "UNAVAILABLE", detail: "not-json" });
    put({ ...good, somethingNew: { nested: [1, 2, 3] }, observation: { ...good.observation, extra: true } });
    expect((await read()).request).to.equal("OK"); // unknown members are ignored
  });

  it("only speaks https, or http on loopback when allowed", async function () {
    const { host, env } = setup();
    const entry = host.resolverTable()[envKey(env.m1)];
    const mk = (uri, allow) =>
      new ArwClient({
        resolveFn: async () => ({ ...entry, descriptorURI: uri }),
        fetchFn: (u, o) => host.fetch(u, o),
        allowLoopbackHttp: allow,
      });
    expect((await mk("ftp://example.org/descriptor.json", true).describe(env.m1)).detail).to.equal("descriptor-unreachable");
    expect((await mk("http://example.org/descriptor.json", true).describe(env.m1)).detail).to.equal("descriptor-unreachable");
    expect((await mk("http://127.0.0.1:1/descriptor.json", false).describe(env.m1)).detail).to.equal("descriptor-unreachable");
  });

  it("reads all pages of one view and knows when the list is whole", async function () {
    const { client, env } = setup();
    const a = await client.place({ env: env.m1, localId: "artist-vale" });
    expect(a.exits.pages).to.equal(2);
    expect(a.exits.complete).to.equal(true);
    expect(a.exits.links.map((l) => l.to.localId)).to.deep.equal(["sample-harbor", "sample-street", "sample-quay", "sample-ledger"]);
    const e = await client.place({ env: env.m4, localId: "paged-empty" });
    expect(e.exits).to.include({ pages: 2, conclusion: "NO_VISIBLE_EXITS", complete: true });
  });

  it("does not take the pages it managed to read for the whole list", async function () {
    const { host, env } = setup();
    const limited = new ArwClient({ resolveFn: host.resolveFn(), fetchFn: (u, o) => host.fetch(u, o), maxPages: 1 });
    const a = await limited.place({ env: env.m1, localId: "artist-vale" });
    expect(a.exits).to.include({ pages: 1, conclusion: "HAS_VISIBLE_EXIT", complete: false });
    const e = await limited.place({ env: env.m4, localId: "paged-empty" });
    expect(e.exits).to.include({ pages: 1, conclusion: "UNKNOWN", complete: false });

    const { host: h2, client: c2, env: env2 } = setup();
    h2.force(h2.world.bases.m4 + "/place/paged-empty.exits.2.json", 503);
    const f = await c2.place({ env: env2.m4, localId: "paged-empty" });
    expect(f.request).to.equal("OK");
    expect(f.exits).to.include({ pages: 1, pageError: "UNAVAILABLE", conclusion: "UNKNOWN", complete: false });
  });

  it("discards a list whose pages belong to different views", async function () {
    const { client, env } = setup();
    const s = await client.place({ env: env.m4, localId: "stale" });
    expect(s.request).to.equal("OK");
    expect(s.exits.conclusion).to.equal("STALE_VIEW");
    expect(s.exits.links).to.deep.equal([]);
    expect(s.exits.destinations).to.deep.equal([]);
  });

  it("never concludes that there are no exits from a sample or a truncated list", async function () {
    const { client, env } = setup();
    for (const id of ["empty-sample", "empty-truncated"]) {
      const p = await client.place({ env: env.m4, localId: id });
      expect(p.exits.conclusion, id).to.equal("UNKNOWN");
    }
    const c = await client.place({ env: env.m4, localId: "empty-complete" });
    expect(c.exits.conclusion).to.equal("NO_VISIBLE_EXITS");
  });

  it("only counts links that start at the place, are active, and are well formed", async function () {
    const { host, client, env } = setup();
    const f = await client.place({ env: env.m4, localId: "foreign-links" });
    expect(f.exits.destinations.length).to.equal(1);
    expect(f.exits.skipped.foreign).to.equal(1);
    const i = await client.place({ env: env.m4, localId: "inactive-link" });
    expect(i.exits.destinations.length).to.equal(1);
    expect(i.exits.skipped.inactive).to.equal(1);
    expect(i.exits.links.map((l) => l.state)).to.deep.equal(["active", "retracted"]);
    expect(i.exits.links.map((l) => l.origin)).to.deep.equal(["native", "contributed"]);

    const url = host.urlOfPlace("m4", "bench");
    const doc = JSON.parse(host.files.get(url).toString("utf8"));
    doc.exits.links = [{ rel: "", to: { localId: "paged" } }, { rel: "item" }, { rel: "item", to: { env: { chainId: "x" }, localId: "paged" } }, { rel: "item", to: { localId: "paged" } }];
    host.files.set(url, serialize(doc));
    const b = await client.place({ env: env.m4, localId: "bench" });
    expect(b.exits.skipped.invalid).to.equal(3);
    expect(b.exits.destinations.length).to.equal(1);
  });

  it("keeps every relation to a destination but counts the destination once", async function () {
    const { client, env } = setup();
    const d = await client.place({ env: env.m4, localId: "duplicate-links" });
    expect(d.exits.links.length).to.equal(3);
    expect(d.exits.destinations.length).to.equal(2);
  });

  it("follows a link into another environment to the exact place, not to its entry", async function () {
    const { host, client, env } = setup();
    const street = await client.place({ env: env.m1, localId: "sample-street" });
    const to = street.exits.links.find((l) => l.rel === "via").to;
    expect(to).to.deep.equal({ env: env.m2, localId: "map-1908" });
    host.log.length = 0;
    const map = await client.place(to);
    expect(map.request).to.equal("OK");
    expect(map.place.localId).to.equal("map-1908");
    expect(host.log.some((r) => r.url.endsWith("/m2/entry.json"))).to.equal(false);
    // and on to an environment of another resolver
    const next = (await client.place({ env: env.m2, localId: "map-1931" })).exits.links.find((l) => l.rel === "related").to;
    expect(next.env.resolver).to.not.equal(env.m2.resolver);
    expect((await client.place(next)).place.localId).to.equal("recording-quay");
  });

  it("does not fall back to an entry when the target is refused, missing or down", async function () {
    const { host, client, env } = setup();
    host.log.length = 0;
    expect((await client.place({ env: env.m4, localId: "closed-stack" })).request).to.equal("ADMISSION_REQUIRED");
    expect((await client.place({ env: env.m4, localId: "no-such-place" })).request).to.equal("NOT_FOUND");
    host.force(host.urlOfPlace("m4", "paged"), 503);
    expect((await client.place({ env: env.m4, localId: "paged" })).request).to.equal("UNAVAILABLE");
    expect(host.log.some((r) => r.url.endsWith("/entry.json"))).to.equal(false);
    expect(host.log.every((r) => r.method === "GET")).to.equal(true);
  });

  it("carries no credential of one environment into another", async function () {
    const { host, env } = setup();
    const client = new ArwClient({
      resolveFn: host.resolveFn(),
      fetchFn: (u, o) => host.fetch(u, o),
      headersByEnv: { [envKey(env.m1)]: { authorization: "Bearer only-for-m1" } },
    });
    await client.place({ env: env.m1, localId: "sample-street" });
    await client.place({ env: env.m2, localId: "map-1908" });
    await client.place({ env: env.m3, localId: "recording-quay" });
    const withAuth = host.log.filter((r) => r.headers.authorization);
    expect(withAuth.length).to.be.greaterThan(0);
    for (const r of withAuth) expect(r.url.startsWith(host.world.bases.m1 + "/")).to.equal(true);
    // the descriptor document is fetched without it, too
    expect(host.log.filter((r) => r.url.endsWith("/descriptor.json")).every((r) => !r.headers.authorization)).to.equal(true);
  });

  it("fetches the descriptor again when the entry has a new version", async function () {
    const { host, env } = setup();
    const table = host.resolverTable();
    let entry = { ...table[envKey(env.m1)] };
    const client = new ArwClient({ resolveFn: async () => entry, fetchFn: (u, o) => host.fetch(u, o) });
    const count = () => host.log.filter((r) => r.url.endsWith("/m1/descriptor.json")).length;
    await client.describe(env.m1);
    await client.describe(env.m1);
    expect(count()).to.equal(1);
    entry = { ...entry, version: "2" };
    await client.describe(env.m1);
    expect(count()).to.equal(2);
  });

  it("uses a descriptor carried in a data: URI", async function () {
    const { host, env } = setup();
    const bytes = host.files.get(host.world.bases.m1 + "/descriptor.json");
    const client = new ArwClient({
      resolveFn: async () => ({ status: 1, version: "1", descriptorDigest: sha256Hex(bytes), descriptorURI: "data:application/json;base64," + bytes.toString("base64") }),
      fetchFn: (u, o) => host.fetch(u, o),
    });
    expect((await client.entry(env.m1)).request).to.equal("OK");
    expect(host.log.some((r) => r.url.endsWith("/descriptor.json"))).to.equal(false);
  });

  it("answers NOT_FOUND for an environment that was never published", async function () {
    const { client, env } = setup();
    const e = await client.entry({ ...env.m1, environmentId: id32(99) });
    expect(e.request).to.equal("NOT_FOUND");
    expect(e.detail).to.equal("resolver-unset");
  });
});
