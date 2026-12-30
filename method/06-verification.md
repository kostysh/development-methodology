# Verification, acceptance, and review

A check is chosen according to the claimed result and the risk. First use an
existing test that will detect the defect or regression. Add a test for a
specific gap, not to literally restate a small implementation. Mandatory
checks are defined by the profile and by the owners of the changed areas.

## Steps

1. Before code, for each acceptance criterion name the check, the environment,
   and the observation. For high-risk work, define the negative scenarios and
   show the sensitivity of at least one test. Prepare the
   [protected test baseline](#protected-test-baseline) when it applies.
2. Run the fast checks of the affected parts: format, lint, types, build, tests.
   When adding or moving tests, [isolate their state](#design-independent-tests).
   When splitting a suite, [verify the distributed results](#verify-distributed-tests).
   For a growing end-to-end suite, keep each scenario within its
   [operation budget](#cost-and-stability-of-end-to-end-suites) and report
   its duration against the target ratio.
3. Do the self-check.
4. Submit the stable version for review on the subjects the risk requires.
5. [Resolve review findings](#closing-review-findings) in one batch. After
   review passes, run the expensive checks once on the same stable candidate.
   With the merge train enabled, keep the per-task gates and run the expensive
   checks applicable to [its exact combined candidate](#verification-for-a-merge-train).
6. Record the results with revision and locator. A red or unknown mandatory
   result blocks the transition.
7. For the target environment, reconcile the deployed revision, run the matrix
   in full, and fix the findings in one batch.

## Limits of evidence

| Evidence | What it confirms | What it does not confirm by itself |
| --- | --- | --- |
| Source inspection, types, lint, build | The checked property of the sources or the build | Runtime and the useful user path |
| Unit/component with doubles | Behavior of an isolated part | The real DB, provider, and working together |
| Real integration | The verified path through the participating boundaries | The rest of the scenario and another environment |
| Browser with API interception | The UI given the specified responses | Real persistence and external effects |
| Browser with the real stack | The executed scenario and the state read back | Another role, record, revision, or unknown branches |
| CI | Specific checks of a specific candidate | A successful deploy and user acceptance |
| Deploy/readback | The actual publication of the verified revision | The whole product without a scenario check |
| Document review | Agreement with sources and purpose within the stated scope | That code works or that the methodology is effective |

For each acceptance criterion record the check, environment, revision,
result, and locator. The full set (criterion, falsifier, actor, entry state,
actions, expected outcome) is needed for high-risk work and end-to-end
acceptance. If this information is already captured in an automated test, a
separate record is not needed. `not_run`, `unknown`, `failed`, `blocked` do
not turn into `passed`. Stubs and synthetic inputs are marked explicitly. A
fixture may prepare the start of an agreed test, but must not perform the
transition under test instead of the system.

## End-to-end and negative acceptance

Verify the same object and its stable keys through all the promised
boundaries. After a change, perform an authoritative reload. For a role
switch, create an independent session if that is exactly what is being
verified; a hidden role substitution is not acceptable. The matrix includes
the necessary entity types, creation methods, and roles.

For high-risk work, define six scenarios before production coding:

1. One object through the whole path.
2. An independent session.
3. A losing concurrent request.
4. A stale cache or context.
5. A lost response after commit, or a lost readback.
6. A deliberate error or substituted evidence.

Each receives `applicable` with a precondition, forbidden outcome, failure
signal, environment, and owner, or `not_applicable` with a basis. Before
implementation, at least one applicable test must show sensitivity: an
introduced violation yields the expected failing result for the right reason.
A matrix produced after implementation does not close this preliminary gate
retroactively.

Use the existing test runtime. Do not add a separate harness just for the
sake of the form of the check. If the existing means are insufficient, name
the gap and obtain the required decision about the new boundary.

When a new or changed browser wait depends on a response, subscribe before
the action and wait for its body if the view uses it. Before asserting
absence, wait for a positive signal from the same block. When a read supplies
the block, the signal must come from that same read. Exercise one controlled
delay to show that the assertion waits for the causal signal. A short
assertion timeout or an unrelated background response does not establish
readiness.

For example, delay the response for a list of active items. Render a known
active row from that response before checking that a retired row is absent.
Return the retired row in a negative probe and confirm that the check fails
after the list renders. An empty shell would let the early check pass.

## Protected test baseline

Assign a separate agent to author the tests from the accepted specification
alone. Provide the means to run the tests against the pre-change system and
keep the implementation design and work out of the author's context. Trace
each assertion to an acceptance criterion and its source or owner decision.
Refer unsupported conditions to the specification owner before freezing them.

Exercise the public API, data contract, or user path using the exact
operation and transport in the criterion. Run each new baseline test before
implementation and record its failure for the intended reason. If the entry
is missing, record the observation at the required boundary as evidence of
absence. Record assertions that the missing entry prevents as unevaluated.
If the intended failure cannot be observed, take the gap to the specification
owner before freezing the affected tests.

The test owner freezes the tests and the inputs that determine what runs and
what passes. Record them in a hash manifest at the accepted baseline commit.
Use a local hook to reject direct edits to protected paths and required CI
to verify the exact candidate against the trusted baseline. See the
[default procedure](../defaults/controls.md#protect-a-test-baseline).

Keep the protected inputs intact. Add implementation tests outside the
protected paths and include them in the applicable canonical runs. If such a
test supplies evidence of a race, retry, or change of rights, show that it
distinguishes the outcomes on an earlier snapshot or under a controlled
violation.

If an assertion is disputed, record the test, specification clause, and
conflict. Mark it disputed and continue work that does not depend on it.
Resolve the open disputes together at the next checkpoint. The specification
owner resolves contradictions in the specification. The test author corrects
a faulty test against a clear specification. Update the trusted inputs only
after the owners accept the replacement baseline with its pre-change evidence.

## Run composition

A targeted run is useful for diagnosis. It does not replace the full affected
bundle when that bundle is mandatory. New permanent tests are included in the
canonical commands, not left in a separate task-only alias.

A one-off check of a completed transition is stored with the delivery.
Permanent CI includes the invariants and behavior that will remain supported.
If an old state is no longer supported, do not run its one-off acceptance in
every future release without another reason.

After the last edit, confirm the terminal results of the checks affected by
that edit. For an unaffected check, name the basis for carrying over the
earlier result: what changed and why the check does not depend on it. Without
a basis the check is repeated. A changed assertion must actually run on the
final candidate. One stable set is enough; a repeat is needed on a delta, a
failure, a new falsifier, an unverified risk, or a mandatory requirement.
Name the reason. Keep repeated measurements for a
[CI comparison](07-integration.md#verify-a-ci-speedup) separate from gate
retries and the [merge train budget](#verification-for-a-merge-train).

A red, missing, or unknown mandatory result blocks the transition that
depends on it. Another green test, a review PASS, or a residual-risk record
does not cancel the gate. Changing the gate requires a decision of the rule
owner; the executor does not replace a mandatory result with weaker evidence.

### Design independent tests

Make each test runnable alone, in any order and alongside other tests.
Give it fresh mutable state. Keep dependent actions in one scenario and
the participants of an intentional race concurrent. If a resource cannot
be isolated, explain why and [serialize only conflicting users](08-environments-and-operations.md#runtime-isolation).
On success or failure, stop and await all processes the test started
before removing their state.

Separate preparation from the behavior under test. Exercise sign-in through
the UI to test sign-in. For a report test, use a helper to create a fresh
session. Reuse immutable build outputs only when their inputs match,
including revision and configuration. To locate a bottleneck, time setup,
execution and cleanup separately. Break down startup, data preparation,
authentication, requests and waits where they dominate.

Choose the least costly check and runtime that cover the claimed boundary.
Use a unit test for pure logic. Keep a real browser or a live service
when the claim depends on its behavior. Import only what the case needs.
Measure dependency loading and transformation before prebuilding a bundle.
When moving a test, preserve its [protected baseline](#protected-test-baseline)
where applicable.
Show that the same valid inputs succeed and the same violations still fail
for the expected reasons. If a composite test exhausts its deadline, split
independent assertions while preserving the original guarantees and path.

### Verify distributed tests

For a sharded suite, have CI discover the full selected inventory without
sharding, independently of the shard reports. Use the same revision and
trusted selection rules. Give each parameter row and each required runtime
combination a distinct stable case ID. If jobs select checks independently,
verify that each reports the expected selection mode and scope.

At the final check, require every shard report for that revision and
compare initial results against the inventory by ID. Require one result
per expected case. Reject missing, duplicate and unexpected IDs even when
the totals match. Record skips and retries separately and apply the
project's explicit policy. Fail the check on an unauthorized skip or retry.
A retry cannot fill a missing initial result or turn a failure into a
first-attempt pass.

When changing the split or its verification, show that a complete run
passes and that a missing shard, a duplicate replacing another case and
conflicting selections each fail where applicable.

## Cost and stability of end-to-end suites

Apply this section when a suite drives the real stack through a browser or
another client and grows with the product. A scenario's duration is roughly
the number of its sequential operations multiplied by the cost of one
operation in the slowest environment that runs it. Once the ordinary
duration approaches a fixed time limit, the limit also tests machine speed,
and every new step or slower runner turns into a failure. Keep the margin by
shortening scenarios. A higher limit, a faster runner, or another driver
leaves the number of operations unchanged, so the failures return with the
next growth. The profile records the suite's values; the
[defaults](../defaults/end-to-end-suites.md) give starting points.

### Keep the real path and move preparation out of it

- Pass through the client and the stack only the steps the scenario
  verifies. Name the boundary or client capability that only this scenario
  checks. Verify a server rule already proven at a cheaper level there, not
  through the interface.
- Create preconditions with a state builder: direct writes to the test
  environment's data store in one transaction, and sessions issued without
  the sign-in form. Create only states the product can reach through its own
  operations. For each kind of built state, either let the builder call the
  product's own write path, or a validation path that enforces the same
  transitions, or keep a server-level test that
  reaches the same state through product operations and compares it with the
  builder's output. As the [fixture rule](#limits-of-evidence) requires, the
  builder prepares the start of a scenario and never performs the transition
  under test.
- Share the builders with server-level tests that run product commands on
  the built states. A builder that breaks a product invariant then fails
  there too.
- Keep the real sign-in only where sign-in, sign-out, renewal, or an
  invitation is the subject of the scenario.
- When the builder cannot create a state, prepare it through existing
  product operations. Do not add control routes to the product for test
  setup: they widen what a deployed build exposes.
- Keep the real server and its delivery of changes to open clients in this
  suite. A test double proves the client against given responses; that is a
  cheaper [client-level check](#limits-of-evidence), not a replacement for
  the path.

### Limit cost by operations

- Count the operations a scenario sends to the system under test, as the
  profile defines them. Fail the scenario when the count exceeds its budget.
  The count barely depends on the machine, so the result is the same on a
  workstation, in CI, and in a slow mode, a run that delays every request by
  a fixed amount.
- Set one suite budget from a pilot and apply it to the whole suite, without
  exemptions by file. A scenario that needs more declares its own budget
  beside itself with the steps that require it, so the declaration is
  visible in review. Derive a declared budget from the larger count of an
  ordinary and a slow run plus a margin: rereads driven by time, such as
  session renewal, add operations on a slow environment.
- Set the time limit per test class and environment as a guard against
  hangs. Do not raise it for a single scenario: a raised limit hides the
  growth in operations that the margin is meant to expose. Report each
  scenario's duration. Use the target ratio, the ordinary duration divided by
  the limit in the slowest environment, as a review signal, not an
  assertion: a failure by time makes the result depend on the machine again.
- When a scenario exceeds the target ratio or its budget, split independent
  assertions as in [run composition](#run-composition) or move the guarantee
  to a cheaper level. Each moved check is replaced by a check at the new
  level that fails on the same defect.

### Make product waits configurable

When a scenario waits for a product interval, such as polling, a change
check, or a retry delay, make the interval a
[policy setting](05-implementation.md#contracts-and-layers) with the accepted
default and a short value for the test environment. Shorten it only after
the cost of one tick no longer grows with its frequency. An expensive tick at
a short interval moves the dependence on speed into the data store or the
server. In addition to the override, verify rejection outside the bounds.
When an acceptance measurement depends on the interval, add the difference
between the default and the test value, so the accepted limit is checked
without weakening it.

### Measure the cost of one operation

Before changing limits, the driver, or the runner, measure what one
operation costs in the test environment. Examples are the queries per
request, locks taken by reads, connections opened per request, and waits
inside each statement. These costs are shared with production. Fix them in
the product under the decisions of their owners. Record a basis for each
limit of the test environment, such as a connection pool or a client limit.
Make setup reconcile an existing environment with the declared values;
otherwise an environment created earlier keeps the old limit.

### Keep a shared environment clean

Shared bounded lists, such as a queue that shows the oldest pending items,
are shared mutable state. Give them the
[isolation or serialization](08-environments-and-operations.md#runtime-isolation)
they need. In addition, each scenario removes the unfinished records it
leaves in such lists, also after a failure, so that later runs still find
their own records. Give a new list of this kind the same cleanup instead of
a tolerance in the assertion. When the data store plans queries from
statistics, refresh them after loading fixtures in bulk into a fresh store:
without them the first queries can be far slower in CI than on a long-lived
environment.

### Run the built candidate

In CI, build the candidate once and run the build, not a development server.
Use the same test entry points as the development environment, so bindings,
intervals, and delivery of changes to open clients match. Before relying on the build, run the
full suite on it and fix each difference in the build or the fixtures without
changing assertions. Size the runner for every component of the stack that
runs on it, such as the data store, the server runtime, the browser, and the
test runner.

### Measure flakiness

- From every shard report, record each scenario's first-attempt result and
  duration for the profile's period. Identify a scenario by file and titles,
  not by line number. Count a listed scenario without a report as not passed
  on the first attempt.
- Compute the first-attempt pass rate per scenario over the profile's window
  of candidate runs. On the profile's schedule, run the full suite with
  reduced resources to find scenarios that depend on them.
- Give each scenario below the target rate, or failing in the reduced run, an
  owner and a fix deadline. Outside the train's flaky-test rule, use a retry
  only to classify a failure. The profile records whether the
  [merge train](#verification-for-a-merge-train) applies that rule or
  requires every test to pass on the first attempt. With many scenarios,
  even a small failure rate each makes a green suite unlikely, so measure the
  rate instead of hiding it behind retries.

### Report the shards

Report queue time, the duration of each shard, and the distribution of
scenario durations, as the [defaults](../defaults/end-to-end-suites.md#run-record-and-report)
list them. If queues grow, check runner availability. If one shard grows,
check the split by duration. If total runner time grows, check scenario
and setup costs. [Trace the critical path](07-integration.md#trace-the-ci-critical-path)
before redistributing work.

## Verification for a merge train

For admission, require passing format, lint, types, build, package tests,
affected end-to-end scenarios, and the applicable task baseline tests on the
current PR head. Require clean migration replay when a PR changes migrations.
By default, obtain an independent passing verdict for the reviewed base
and head. Keep it in the trusted review channel or use its authorized
publisher. The coordinator verifies its source. In
[Ready admission](07-integration.md#merge-train), the author completes the
applicable audits and development checks and records the result for the
submitted head before marking the PR ready. Reassess the checks if a change
to the base affects their scope.

When the profile scopes CI, select checks from the full contribution to the current
integration base, including deletions. Repeat the selection on the exact
combined candidate. Unavailable inputs and unknown scope require the full
applicable set. Keep mandatory checks such as links or dependency checks
where required. Serialize checks that share a mutable resource or give
them isolated environments.

When using existing project CI, verify the run on the combined revision and
require successful execution of each applicable job and step. After exclusion,
run the checks on the rebuilt revision. Attribute a failed check only when
the observed runs identify the failing PR or combination. Missing evidence
holds the batch. Follow the [candidate CI procedure](../defaults/owner-gh-train.md#process-one-scheduled-run).

For an applicable [protected baseline](../defaults/controls.md#protect-a-test-baseline),
require separate integrity and behavior results from the approved controller
for the exact batch base and candidate. The controller revision identifies
the verifier. The pair identifies what it verified.

For a train with targeted test replay, use the following budget and diagnosis:

1. Run the full suite on `C0`. Allow one infrastructure retry per train.
   A second infrastructure failure stops integration and adds an environment
   action to the report.
2. Rerun only the failed tests on the same `C0`. If they pass, accept `C0`
   under the flaky-test rule and record a defect with an owner. A recurrence
   of the same flaky test within the profile's recurrence window makes the
   defect blocking and holds integration.
3. For a reproducible failure, rerun only the failed tests on ordered
   prefixes of the queue. Attribute failure to the PR added at the first
   failing prefix after a passing prefix or base. If two PRs fail only
   together, exclude the later one. If the base also fails or no exclusion
   is established by tests, hold integration for diagnosis.
4. Rebuild as `C1` from the same base without the excluded PR and its
   dependants. Give it the second and final full suite run if the budget
   permits. A failing `C1` stops integration.

Retry an interrupted operation on the same candidate. Count a full-suite
retry against the full-run budget. Record each actual attempt. Hold
integration if the remaining budget cannot verify the required candidate.

Targeted replay always applies the flaky-test rule. To require every test
to pass on the first attempt instead, run the suite in project CI without
retries, make its gate fail on a retried, missing or duplicate result, and
verify that CI run as described above rather than replaying tests.

Use the flaky-test rule only for this train suite. A failed mandatory build
or test of the package that supplies the train still holds tool delivery.

## Self-check and independent review

The author checks the sources, acceptance, scope, error paths, side effects,
compatibility, the necessary documents, [living documentation](13-artifacts-and-communication.md#living-documentation),
and the reliability of the evidence. Handing over a result known to be
unverified while counting on the auditor is not acceptable.

Formal review starts on a stable scope after the self-check and the fast
checks: format, lint, types, build, tests of the affected parts. An exploratory
review may happen earlier but does not give a final PASS. The package names
the commit/diff, files, sources, criteria, results, and limitations.

Choose separate subjects by risk: conformance to requirements, code,
architecture, security/privacy, data/migration, UI/accessibility, and
operations. In high-risk work, do not collapse independent mandatory subjects
into one indistinguishable verdict. Low risk does not automatically require a
formal audit; a change to authority or acceptance rules may require one
regardless of size.

After rollout, use the protected tests that ran and passed on the candidate
to establish their verified coverage. Focus the specification-conformance
audit on the behavior those tests leave uncovered. Keep the applicable domain
reviews.

A finding names the locator, the violated contract, the impact, the evidence,
and the required fix or disposition. The first FAIL must contain the whole
material set discovered. The report format is in the
[review template](../templates/review-and-retrospective.md).

## Closing review findings

Assign each finding one type in the existing report. Refer findings outside
the task to their owner first. For an in-scope finding, determine whether it
blocks acceptance, then choose the closure evidence for a blocker.

- **(a) Deterministically verifiable.** A test can prove the correction of a
  defect, missing check, or weak test.
- **(b) Requires judgment.** Closing it requires assessing the structure,
  architecture, algorithm, or a document edit that changes meaning.
- **(c) Non-blocking.** Record the finding and any disposition. The current
  review can pass with this finding open.
- **(d) Outside the task.** Refer the finding to its owner for separate
  disposition.

Fix all in-scope blocking findings in one batch. Run fast checks on the
affected parts and submit the stable batch for the applicable closure checks:

- For **(a)**, show that the same test fails for the violated contract on the
  earlier snapshot and passes on the fixed snapshot. Exercise the operation
  and transport required by the contract. With that evidence, close the
  finding on the fixed snapshot without another audit of the finding. If
  the test is unavailable or its evidence falls short, keep the finding
  open and retain the applicable review obligation. For security, money,
  permissions, and migrations, a domain reviewer still checks the delta.
- For **(b)**, use one delta audit per applicable review subject for the
  batch. Verify the fixes and check for problems introduced by the delta.
  Provide the original findings, fix commits, delta diff, and check results.

Carry forward coverage of unchanged parts when the original review covered
them sufficiently. Review any missing area required by the original scope.

If the executor disagrees with a finding, record an objection with evidence
in the existing report and submit it to the applicable delta audit or the
operator for resolution. Keep the finding open until it has a disposition.
The [existing round limits](14-learning-and-recovery.md#repeated-review-fails)
still apply. A change of auditor does not cancel findings.

Preserve the prior audit for a document edit that keeps its meaning. For a
material edit after PASS, refresh the affected evidence and review the delta
and its direct consequences where review applies.

Run the profile's expensive checks once on the stable candidate after its
applicable reviews pass. If a check leads to a material edit, follow the
rules above for the delta and the [run composition rules](#run-composition)
for the changed candidate.

## Target environment acceptance

Before running, check the preconditions and the actually deployed revision.
An old deploy or a lagging checkout is first treated as an environment
mismatch, not as proof of a defect in the current candidate.

Run all safe rows of the agreed matrix on one state, collect the findings,
then make a related batch of fixes. Do not start a new release after the
first ordinary defect. On a threat to security, corruption, or the
reliability of further evidence, stop the affected scenario immediately.
After the fix, repeat the exact falsifiers and the necessary regression;
confirm cleanup.
