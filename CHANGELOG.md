# Changelog

These entries are for a project that updates its copy of the package
([update procedure](ADOPTION.md#updating-the-methodology)). Each version
states what requires action in the adopting project.

## 5.7.0

- Follow the [update procedure](ADOPTION.md#updating-the-methodology).
  Keep the filled profile and existing checks. This release adds guidance
  for test and CI performance. The companion's behavior is unchanged.

- When adding or moving tests, check [isolation and runtime choice](method/06-verification.md#design-independent-tests).
  For sharded suites, compare case IDs against an independent inventory
  and exercise missing, duplicate and conflicting reports. Keep the
  project's skip and retry policy.
- For [test and CI optimizations](WORKFLOW.md#optimize-tests-and-ci-together),
  trace the critical path, verify any cache changes and compare equivalent
  runs. The [sample size](defaults/controls.md#compare-ci-runs) is a starting
  point for substantial changes. Existing admission rules still apply.

## 5.6.0

- Update through the [existing procedure](ADOPTION.md#updating-the-methodology).
  Retain the filled profile and the current admission and checks.
- New rules on the [cost and stability of end-to-end suites](method/06-verification.md#cost-and-stability-of-end-to-end-suites)
  that drive the real stack and grow with the product. Scenarios keep the
  real path and take their preconditions from a state builder that writes
  only reachable states to the test data store, with a check of that
  reachability. An operation budget, not a time limit, bounds a scenario's
  cost; the time limit guards against hangs. Product intervals become
  settings with a short test value once one tick is cheap. The rules also
  cover the cost of one operation, cleanup of shared bounded lists, query
  statistics after bulk fixtures, running the built candidate in CI, and a
  per-scenario first-attempt record with a reduced-resource run.
- [Pipeline and release](method/07-integration.md#pipeline-and-release)
  covers splitting CI work across jobs: carry over each moved command's
  preconditions and prove the layout on a run that executes the moved jobs.
- A merge train can [require every test to pass on the first attempt](method/06-verification.md#verification-for-a-merge-train)
  through project CI instead of targeted replay. The companion's targeted
  replay still always applies the flaky-test rule; its behavior is unchanged.
- [Starting values](defaults/end-to-end-suites.md) for the budget, margins,
  slow mode, pilot, run record and report.
- Actions when updating from 5.5.x: if the project has such a suite, fill in
  the new row in [Tools and checks](PROJECT-PROFILE.md#tools-and-checks) and
  run the pilot on one file before migrating the suite; otherwise mark the
  row `not_applicable`. If the project uses a merge train, record its retry
  policy in the new row of the [Merge train](PROJECT-PROFILE.md#merge-train)
  section; the default is the flaky-test rule.

## 5.5.2

- Update through the [existing procedure](ADOPTION.md#updating-the-methodology).
  Retain the filled profile and the existing batch format. In
  [Ready admission](defaults/owner-gh-train.md#choose-admission-for-ordinary-prs),
  write each dependency as `Depends-On: #N` at the start of its own line.
  The companion ignores trailing whitespace, verifies the submitted PR head,
  and rechecks the PR and its dependencies before publication.

## 5.5.1

- [Ready admission](defaults/owner-gh-train.md#choose-admission-for-ordinary-prs)
  uses the current status of open PRs from the same repository after author
  verification. When upgrading a Ready profile from 5.5.0, remove
  `readyActors` and rebuild all batch items with `pr`, `ref` (the source branch),
  `head` and `dependencies`. Use this format for every selected PR, including
  ones previously submitted with a review in a Ready batch. Existing
  independent PASS profiles continue to use their current batch format.
- The repository's container isolation tests use TypeScript with the
  installed Node.js runtime.

## 5.5.0

- Apply selected changes to a project-maintained guide in place. Recording
  an upstream guide version in the filled profile is optional. For a
  released installation, use the [side-by-side update procedure](ADOPTION.md#updating-the-methodology)
  and keep the previous installation and settings for rollback. Retain the
  filled profile, current admission and checks.
- This release introduced [authorized author handoff](https://github.com/kostysh/development-methodology/blob/methodology-v5.5.0/defaults/owner-gh-train.md#choose-admission-for-ordinary-prs)
  for ordinary default-branch PRs. It associated the Ready event with a trusted
  actor and evidence. Independent PASS remained the default.
- For optional [proportionate owner CI](defaults/owner-gh-train.md#select-checks-from-the-contribution),
  review documentation paths and required jobs, exercise the checked
  candidate and its dependencies, and bind applicable baseline results
  to its base and SHA. Authorize [hold comments](defaults/owner-gh-train.md#deliver-hold-comments)
  explicitly before using them.
- Apply the targeted verification rules where they fit the change. Check
  [browser readiness](method/06-verification.md#end-to-end-and-negative-acceptance),
  [shard coverage](method/06-verification.md#run-composition),
  [failed diagnostic export](defaults/controls.md#verify-browser-diagnostic-export),
  [typical UI workload](method/11-ui-and-design.md#from-behavior-to-presentation),
  [protected reads](method/09-data-and-migrations.md#invariants-and-failure)
  and [affected projections and policy settings](method/05-implementation.md#contracts-and-layers).
- Reconcile the issue and board at work transitions where separate surfaces
  exist. If your assignment ends before final reconciliation, use the
  [existing handoff route](method/04-task-management.md#closure-reconciliation).

## 5.4.1

- Set the merge train cadence in the project profile. For hourly operation,
  update the existing Codex schedule to start at the top of each hour.
  Follow the [owner-session instructions](defaults/owner-gh-train.md#commission-the-built-in-schedule)
  to hold one Linux lock throughout each pass and skip a start when another
  pass is active. Install the new guide and tools using the
  [update procedure](ADOPTION.md#updating-the-methodology).

## 5.4.0

- The owner-session train can integrate ordinary PRs into the project's default
  branch. Use the live base for each batch and configure CI so production
  deployment starts only through a separate operation. Move an existing
  schedule to the [updated owner-session profile](defaults/owner-gh-train.md)
  after verifying the two push routes and recording the required checks.

## 5.3.4

- Add or keep the skill loading paragraph in the active root instructions
  using the [adoption step](ADOPTION.md#activate-the-skill-loading-rule).
  Update any local adoption procedure that still calls the former command
  to follow this step.

## 5.3.3

- Install the new guide and tools using the [update procedure](ADOPTION.md#updating-the-methodology).
  The release check verifies that the tag and the tools package use the same
  version before attesting the distribution.

## 5.3.2

- Update the tools using the [update procedure](ADOPTION.md#updating-the-methodology).
  When the train starts a disposable PostgreSQL service, it now waits within
  the existing startup deadline if the Unix socket has not responded yet.
  Keep your existing train profile and schedule.

## 5.3.1

- For a long delegated task or one that would be costly to repeat, include the
  helper's private recovery note path in its [assignment](method/12-agents.md#delegation-package).
  Short, inexpensive assignments use the usual reply.
- For complex work or task packages that need several contributors, select
  `orchestrator` from the [conditional skill sets](defaults/skills.md#sets)
  and record the installed version in the project profile.

## 5.3.0

- This release introduced the skill loading rule in the active root
  instructions. Use the [fresh-chat check](method/15-skills.md#installation)
  to confirm the rule appears at startup. Where skills are installed, verify
  that an ordinary task leads to skill selection and a complete read from
  the catalog source.

## 5.2.0

- Projects using a local Codex schedule can select the owner's signed-in
  GitHub CLI as the writer. Install the new companion, pin the CI and
  deployment controls, identify the independent review channel, and
  commission a scheduled run against the test branch. Check the combined
  revision, the test deployment and the morning report.
  [Owner-session setup and acceptance](defaults/owner-gh-train.md)
- Projects retaining the App writer can install the new package with their
  existing train profile. [Update procedure](ADOPTION.md#updating-the-methodology)

## 5.1.0

- Projects commissioning the train on a private GitHub Free repository can
  select the private branch policy. Record the approved starting commit,
  use an installation token minted for that repository, and keep the train
  state across runs. An external change to the integration tip holds the
  train for reconciliation. Other repository writers retain direct write
  access on this plan. Exercise the scheduled start and verify the resulting
  commit, PRs and test deployment. [Branch policies](defaults/merge-train.md#choose-the-branch-policy)
- Existing train profiles use the ruleset policy by default. To upgrade,
  install the new package through the [adoption guide](ADOPTION.md).

## 5.0.4

- Install the new companion and put its binaries on the trusted client PATH.
  A telemetry failure leaves the task running. Check the warning, restore
  collection and repeat the callback probe before using its measurements.
  For linked worktrees, check the primary checkout's Codex settings during
  registration. [Client setup](defaults/process-metrics.md#connect-a-native-client)
- When commissioning a train, record the scheduled chat, fixed command,
  unattended access and receipt from the chosen local or remote receiver.
  An existing Codex chat can run the schedule.
  [Schedule with Codex](defaults/merge-train.md#schedule-with-codex)

## 5.0.3

- Schedule the night train as a standalone project task in Codex. Give the
  task access to the fixed train trigger. The protected runner retains the
  App key and performs verification, integration and test deployment.
  Check one clock-triggered receipt with the operator offline.
- Replace an earlier recurring GitHub workflow or OS cron entry when enabling
  the Codex schedule. The packaged GitHub dispatcher accepts a scheduled
  request for the current UTC slot. Choose the optional system cron entry
  only where Codex scheduling is unavailable. [Train setup](defaults/merge-train.md)

## 5.0.2

- Install 5.0.2 in a fresh release directory. Keep the existing filled
  profile. Choose pinned guide links or an offline guide copy in a fresh
  project directory. Verify links from the project's actual entry points.
  The paired skill release is `skills-v5.0.0`. [Adoption](ADOPTION.md#5-connect-the-instructions)
- Configure the installed task coordinator once. Use `methodology-task
  begin` and `finish` for native hooks, optional recovery, workspace
  observations and the final task report. Record acceptance only at the
  project's agreed boundary. [Task commands](defaults/process-metrics.md#begin-and-finish-a-task)
- Keep the usual GitHub identity for PRs. Configure the independent
  reviewer, trusted App publisher and any protected verification paths.
  To keep dependencies across replacement PRs, migrate the selected
  numeric references to stable task keys. Commission an actual scheduled
  start and verify the outcomes while the operator is offline.
  [Train](defaults/merge-train.md) · [Review policy](defaults/controls.md#protect-the-review-policy)

## 5.0.1

- Install the guide and tools in a fresh version directory, keep the filled project profile in its existing location and verify the CI checksum manifest before extracting. Use the paired `skills-v5.0.0` release. [Installation and update](ADOPTION.md#2-place-and-configure)
- Select native sessions from the operator terminal, check project and hook trust and verify a real callback. Register recovery through the installed command. Use the operation spool for sandboxed task measurements and import it from the coordinator. [Metrics](defaults/process-metrics.md#connect-a-native-client) · [Recovery](defaults/task-recovery.md)
- Keep normal owner decisions in the project conversation. Record their source. Use existing independent publication authority when required. [Solo decisions](defaults/solo-decisions.md)
- Configure the reference admission and baseline workflows and verifier for the project's actual suite. Use one immutable submission namespace, resubmit corrected work, and configure renewable GitHub App access for long trains. A busy shared-resource runner returns 75. [Train](defaults/merge-train.md) · [Controls](defaults/controls.md)

## 5.0.0 — 2026-11-20

- Reviewers classify each finding using the [closure rules](method/06-verification.md#closing-review-findings).
  Adopt the updated review form and choose the matching review skills. A
  deterministic fix needs a failing-before and passing-after check through
  the required operation and transport. Preserve the applicable domain review.
- Install the versioned guide, tools and project-local skill archives using
  the [release procedure](ADOPTION.md#2-place-and-configure). Save the old
  version for rollback. Connect the selected clients' native hooks, bind an
  authorized task and verify a tool action and compaction in the journal.
  Apply the [event and reporting procedure](defaults/process-metrics.md).
- Configure the optional [solo decision register](defaults/solo-decisions.md)
  and its merge gate, then exercise a batch confirmation and a reversal.
- Select applicable [deterministic controls](defaults/controls.md). Verify
  the installed command against a known violation and a clean candidate
  before transferring a check out of manual review.
- Update the UI skill selection in the profile. The current catalog retired
  `pencil-dev`. Projects with an earlier pinned copy can record their chosen
  replacement when they update. [Catalog and update behavior](https://github.com/kostysh/skills/blob/082e6d78720c87e047e2ad08be45a4528259876c/README.md).
- For the [protected test baseline](method/06-verification.md#protected-test-baseline),
  update the profile and plan entry point. Set up a trusted hook and required
  CI, then [pilot the route](ADOPTION.md#8-verify-on-one-task) on a medium-risk
  behavior change before adopting it.
- When selecting the [merge train](method/07-integration.md#merge-train),
  install the command, protect its target and [commission it](ADOPTION.md#commission-the-merge-train)
  using an exact-commit check and independent provider readback.
- Replace links to the former combined handoff form with the
  [checkpoint report](templates/checkpoint-report.md) for people and the
  [task state file](templates/task-state.md) for the agent. Set its line
  and byte limits, select a tested recovery command, and verify the host and manual
  fallback using the [setup guide](defaults/task-recovery.md).

## 0.4 — 2026-11-12

Rule layers, document kinds, parallel work, teams.

- Three layers: principles in `method/`, defaults in the new directory
  [`defaults/`](defaults/) ([documentation](defaults/documentation.md),
  [skills](defaults/skills.md)), project values in the profile. Chapters 13
  and 15 no longer contain paths, prefixes, skill names, or commands.
- The "stage → skill" table has a single owner, `defaults/skills.md`;
  it was removed from chapter 13 and from the `AGENTS.md` template.
- Documents are divided into descriptions of the current state (PRD,
  architecture brief, SPEC) and point-in-time records (decisions, deltas,
  plans, validation). A description is edited together with the change to the
  system; a record is replaced by a new one. An accepted delta is carried into
  the brief; a completed plan is archived. A rule on which documents the
  executor reads.
- A core set of seven types: PRD, architecture brief, architecture delta,
  decision record (PD), delivery plan, SPEC, validation record. Other types are
  switched on in the profile. Documents by risk level.
- A new document's ID is provisional until merge; on a conflict the document
  merged second is renumbered; uniqueness is checked before merge. Alternative:
  the tracker task number.
- `solo` and `team` modes: acceptance, deputies and response times, disputes,
  reading order for a new participant.
- [WORKFLOW.md](WORKFLOW.md) with three routes; "Steps" blocks in chapters
  04, 05, 06, 07, 13, and 15.
- The whole package was translated from Russian to English; the rules did not
  change. Heading anchors changed accordingly, and the profile mode value
  `команда` became `team`.

Actions when updating from 0.3: in the profile, fill in numbering, the switched-on
extended types, and the "Roles and independence" section; determine the kind of
existing documents; in the root `AGENTS.md`, replace the skills table with a
link to the profile; if several SPEC versions exist for one area, merge them
into one current description or mark the earlier ones `superseded`. Update
links into the methodology that point to section anchors.

## 0.3 — 2026-11-12

Lifecycle documentation and skills.

- New chapter [agent skills](method/15-skills.md): the `kostysh/skills`
  source, ownership split between skill and project, skills per stage,
  recommended set, installation via CLI and by cloning, updating, working
  without skills.
- [Documentation and artifacts](method/13-artifacts-and-communication.md):
  documents by stage; default `docs/` layout, ID scheme, and metadata;
  statuses and acceptance; persistence rules; module index; living documentation.
- Lifecycle, verification, and change closure take living documentation into account.
- Profile: sections "Documentation and artifacts" and "Skills".
- Templates: module index, local `AGENTS.md` for a documentation area; routes to
  documentation and skills in the `AGENTS.md` template; rows for artifacts,
  living documentation, and skills in the handoff; a living-documentation row
  in the affected-surfaces table.
- Adoption: skill installation, documentation setup, adoption completion
  criteria, methodology update procedure.
- [Glossary](GLOSSARY.md).
- The prototype's `VALIDATION.md` was removed.

Actions when updating from 0.2: fill in the two new profile sections, install
skills, extend the root `AGENTS.md` with routes and the skills table, add a
living-documentation row to the affected-surface forms in use.

## 0.2 — 2026-11-12

Nested review and re-check cycles were reduced.

## 0.1 — 2026-10-28

First portable version, extracted from the methodology of the originating project.
