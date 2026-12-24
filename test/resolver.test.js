// Entry resolver: publication, change, suspension, handover of control,
// retirement, ERC-165 and the shape of the read interface.
const { expect } = require("chai");
const { ethers } = require("hardhat");

const ID1 = ethers.zeroPadValue("0x01", 32);
const ID2 = ethers.zeroPadValue("0x02", 32);
const DIGEST_A = ethers.sha256(ethers.toUtf8Bytes("descriptor A"));
const DIGEST_B = ethers.sha256(ethers.toUtf8Bytes("descriptor B"));
const URI_A = "https://example.org/arw/a/descriptor.json";
const URI_B = "https://example.org/arw/b/descriptor.json";
const UNSET = 0n, ACTIVE = 1n, SUSPENDED = 2n, RETIRED = 3n;

async function deploy() {
  const [owner, other, third] = await ethers.getSigners();
  const F = await ethers.getContractFactory("ARWEntryResolver");
  const resolver = await F.deploy();
  await resolver.waitForDeployment();
  return { resolver, owner, other, third };
}

async function expectRevert(promise, pattern) {
  let failed = false;
  try {
    await promise;
  } catch (e) {
    failed = true;
    expect(String(e.message)).to.match(pattern);
  }
  expect(failed, "expected the call to revert").to.equal(true);
}

function entry(r) {
  return { status: r[0], version: r[1], digest: r[2], uri: r[3] };
}

