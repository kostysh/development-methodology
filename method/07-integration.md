# Git, CI/CD, and integration

Concrete branches, commands, merge strategy, and required checks belong to
the [profile](../PROJECT-PROFILE.md). The prototype does not install CI and
does not assume it already exists. The absence of a pipeline is recorded
explicitly, not as its PASS.

## Steps

1. Create a task worktree and check the repository state.
2. Add only your own paths to a commit; review the staged diff.
3. Run the mandatory local checks before push.
4. Open a PR with the problem, result, risk, links, and evidence.
   For a substantial CI optimization, [compare full runs](#verify-a-ci-speedup)
   before integration.
5. Before merge, check base, head, conflicts, checks, findings, approvals,
   and the uniqueness of new IDs.
6. Use the integration route in the profile. If the [merge train](#merge-train)
   is enabled, submit the exact revision under the selected admission rule.
   Correct a returned revision on its editable task branch and obtain fresh
   admission. The train verifies the applicable checks on the combined
   candidate and continues with independent work. Re-read the PR, final
   commit and branches after integration.
7. After deploy, check the actually deployed revision.
8. Finish your own resources and synchronize the main checkout.

## Isolation and preparation

One task has an owner, a branch, and an isolated working state. For Git, a
task-owned worktree inside the repository is preferred. Before the first edit,
check root/remote, HEAD, base/upstream, index, dirty/untracked state,
worktrees, unfinished Git operations, and local instructions. Use a fresh
accepted base; other people's unpublished commits do not silently become part
of it.

The temporary worktrees root must be ignored. If setting it up requires a
preparatory change, make it within the permitted boundaries and check the
scope separately. An external directory is chosen by an explicit instruction
or an agreed constraint. Read-only research does not require a new worktree.

An existing worktree is continued only for the same task, after verifying
ownership. Do not use stash/reset/clean to hide someone else's state. A
worktree isolates files, but not ports, databases, credentials, or external
services.

## Commit and publication

Stage only explicit paths or hunks. Review the full staged diff and make sure
it contains no other people's files, secrets, or accidental generated outputs.
Keep commits meaningful and in the accepted format; a task ID is used for
traceability if it exists, not invented for the sake of form.

Before push, finish the mandatory local checks of the candidate being
published. Check the current rules of the target branch, approvals, the exact
head/base, and the scope. Rules from a dated document do not replace the
current state of the service.

Publication goes only to a permitted branch. The PR/MR contains the problem,
result, risk, links to owners, evidence, limitations, and further acceptance.
A draft is acceptable after the intended boundary of local gates; it does not
authorize publishing a red mandatory candidate.

On the accepted full route, changes are integrated through a PR/MR with
required checks/review. Another route must be explicitly established by the
profile, not chosen as a way around protection. Having admin access does not
authorize a bypass.

## Candidate freshness

Before merge, check again the base, head, conflicts, checks, unresolved
findings, mandatory approvals, automatic closing of tasks, and the uniqueness
of the IDs of new documents relative to the current base
([identifiers](13-artifacts-and-communication.md#identifiers)). Updating the
base or resolving a conflict requires assessing the affected evidence and the
necessary reruns. A change of SHA does not prove a change of the tree, but the
binding of evidence must be checked. A base update that does not intersect
with the task by files and contracts does not require a new review. Mandatory
CI for the final revision remains.

Prefer an ordinary fast-forward push of the exact ref. If rewriting a
published task branch is separately permitted, use a lease with the exact
observed remote OID and an explicit refspec. Do not rewrite shared/mainline
branches or other people's branches. After push, re-read the remote ref.

## Integration queue

If several tasks are ready at the same time, the integration owner assembles
them into one candidate: one rebase, one expensive run on the combined tree.
On failure, the candidate is split by task to find the cause. Tasks with
incompatible migrations do not go into one batch.

## Merge train

The integration owner may select a train at adoption. A growing queue,
repeated rebases and expensive checks are reasons to select it. Record the
owner's basis in the profile. Follow the [commissioning checks](../ADOPTION.md#commission-the-merge-train)
before enabling the writer. Other projects use the [integration queue](#integration-queue).

Use the identity authorized in the profile. A service identity can limit
provider permissions. A project may instead commission an existing owner
session for a scheduled test integration. The provider records its actions
as the owner. Constrain the command, triggers and test environment to the
authorized target, and keep the owner's credentials away from candidate code.
Select server-enforced exclusive writes when available. Where the host cannot
enforce them, the owner may assign writes to the train by convention.
Record this choice and the independently verified starting revision. On
every run compare the observed branch with the last verified revision.
An unexpected change stops integration and deployment for investigation.
Accounts with repository write access can still change the branch directly.

Agents submit the exact checked revision. For a single-PR documentation fast
path, the same writer uses fast checks for a PR whose
entire delta matches the approved paths. It waits for an active train to finish, then takes
the same lock. It reconciles any unresolved write and rechecks the current
base, PR head, and applicable gates before integrating.

1. **Admit.** The train owns the queue. If the project uses a queue label, the train manages it. Require
   [per-task verification](06-verification.md#verification-for-a-merge-train),
   including the independent audit verdict on the current PR base and head
   by default. For ordinary PRs to the primary branch, the profile can use
   Ready admission. The author finishes the applicable checks before marking
   the PR ready. The train selects open, non-draft PRs from the same repository.
   Check for conflicts and verify the submitted head and source ref.
   Use immutable submission refs when the host enforces them. Otherwise
   check the ref against the reviewed commit again before publication and
   read back the PR after publication. A changed head requires fresh evidence.
   For a change to protected verification or approval rules, collect the
   owner's decision for that revision in advance. If the decision is pending,
   hold that PR and its dependants. When protected paths are excluded from
   automatic integration, require separate authority for their manual route.
   Continue with the other admitted PRs.
2. **Start and recover.** Try the shared lock without waiting. Record an
   overlap as a skip and exit. An urgent single-PR run needs operator
   authorization and takes the same lock. After acquiring it, reconcile
   any interrupted run, clean up its owned resources, and, if a prior
   merge left the configured test environment behind, deploy the verified
   candidate and read it back before proceeding. On an empty
   queue, exit before allocating run resources. Enforce the profile timeout
   across the run, including diagnosis, and record a timeout as an incident.
3. **Assemble.** Take ready PRs in queue order up to the profile's limits
   for total PRs and migration PRs. Record the current integration branch
   OID and the exact PR heads. Assemble them in order on that fresh base.
   Return a conflicting PR to its owner for resolution. A dependent PR
   travels with its ready parent and leaves with it if the parent is
   excluded. If the profile selects separate documentation and code batches,
   take eligible documentation first, then refresh the base, heads and
   dependencies before selecting code. Hold a document until its
   prerequisite is integrated or it can join an authorized, verified
   combined batch. Freeze the first candidate, `C0`.
4. **Verify.** Run the [expensive suite and bounded diagnosis](06-verification.md#verification-for-a-merge-train).
   Integrate only an accepted candidate. Return an excluded PR with the
   reason, failed test when applicable, run ID and log locator. A fix
   goes on the editable task branch. Close the returned submission, create a
   fresh exact-revision submission for the same task and repeat admission on its
   new head. Preserve dependencies by task identity. Update a dependent
   submission when its code changes or its project uses PR-number dependencies. The fix
   follows the [type (a) route](06-verification.md#closing-review-findings)
   for a reproducible defect. Count an exclusion as a
   [fix and check cycle](14-learning-and-recovery.md#limit-on-a-chain-of-fixes).
   A second exclusion for the same cause stops the task for the operator.
5. **Integrate and read back.** Recheck admission, source refs, dependency
   records and applicable gates. Rebuild and verify when the base or
   composition changes. Fast-forward the branch to the tested commit only if the remote
   branch still has the expected OID. Hold the update if any check is stale.
   Verify the actual branch OID and tree and confirm the included PRs are
   marked merged and the excluded PRs remain out. Reconcile an uncertain
   write before retrying. Deploy to the test environment within the
   authority recorded in the profile and read back the deployed revision
   when required. Production needs a separate operator decision and the
   tree that passed the train.
6. **Report.** Record each run using the
   [report form](../defaults/merge-train.md#run-report). Put pending decisions
   first and use a consolidated summary when the project has a reporting window.
   In an authorized PR channel, give each considered and held PR a factual
   reason, a next step and a reference to the relevant check or dependency.
   If a shared candidate fails without an identified cause, report the
   candidate's result for each affected PR. Record the intent before sending
   and confirm the permalink after sending. Resume pending delivery after
   reading back uncertain results. A delivery problem leaves independent
   integration available.

The [profile](../PROJECT-PROFILE.md#merge-train) and
[GitHub default](../defaults/merge-train.md) specify the runner and controls.

## Pipeline and release

Build checks according to the actual consequences of the change.
Documentation-only work must not start a database or an application release
without a dependency. A skipped job counts as acceptable only under an
explicit scope rule; a vanished job or an unknown outcome is not equal to a
permitted skip.

If the profile reuses exact candidate evidence and suppresses duplicate
checks after integration, verify coverage of every permitted write route
before the write. Confirm that the same revision does not run the duplicate
set and that mandatory postconditions still run, including scheduled scans,
manual checks and protected baseline verification where applicable. Keep
production separately authorized.

If a privileged release is needed, separate verification of the untrusted
candidate from publication: minimal permissions, a verified source, identity
of the build artifact, no running of candidate scripts with release secrets.
The order of CI/build/migration/deploy/merge is defined by the project's
accepted contract, not by a universal command from someone else's repository.

For a migration/release, use the exact identity of the operation and a single
integration owner. Do not start the next release until the state of the
previous one and its cleanup are established. Losing the response after an
external mutation requires reading and reconciling the facts, not blindly
repeating create/deploy/merge.

If CI fails, keep the candidate SHA, run/attempt/job, the original error, and
the failure class. Distinguish a product assertion, a test defect, runner
startup, cleanup, and a network/runtime interruption. A fix is verified by a
replacement run of the changed candidate. Details of retry limits are in
[diagnostics](14-learning-and-recovery.md).

### Trace the CI critical path

Work back from the final required result to the workflow start. Use job
dependencies and timestamps to separate waits for prerequisites and
runners from checkout, setup, installation, tests and final verification.
The last job to finish may have started late. Shortening a job that
finishes before its peers may leave the wait unchanged.

Remove unnecessary dependencies and repeated setup first. Use spare runner
capacity and balance groups by measured duration. On runners with few
cores, split independent work across jobs. Keep steps that share a live
environment together. Before adding workers or shards, measure under
comparable CPU and memory limits. Allow for peak demand from all workflows
the event starts.

Move each command with its prerequisites, including tools, generated code
and build outputs. When launching commands together, wait for every child
and fail the job if any command fails. Verify the layout on an event that
runs the affected jobs and [check distributed results](06-verification.md#verify-distributed-tests)
when splitting tests.

### Cache CI inputs safely

Cache reusable inputs such as tool archives and dependency downloads.
Key them by platform, architecture, tool versions and the manifests,
lockfiles and settings that determine their contents. Restrict writes to
trusted producers. Keep untrusted jobs from populating caches used by
privileged jobs. Exclude secrets, mutable databases and test results from
shared caches.

Verify downloaded and restored tools against trusted pinned checksums or
equivalent integrity evidence before use. A miss must allow a clean setup
with the pinned versions. A hit must preserve the locked install, build
policy and [dependency checks](05-implementation.md#dependencies-and-tools).
Confirm the actual restored key in each affected job. When changing the
cache, also exercise a cold start and report it separately.

### Verify a CI speedup

For a substantial optimization, compare repeated full runs of the baseline
and candidate. Match the event, selected checks, runner resources and cache
conditions except for the change under test. Record revisions and run links
in the PR. Reuse comparable runs where available. The
[comparison procedure](../defaults/controls.md#compare-ci-runs) gives a
starting sample. Ordinary changes keep their usual checks.

Compare elapsed time through the final required result, first-attempt
pass rates and total runner time separately. A shorter wait can consume more
runner time. Include failures and explain scope differences. Verify the
same cases, assertions, isolation and failure detection. If the gain falls
within normal variation, collect more evidence or keep the simpler setup.

## Confirming the result

After merge, re-read the PR state, the final commit, and the remote branch.
Bind the accepted evidence to the final tree/artifact and the mandatory
checks. One run before merge or a successful merge command does not prove
this whole transition.

If the pipeline contract allows carrying candidate evidence over to an
identical final tree, confirm this binding with the standard trusted
readback. If a separate CI run of the final SHA is required, wait for it. The
prototype does not declare these options automatically equivalent.

For a deploy, check the actual deployed identity and the applicable scenarios
of the target environment. A local test does not prove the state of the
deployed system. Do not claim a release if the task ended with only a
document integration.

## Finishing Git work

After the mandatory transitions succeed, keep the necessary evidence, confirm
that no task-owned resources and no uncommitted work remain, then delete only
your own temporary branches/worktree within the permitted boundary. Do not
apply a broad prune or cleanup to other tasks. On failure/unknown, keep the
ability to recover.

Synchronize the main checkout without losing other people's state, usually
via fast-forward. On divergence, establish who owns the commits; do not fix it
with an automatic reset. The final report names the scope, commit/PR, checks,
integration state, other people's preserved changes, and real limitations.
