import { readFileSync } from "node:fs";
import { posix } from "node:path";
import { Objects, oid } from "./git.js";

type Scope = "documentation" | "full";
type Comparison = { scope: Scope; fromTree?: string; toTree?: string; detail?: string };

export function documentationPaths(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length ||
    !value.every(pattern => typeof pattern === "string" && pattern.length <= 512 &&
      pattern.length > 0 && !/^[!/]|[\\\x00-\x1f\x7f]/u.test(pattern) && !pattern.split("/").includes("..")))
    throw new Error("Specify repository-relative documentation path globs");
  return value;
}

export function compareTrees(git: Objects, paths: string[], fromTree: string, toTree: string): Comparison {
  let raw: string;
  try {
    raw = git.git(["diff", "--raw", "--no-renames", "-z", oid(fromTree), oid(toTree), "--"]).out;
  } catch {
    return { scope: "full", fromTree, toTree, detail: "Tree differences are unavailable" };
  }
  const fields = raw ? raw.slice(0, -1).split("\0") : [];
  let docs = fields.length > 0 && fields.length % 2 === 0;
  for (let i = 0; docs && i < fields.length; i += 2) {
    // Include both modes so a deletion counts, while symlinks, executable files,
    // submodules and undecodable names use the full verification route.
    const regular = /^:(000000|100644) (000000|100644) [0-9a-f]+ [0-9a-f]+ [AMD]$/.test(fields[i]);
    const path = fields[i + 1];
    docs = regular && !path.includes("\uFFFD") && paths.some(pattern => posix.matchesGlob(path, pattern));
  }
  return { scope: docs ? "documentation" : "full", fromTree, toTree };
}

export function ownerScope(policyPath: string, directory: string, base: string, head: string, before?: string) {
  const paths = documentationPaths(JSON.parse(readFileSync(policyPath, "utf8")).documentationPaths);
  const git = new Objects(directory, "", "", Date.now() + 60_000);
  const inputs = { base, head, ...(before === undefined ? {} : { before }) };
  oid(base);
  oid(head);
  if (before !== undefined) oid(before);
  if (git.git(["rev-parse", "--is-bare-repository"]).out !== "true")
    throw new Error("Scope classification requires a trusted bare Git repository");
  try {
    const toTree = git.mergeTree(base, head);
    if (toTree === null)
      return { ...inputs, scope: "full", detail: "Head conflicts with the integration base", conflict: true };
    const fromTree = before === undefined ? git.tree(base) : git.mergeTree(base, before);
    if (fromTree === null)
      return { ...inputs, scope: "full", detail: "Previous revision conflicts with the integration base" };
    return { ...inputs, ...compareTrees(git, paths, fromTree, toTree) };
  } catch {
    return { ...inputs, scope: "full", detail: "Comparison inputs are unavailable" };
  }
}
