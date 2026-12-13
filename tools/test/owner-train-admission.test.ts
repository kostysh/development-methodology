import assert from "node:assert/strict";
import { test } from "node:test";
import { repoPath, setup } from "./owner-train-fixture.ts";
import { git } from "./train-runtime-fixture.ts";

test("owner Ready admission uses current PR metadata and rechecks mutable inputs before writing", t => {
  const f = setup(t, "main");
  const item = f.ready(1, "change");
  const other = f.ready(2, "independent");
  const path = repoPath + "/pulls/1";
  const pr = f.endpoints[path] as { head: { sha: string; ref: string }; body: string; draft: boolean; base: { sha: string } };
  const { ref: _ref, ...missingRef } = item;
  assert.match(f.run("owner-prepare", [missingRef]).stderr, /Expected source ref/);
  assert.match(f.run("owner-prepare", [{ ...item, head: other.head }]).stderr, /eligibility/);
  pr.draft = true;
  assert.match(f.run("owner-prepare", [item]).stderr, /eligibility/);
  pr.draft = false;
  const candidate = f.prepare([item]);
  f.result(candidate, "success");
  for (const [changes, expected] of [
    [{ draft: true }, /eligibility/],
    [{ head: { ...pr.head, ref: "elsewhere" } }, /eligibility/],
    [{ head: { ...pr.head, sha: other.head } }, /eligibility/],
    [{ head: { ...pr.head, repo: {full_name: "example/fork"} } }, /eligibility/],
    [{ base: { ...pr.base, sha: other.head } }, /eligibility/],
    [{ body: "Depends-On: #2" }, /dependencies changed/],
    [{ body: "Heading\r\nDepends-On: #2" }, /dependencies changed/],
    [{ body: "Depends-On: #1" }, /Invalid dependency declaration/],
    [{ body: "Depends-On: 2" }, /Invalid dependency declaration/],
    [{ body: "Depends-On: #2 \t" }, /dependencies changed/],
  ] as const) {
    // The change takes effect after the last candidate CI read and before the lease.
    f.endpoints.afterCi = { path, changes };
    assert.match(f.run("owner-publish", [item], candidate).stderr, expected);
    assert.equal(git(f.remote, "rev-parse", "main"), f.base);
  }
  delete f.endpoints.afterCi;
  git(f.remote, "update-ref", "refs/pull/1/head", other.head);
  assert.match(f.run("owner-publish", [item], candidate).stderr, /PR head moved/);
  assert.equal(git(f.remote, "rev-parse", "main"), f.base);
  git(f.remote, "update-ref", "refs/pull/1/head", item.head);

  pr.body = "Depends-On: #2 \t\r\nThe words Depends-On: #99 in this sentence are ordinary PR prose.";
  const ordered = [other, { ...item, dependencies: [2] }];
  const verified = f.prepare(ordered);
  f.result(verified, "success");
  assert.equal(f.run("owner-check", ordered, verified).status, 0);
  assert.equal(f.run("owner-publish", ordered, verified).status, 0);
  assert.equal(git(f.remote, "rev-parse", "main"), verified);
});

test("owner Ready batches hold conflicts and invalid predecessors and preserve independent PRs", t => {
  const f = setup(t, "main");
  const first = f.ready(1, "shared", [], "first");
  const second = f.ready(2, "shared", [], "second");
  const independent = f.ready(3, "independent");
  const dependent = f.ready(4, "guide.md", [2]);
  const cyclic = [f.ready(5, "a", [6]), f.ready(6, "b", [5])];
  const protectedChange = f.ready(7, ".github/workflows/other.yml");
  f.profile.protectedPaths.push("protected/");
  const protectedDirectory = f.ready(8, "protected/guide.md");
  assert.match(f.run("owner-prepare", [first, second, independent, dependent]).stderr, /Merge conflict on #2/);
  assert.match(f.run("owner-prepare", [first, independent, dependent]).stderr, /Missing integrated or earlier dependency #2/);
  assert.match(f.run("owner-prepare", cyclic).stderr, /Missing integrated or earlier dependency #6/);
  assert.match(f.run("owner-prepare", [protectedChange]).stderr, /Protected CI/);
  assert.match(f.run("owner-prepare", [protectedDirectory]).stderr, /Protected CI.*protected\/guide.md/);
  const remaining = [first, independent];
  const candidate = f.prepare(remaining);
  f.result(candidate, "success");
  const published = f.run("owner-publish", remaining, candidate);
  assert.equal(published.status, 0, published.stderr);
  assert.deepEqual(JSON.parse(published.stdout).pulls, [1, 3]);
  assert.equal(git(f.remote, "rev-parse", "main"), candidate);
  for (const excluded of [second, dependent, ...cyclic, protectedChange, protectedDirectory])
    assert.equal(git(f.remote, "merge-base", candidate, excluded.head), f.base);
});

test("owner Ready is opt-in and legacy profiles still require independent PASS", t => {
  const f = setup(t, "main");
  const { review, ...ready } = f.pull(1, "independently-reviewed");
  assert.match(f.run("owner-prepare", [{ ...ready, ref: review.ref }]).stderr, /Missing independent PASS/);
  const stale = { ...ready, review: { ...review, base: ready.head } };
  assert.match(f.run("owner-prepare", [stale]).stderr, /Missing independent PASS/);
  f.prepare([{ ...ready, review }]);

  const nightly = setup(t);
  const item = nightly.ready(1, "legacy-branch");
  assert.match(nightly.run("owner-prepare", [item]).stderr, /Ready admission requires the default branch/);
});
