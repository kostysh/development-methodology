import assert from "node:assert/strict";
import { test } from "node:test";
import { repoPath, setup } from "./owner-train-fixture.ts";
import { git } from "./train-runtime-fixture.ts";

test("owner Ready admission checks the provider actor and rechecks mutable submission inputs before writing", t => {
  const f = setup(t, "main");
  const item = f.ready(1, "change");
  const other = f.ready(2, "independent");
  const path = repoPath + "/pulls/1";
  const pr = f.endpoints[path] as { head: { sha: string; ref: string }; body: string; draft: boolean; base: { sha: string } };
  const timeline = f.endpoints[repoPath + "/issues/1/timeline?per_page=100&page=1"] as { actor: { id: number } }[];
  timeline[0].actor.id = 99;
  assert.match(f.run("owner-prepare", [item]).stderr, /Unauthorized GitHub Ready actor/);
  timeline[0].actor.id = 42;
  const grant = f.endpoints[repoPath + "/collaborators/submitter/permission"] as { permission: string };
  grant.permission = "read";
  assert.match(f.run("owner-prepare", [item]).stderr, /lacks repository write authority/);
  grant.permission = "write";
  assert.match(f.run("owner-prepare", [{ ...item, handoff: { ...item.handoff, event: 42 } }]).stderr, /Missing or changed GitHub Ready/);
  assert.match(f.run("owner-prepare", [{ ...item, head: other.head }]).stderr, /Missing author evidence binding/);
  const candidate = f.prepare([item]);
  f.result(candidate, "success");
  for (const [changes, expected] of [
    [{ draft: true }, /eligibility/],
    [{ head: { ...pr.head, ref: "elsewhere" } }, /eligibility/],
    [{ head: { ...pr.head, sha: other.head } }, /eligibility/],
    [{ base: { ...pr.base, sha: other.head } }, /eligibility/],
    [{ body: "Depends-On: #2" }, /dependencies changed/],
    [{ body: "Heading\rDepends-On: #2" }, /dependencies changed/],
    [{ body: "Depends-On: #1" }, /Invalid dependency declaration/],
    [{ body: "Depends-On #2" }, /Invalid dependency declaration/],
    [{ body: "Depends-On=#2" }, /Invalid dependency declaration/],
    [{ body: "Depends-On#2" }, /Invalid dependency declaration/],
    [{ body: "Depends-On 2" }, /Invalid dependency declaration/],
    [{ body: "Depends-On: #2 " }, /Invalid dependency declaration/],
  ] as const) {
    // The change takes effect after the last candidate CI read and before the lease.
    f.endpoints.afterCi = { path, changes };
    assert.match(f.run("owner-publish", [item], candidate).stderr, expected);
    assert.equal(git(f.remote, "rev-parse", "main"), f.base);
  }
  delete f.endpoints.afterCi;
  git(f.remote, "update-ref", "refs/heads/" + item.handoff.ref, other.head);
  assert.match(f.run("owner-publish", [item], candidate).stderr, /PR source or head moved/);
  git(f.remote, "update-ref", "refs/heads/" + item.handoff.ref, item.head);
  pr.body = "The words Depends-On: #99 in this sentence are ordinary PR prose.";
  assert.equal(f.run("owner-publish", [item], candidate).status, 0);
  assert.equal(git(f.remote, "rev-parse", "main"), candidate);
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

test("owner Ready profile accepts exact independent PASS for an unobservable transition and holds a known unauthorized actor", t => {
  const f = setup(t, "main");
  const ready = f.ready(1, "same-batch");
  const reviewed = f.pull(2, "independently-reviewed");
  const timeline = repoPath + "/issues/2/timeline?per_page=100&page=1";
  const transitions = [
    { event: "ready_for_review", id: 1002, created_at: "2026-01-03T11:05:00Z", actor: { id: 99, login: "other[bot]" } },
    { event: "ready_for_review", id: 1000, created_at: "2026-01-03T11:00:00Z", actor: { id: 42, login: "submitter" } },
  ];
  f.endpoints[timeline] = transitions;
  assert.match(f.run("owner-prepare", [ready, reviewed]).stderr, /Unauthorized GitHub Ready actor for #2/);
  transitions[1].created_at = transitions[0].created_at;
  assert.match(f.run("owner-prepare", [ready, reviewed]).stderr, /Unauthorized GitHub Ready actor for #2/);
  transitions[1].event = "convert_to_draft";
  assert.match(f.run("owner-prepare", [ready, reviewed]).stderr, /returned to Draft: #2/);
  delete f.endpoints[timeline];
  const stale = { ...reviewed, review: { ...reviewed.review, base: ready.head } };
  assert.match(f.run("owner-prepare", [ready, stale]).stderr, /Missing independent PASS/);
  const candidate = f.prepare([ready, reviewed]);
  f.result(candidate, "success");
  f.endpoints[timeline] = [
    { event: "ready_for_review", id: 1002, created_at: "2026-01-03T11:05:00Z", actor: { id: 42, login: "submitter" } },
  ];
  f.endpoints.afterCi = { path: timeline, changes: { 0: { event: "convert_to_draft", id: 1003,
    created_at: "2026-01-03T11:06:00Z", actor: { id: 42, login: "submitter" } } } };
  assert.match(f.run("owner-publish", [ready, reviewed], candidate).stderr, /returned to Draft: #2/);
  assert.equal(git(f.remote, "rev-parse", "main"), f.base);
  delete f.endpoints.afterCi;
  delete f.endpoints[timeline];
  const published = f.run("owner-publish", [ready, reviewed], candidate);
  assert.equal(published.status, 0, published.stderr);
  assert.deepEqual(JSON.parse(published.stdout).pulls, [1, 2]);
  assert.equal(git(f.remote, "rev-parse", "main"), candidate);
});
