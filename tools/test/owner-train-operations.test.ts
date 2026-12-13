import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { repository, repoPath, setup } from "./owner-train-fixture.ts";
import { git } from "./train-runtime-fixture.ts";

test("owner scopes the combined candidate, finishes docs first and requires fresh CI and baseline for the next pair", t => {
  const f = setup(t, "main");
  const doc = f.ready(1, "docs/guide.md");
  const runtime = f.ready(2, "runtime");
  const dependentDoc = f.ready(3, "docs/dependent.md", [2]);
  const controller = "a".repeat(40);
  const receipt = join(f.root, "baseline.json");
  Object.assign(f.profile, { documentationPaths: ["docs/**/*.md"], baseline: { controller, receipt } });
  f.profile.workflows[0].jobs.push(Object.assign({ name: "Runtime", steps: ["Exercise"] }, { scope: "full" }));
  const jobEndpoint = repoPath + "/actions/runs/100/attempts/1/jobs?per_page=100&page=1";
  function baseline(base: string, candidate: string, behavior = candidate, verifiedController = controller) {
    const integrity = { status: "pass", controller, base, candidate, evidence: "integrity receipt" };
    f.save(receipt, { repository, branch: "main", integrity,
      behavior: { ...integrity, controller: verifiedController, candidate: behavior, evidence: "behavior receipt" } });
  }
  assert.match(f.run("owner-prepare", [doc, dependentDoc]).stderr, /dependency #2/);
  const old = f.prepare([runtime, dependentDoc]);
  f.result(old, "success");
  const prepared = f.run("owner-prepare", [doc]);
  assert.equal(prepared.status, 0, prepared.stderr);
  const docs = JSON.parse(prepared.stdout);
  assert.equal(docs.scope, "documentation");
  assert.equal(docs.toTree, git(f.remote, "rev-parse", docs.candidate + "^{tree}"));
  f.result(docs.candidate, "success");
  baseline(f.base, docs.candidate, old);
  assert.match(f.run("owner-publish", [doc], docs.candidate).stderr, /behavior.*different controller or candidate pair/);
  baseline(f.base, docs.candidate, docs.candidate, "b".repeat(40));
  assert.match(f.run("owner-publish", [doc], docs.candidate).stderr, /behavior.*different controller or candidate pair/);
  baseline(f.base, docs.candidate);
  const publishedDoc = f.run("owner-publish", [doc], docs.candidate);
  assert.equal(publishedDoc.status, 0, publishedDoc.stderr);
  const target = () => git(f.remote, "rev-parse", "main");
  assert.equal(target(), docs.candidate);
  Object.assign(f.endpoints[repoPath + "/pulls/1"] as object, { state: "closed", merged: true });
  for (const pr of [runtime, dependentDoc]) {
    Object.assign(f.endpoints[repoPath + "/pulls/" + pr.pr] as object, { base: { ref: "main", sha: target() } });
  }
  assert.match(f.run("owner-publish", [runtime, dependentDoc], old).stderr, /Integration base moved/);
  const next = f.run("owner-prepare", [runtime, dependentDoc], undefined, target());
  assert.equal(next.status, 0, next.stderr);
  const { candidate, scope, toTree } = JSON.parse(next.stdout);
  assert.equal(scope, "full");
  assert.equal(toTree, git(f.remote, "rev-parse", candidate + "^{tree}"));
  assert.notEqual(candidate, old);
  assert.match(f.run("owner-publish", [runtime, dependentDoc], old, target()).stderr, /reconstructed batch/);
  f.result(candidate, "success");
  const jobs = (f.endpoints[jobEndpoint] as { jobs: object[] }).jobs;
  const runtimeJob = { name: "Runtime", head_sha: candidate, run_id: 100, status: "completed", conclusion: "skipped",
    steps: [{ name: "Exercise", status: "completed", conclusion: "success" }] };
  jobs.push(runtimeJob);
  assert.match(f.run("owner-publish", [runtime, dependentDoc], candidate, target()).stdout, /lacks successful required evidence/);
  runtimeJob.conclusion = "success";
  assert.match(f.run("owner-publish", [runtime, dependentDoc], candidate, target()).stderr, /integrity.*different controller or candidate pair/);
  assert.equal(target(), docs.candidate);
  baseline(target(), candidate);
  const success = f.run("owner-publish", [runtime, dependentDoc], candidate, target());
  assert.equal(success.status, 0, success.stderr);
  assert.equal(target(), candidate);
  assert.equal(JSON.parse(success.stdout).baseline.controller, controller);
});

test("owner scope compares real contribution trees after merge and rebase, including deletions and unknown paths", t => {
  const f = setup(t, "main");
  const doc = f.pull(1, "docs/guide.md");
  const runtime = f.pull(2, "runtime");
  git(f.remote, "update-ref", "refs/heads/main", runtime.head);
  git(f.edit, "checkout", "--detach", doc.head);
  git(f.edit, "merge", "--no-edit", runtime.head);
  writeFileSync(join(f.edit, "docs/guide.md"), "updated\n");
  git(f.edit, "commit", "-am", "documentation update after merge");
  git(f.edit, "push", f.remote, "HEAD:refs/heads/merged-doc");
  const merged = git(f.remote, "rev-parse", "merged-doc");
  git(f.edit, "checkout", "--detach", doc.head);
  git(f.edit, "rebase", runtime.head);
  writeFileSync(join(f.edit, "docs/guide.md"), "rebased update\n");
  git(f.edit, "commit", "-am", "documentation update after rebase");
  git(f.edit, "push", f.remote, "HEAD:refs/heads/rebased-doc");
  const rebased = git(f.remote, "rev-parse", "rebased-doc");
  git(f.edit, "rm", "docs/guide.md");
  git(f.edit, "commit", "-m", "remove documentation");
  git(f.edit, "push", f.remote, "HEAD:refs/heads/removed-doc");
  const removed = git(f.remote, "rev-parse", "removed-doc");
  const newRuntime = f.pull(4, "unknown-input");
  const policy = join(f.root, "scope.json");
  f.save(policy, { documentationPaths: ["docs/**/*.md"] });

  function scope(head: string, before?: string) {
    const r = f.invoke("owner-scope", policy, f.remote, runtime.head, head, ...(before ? ["--before", before] : []));
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  }
  for (const head of [merged, rebased]) {
    const result = scope(head, doc.head);
    assert.equal(result.scope, "documentation");
    assert.equal(result.base, runtime.head);
    assert.equal(result.before, doc.head);
    assert.equal(result.head, head);
    assert.equal(result.toTree, git(f.remote, "rev-parse", head + "^{tree}"));
  }
  assert.equal(scope(removed, rebased).scope, "documentation");
  assert.equal(scope(newRuntime.head, merged).scope, "full");
  assert.equal(scope(merged, "0".repeat(40)).scope, "full");
  assert.equal(scope(merged, merged).scope, "full");
});

test("owner hold delivery resumes a pending decision and deduplicates a lost POST response", t => {
  const f = setup(t, "main");
  const held = f.pull(1, "one");
  const independent = f.pull(2, "two");
  const next = f.pull(3, "three");
  const decisions = join(f.root, "holds.json");
  const first = { pr: held.pr, head: held.head, reason: "draft" };
  const second = { pr: independent.pr, head: independent.head, reason: "dependency", dependency: held.pr };
  f.save(decisions, [first, second]);
  const run = (withInput = true) => f.invoke("owner-notify", f.profileFile, ...(withInput ? [decisions] : []));
  const comments = () => JSON.parse(readFileSync(join(f.root, "comments.json"), "utf8"));
  assert.match(run().stderr, /explicit profile authorization/);
  assert.throws(comments, { code: "ENOENT" });
  Object.assign(f.profile, { notifyHolds: true });
  f.endpoints.refuseComment = held.pr;
  f.endpoints.loseCommentResponse = true;
  const during = run();
  assert.equal(during.status, 1, during.stderr);
  assert.deepEqual(JSON.parse(during.stdout).pending, [first]);
  assert.equal(comments()[2].length, 1);
  assert.match(comments()[2][0].body, /Prerequisite PR #1/);
  delete f.endpoints.refuseComment;
  Object.assign(f.endpoints[repoPath + "/pulls/1"] as object, { state: "closed" });
  assert.equal(run(false).status, 0);
  assert.equal(run().status, 0);
  assert.equal(comments()[1].length, 1);
  assert.equal(comments()[2].length, 1);
  const conflict = { ...first, reason: "conflict" };
  f.save(decisions, [conflict]);
  f.endpoints.deferReadAfterPost = held.pr;
  assert.equal(run().status, 1);
  assert.equal(comments()[1].length, 2);
  delete f.endpoints.deferReadAfterPost;
  assert.equal(run(false).status, 0);
  assert.equal(comments()[1].length, 2);
  f.save(decisions, [first, conflict, { ...first, head: next.head }]);
  const delivered = run();
  assert.equal(delivered.status, 0, delivered.stderr);
  assert.equal(comments()[1].length, 3);
  assert.equal(JSON.parse(delivered.stdout).delivered.at(-1).permalink,
    "https://github.com/" + repository + "/pull/1#issuecomment-102");
  f.save(decisions, [{ ...first, text: "private diagnostic marker" }]);
  assert.match(run().stderr, /Invalid hold decision/);
  assert.equal(comments()[1].length, 3);
});
