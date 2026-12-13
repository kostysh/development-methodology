import { createHash } from "node:crypto";
import { lstatSync } from "node:fs";
import { oid } from "./git.js";
import type { GitHub } from "./github.js";
import { save } from "./state.js";

type Target = { repository: string; branch: string };
const messages = {
  draft: "The PR is a draft. Submit the checked revision when it is ready.",
  admission: "The required admission evidence could not be verified. Restore the authorized handoff or review.",
  declaration: "A dependency declaration is invalid or has changed. Check the current description and resubmit.",
  dependency: "A prerequisite PR is still outstanding. Integrate it before retrying this PR.",
  conflict: "The PR conflicts in the integration batch. Resolve the conflict on the source branch and resubmit.",
  protected: "The PR changes protected controls. Use the separately authorized review and integration route.",
  "ci-missing": "A required check has no verified result. Restore its evidence before retrying.",
  "ci-pending": "A required check is still running. The train will retry when it finishes.",
  "ci-failed": "A required check failed. Inspect its result and correct the cause before retrying.",
  candidate: "The combined candidate could not be verified. Check its evidence. The train will retry after diagnosis.",
  "time-limit": "The pass reached its time limit before verification. The train will retry in a later pass.",
  infrastructure: "The required inputs or runner were unavailable. The train will retry after access is restored.",
};
type Reason = keyof typeof messages;
type Decision = { pr: number; head: string; reason: Reason; dependency?: number; candidate?: string;
  run?: { id: number; attempt: number } };
type Delivery = { decision: Decision; permalink?: string };
type Comment = { id: number; html_url: string; user: { id: number } | null; body: string | null };
export type HoldHost = { github: Pick<GitHub, "repo" | "pages" | "get">; post(pr: number, body: string): void };

function positive(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function decisions(input: unknown): Decision[] {
  if (!Array.isArray(input)) throw new Error("Specify an array of hold decisions");
  return input.map((d: Decision) => {
    if (!d || typeof d !== "object" || !positive(d.pr) || typeof d.reason !== "string" ||
      !Object.hasOwn(messages, d.reason) ||
      !Object.keys(d).every(key => ["pr", "head", "reason", "dependency", "candidate", "run"].includes(key)) ||
      (d.reason === "dependency" ? !positive(d.dependency) || d.dependency === d.pr : d.dependency !== undefined) ||
      (d.reason === "candidate" ? d.candidate === undefined : d.candidate !== undefined) ||
      (d.run !== undefined && (!d.run || !positive(d.run.id) || !positive(d.run.attempt) ||
        Object.keys(d.run).length !== 2 || !(d.reason.startsWith("ci-") || d.reason === "candidate"))))
      throw new Error("Invalid hold decision. Use an approved reason and verified numeric locators");
    oid(d.head);
    if (d.candidate !== undefined) oid(d.candidate);
    return d;
  });
}

function key(d: Decision) {
  return createHash("sha256").update(JSON.stringify([d.pr, d.head, d.reason, d.dependency, d.candidate])).digest("hex");
}

function message(d: Decision, repo: string, marker: string) {
  const reason = messages[d.reason];
  const links: string[] = [];
  if (d.dependency) links.push("[Prerequisite PR #" + d.dependency + "](" + repo + "/pull/" + d.dependency + ")");
  if (d.candidate) links.push("[Combined candidate](" + repo + "/commit/" + d.candidate + ")");
  if (d.run) links.push("[CI attempt](" + repo + "/actions/runs/" + d.run.id + "/attempts/" + d.run.attempt + ")");
  if (!links.length) links.push("[PR and checks](" + repo + "/pull/" + d.pr + (d.reason.startsWith("ci-") ? "/checks" : "") + ")");
  return "The integration train held this PR at `" + d.head + "`.\n\n" + reason +
    "\n\n" + links.join(" · ") + "\n\n" + marker;
}

export function deliverOwnerHolds(target: Target, writer: number, path: string, host: HoldHost,
  readLocal: (path: string) => unknown, input?: string) {
  const state = { repository: target.repository, branch: target.branch, writer };
  const entries = new Map<string, Delivery>();
  const repo = "https://github.com/" + target.repository;
  if (lstatSync(path, { throwIfNoEntry: false })) {
    const stored = readLocal(path) as typeof state & { entries: Delivery[] };
    if (stored?.repository !== state.repository || stored.branch !== state.branch || stored.writer !== writer ||
      !Array.isArray(stored.entries)) throw new Error("Hold journal belongs to a different target or writer");
    const saved = decisions(stored.entries.map(e => e?.decision));
    for (const [i, decision] of saved.entries()) entries.set(key(decision), { ...stored.entries[i], decision });
  }
  const requested = input === undefined ? [] : decisions(readLocal(input));
  for (const decision of requested) {
    const id = key(decision);
    if (!entries.has(id)) entries.set(id, { decision });
  }
  const persist = () => save(path, { ...state, entries: [...entries.values()] });
  if (requested.length) persist();

  const pending = new Set<number>();
  const delivered: Delivery[] = [];
  const requestedKeys = new Set(requested.map(key));
  for (const [id, entry] of entries) {
    const d = entry.decision;
    if (entry.permalink) {
      if (requestedKeys.has(id)) delivered.push(entry);
      continue;
    }
    if (pending.has(d.pr)) continue;
    const endpoint = host.github.repo("issues/" + d.pr + "/comments");
    const marker = "<!-- methodology-hold:" + id + " -->";
    const body = message(d, repo, marker);
    function readback() {
      const matches = host.github.pages<Comment>(endpoint)
        .filter(row => row.user?.id === writer && row.body?.endsWith("\n\n" + marker));
      if (!matches.length) return;
      const comment = matches[0];
      const permalink = repo + "/pull/" + d.pr + "#issuecomment-" + comment.id;
      if (matches.length !== 1 || comment.body !== body || !positive(comment.id) || comment.html_url !== permalink)
        throw new Error("Hold comment readback is ambiguous");
      return permalink;
    }
    try {
      let permalink = readback();
      if (!permalink) {
        const pr = host.github.get(d.pr);
        if (pr.number !== d.pr || pr.target !== target.branch) throw new Error("Hold target changed");
        try { host.post(d.pr, body); } catch { /* The write may have succeeded. Confirm it below. */ }
        permalink = readback();
      }
      if (!permalink) throw new Error("Hold delivery remains unconfirmed");
      entry.permalink = permalink;
    } catch {
      pending.add(d.pr);
      continue;
    }
    persist();
    delivered.push(entry);
  }
  return { status: pending.size ? "hold" : "delivered", delivered,
    pending: [...entries.values()].filter(entry => !entry.permalink).map(entry => entry.decision) };
}
