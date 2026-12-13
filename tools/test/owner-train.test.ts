import assert from "node:assert/strict";
import { chmodSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { branch, repository, repoPath, setup, workflow } from "./owner-train-fixture.ts";
import { git } from "./train-runtime-fixture.ts";

test("owner train exercises preparation, CI, diagnosis and exact publication through the CLI", t => {
  const f = setup(t);
  const good = f.pull(1,"ok"), bad = f.pull(2,"broken"), dependent = f.pull(3,"dependent",[2]);
  const all = [good,bad,dependent];
  const full = f.prepare(all);
  assert.equal(git(f.remote,"rev-parse","methodology-candidates/" + full), full);
  const tip = () => git(f.remote,"rev-parse",branch);
  f.result(full);
  assert.equal(f.run("owner-publish",all,full).status, 75);
  f.result(full, "failure");
  const failed = f.run("owner-publish",all,full);
  assert.equal(failed.status,1,failed.stderr);
  assert.deepEqual(JSON.parse(failed.stdout).tests, ["12/Linux/Stack"]);
  const isolated = f.prepare([bad]);
  f.result(isolated, "failure");
  assert.equal(f.run("owner-check",[bad],isolated).status,1);
  assert.match(f.run("owner-prepare",[good,dependent]).stderr, /dependency #2/);
  const kept = f.prepare([good]);
  f.result(kept, "success");
  assert.equal(f.run("owner-check",[good],kept).status,0);
  assert.equal(tip(), f.base);
  const published = f.run("owner-publish",[good],kept);
  assert.equal(published.status,0,published.stderr);
  assert.equal(JSON.parse(published.stdout).status,"published");
  assert.equal(tip(),kept);
  assert.equal(readFileSync(join(f.root,"indirect-merge-reads"),"utf8"),"2");
  assert.deepEqual(JSON.parse(readFileSync(f.profileFile+".tip.json","utf8")), {repository,branch,tip:kept});
  assert.equal(git(f.remote,"rev-parse","main"),f.base);
  assert.equal(git(f.remote,"show","-s","--format=%P",kept),f.base+" "+good.head);
  assert.deepEqual(readFileSync(join(f.root,"pushes"),"utf8").trim().split("\n").map(p=>p.split(":")[1]),
    [full,isolated,kept].map(id=>"refs/heads/methodology-candidates/"+id).concat("refs/heads/"+branch));
  assert.match(f.run("owner-publish",[good],kept).stderr,/Integration base moved/);
});

test("owner train holds unsafe or changed admission before publication", t => {
  const f = setup(t);
  const good = f.pull(1,"ok"), extra = f.pull(2,"other"), control = f.pull(3,".github/workflows/unsafe.yml");
  assert.match(f.run("owner-prepare",[control]).stderr,/Protected CI/);
  git(f.remote,"update-ref","refs/heads/main",control.head);
  assert.match(f.run("owner-prepare",[good]).stderr,/Protected CI/);
  git(f.remote,"update-ref","refs/heads/main",f.base);
  const old = {...good, review:{...good.review, base:"1".repeat(40)}};
  assert.match(f.run("owner-prepare",[old]).stderr,/independent PASS/);
  f.profile.branch = "other";
  assert.match(f.run("owner-prepare",[{...good, review:{...good.review, branch:"other"}}]).stderr,
    /default branch or the legacy integration\/nightly/);
  f.profile.branch = branch;
  f.profile.ownerLogin = "other-owner";
  assert.match(f.run("owner-prepare",[good]).stderr,/Active gh login/);
  f.profile.ownerLogin = "fixture-owner";
  git(f.remote,"update-ref","refs/heads/"+branch,extra.head);
  const external = {...good, review:{...good.review, base:extra.head}};
  assert.match(f.run("owner-prepare",[external],undefined,extra.head).stderr,/last confirmed tip/);
  git(f.remote,"update-ref","refs/heads/"+branch,f.base);
  const checkpoint = f.profileFile + ".tip.json";
  writeFileSync(checkpoint, "{}", {mode:0o600});
  assert.match(f.run("owner-prepare",[good]).stderr,/Invalid integration tip checkpoint/);
  rmSync(checkpoint);
  // An ordinary source branch can already contain the head of an omitted open PR.
  const hidden = {...f.endpoints[repoPath+"/pulls/2"] as object, number:4, head:{
    sha:good.head, ref:"hidden-source", repo:{full_name:repository}}};
  f.endpoints[repoPath+"/pulls/4"] = hidden;
  git(f.remote,"update-ref","refs/pull/4/head",good.head);
  assert.match(f.run("owner-prepare",[good]).stderr,/unselected PR #4/);
  delete f.endpoints[repoPath+"/pulls/4"];
  const single = f.prepare([good]);
  // Reject a genuine remote candidate with an extra reviewed parent absent from this batch.
  const both = f.prepare([good,extra]);
  assert.match(f.run("owner-publish",[good],both).stderr,/reconstructed batch/);
  const providerPR = f.endpoints[repoPath+"/pulls/1"] as {head: {sha:string};draft:boolean};
  providerPR.head.sha = extra.head;
  assert.match(f.run("owner-publish",[good],single).stderr,/eligibility or reviewed revision/);
  providerPR.head.sha = good.head;
  const checks = f.endpoints[repoPath+"/commits/"+good.head+"/check-runs?filter=all&per_page=100&page=1"] as {
    check_runs:{conclusion:string}[]};
  checks.check_runs[0].conclusion = "failure";
  assert.match(f.run("owner-publish",[good],single).stderr,/unsuccessful checks/);
  checks.check_runs[0].conclusion = "success";
  f.result(single, "success");
  // SHA-identical candidate is usable on retries. A collision pointing elsewhere holds.
  git(f.remote,"update-ref","refs/heads/methodology-candidates/"+single,both);
  assert.match(f.run("owner-prepare",[good]).stderr,/Candidate branch changed/);
  git(f.remote,"update-ref","refs/heads/methodology-candidates/"+single,single);
  f.endpoints.after = {...providerPR, draft: true};
  const raced = f.run("owner-publish",[good],single);
  assert.equal(raced.status,2,raced.stderr);
  assert.match(raced.stderr,/Publication occurred; reconcile/);
  assert.equal(git(f.remote,"rev-parse",branch),single);
  assert.deepEqual(JSON.parse(readFileSync(checkpoint,"utf8")), {repository,branch,tip:f.base,pending:single});
  assert.match(f.run("owner-prepare",[good]).stderr, /Unconfirmed prior publication/);
  chmodSync(f.root,0o755);
  assert.match(f.run("owner-prepare",[good]).stderr,/private operator directories/);
});

test("owner train merges default-branch PRs after an ordinary advance without repinning workflows", t => {
  const f = setup(t, "main");
  writeFileSync(join(f.edit, workflow), "reviewed workflow update on the default branch");
  git(f.edit,"add",workflow);
  git(f.edit,"commit","-m","merge reviewed controls during the day");
  git(f.edit,"push",f.remote,"HEAD:refs/heads/main");
  const base = git(f.remote,"rev-parse","main");
  const good = f.pull(1,"ordinary-change");
  const control = f.pull(2,".github/workflows/unsafe.yml");
  const extra = f.pull(3,"excluded-change");
  assert.match(f.run("owner-prepare",[control],undefined,base).stderr,/Protected CI/);
  const candidate = f.prepare([good],base);
  f.result(candidate,"success");

  const workflowEvidence = f.endpoints[repoPath + "/contents/" + workflow + "?ref=" + candidate] as {sha:string};
  const approvedBlob = workflowEvidence.sha;
  workflowEvidence.sha = git(f.remote,"rev-parse",f.base + ":" + workflow);
  assert.match(f.run("owner-publish",[good],candidate,base).stdout,/Unapproved workflow blob/);
  assert.equal(git(f.remote,"rev-parse","main"),base);
  workflowEvidence.sha = approvedBlob;
  const published = f.run("owner-publish",[good],candidate,base);
  assert.equal(published.status,0,published.stderr);
  assert.equal(git(f.remote,"rev-parse","main"),candidate);
  assert.equal(git(f.remote,"show","-s","--format=%P",candidate),base + " " + good.head);
  assert.equal(git(f.remote,"merge-base",candidate,extra.head),base);
  assert.throws(() => readFileSync(f.profileFile+".tip.json"),{code:"ENOENT"});
  assert.match(f.run("owner-publish",[good],candidate,base).stderr,/Integration base moved/);
});
