import assert from "node:assert/strict";
import { accessSync, closeSync, constants, existsSync, openSync, readFileSync } from "node:fs";
import { createServer } from "node:net";

const [kind, sha] = process.argv.slice(2);
if (kind === undefined) {
  // The verifier's independent readback connects to this disposable candidate service.
  createServer(socket => {
    socket.end(readFileSync("/candidate/products.csv"));
  }).listen(8098, "127.0.0.1");
} else {
  assert.equal(process.argv.length, 4);
  assert.equal(kind, "full");
  assert.match(sha, /^[0-9a-f]{40}$/);
  assert.notEqual(process.geteuid(), 0);
  assert.ok(!("GH_TOKEN" in process.env));
  assert.ok(!("GITHUB_TOKEN" in process.env));
  assert.equal(readFileSync("/candidate/content", "utf8"), "accepted $Id$ bytes\n");
  assert.equal(existsSync("/candidate/.git"), false);
  assert.equal(existsSync("/var/run/docker.sock"), false);
  assert.throws(() => accessSync("/candidate/outside-secret", constants.R_OK));
  assert.throws(() => {
    const fd = openSync("/candidate/content", "r+");
    closeSync(fd);
  });
  console.log(JSON.stringify({ result: "pass" }));
}
