# Work routes

Three typical step-by-step routes. Each step links to the chapter that
describes its conditions and constraints. The risk level is chosen according
to [chapter 01](method/01-authority-and-scope.md#materiality-and-rigor);
risk triggers can move a task to a stricter route at any time.

When a task calls for a skill, follow the [skill loading rule](method/15-skills.md#use-in-the-work)
before using its references or applying its instructions.

When delegating a long subtask or one that would be costly to repeat, include
the helper's recovery note path in its [delegation package](method/12-agents.md#delegation-package).

For tracked work, reconcile the [tracker state](method/04-task-management.md#state-model)
at start, return for rework and handoff.

In solo mode, act on the [choices already delegated](method/12-agents.md#team-composition). For choices outside that authority, present the alternatives and consequences and record the owner's reply from the project conversation. Apply the project's existing approval for publication where required. Correct a returned train submission on the editable branch and submit its new revision under the [integration procedure](method/07-integration.md#merge-train).

The scheduled train processes ready submissions at the project cadence. Use
the [owner's GitHub CLI](defaults/owner-gh-train.md) or the
[App writer](defaults/merge-train.md#schedule-with-codex). Skip a slot while a
pass is active. Use the approved admission rule and verify the applicable
checks on the exact combined commit before updating the target
branch. A pending owner decision holds the affected PR and its dependants.
With the App writer on a private Free repository, an unexpected integration
commit holds the run. The owner pauses the schedule while investigating.
The [run report](defaults/merge-train.md#run-report) lists the outcome.

## Small change — low risk

1. Name the assignment, result, scope, and non-goals.
   [01](method/01-authority-and-scope.md#outcome-and-authority)
2. Make sure the low-risk criteria are met and the task qualifies for the
   shortened route. [01](method/01-authority-and-scope.md#materiality-and-rigor),
   [02](method/02-lifecycle.md#when-a-test-baseline-applies)
3. Create a task worktree. [07](method/07-integration.md#isolation-and-preparation)
4. Make the change in the most direct way. [05](method/05-implementation.md#minimal-sufficient-complexity)
5. Run the narrow check and the mandatory repository gates.
   [06](method/06-verification.md#run-composition)
6. Do the self-check, including living documentation.
   [06](method/06-verification.md#self-check-and-independent-review),
   [13](method/13-artifacts-and-communication.md#living-documentation)
7. Commit and integrate through the [profile's route](method/07-integration.md#integration-queue).
8. Give the operator the [checkpoint report](templates/checkpoint-report.md).
   Reconcile any tracked task and update the local [task state](templates/task-state.md).

No stage documents are created.

## Feature — medium or high risk

1. **Intake.** Assignment, sources, authority, unknowns, risk level.
   [01](method/01-authority-and-scope.md), [02](method/02-lifecycle.md#stages-and-readiness)
2. **Product.** Edit the current PRD, or a new PRD for a new area;
   acceptance by the product owner. [02](method/02-lifecycle.md#product-and-architecture),
   [13](method/13-artifacts-and-communication.md#documents-by-stage)
3. **Architecture** — when boundaries, contracts, data, trust, or release
   change. An architecture delta or a decision record; an accepted delta is
   carried into the architecture brief. [02](method/02-lifecycle.md#product-and-architecture),
   [13](method/13-artifacts-and-communication.md#descriptions-and-records)
4. **Delivery.** Delivery plan: slices, tasks, typed dependencies, order,
   evidence. [02](method/02-lifecycle.md#vertical-slice-and-specification),
   [04](method/04-task-management.md)
5. **Specification.** Edit the current SPEC, or a new SPEC for a new area of
   behavior; verification map. [02](method/02-lifecycle.md#vertical-slice-and-specification)
6. **Execution plan** — if formal planning is switched on by the profile;
   independent review of the plan. [03](method/03-planning.md)
7. **Before code.** Prepare the [test baseline](method/06-verification.md#protected-test-baseline)
   when [applicable](method/02-lifecycle.md#when-a-test-baseline-applies).
   Define negative acceptance scenarios for high risk.
   [06](method/06-verification.md#end-to-end-and-negative-acceptance)
8. **Implementation** in a task worktree, tests, living documentation.
   At step boundaries update the task state. After an interruption
   [reconcile before resuming](method/12-agents.md#context-recovery).
   [05](method/05-implementation.md), [07](method/07-integration.md#isolation-and-preparation)
9. **Checks and review**: fast checks, including the
   [operation budgets](method/06-verification.md#cost-and-stability-of-end-to-end-suites)
   of a growing end-to-end suite, self-check, review by risk subjects,
   [resolve findings](method/06-verification.md#closing-review-findings),
   then expensive runs on the stable candidate or the
   [enabled train](method/06-verification.md#verification-for-a-merge-train).
10. **Integration**: confirm PR readiness, integrate and read back the result.
    Submit the PR to the [train](method/07-integration.md#merge-train) when enabled.
11. **Acceptance** in the target environment, if it is part of the task.
    [06](method/06-verification.md#target-environment-acceptance), [08](method/08-environments-and-operations.md)
12. **Closure**: reconciliation of tasks and dependencies, a validation record
    if needed, archiving the completed plan, updating the module index. Name
    the recipient and trigger for any reconciliation deferred past handoff.
    [04](method/04-task-management.md#closure-reconciliation),
    [13](method/13-artifacts-and-communication.md#statuses-and-acceptance)

Steps 2–5 are performed only to the extent that the task changes their area.
For a change within an accepted SPEC, continue with the first applicable
step from steps 6–8.

### Optimize tests and CI together

When an optimization spans suites or jobs, group the work within the
applicable route into three stages.

1. **Diagnose.** Record baseline timings, affected cases, the defects they
   must detect and any instability. [Trace the critical path](method/07-integration.md#trace-the-ci-critical-path).
2. **Experiment.** Try independent changes on representative cases. Check
   [isolation and setup costs](method/06-verification.md#design-independent-tests)
   and [cache safety](method/07-integration.md#cache-ci-inputs-safely) where
   applicable. Keep the smallest effective combination.
3. **Integrate.** Review the combined change in one PR, including security
   where relevant. [Compare full runs](method/07-integration.md#verify-a-ci-speedup),
   verify coverage and resolve findings. Integrate through the project's
   route only after confirming the gain and preserving the checks. Verify
   the integrated revision and [clean up](method/07-integration.md#finishing-git-work).

Split the work when risks need separate treatment, approvals differ or a
combined comparison cannot establish the effect.

## Document or research

1. Name the assignment, reader, result, and the completeness boundary of the
   sources. [01](method/01-authority-and-scope.md#completeness-and-semantic-traceability)
2. Decide whether a persistent document is needed, its kind, location, and ID.
   [13](method/13-artifacts-and-communication.md#steps)
3. Write the draft using the stage's skill, in the profile's language.
   [13](method/13-artifacts-and-communication.md#language-and-text), [15](method/15-skills.md)
4. Check the document against its purpose and sources; independent review if
   the document changes authority or acceptance rules.
   [06](method/06-verification.md#self-check-and-independent-review)
5. Hand it over for acceptance to the owner of its class.
   [13](method/13-artifacts-and-communication.md#statuses-and-acceptance)
6. Update the module index and links. Integrate according to the profile,
   including the [documentation route](method/07-integration.md#merge-train)
   if the train is enabled and the PR qualifies. [07](method/07-integration.md)

A document is not declared a working feature. Runtime and deploy checks are
added only when a corresponding claim is made.
