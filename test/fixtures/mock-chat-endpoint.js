#!/usr/bin/env node
"use strict";
// A stand-in for a chat endpoint, for tests only. It holds no model: every
// answer is computed from the request alone. Prints the port it listens on.
//
//   /          answers with a JSON object inside a code fence
//   /empty     answers {}
//   /prose     answers without any JSON object
//   /fail      answers HTTP 500
// Requests without the key "test-key" get HTTP 401.

const http = require("http");

const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (d) => (raw += d));
  req.on("end", () => {
    if (req.url === "/fail") {
      res.writeHead(500);
      res.end("no");
      return;
    }
    if (req.headers.authorization !== "Bearer test-key") {
      res.writeHead(401);
      res.end("no");
      return;
    }
    let content;
    if (req.url === "/prose") content = "I would rather not answer in JSON.";
    else if (req.url === "/empty") content = "{}";
    else {
      const body = JSON.parse(raw);
      const told = JSON.parse(body.messages[body.messages.length - 1].content);
      const reply = { note: "was at " + told.place + " after " + told.lastPlaces.length + " places; model " + body.model, dwell: 1 };
      if (told.exits[0]) reply.weights = { [told.exits[0].id]: 5, e99: 7 };
      if (told.lastPlaces.length >= 1) reply.question = "What links " + told.lastPlaces[0].place + " and " + told.place + "?";
      content = "Here is my answer:\n```json\n" + JSON.stringify(reply, null, 1) + "\n```\n";
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content } }] }));
  });
});
server.listen(0, "127.0.0.1", () => console.log(server.address().port));