describe("ARWEntryResolver", function () {
  it("reports ERC-165 support for the read and management interfaces", async function () {
    const { resolver } = await deploy();
    expect(await resolver.supportsInterface("0x01ffc9a7")).to.equal(true);
    expect(await resolver.supportsInterface("0x8e97da7e")).to.equal(true); // IARWEntryResolver
    expect(await resolver.supportsInterface("0x02ee7353")).to.equal(true); // IARWEntryManager
    expect(await resolver.supportsInterface("0xffffffff")).to.equal(false);
    expect(await resolver.supportsInterface("0x12345678")).to.equal(false);
  });

  it("matches the identifiers computed from the function selectors", async function () {
    const sel = (s) => BigInt(ethers.id(s).slice(0, 10));
    const xor = (...a) => "0x" + a.map(sel).reduce((p, c) => p ^ c, 0n).toString(16).padStart(8, "0");
    expect(xor("resolve(bytes32)", "controllerOf(bytes32)")).to.equal("0x8e97da7e");
    expect(
      xor(
        "create(bytes32,bytes32,string)",
        "update(bytes32,bytes32,string)",
        "suspend(bytes32)",
        "resume(bytes32)",
        "retire(bytes32)",
        "transferControl(bytes32,address)"
      )
    ).to.equal("0x02ee7353");
  });

  it("returns the unset entry without reverting", async function () {
    const { resolver } = await deploy();
    const e = entry(await resolver.resolve(ID1));
    expect(e.status).to.equal(UNSET);
    expect(e.version).to.equal(0n);
    expect(e.digest).to.equal(ethers.ZeroHash);
    expect(e.uri).to.equal("");
    expect(await resolver.controllerOf(ID1)).to.equal(ethers.ZeroAddress);
  });

  it("publishes an environment at version 1 and emits the complete state", async function () {
    const { resolver, owner } = await deploy();
    const tx = await resolver.create(ID1, DIGEST_A, URI_A);
    const rc = await tx.wait();
    const ev = rc.logs.map((l) => resolver.interface.parseLog(l)).find((l) => l && l.name === "EntryChanged");
    expect(ev.args.environmentId).to.equal(ID1);
    expect(ev.args.version).to.equal(1n);
    expect(ev.args.status).to.equal(ACTIVE);
    expect(ev.args.descriptorDigest).to.equal(DIGEST_A);
    expect(ev.args.descriptorURI).to.equal(URI_A);
    expect(ev.args.controller).to.equal(owner.address);
    const e = entry(await resolver.resolve(ID1));
    expect(e).to.deep.equal({ status: ACTIVE, version: 1n, digest: DIGEST_A, uri: URI_A });
    expect(await resolver.controllerOf(ID1)).to.equal(owner.address);
  });

  it("lets one controller hold several environments", async function () {
    const { resolver, owner } = await deploy();
    await (await resolver.create(ID1, DIGEST_A, URI_A)).wait();
    await (await resolver.create(ID2, DIGEST_B, URI_B)).wait();
    expect(await resolver.controllerOf(ID1)).to.equal(owner.address);
    expect(await resolver.controllerOf(ID2)).to.equal(owner.address);
    expect(entry(await resolver.resolve(ID2)).uri).to.equal(URI_B);
  });

  it("refuses an empty descriptor and a second creation of the same identifier", async function () {
    const { resolver, other } = await deploy();
    await expectRevert(resolver.create(ID1, ethers.ZeroHash, URI_A), /ARWEmptyDescriptor/);
    await expectRevert(resolver.create(ID1, DIGEST_A, ""), /ARWEmptyDescriptor/);
    await (await resolver.create(ID1, DIGEST_A, URI_A)).wait();
    await expectRevert(resolver.create(ID1, DIGEST_B, URI_B), /ARWAlreadyUsed/);
    await expectRevert(resolver.connect(other).create(ID1, DIGEST_B, URI_B), /ARWAlreadyUsed/);
  });

  it("advances the version by one on every change", async function () {
    const { resolver } = await deploy();
    await (await resolver.create(ID1, DIGEST_A, URI_A)).wait();
    await (await resolver.update(ID1, DIGEST_B, URI_B)).wait();
    expect(entry(await resolver.resolve(ID1))).to.deep.equal({ status: ACTIVE, version: 2n, digest: DIGEST_B, uri: URI_B });
    await (await resolver.suspend(ID1)).wait();
    expect(entry(await resolver.resolve(ID1))).to.deep.equal({ status: SUSPENDED, version: 3n, digest: DIGEST_B, uri: URI_B });
    await (await resolver.resume(ID1)).wait();
    expect(entry(await resolver.resolve(ID1))).to.deep.equal({ status: ACTIVE, version: 4n, digest: DIGEST_B, uri: URI_B });
    await (await resolver.suspend(ID1)).wait();
    await (await resolver.update(ID1, DIGEST_A, URI_A)).wait(); // update also reactivates
    expect(entry(await resolver.resolve(ID1))).to.deep.equal({ status: ACTIVE, version: 6n, digest: DIGEST_A, uri: URI_A });
  });

  it("only lets the controller change an entry", async function () {
    const { resolver, other } = await deploy();
    await (await resolver.create(ID1, DIGEST_A, URI_A)).wait();
    const r = resolver.connect(other);
    await expectRevert(r.update(ID1, DIGEST_B, URI_B), /ARWNotController/);
    await expectRevert(r.suspend(ID1), /ARWNotController/);
    await expectRevert(r.resume(ID1), /ARWNotController/);
    await expectRevert(r.retire(ID1), /ARWNotController/);
    await expectRevert(r.transferControl(ID1, other.address), /ARWNotController/);
    // nobody controls an identifier that was never published
    await expectRevert(r.update(ID2, DIGEST_B, URI_B), /ARWNotController/);
  });

  it("refuses changes that do not fit the current status", async function () {
    const { resolver } = await deploy();
    await (await resolver.create(ID1, DIGEST_A, URI_A)).wait();
    await expectRevert(resolver.resume(ID1), /ARWWrongStatus/);
    await (await resolver.suspend(ID1)).wait();
    await expectRevert(resolver.suspend(ID1), /ARWWrongStatus/);
  });

  it("suspends an active entry when control changes hands, until the new controller takes it over", async function () {
    const { resolver, owner, other } = await deploy();
    await (await resolver.create(ID1, DIGEST_A, URI_A)).wait();
    await expectRevert(resolver.transferControl(ID1, ethers.ZeroAddress), /ARWInvalidController/);
    await expectRevert(resolver.transferControl(ID1, owner.address), /ARWInvalidController/);

    const rc = await (await resolver.transferControl(ID1, other.address)).wait();
    const ev = rc.logs.map((l) => resolver.interface.parseLog(l)).find((l) => l && l.name === "EntryChanged");
    expect(ev.args.controller).to.equal(other.address);
    expect(ev.args.status).to.equal(SUSPENDED);

    // identifier and descriptor are unchanged, the entry is not offered
    expect(entry(await resolver.resolve(ID1))).to.deep.equal({ status: SUSPENDED, version: 2n, digest: DIGEST_A, uri: URI_A });
    expect(await resolver.controllerOf(ID1)).to.equal(other.address);

    // the previous controller has lost every right
    await expectRevert(resolver.resume(ID1), /ARWNotController/);
    await expectRevert(resolver.update(ID1, DIGEST_B, URI_B), /ARWNotController/);

    // the new controller takes the existing descriptor over
    await (await resolver.connect(other).resume(ID1)).wait();
    expect(entry(await resolver.resolve(ID1))).to.deep.equal({ status: ACTIVE, version: 3n, digest: DIGEST_A, uri: URI_A });
  });

  it("lets the new controller replace the descriptor instead of taking it over", async function () {
    const { resolver, other } = await deploy();
    await (await resolver.create(ID1, DIGEST_A, URI_A)).wait();
    await (await resolver.transferControl(ID1, other.address)).wait();
    await (await resolver.connect(other).update(ID1, DIGEST_B, URI_B)).wait();
    expect(entry(await resolver.resolve(ID1))).to.deep.equal({ status: ACTIVE, version: 3n, digest: DIGEST_B, uri: URI_B });
  });

  it("retires an entry for good and never reuses the identifier", async function () {
    const { resolver, owner, other } = await deploy();
    await (await resolver.create(ID1, DIGEST_A, URI_A)).wait();
    const rc = await (await resolver.retire(ID1)).wait();
    const ev = rc.logs.map((l) => resolver.interface.parseLog(l)).find((l) => l && l.name === "EntryChanged");
    expect(ev.args.status).to.equal(RETIRED);
    expect(ev.args.controller).to.equal(ethers.ZeroAddress);

    expect(entry(await resolver.resolve(ID1))).to.deep.equal({ status: RETIRED, version: 2n, digest: ethers.ZeroHash, uri: "" });
    expect(await resolver.controllerOf(ID1)).to.equal(ethers.ZeroAddress);

    await expectRevert(resolver.create(ID1, DIGEST_B, URI_B), /ARWAlreadyUsed/);
    await expectRevert(resolver.connect(other).create(ID1, DIGEST_B, URI_B), /ARWAlreadyUsed/);
    await expectRevert(resolver.update(ID1, DIGEST_B, URI_B), /ARWNotController/);
    await expectRevert(resolver.resume(ID1), /ARWNotController/);
    await expectRevert(resolver.transferControl(ID1, owner.address), /ARWNotController/);
  });

  it("can retire a suspended entry", async function () {
    const { resolver } = await deploy();
    await (await resolver.create(ID1, DIGEST_A, URI_A)).wait();
    await (await resolver.suspend(ID1)).wait();
    await (await resolver.retire(ID1)).wait();
    expect(entry(await resolver.resolve(ID1)).status).to.equal(RETIRED);
  });

  it("keeps identifiers of two resolvers apart", async function () {
    const a = await deploy();
    const b = await deploy();
    await (await a.resolver.create(ID2, DIGEST_A, URI_A)).wait();
    await (await b.resolver.connect(b.other).create(ID2, DIGEST_B, URI_B)).wait();
    expect(entry(await a.resolver.resolve(ID2)).uri).to.equal(URI_A);
    expect(entry(await b.resolver.resolve(ID2)).uri).to.equal(URI_B);
    expect(await a.resolver.controllerOf(ID2)).to.not.equal(await b.resolver.controllerOf(ID2));
  });

  it("rebuilds the full history of an entry from its events", async function () {
    const { resolver, owner, other } = await deploy();
    await (await resolver.create(ID1, DIGEST_A, URI_A)).wait();
    await (await resolver.update(ID1, DIGEST_B, URI_B)).wait();
    await (await resolver.transferControl(ID1, other.address)).wait();
    await (await resolver.connect(other).resume(ID1)).wait();
    await (await resolver.connect(other).retire(ID1)).wait();
    const logs = await resolver.queryFilter(resolver.filters.EntryChanged(ID1));
    const history = logs.map((l) => [l.args.version, l.args.status, l.args.controller]);
    expect(history).to.deep.equal([
      [1n, ACTIVE, owner.address],
      [2n, ACTIVE, owner.address],
      [3n, SUSPENDED, other.address],
      [4n, ACTIVE, other.address],
      [5n, RETIRED, ethers.ZeroAddress],
    ]);
  });

  it("answers resolve with the exact ABI shape the specification fixes", async function () {
    const { resolver } = await deploy();
    await (await resolver.create(ID1, DIGEST_A, URI_A)).wait();
    const data = "0x5c23bdf5" + ID1.slice(2);
    const raw = await ethers.provider.call({ to: await resolver.getAddress(), data });
    const [status, version, digest, uri] = ethers.AbiCoder.defaultAbiCoder().decode(
      ["uint8", "uint64", "bytes32", "string"],
      raw
    );
    expect(status).to.equal(1n);
    expect(version).to.equal(1n);
    expect(digest).to.equal(DIGEST_A);
    expect(uri).to.equal(URI_A);
  });
});
