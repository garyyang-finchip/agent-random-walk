// Every document of the static environments, and every document the
// simulation serves, is valid against the published JSON Schemas.
const { expect } = require("chai");
const fs = require("fs");
const path = require("path");
const Ajv2020 = require("ajv/dist/2020");
const { SimHost } = require("../sim/host");

const schemaDir = path.join(__dirname, "..", "assets", "erc-8584", "schemas");
const load = (name) => JSON.parse(fs.readFileSync(path.join(schemaDir, name), "utf8"));
const ajv = new Ajv2020({ allErrors: true, strict: false });
const validate = {
  descriptor: ajv.compile(load("descriptor.schema.json")),
  entry: ajv.compile(load("entry.schema.json")),
  place: ajv.compile(load("place.schema.json")),
};

function kind(file) {
  if (file.endsWith("descriptor.json")) return "descriptor";
  if (file.endsWith("entry.json")) return "entry";
  if (file.includes("/place/")) return "place";
  return null;
}

describe("JSON Schemas", function () {
  it("accept every document of the static environments", function () {
    const dir = path.join(__dirname, "..", "environments");
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    let n = 0;
    for (const f of walk(dir)) {
      const k = kind(f.split(path.sep).join("/"));
      if (!k) continue;
      const ok = validate[k](JSON.parse(fs.readFileSync(f, "utf8")));
      expect(ok, f + " " + JSON.stringify(validate[k].errors)).to.equal(true);
      n += 1;
    }
    expect(n).to.be.greaterThan(40);
  });

  it("accept every document the simulation serves", function () {
    const host = SimHost.inMemory();
    let n = 0;
    for (const [url, bytes] of host.files) {
      const k = kind(url);
      if (!k) continue;
      const ok = validate[k](JSON.parse(bytes.toString("utf8")));
      expect(ok, url + " " + JSON.stringify(validate[k].errors)).to.equal(true);
      n += 1;
    }
    expect(n).to.be.greaterThan(40);
  });

  it("reject documents that leave out what a client needs", function () {
    const host = SimHost.inMemory();
    const get = (u) => JSON.parse(host.files.get(u).toString("utf8"));
    const d = get(host.world.bases.m1 + "/descriptor.json");
    expect(validate.descriptor({ ...d, arw: "2" })).to.equal(false);
    expect(validate.descriptor({ ...d, environment: { ...d.environment, resolver: "0x12" } })).to.equal(false);
    expect(validate.descriptor({ ...d, transports: [{ type: "https-json", version: "1", entry: d.transports[0].entry }] })).to.equal(false);
    const e = get(host.world.bases.m1 + "/entry.json");
    expect(validate.entry({ ...e, view: { id: "v1", selection: "showcase" } })).to.equal(false);
    expect(validate.entry({ ...e, view: { id: "v1", selection: "showcase", coverage: "page" } })).to.equal(false);
    const p = get(host.urlOfPlace("m1", "sample-street"));
    expect(validate.place({ ...p, exits: { links: [] } })).to.equal(false);
    expect(validate.place({ ...p, exits: { ...p.exits, links: [{ to: { localId: "x" } }] } })).to.equal(false);
    expect(validate.place({ arw: "1", status: "ADMISSION_REQUIRED", environment: p.environment })).to.equal(true);
  });
});
