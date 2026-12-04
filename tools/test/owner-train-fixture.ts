import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { add, fixture, git } from "./train-runtime-fixture.ts";

const cli = process.env.METHODOLOGY_TRAIN_BIN ?? fileURLToPath(new URL("../dist/train.js", import.meta.url));
export const repository = "example/disposable", branch = "integration/nightly", workflow = ".github/workflows/test.yml";
export const repoPath = "/repos/" + repository;

export function setup(t: TestContext, target = branch) {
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
