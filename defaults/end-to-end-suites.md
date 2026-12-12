# End-to-end suite defaults

Starting values for the rules on
[cost and stability of end-to-end suites](../method/06-verification.md#cost-and-stability-of-end-to-end-suites).
The project owner records the adopted values, the slowest environment and
the commands in the [profile](../PROJECT-PROFILE.md#tools-and-checks).
Replace a value when the project's own measurements give a better basis.

## Budget and margin

| Setting | Default |
| --- | --- |
| Counted operations | Requests to the system under test from all client contexts of a scenario, excluding long-lived streams |
| Suite budget | The count of representative scenarios after their preparation moves to the state builder, rounded up. Set it in a pilot of one file before migrating the rest |
| Declared budget | The larger count of an ordinary and a slow run, plus the larger of 6 operations and 20% |
| Time limit | One limit per test class; a slow mode and CI multiply it by a declared factor |
| Target ordinary duration | At most 1/5 of the time limit in the slowest environment that runs the suite |
| Test value of a product interval | Short enough that waits no longer dominate a scenario. Prove it with a full run at that value before adopting it |

## Pilot

Migrate one file whose scenarios cross several roles. Keep its assertions
unchanged. Count the pilot successful when:

- the assertions are unchanged and still fail on a deliberate product defect;
- an exceeded budget fails a scenario on every machine;
- the operation count and the duration fall by the amounts the owner set
  before the pilot.

Record unmet criteria with their cause before deciding on the migration.
An unmet duration target with a met operation target usually points to
product waits or the cost of one operation.

## Run record and report

- Keep each scenario's first-attempt result and duration from every shard
  for 30 days.
- Compute the first-attempt pass rate per scenario over the last 100
  candidate runs. The target rate is 100%.
- Run the full suite on the built candidate with one CPU once a week,
  outside the merge train's schedule. The run reports; it does not gate.
- In each CI summary show queue time, the test count and duration of each
  shard, the median and 90th percentile of scenario durations, and the
  scenarios above the target ratio.
