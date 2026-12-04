import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { add, fixture, git } from "./train-runtime-fixture.ts";

const cli = process.env.METHODOLOGY_TRAIN_BIN ?? fileURLToPath(new URL("../dist/train.js", import.meta.url));
const repository = "example/disposable", branch = "integration/nightly", workflow = ".github/workflows/test.yml";
const repoPath = "/repos/" + repository;

function setup(t: TestContext, target = branch) {
  const branch = target;
  const root = fixture();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const bin = join(root, "bin"), remote = join(root, "remote.git"), edit = join(root, "author");
  mkdirSync(bin);
  mkdirSync(join(edit, ".github/workflows"), { recursive: true });
  writeFileSync(join(edit, workflow), "fixture workflow bytes");
  git(edit, "add", "."); git(edit, "commit", "-m", "commission workflow");
  git(edit, "push", remote, ...[...new Set(["main", branch])].map(ref => "HEAD:refs/heads/" + ref));
  const base = git(edit, "rev-parse", "HEAD"), blob = git(edit, "rev-parse", base + ":" + workflow);
  const legacy = branch === "integration/nightly";
  const profile = { repository, branch, ownerLogin: "fixture-owner",
    ...(legacy ? {controlBase: base, defaultControlBase: base} : {}), protectedPaths: ["ops"],
    checks: [{ name: "Required", appId: 808 }], workflows: [{ id: 12, path: workflow, ...(legacy ? {blob} : {}),
      jobs: [{ name: "Linux", steps: ["Stack"] }] }] };
  const endpoints: Record<string,unknown> = {
    "/user": {login: "fixture-owner", id: 17}, [repoPath]: {full_name: repository, default_branch: "main"},
  };
  const profileFile = join(root, "profile.json"), batchFile = join(root, "batch.json"), apiFile = join(root, "api.json");
  function save(path: string, value: unknown) { writeFileSync(path, JSON.stringify(value), { mode: 0o600 }); }
  function pull(pr: number, path: string, dependencies: number[] = [], value = "1") {
    const head = add(root, pr, path, value), ref = "work/" + pr;
    git(remote, "update-ref", "refs/heads/" + ref, head);
    const currentBase = git(remote, "rev-parse", branch);
    endpoints[repoPath + "/pulls/" + pr] = {number: pr, head: {sha: head, ref, repo: {full_name: repository}},
      base: {ref: branch, sha: currentBase}, labels: [], state: "open", merged: false, draft: false,
      body: dependencies.map(n => "Depends-On: #" + n).join("\n")};
    endpoints[repoPath + "/commits/" + head + "/check-runs?filter=all&per_page=100&page=1"] = {
      check_runs: [{id: pr * 10, name: "Required", head_sha: head, app: {id: 808}, status: "completed", conclusion: "success"}],
    };
    return {pr, head, dependencies, review: {repository, branch, base: currentBase, pr, head, ref, verdict: "PASS",
      reviewer: "fixture-independent-" + pr, evidence: "fixture-review-record-" + pr}};
  }

  // The installed entry point uses ordinary git with real objects and leases. Translate just
  // its one permitted HTTPS endpoint to the isolated bare origin. No network or account writes.
  const realGit = spawnSync("which", ["git"], {encoding:"utf8"}).stdout.trim();
  writeFileSync(join(bin,"git"), `#!/usr/bin/env node
const {spawnSync} = require("node:child_process");
const fs = require("node:fs");
let args = process.argv.slice(2);
const url = ${JSON.stringify("https://github.com/" + repository + ".git")};
if (args.includes(url)) {
  if (process.env.GIT_ALLOW_PROTOCOL !== "https" || process.env.GIT_CONFIG_VALUE_0 !== "!gh auth git-credential" ||
      process.env.GIT_CONFIG_GLOBAL !== "/dev/null" || args[1] !== "core.hooksPath=/dev/null" || process.env.GH_TOKEN) process.exit(98);
  args = args.map(a => a === url ? ${JSON.stringify(remote)} : a);
  process.env.GIT_ALLOW_PROTOCOL = "file";
  if (args.includes("push")) fs.appendFileSync(${JSON.stringify(join(root, "pushes"))}, args.at(-1) + "\\n");
}
process.exit(spawnSync(${JSON.stringify(realGit)}, args, {stdio:"inherit"}).status ?? 99);
`, {mode:0o700});
  writeFileSync(join(bin,"gh"), `#!/usr/bin/env node
const fs = require("node:fs"), {execFileSync} = require("node:child_process");
const args = process.argv.slice(2);
if (args.slice(0,4).join(" ") !== "api --hostname github.com -X" ||
    process.env.GH_CONFIG_DIR !== ${JSON.stringify(root)} || process.env.GH_TOKEN || process.env.GITHUB_TOKEN) process.exit(91);
const endpoints = JSON.parse(fs.readFileSync(${JSON.stringify(apiFile)}));
const commentsFile = ${JSON.stringify(join(root, "comments.json"))};
const comments = fs.existsSync(commentsFile) ? JSON.parse(fs.readFileSync(commentsFile)) : {};
const [, api, owner, repo, issues, commentPr, resource] = args[5].split("?")[0].split("/");
const commentPath = api === "repos" && owner === "example" && repo === "disposable" && issues === "issues" &&
  resource === "comments" && Number(commentPr) > 0;
if (args[4] === "POST") {
  if (args.length !== 8 || args.slice(6).join(" ") !== "--input -" || !commentPath) process.exit(91);
  const pr = Number(commentPr);
  const {body} = JSON.parse(fs.readFileSync(0, "utf8"));
  const journal = JSON.parse(fs.readFileSync(${JSON.stringify(profileFile + ".holds.json")}));
  if (!journal.entries.some(entry => entry.decision.pr === pr && !entry.permalink)) process.exit(91);
  if (endpoints.refuseComment === pr) process.exit(1);
  const rows = comments[pr] ??= [];
  const id = 100 + rows.length;
  rows.push({id, user: {id: 17}, body, html_url: "https://github.com/example/disposable/pull/" + pr + "#issuecomment-" + id});
  fs.writeFileSync(commentsFile, JSON.stringify(comments));
  if (endpoints.deferReadAfterPost === pr)
    fs.writeFileSync(${JSON.stringify(join(root, "unconfirmed-comment"))}, String(pr));
  process.exit(endpoints.loseCommentResponse ? 1 : 0);
}
if (args.length !== 6 || args[4] !== "GET") process.exit(91);
let value = endpoints[args[5]];
if (commentPath) {
  if (endpoints.deferReadAfterPost === Number(commentPr) &&
      fs.existsSync(${JSON.stringify(join(root, "unconfirmed-comment"))})) process.exit(1);
  value = comments[commentPr] ?? [];
}
if (args[5].includes("/pulls?state=open&")) {
  value = Object.entries(endpoints).filter(([key, row]) => key.startsWith(${JSON.stringify(repoPath + "/pulls/")}) && row.state === "open").map(([,row]) => row);
}
if (args[5].includes("/attempts/1/jobs") && endpoints.afterCi) {
  const { path, changes } = endpoints.afterCi;
  Object.assign(endpoints[path], changes);
  delete endpoints.afterCi;
  fs.writeFileSync(${JSON.stringify(apiFile)}, JSON.stringify(endpoints));
}
if (args[5].includes("/pulls/") && value) {
  const gitArgs = ["--git-dir",${JSON.stringify(remote)}];
  const tip = execFileSync(${JSON.stringify(realGit)}, [...gitArgs,"rev-parse",${JSON.stringify(branch)}],{encoding:"utf8"}).trim();
  if (tip !== ${JSON.stringify(base)}) {
    if (endpoints.after?.number === value.number) value = endpoints.after;
    else if (require("node:child_process").spawnSync(${JSON.stringify(realGit)}, [...gitArgs,"merge-base","--is-ancestor",value.head.sha,tip]).status === 0) {
      const observed = ${JSON.stringify(join(root, "indirect-merge-reads"))};
      const count = fs.existsSync(observed) ? Number(fs.readFileSync(observed,"utf8")) : 0;
      fs.writeFileSync(observed,String(count+1));
      if (count > 0) value = {...value, state:"closed", merged:true};
    }
  }
}
if (value === undefined) { console.error(args[5]); process.exit(92); }
console.log(JSON.stringify(value));
`, {mode:0o700});
  function invoke(...args: string[]) {
    save(profileFile, profile); save(apiFile, endpoints);
    return spawnSync(process.execPath, [cli, ...args], {cwd: root, encoding:"utf8", env:{
      ...process.env, PATH: bin + ":" + process.env.PATH, GH_CONFIG_DIR: root,
      GH_TOKEN: "fixture-must-not-be-forwarded", GITHUB_TOKEN: "fixture-must-not-be-forwarded",
    }});
  }
  function run(op: string, pulls: object[], candidate?: string, currentBase = base) {
    save(batchFile, {base: currentBase, pulls});
    return invoke(op, profileFile, batchFile, ...(candidate ? [candidate] : []));
  }
  function prepare(pulls: object[], currentBase = base) {
    const result = run("owner-prepare", pulls, undefined, currentBase);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout).candidate as string;
  }
  function result(candidate: string, outcome?: "success" | "failure") {
    const name = "methodology-candidates/" + candidate;
    const url = repoPath + "/actions/workflows/12/runs?" + new URLSearchParams({ event:"push", branch:name, head_sha:candidate }) +
      "&per_page=100&page=1";
    endpoints[repoPath + "/contents/" + workflow + "?ref=" + candidate] = {
      type:"file", sha:git(remote, "rev-parse", candidate + ":" + workflow),
    };
    endpoints[url] = { workflow_runs: outcome ? [{id: 100, run_attempt: 1, workflow_id: 12, path: workflow, event:"push",
      head_branch: name, head_sha: candidate, status:"completed", conclusion: outcome,
      repository:{full_name:repository}, head_repository:{full_name:repository}}] : [] };
    endpoints[repoPath + "/actions/runs/100/attempts/1/jobs?per_page=100&page=1"] = {jobs:[{ name:"Linux",
      run_id:100, head_sha:candidate, status:"completed", conclusion:outcome, steps:[{name:"Stack",status:"completed",conclusion:outcome}]}]};
  }
  function ready(pr: number, path: string, dependencies: number[] = [], value?: string) {
    Object.assign(profile, { ownerAdmission: "ready-pr", readyActors: [42] });
    const submission = pull(pr, path, dependencies, value);
    const event = { id: 1000 + pr, event: "ready_for_review", created_at: "2026-01-03T11:00:00Z",
      actor: { id: 42, login: "submitter" } };
    endpoints[repoPath + "/issues/" + pr + "/timeline?per_page=100&page=1"] = [event];
    endpoints[repoPath + "/collaborators/submitter/permission"] = { permission: "write", user: {id: 42} };
    const { ref, head } = submission.review;
    return { pr, head, dependencies, handoff: { repository, branch, pr, head, ref, event: event.id,
      evidence: "fixture-record-" + head } };
  }
  return {root,remote,edit,profile,base,pull,ready,invoke,run,prepare,result,endpoints,profileFile,batchFile,save};
}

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
