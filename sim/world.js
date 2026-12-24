"use strict";
// The demonstration world: three small static environments that refer to each
// other, plus a bench of boundary cases. Everything in it is invented.
//
//   m1  Lantern Market      skills and sample prints        resolver R1, id 1
//   m2  Riverside Archive   survey sheets and a notice board resolver R1, id 2
//   m3  Tide Sound Archive  field recordings                resolver R2, id 2
//   m4  Boundary Bench      edge cases for client authors   resolver R2, id 3
//
// m1 and m2 share a resolver and a controller. m3 and m4 belong to another
// controller on another resolver; m3 deliberately reuses the identifier of m2
// to show that an identifier means nothing without its resolver.
//
// buildWorld() returns plain objects. Serialization to files and the digests
// of the descriptor documents are derived from them in one place (serialize).

const crypto = require("crypto");

const REL_MADE = "https://example.org/rel/made";

function id32(n) {
  return "0x" + n.toString(16).padStart(64, "0");
}

function serialize(obj) {
  return Buffer.from(JSON.stringify(obj, null, 2) + "\n", "utf8");
}

function sha256Hex(buf) {
  return "0x" + crypto.createHash("sha256").update(buf).digest("hex");
}

// config: { chainId, r1, r2, bases: { m1, m2, m3, m4 } }  (bases without trailing slash)
function buildWorld(config) {
  const chainId = String(config.chainId);
  const env = {
    m1: { chainId, resolver: config.r1.toLowerCase(), environmentId: id32(1) },
    m2: { chainId, resolver: config.r1.toLowerCase(), environmentId: id32(2) },
    m3: { chainId, resolver: config.r2.toLowerCase(), environmentId: id32(2) },
    m4: { chainId, resolver: config.r2.toLowerCase(), environmentId: id32(3) },
  };
  const names = {
    m1: "Lantern Market (static demonstration)",
    m2: "Riverside Archive (static demonstration)",
    m3: "Tide Sound Archive (static demonstration)",
    m4: "Boundary Bench (static cases for client authors)",
  };

  // A link target is "localId" in the same environment or "mX:localId".
  const link = (home) => (rel, target, extra = {}) => {
    const i = target.indexOf(":");
    const to = i < 0 ? { localId: target } : { env: env[target.slice(0, i)], localId: target.slice(i + 1) };
    if (i >= 0 && target.slice(0, i) === home) delete to.env;
    return { rel, to, ...extra };
  };
  const text = (data) => [{ mediaType: "text/plain", data }];
  const complete = (links) => ({ view: { id: "v1", coverage: "complete" }, links });

  const places = { m1: {}, m2: {}, m3: {}, m4: {} };
  const pages = { m1: {}, m2: {}, m3: {}, m4: {} }; // extra documents next to a place

  // ------------------------------------------------------------------ m1
  {
    const L = link("m1");
    const P = places.m1;
    P["front"] = {
      observation: { visibility: "none", navigationOnly: true },
      exits: complete([
        L("item", "skill-colorize"),
        L("item", "skill-transcribe"),
        L("item", "sample-harbor"),
        L("item", "sample-street"),
        L("item", "artist-vale"),
      ]),
    };
    P["skill-colorize"] = {
      observation: {
        visibility: "full",
        summary: "Skill listing: colorize black-and-white photographs. Two public samples.",
        content: text("Colorizes scanned black-and-white prints. Samples: a harbour print and a street print.\n"),
      },
      exits: complete([
        L("item", "sample-harbor"),
        L("item", "sample-street"),
        L("author", "artist-vale"),
        L("related", "skill-transcribe"),
        L("up", "front"),
      ]),
    };
    P["skill-transcribe"] = {
      observation: {
        visibility: "full",
        summary: "Skill listing: transcribe handwritten ledgers. One public sample.",
        content: text("Transcribes handwritten ledger pages into rows of text.\n"),
      },
      exits: complete([L("item", "sample-ledger"), L("up", "front")]),
    };
    P["sample-harbor"] = {
      observation: {
        visibility: "full",
        summary: "Sample print: fishing boats at the east harbour. Photographer: I. Vale. No caption.",
        content: text("Print: fishing boats at the east harbour\nPhotographer: I. Vale\n"),
      },
      exits: complete([L("via", "album-harbor"), L("author", "artist-vale"), L("related", "skill-colorize")]),
    };
    P["sample-street"] = {
      observation: {
        visibility: "full",
        summary: "Sample print: a street of lantern shops beside a canal. Catalogued against the 1908 survey sheet.",
        content: text(
          "Print: a street of lantern shops beside a canal\nCaption: Willow Bank Road, looking north\nGrid D4: Willow Bank Road\nPhotographer: I. Vale\n"
        ),
      },
      exits: complete([L("via", "m2:map-1908"), L("author", "artist-vale"), L("related", "skill-colorize")]),
    };
    P["album-harbor"] = {
      observation: {
        visibility: "full",
        summary: "Album: harbour prints by I. Vale. Six prints, two shown here.",
        content: text("Album: harbour prints\nPhotographer: I. Vale\n"),
      },
      exits: {
        view: { id: "v1", coverage: "truncated" },
        links: [L("item", "sample-harbor"), L("item", "sample-quay"), L("author", "artist-vale")],
      },
    };
    P["sample-quay"] = {
      observation: {
        visibility: "full",
        summary: "Print: night market on the quay. Photographer: I. Vale.",
        content: text("Print: night market on the quay\nPhotographer: I. Vale\n"),
      },
      exits: complete([L("collection", "album-harbor"), L("author", "artist-vale")]),
    };
    P["artist-vale"] = {
      observation: {
        visibility: "full",
        summary: "Photographer profile: I. Vale, active in the harbour district.",
        content: text("Photographer: I. Vale\nDistrict: harbour\n"),
      },
      exits: {
        view: { id: "v1", coverage: "page", fromStart: true, next: "artist-vale.exits.2.json" },
        links: [L(REL_MADE, "sample-harbor"), L(REL_MADE, "sample-street")],
      },
    };
    pages.m1["artist-vale.exits.2.json"] = {
      place: "artist-vale",
      exits: {
        view: { id: "v1", coverage: "page", fromStart: false, next: null },
        links: [L(REL_MADE, "sample-quay"), L(REL_MADE, "sample-ledger")],
      },
    };
    P["sample-ledger"] = {
      observation: {
        visibility: "full",
        summary: "Sample: one handwritten page of a harbour ledger.",
        content: text("Ledger page, handwritten\nPhotographer: I. Vale\n"),
      },
      exits: complete([L("related", "skill-transcribe"), L("via", "m3:shelf-harbor")]),
    };
  }

  // ------------------------------------------------------------------ m2
  {
    const L = link("m2");
    const P = places.m2;
    P["desk"] = {
      observation: { visibility: "none", navigationOnly: true },
      exits: complete([
        L("item", "map-1908"),
        L("item", "map-1931"),
        L("item", "board-placenames"),
        L("item", "reading-room"),
      ]),
    };
    P["map-1908"] = {
      observation: {
        visibility: "full",
        summary: "Survey sheet, 1908.",
        content: text("Sheet: survey of 1908\nGrid C4: Lantern Row\nGrid D4: Willow Bank Road\nGrid D5: Ash Creek, open channel\n"),
      },
      exits: complete([
        L("successor-version", "map-1931"),
        L("related", "m1:sample-street"),
        L("replies", "board-placenames"),
        L("up", "desk"),
      ]),
      interaction: [{ action: "post", at: { localId: "board-placenames" } }],
    };
    P["map-1931"] = {
      observation: {
        visibility: "full",
        summary: "Revised survey sheet, 1931.",
        content: text("Sheet: revision of 1931\nGrid C4: Lantern Row\nGrid D4: Quay Road\nGrid D5: culvert\n"),
      },
      exits: complete([
        L("predecessor-version", "map-1908"),
        L("related", "m3:recording-quay"),
        L("replies", "board-placenames"),
        L("up", "desk"),
      ]),
      interaction: [{ action: "post", at: { localId: "board-placenames" } }],
    };
    P["board-placenames"] = {
      observation: {
        visibility: "full",
        summary: "Notice board: questions about names on the survey sheets. Visitors may ask whether they may post.",
        content: text("Board: names on the survey sheets\n"),
      },
      exits: complete([L("item", "thread-lantern-row"), L("up", "desk")]),
      interaction: [{ action: "post", at: { localId: "board-placenames" } }],
    };
    P["thread-lantern-row"] = {
      observation: {
        visibility: "full",
        summary: "Thread: Lantern Row or Lantern Road? Settled: Row on every sheet.",
        content: text("Question: Lantern Row or Lantern Road?\nAnswer: Row, on every sheet.\n"),
      },
      exits: complete([L("up", "board-placenames")]),
      interaction: [{ action: "reply", at: { localId: "thread-lantern-row" } }],
    };
    // Not listed by any other place. It only becomes a destination if someone
    // points to it.
    P["report-river-1930"] = {
      observation: {
        visibility: "full",
        summary: "Engineer's report, 1930: Ash Creek diverted into a culvert; the bank road rebuilt as a quay and renamed.",
        content: text(
          "Report: river works of 1930\nGrid D5: culvert\nGrid D4: Quay Road\nNote: the bank road was rebuilt as a quay and renamed in the same works\n"
        ),
      },
      exits: complete([L("related", "map-1908"), L("related", "map-1931")]),
    };
    P["reading-room"] = {
      observation: {
        visibility: "summary",
        summary: "Reading room catalogue. The full catalogue is for admitted readers.",
        body: "admission_required",
      },
      exits: complete([L("up", "desk")]),
    };
  }

  // ------------------------------------------------------------------ m3
  {
    const L = link("m3");
    const P = places.m3;
    P["shelf-harbor"] = {
      observation: { visibility: "none", navigationOnly: true },
      exits: complete([L("item", "recording-quay"), L("item", "recording-bell"), L("item", "annex")]),
    };
    P["recording-quay"] = {
      observation: {
        visibility: "full",
        summary: "Field recording, 1934: winches and a night market on Quay Road.",
        content: text("Recording: winches and a night market\nYear: 1934\nGrid D4: Quay Road\n"),
      },
      exits: complete([L("related", "m2:map-1931"), L("collection", "shelf-harbor")]),
    };
    P["recording-bell"] = {
      observation: {
        visibility: "full",
        summary: "Field recording: the harbour bell.",
        content: text("Recording: the harbour bell\n"),
      },
      exits: complete([]),
    };
    P["annex"] = {
      observation: { visibility: "full", summary: "Uncatalogued tapes.", content: text("Uncatalogued tapes\n") },
      exits: { view: { id: "v1", coverage: "sample" }, links: [] },
    };
  }

  // ------------------------------------------------------------------ m4
  {
    const L = link("m4");
    const P = places.m4;
    const note = (summary) => ({ visibility: "full", summary, content: text(summary + "\n") });
    P["bench"] = {
      observation: { visibility: "none", navigationOnly: true },
      exits: complete(
        [
          "empty-complete", "empty-sample", "empty-truncated", "paged", "paged-empty", "stale",
          "summary-only", "foreign-links", "inactive-link", "duplicate-links", "to-admission", "to-missing",
        ].map((x) => L("item", x))
      ),
    };
    P["empty-complete"] = { observation: note("A complete list with no exits."), exits: complete([]) };
    P["empty-sample"] = {
      observation: note("An empty sample."),
      exits: { view: { id: "v1", coverage: "sample" }, links: [] },
    };
    P["empty-truncated"] = {
      observation: note("An empty truncated list."),
      exits: { view: { id: "v1", coverage: "truncated" }, links: [] },
    };
    P["paged"] = {
      observation: note("Two pages of one view."),
      exits: { view: { id: "v7", coverage: "page", fromStart: true, next: "paged.exits.2.json" }, links: [L("item", "empty-complete")] },
    };
    pages.m4["paged.exits.2.json"] = {
      place: "paged",
      exits: { view: { id: "v7", coverage: "page", fromStart: false, next: null }, links: [L("item", "empty-sample"), L("up", "bench")] },
    };
    P["paged-empty"] = {
      observation: note("Two empty pages of one view."),
      exits: { view: { id: "v3", coverage: "page", fromStart: true, next: "paged-empty.exits.2.json" }, links: [] },
    };
    pages.m4["paged-empty.exits.2.json"] = {
      place: "paged-empty",
      exits: { view: { id: "v3", coverage: "page", fromStart: false, next: null }, links: [] },
    };
    P["stale"] = {
      observation: note("The second page belongs to another view."),
      exits: { view: { id: "v1", coverage: "page", fromStart: true, next: "stale.exits.2.json" }, links: [L("up", "bench")] },
    };
    pages.m4["stale.exits.2.json"] = {
      place: "stale",
      exits: { view: { id: "v2", coverage: "page", fromStart: false, next: null }, links: [] },
    };
    P["summary-only"] = {
      observation: { visibility: "summary", summary: "A summary; the body needs admission.", body: "admission_required" },
      exits: complete([L("up", "bench")]),
    };
    P["foreign-links"] = {
      observation: note("One link starts here, one starts elsewhere."),
      exits: complete([L("up", "bench"), L("item", "empty-sample", { from: { localId: "paged" } })]),
    };
    P["inactive-link"] = {
      observation: note("One active link and one retracted link."),
      exits: complete([
        L("up", "bench", { origin: "native" }),
        L("related", "empty-complete", { origin: "contributed", state: "retracted" }),
      ]),
    };
    P["duplicate-links"] = {
      observation: note("Two relations lead to the same place."),
      exits: complete([L("up", "bench"), L("collection", "bench"), L("related", "empty-complete")]),
    };
    P["to-admission"] = {
      observation: note("Leads to a place that needs admission."),
      exits: complete([L("related", "closed-stack"), L("up", "bench")]),
    };
    P["to-missing"] = {
      observation: note("Leads to a place that is not provided."),
      exits: complete([L("related", "no-such-place"), L("up", "bench")]),
    };
    P["closed-stack"] = { status: "ADMISSION_REQUIRED" };
  }

  // ------------------------------------------------------------- entries
  const entries = {
    m1: {
      view: { id: "v1", selection: "showcase", coverage: "complete" },
      places: ["front", "skill-colorize", "sample-harbor", "sample-street"],
    },
    m2: { view: { id: "v1", selection: "sample", coverage: "sample" }, places: ["map-1931", "board-placenames"] },
    m3: { view: { id: "v1", selection: "showcase", coverage: "complete" }, places: ["shelf-harbor"] },
    m4: { view: { id: "v1", selection: "showcase", coverage: "complete" }, places: ["bench"] },
  };

  // --------------------------------------------------------- documents
  // docs: path relative to the base of the environment -> JSON document
  const world = { config: { ...config, chainId }, env, names, places, pages, entries, docs: {}, bases: config.bases };
  for (const m of Object.keys(env)) {
    const base = config.bases[m];
    const docs = (world.docs[m] = {});
    docs["descriptor.json"] = {
      arw: "1",
      environment: env[m],
      name: names[m],
      transports: [
        { type: "https-json", version: "1", entry: base + "/entry.json", place: base + "/place/{localId}.json" },
      ],
    };
    docs["entry.json"] = {
      arw: "1",
      status: "OK",
      environment: env[m],
      view: entries[m].view,
      places: entries[m].places.map((localId) => ({ localId })),
    };
    for (const [localId, p] of Object.entries(places[m])) {
      docs["place/" + localId + ".json"] = placeDocument(env[m], localId, p);
    }
    for (const [file, p] of Object.entries(pages[m])) {
      docs["place/" + file] = { arw: "1", status: "OK", environment: env[m], place: { localId: p.place, version: "1" }, exits: p.exits };
    }
  }
  return world;
}

function placeDocument(environment, localId, p) {
  if (p.status && p.status !== "OK") return { arw: "1", status: p.status, environment, place: { localId } };
  const doc = { arw: "1", status: "OK", environment, place: { localId, version: p.version || "1" }, observation: p.observation, exits: p.exits };
  if (p.interaction) doc.interaction = p.interaction;
  return doc;
}

// Everything a host needs: url -> bytes, and per environment the descriptor
// URI and its digest.
function materialize(world) {
  const files = new Map();
  const manifest = {};
  for (const m of Object.keys(world.env)) {
    const base = world.bases[m];
    for (const [rel, doc] of Object.entries(world.docs[m])) files.set(base + "/" + rel, serialize(doc));
    const uri = base + "/descriptor.json";
    manifest[m] = { env: world.env[m], descriptorURI: uri, descriptorDigest: sha256Hex(files.get(uri)) };
  }
  return { files, manifest };
}

module.exports = { buildWorld, materialize, placeDocument, serialize, sha256Hex, id32, REL_MADE };
