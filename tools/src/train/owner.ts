import { lstatSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { gitPath } from "../baseline/git.js";
import { gates, trustedPath, type Gate } from "./config.js";
import { Objects, oid } from "./git.js";
import { GitHub } from "./github.js";
import { candidateCi, validateOwnerWorkflow, type OwnerWorkflow } from "./owner-ci.js";
import { deliverOwnerHolds, type HoldHost } from "./owner-holds.js";
import { compareTrees, documentationPaths } from "./owner-scope.js";
import { verifyUnselectedHead } from "./operate.js";
import { command } from "./process.js";
import { authorityLock, save } from "./state.js";

type Profile = {
  repository: string; branch: string; ownerLogin: string; controlBase: string; defaultControlBase: string;
  protectedPaths: string[]; checks: Gate[]; workflows: OwnerWorkflow[];
  ownerAdmission?: "ready-pr"; readyActors?: number[];
  documentationPaths?: string[];
  baseline?: { controller: string; receipt: string };
  notifyHolds?: boolean;
};
type SubmissionEvidence = {
  repository: string; branch: string; pr: number; head: string; ref: string; evidence: string;
};
type Review = SubmissionEvidence & { base: string; verdict: string; reviewer: string };
type Handoff = SubmissionEvidence & { event: number };
type Item = { pr: number; head: string; ref: string; review?: Review; handoff?: Handoff; dependencies: number[] };
type Batch = { base: string; pulls: Item[] };
type Operation = "owner-prepare" | "owner-check" | "owner-publish";

function need(ok: unknown, detail: string): asserts ok {
  if (!ok) throw new Error(detail);
}
function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}
function line(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= 512 && !/[\x00-\x1f\x7f\u2028\u2029]/u.test(value);
}
function readLocal(path: string) {
  const parent = dirname(path);
  trustedPath(path);
  trustedPath(parent, true);
  need(!(lstatSync(parent).mode & 0o077) && lstatSync(path).nlink === 1,
    "Store the profile and batch in private operator directories, outside project checkouts");
  // Files written by a PR checkout must never select the repository, control baseline or evidence.
  const inside = command("git", ["rev-parse", "--git-dir"], {
    cwd: parent, deadline: Date.now() + 10_000, allowed: [0,128],
  });
  need(inside.code === 128 && inside.err.startsWith("fatal: not a git repository"),
    "Profile and batch must be outside any Git repository");
  return JSON.parse(readFileSync(path, "utf8"));
}
function profile(path: string): Profile {
  const c: Profile = readLocal(path);
  need(c && typeof c.repository === "string" && /^[A-Za-z0-9-]+\/[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(c.repository) &&
    typeof c.ownerLogin === "string" && /^[A-Za-z0-9-]+$/.test(c.ownerLogin) && line(c.branch),
    "Specify a github.com owner login, repository and target branch");
  need(c.ownerAdmission === undefined || (c.ownerAdmission === "ready-pr" && c.branch !== "integration/nightly" &&
    Array.isArray(c.readyActors) && c.readyActors.length && c.readyActors.every(positive)),
    "Ready admission requires the default branch and authorized GitHub actor IDs");
  if (c.documentationPaths !== undefined) documentationPaths(c.documentationPaths);
  if (c.baseline !== undefined) {
    need(c.baseline && line(c.baseline.receipt), "Specify the private baseline receipt path");
    oid(c.baseline.controller);
  }
  need(c.notifyHolds === undefined || typeof c.notifyHolds === "boolean", "Invalid hold notification setting");
  if (c.branch === "integration/nightly") {
    oid(c.controlBase);
    oid(c.defaultControlBase);
  }
  c.checks ??= [];
  need(Array.isArray(c.checks), "Specify PR checks as an array");
  need(Array.isArray(c.protectedPaths), "Specify the protected project CI and deployment control paths");
  c.protectedPaths = [".github", ...c.protectedPaths.map(p => gitPath(p, true).replace(/\/$/, ""))];
  need(Array.isArray(c.workflows) && c.workflows.length, "Specify mandatory candidate workflows");
  return c;
}
function confirmedTip(path: string, c: Profile): string {
  if (!lstatSync(path, { throwIfNoEntry: false })) return c.controlBase;
  let record;
  try {
    record = readLocal(path);
    need(record?.repository === c.repository && record.branch === c.branch &&
      Object.keys(record).every(k => ["repository","branch","tip","pending"].includes(k)), "unexpected checkpoint fields");
    oid(record.tip);
  } catch {
    throw new Error("Invalid integration tip checkpoint; reconcile " + path + " before continuing");
  }
  need(!Object.hasOwn(record, "pending"), "Unconfirmed prior publication; reconcile " + path + " before continuing");
  return record.tip;
}
function batch(path: string, c: Profile): Batch {
  const b: Batch = readLocal(path);
  oid(b.base);
  need(Array.isArray(b.pulls) && b.pulls.length && new Set(b.pulls.map(p => p.pr)).size === b.pulls.length,
    "Specify a nonempty ordered batch of unique PRs");
  for (const p of b.pulls) {
    oid(p.head);
    need(positive(p.pr) && Array.isArray(p.dependencies) && p.dependencies.every(positive) &&
      !p.dependencies.includes(p.pr), "Invalid PR or dependencies");
    const authorHandoff = c.ownerAdmission === "ready-pr" && p.review === undefined;
    const evidence = authorHandoff ? p.handoff : p.review;
    const bound = evidence && evidence.repository === c.repository && evidence.branch === c.branch &&
      evidence.pr === p.pr && evidence.head === p.head && line(evidence.ref) && line(evidence.evidence);
    if (authorHandoff) {
      need(bound && positive(p.handoff?.event), "Missing author evidence binding the Ready event, head and ref for #" + p.pr);
    } else {
      need(bound && p.review?.base === b.base && p.review.verdict === "PASS" && line(p.review.reviewer),
        "Missing independent PASS for exact repository, target, base, PR, source ref and head: #" + p.pr);
    }
    if (c.ownerAdmission === "ready-pr")
      need((authorHandoff || p.handoff === undefined) && new Set(p.dependencies).size === p.dependencies.length,
        "Use one admission record and unique dependencies for PR #" + p.pr);
    p.ref = evidence!.ref;
  }
  return b;
}

// Keep the owner's existing logged-in gh/keyring session. Git never reads credentials from
// the project or checks out its tree. No authenticated process runs candidate scripts.
function ghSession(): NodeJS.ProcessEnv {
  const { HOME, GH_CONFIG_DIR, XDG_CONFIG_HOME, XDG_DATA_HOME, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env;
  return { HOME, GH_CONFIG_DIR, XDG_CONFIG_HOME, XDG_DATA_HOME, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS,
    GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1" };
}
class OwnerReader extends GitHub {
  constructor(c: Profile, deadline: number, readonly directory: string) { super(c, "", deadline); }
  override api<T>(path: string): T {
    // All owner API requests are reads. Git handles the two allowed ref writes.
    const result = command("gh", ["api", "--hostname", "github.com", "-X", "GET", path],
      { cwd: this.directory, deadline: this.deadline, env: ghSession(), allowed: [0,1,2,4] });
    need(result.code === 0, "Owner gh could not read " + path + " (exit " + result.code +
      "). Check the logged-in github.com account, keyring access and repository permissions from this schedule.");
    return JSON.parse(result.out) as T;
  }
  submitted(item: Item, useBody: boolean) {
    if (!useBody) return this.get(item.pr);
    const raw = this.api<Parameters<GitHub["pull"]>[0] & { body: unknown }>(this.repo("pulls/" + item.pr));
    need(raw.body === null || typeof raw.body === "string", "Cannot read PR description: #" + item.pr);
    const deps = new Set<number>();
    for (const row of (raw.body ?? "").split(/\r\n|[\r\n]/)) {
      if (!/^Depends-On(?:\s*[:=#]|\s+[+-]?\d|\s*$)/i.test(row.trimStart())) continue;
      const match = /^Depends-On: #([1-9]\d*)$/.exec(row);
      const pr = Number(match?.[1]);
      need(positive(pr) && pr !== item.pr, "Invalid dependency declaration on #" + item.pr);
      deps.add(pr);
    }
    need(deps.size === item.dependencies.length && item.dependencies.every(pr => deps.has(pr)),
      "Declared dependencies changed on #" + item.pr);
    return this.pull(raw);
  }
  verifyReady(item: Item, actors: number[]) {
    type Event = { id: number; event: string; created_at: string; actor: { id: number; login: string } | null };
    let latest: Event[] = [];
    try {
      const observed = this.pages<Event>(this.repo("issues/" + item.pr + "/timeline"))
        .filter(row => row.event === "ready_for_review" || row.event === "convert_to_draft")
        .map(row => ({ row, time: Date.parse(row.created_at) }));
      observed.sort((a, b) => b.time - a.time);
      if (observed.every(row => Number.isFinite(row.time))) {
        const time = observed[0]?.time;
        latest = observed.filter(row => row.time === time).map(row => row.row);
      }
    } catch { /* An unreadable timeline can use exact independent PASS. */ }
    need(latest.every(event => event.event !== "convert_to_draft"), "PR returned to Draft: #" + item.pr);
    need(latest.every(event => !positive(event.actor?.id) || actors.includes(event.actor.id)),
      "Unauthorized GitHub Ready actor for #" + item.pr);
    const event = latest.length === 1 ? latest[0] : undefined;
    const actor = event?.actor;
    if (!actor || !positive(actor.id) || typeof actor.login !== "string" || !/^[A-Za-z0-9-]+$/.test(actor.login)) {
      need(item.review, "Missing or changed GitHub Ready transition for #" + item.pr);
      return;
    }
    let grant;
    try {
      grant = this.api<{ permission: string; user?: { id: number } }>(
        this.repo("collaborators/" + actor.login + "/permission"));
    } catch {
      need(item.review, "Cannot verify GitHub Ready actor authority for #" + item.pr);
      return;
    }
    need(grant.user?.id === actor.id && ["write", "admin"].includes(grant.permission),
      "GitHub Ready actor lacks repository write authority for #" + item.pr);
    need(item.review || event?.id === item.handoff?.event, "Missing or changed GitHub Ready transition for #" + item.pr);
  }
  postHold(pr: number, body: string, authorityFd: number) {
    command("gh", ["api", "--hostname", "github.com", "-X", "POST", this.repo("issues/" + pr + "/comments"), "--input", "-"],
      { cwd: this.directory, deadline: this.deadline, env: ghSession(), authorityFd, input: JSON.stringify({ body }) });
  }
}
class OwnerObjects extends Objects {
  stamp?: string;
  override git(args: string[], allowed = [0], extra: NodeJS.ProcessEnv = {}) {
    const clock = this.stamp ? { GIT_AUTHOR_DATE: this.stamp, GIT_COMMITTER_DATE: this.stamp } : {};
    return super.git(args, allowed, { ...ghSession(), ...clock, ...extra, GIT_ALLOW_PROTOCOL: "https",
      GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "credential.https://github.com.helper",
      GIT_CONFIG_VALUE_0: "!gh auth git-credential", GIT_CONFIG_KEY_1: "http.followRedirects", GIT_CONFIG_VALUE_1: "false" });
  }
  stage(candidate: string, branch: string) {
    const ref = "refs/heads/" + branch;
    const existing = this.git(["ls-remote", "--refs", "--exit-code", "--", this.remote, ref], [0,2]);
    if (existing.code === 2) {
      this.git(["push", "--porcelain", "--force-with-lease=" + ref + ":", "--", this.remote, oid(candidate) + ":" + ref]);
    }
    need(this.fetch(ref) === candidate, "Candidate branch changed or already points elsewhere");
  }
}

function admit(gh: OwnerReader, o: OwnerObjects, c: Profile, b: Batch, checks: Gate[]) {
  const admitted = new Set<number>();
  for (const item of b.pulls) {
    const p = gh.submitted(item, c.ownerAdmission === "ready-pr");
    need(gh.eligible(p) && p.draft === false && p.number === item.pr && p.head === item.head && p.ref === item.ref &&
      p.baseSha === b.base && !p.ref.startsWith("methodology-candidates/"), "PR eligibility or reviewed revision changed: #" + item.pr);
    if (c.ownerAdmission === "ready-pr") {
      gh.verifyReady(item, c.readyActors!);
      need(o.fetch("refs/pull/" + item.pr + "/head") === item.head &&
        o.fetch("refs/heads/" + item.ref) === item.head, "PR source or head moved: #" + item.pr);
    }
    if (checks.length) {
      const results = gh.results(p, checks);
      const failed = checks.filter((_, i) => results[i].exitCode !== 0);
      need(!failed.length, "Missing or unsuccessful checks on #" + p.number + ": " + failed.map(g => g.name).join(", "));
    }
    for (const dep of item.dependencies) {
      if (admitted.has(dep)) continue;
      const previous = gh.get(dep);
      need(previous.number === dep && previous.sameRepo && previous.target === c.branch && previous.merged &&
        o.git(["merge-base", "--is-ancestor", oid(previous.head), b.base], [0,1,128]).code === 0,
        "Missing integrated or earlier dependency #" + dep + " for #" + item.pr);
    }
    admitted.add(item.pr);
  }
}
function controls(c: Profile, paths: string[]) {
  const blocked = paths.filter(path => c.protectedPaths.some(root =>
    path === root || path.startsWith(root + "/") || root.startsWith(path + "/")));
  need(!blocked.length, "Protected CI or deployment controls changed: " + blocked.map(p => JSON.stringify(p)).join(", "));
}

function baselineEvidence(c: Profile, base: string, candidate: string) {
  if (!c.baseline) return;
  const receipt = readLocal(c.baseline.receipt);
  need(receipt?.repository === c.repository && receipt.branch === c.branch,
    "Protected baseline receipt belongs to a different target");
  for (const check of ["integrity", "behavior"] as const) {
    const result = receipt[check];
    need(result?.controller === c.baseline.controller && result.base === base && result.candidate === candidate,
      "Protected baseline " + check + " belongs to a different controller or candidate pair");
    need(result.status === "pass" && line(result.evidence),
      "Missing protected baseline " + check + " result for the candidate pair");
  }
  return { controller: c.baseline.controller, integrity: receipt.integrity.evidence as string,
    behavior: receipt.behavior.evidence as string };
}

export async function ownerTrain(op: Operation, profilePath: string, batchPath: string, expected?: string) {
  const c = profile(profilePath);
  const b = batch(batchPath, c);
  if (op !== "owner-prepare") oid(expected);
  const deadline = Date.now() + 10 * 60_000;
  const dir = mkdtempSync(join(tmpdir(), "methodology-owner-"));
  try {
    const gh = new OwnerReader(c, deadline, dir);
    const viewer = gh.api<{login:string}>("/user");
    need(viewer.login?.toLowerCase() === c.ownerLogin.toLowerCase(), "Active gh login differs from the commissioned owner");
    const meta = gh.api<{full_name:string; default_branch:string}>("/repos/" + c.repository);
    const legacy = c.branch === "integration/nightly";
    need(meta.full_name === c.repository && line(meta.default_branch) &&
      !meta.default_branch.startsWith("methodology-candidates/") &&
      (legacy ? meta.default_branch !== c.branch : meta.default_branch === c.branch),
    "The owner train target must be the default branch or the legacy integration/nightly test branch");
    const o = new OwnerObjects(dir, "https://github.com/" + c.repository + ".git", c.branch, deadline);
    o.init();
    const checkpoint = profilePath + ".tip.json";
    function verifyTip() {
      const confirmed = legacy ? confirmedTip(checkpoint, c) : b.base;
      let live;
      try { live = o.base(); }
      catch { throw new Error("Cannot read the integration branch; reconcile the remote ref and owner access"); }
      need(live === b.base && b.base === confirmed,
        legacy ? "Integration base moved or differs from the last confirmed tip; reconcile the branch and obtain fresh review"
          : "Integration base moved during this batch; use the current default-branch tip and rebuild the batch");
    }
    verifyTip();
    function bindWorkflow<T extends { path: string; blob: string }>(w: T): T {
      need(w && typeof w.path === "string" && /^\.github\/workflows\/[a-zA-Z0-9._-]+\.ya?ml$/.test(w.path),
        "Specify a GitHub Actions workflow path");
      const blob = oid(o.git(["rev-parse", "--verify", b.base + ":" + w.path]).out);
      need(!legacy || blob === w.blob, "Unapproved workflow: " + w.path);
      return { ...w, blob };
    }
    let workflows = c.workflows.map(w => validateOwnerWorkflow(bindWorkflow(w)));
    need(new Set(workflows.map(w => w.id)).size === workflows.length, "Duplicate candidate workflow");
    if (c.documentationPaths)
      need(workflows.some(w => w.jobs.some(job => !job.scope)), "Documentation candidates require unconditional CI");
    const checks = c.checks.map(g => !legacy && g?.workflow ? { ...g, workflow: bindWorkflow(g.workflow) } : g);
    need(gates(checks, legacy) && checks.every(g => g.workflow?.publicRead !== true),
      "Specify the PR checks and their trusted publishers");
    if (legacy) {
      need(o.git(["merge-base", "--is-ancestor", c.controlBase, b.base], [0,1,128]).code === 0,
        "Integration base is outside the commissioned control baseline");
      controls(c, o.delta(c.controlBase, b.base));
    }
    admit(gh, o, c, b, checks);
    // Rebuilding from the same immutable inputs gives the same commit, including its timestamp.
    o.stamp = o.git(["show", "-s", "--format=%cI", b.base]).out;
    let candidate = b.base;
    for (const p of b.pulls) {
      if (c.ownerAdmission !== "ready-pr")
        need(o.fetch("refs/pull/" + p.pr + "/head") === p.head, "PR head moved: #" + p.pr);
      controls(c, o.paths(b.base, p.head));
      const merged = o.merge(candidate, p.head);
      need(merged, "Merge conflict on #" + p.pr);
      need(merged !== candidate, "Already included PR head: #" + p.pr);
      candidate = merged;
    }
    controls(c, o.delta(b.base, candidate));
    const scope = c.documentationPaths && compareTrees(o, c.documentationPaths, o.tree(b.base), o.tree(candidate));
    if (scope?.scope === "documentation")
      workflows = workflows.map(w => ({ ...w, jobs: w.jobs.filter(job => !job.scope) })).filter(w => w.jobs.length);
    const candidateBranch = "methodology-candidates/" + candidate;
    const receipt = { repository: c.repository, branch: c.branch, base: b.base, candidate, candidateBranch,
      pulls: b.pulls.map(p => p.pr), ...(scope ? scope : {}) };
    function checkDefaultControls() {
      if (!legacy) return;
      const current = o.fetch("refs/heads/" + meta.default_branch);
      need(o.git(["merge-base", "--is-ancestor", c.defaultControlBase, current], [0,1,128]).code === 0,
        "Default branch is outside the commissioned control baseline");
      controls(c, o.delta(c.defaultControlBase, current));
    }
    function checkUnselected() {
      const excluded = gh.list().filter(p => !receipt.pulls.includes(p.number));
      for (const p of excluded) verifyUnselectedHead(o, p, candidate);
      return excluded;
    }
    if (op === "owner-prepare") {
      checkUnselected();
      checkDefaultControls();
      if (c.ownerAdmission === "ready-pr") {
        verifyTip();
        admit(gh, o, c, b, checks);
      }
      o.stage(candidate, candidateBranch);
      return { ...receipt, status: "prepared" };
    }
    need(expected === candidate && o.fetch("refs/heads/" + candidateBranch) === candidate,
      "Tested candidate does not match reconstructed batch or candidate branch");
    const ci = candidateCi(gh, c.repository, candidateBranch, candidate, workflows);
    if (ci.status !== "pass") return { ...receipt, ...ci };
    if (op === "owner-check") {
      const baseline = baselineEvidence(c, b.base, candidate);
      return { ...receipt, ...ci, ...(baseline ? { baseline } : {}) };
    }
    // A public PR head remains mutable. Re-read all admission evidence before the base lease;
    // GitHub cannot atomically lock the PR metadata and the target with the owner's Free account.
    const release = authorityLock(profilePath, false);
    try {
      verifyTip();
      const excluded = checkUnselected();
      checkDefaultControls();
      const baseline = baselineEvidence(c, b.base, candidate);
      admit(gh, o, c, b, checks);
      const target = { repository: c.repository, branch: c.branch };
      // A killed process or uncertain push leaves its intent for explicit reconciliation.
      if (legacy) save(checkpoint, { ...target, tip: b.base, pending: candidate });
      o.authorityFd = release.fd;
      o.publish(b.base, candidate);
      try {
        need(o.base() === candidate, "Integration branch moved");
        // GitHub may update indirect merge state after the ref. Bound the total polling window.
        const end = Math.min(deadline, Date.now() + 12_000);
        const reader = new OwnerReader(c, end, dir);
        let waiting = b.pulls;
        while (waiting.length) {
          waiting = waiting.filter(p => {
            const after = reader.submitted(p, c.ownerAdmission === "ready-pr");
            need(after.number === p.pr && after.sameRepo && after.target === c.branch && after.ref === p.ref &&
              after.head === p.head && after.draft === false && (after.open || after.merged),
              "PR changed after final admission: #" + p.pr);
            return after.open || !after.merged;
          });
          if (waiting.length) {
            need(Date.now() + 1000 < end, "GitHub has not confirmed merged PRs: " + waiting.map(p => "#" + p.pr).join(", "));
            await sleep(1000);
          }
        }
        for (const p of excluded) {
          const after = gh.get(p.number);
          need(!after.merged, "Excluded PR unexpectedly merged: #" + p.number);
          if (after.open && after.target === c.branch) verifyUnselectedHead(o, after, candidate);
        }
        need(o.base() === candidate, "Integration branch moved during PR reconciliation");
        if (legacy) save(checkpoint, { ...target, tip: candidate });
      } catch (error) {
        throw new Error("Publication occurred; reconcile before any retry or deployment: " + (error as Error).message);
      }
      return { ...receipt, ...ci, ...(baseline ? { baseline } : {}), status: "published" };
    } finally { release(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

export function ownerNotify(profilePath: string, decisionsPath?: string) {
  const c = profile(profilePath);
  need(c.notifyHolds === true, "Owner hold comments require explicit profile authorization");
  const dir = mkdtempSync(join(tmpdir(), "methodology-owner-notify-"));
  try {
    const gh = new OwnerReader(c, Date.now() + 60_000, dir);
    const viewer = gh.api<{ login: string; id: number }>("/user");
    need(viewer.login?.toLowerCase() === c.ownerLogin.toLowerCase() && positive(viewer.id),
      "Active gh login differs from the commissioned owner");
    const release = authorityLock(profilePath, false);
    try {
      const host: HoldHost = {
        github: gh, post: (pr, body) => gh.postHold(pr, body, release.fd),
      };
      return deliverOwnerHolds(c, viewer.id, profilePath + ".holds.json", host, readLocal, decisionsPath);
    } finally { release(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
