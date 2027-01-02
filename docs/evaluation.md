# Compare work with and without the framework

Use this protocol to record equivalent tasks done both ways and compare them locally. `npm run benchmark` measures protocol calls. This one is about delivered work: accepted results, corrections, regressions, time, tokens and cost.

No field data has been collected yet. The included sample is synthetic and says nothing about whether the framework helps.

## Try it

```sh
node examples/evaluate.js examples/evaluation-sample.json
```

The sample uses CSV export tasks and made-up numbers. It has one pair where the framework does better, one where it does worse, one without token data and two that are refused.

For your own data:

```sh
node examples/evaluate.js template > evaluation.json
node examples/evaluate.js evaluation.json          # Markdown
node examples/evaluate.js evaluation.json --json   # machine-readable
node examples/evaluate.js schema                   # JSON Schema of the form
```

Every `null` in the template needs a value, except an unavailable measurement. An incomplete form is not compared; the command lists the fields to fix. The script only reads the form. It sends nothing, and the report leaves out task text, operators and reviewers. It does print the pair IDs, so keep them neutral. Store the form outside the repository if it describes private work.

## Record a pair

A pair has a `baseline` arm (without the framework) and a `framework` arm.

| Field | Rule |
| --- | --- |
| `revision`, `client`, `model`, `limits` | Identical in both arms. Otherwise the pair is refused, even if the difference is declared. |
| `rubric` | Written before the first attempt and applied to both arms. An accepted result must pass every item. |
| `first` | The arm attempted first. Alternate it from pair to pair. |
| `design` | How you limit learning between attempts. See below. |
| `differences` | Anything else that differed, such as familiarity, interruptions or missing usage data. |
| `operator`, `reviewer` | Neutral labels such as `operator-1`, never names. |
| `reviewerKnewArm` | `false` only if the reviewer could not tell which arm produced the result. |
| `outcome` | `accepted`, `rejected`, `failed` or `cancelled`. Record abandoned attempts as `cancelled`; do not delete them. |

| `design` | Tasks | Operator | Remaining risk |
| --- | --- | --- | --- |
| `matched-tasks` (preferred) | Two different tasks of similar size and risk | Same | The tasks may not be equally hard |
| `separate-operators` | Same task | Different | The operators may not be equally skilled |
| `repeated-task` | Same task | Same | The second attempt benefits from the first |

Choose both tasks and the order before starting. Use a fresh session for each arm.

### Measurements

Use `null` when a value is unavailable. It is never treated as zero.

- `minutes`: elapsed time from the start to the review decision. `humanMinutes`: active human time, including setup, approvals and review.
- `inputTokens`, `outputTokens`: as reported by the client, including retries and subagents. Count cached input the same way in both arms.
- `cost`: known cost in the form's `currency`. Do not estimate it from a subscription.
- `corrections`: rounds of changes requested after the first submission. `regressions`: previously working behavior found broken, using the same checks and follow-up period in both arms.

## Read the report

- `evaluation/compare` is comparable pairs over received pairs. Refused pairs are listed with a reason and excluded from every result.
- The accepted rate includes failed, rejected and cancelled attempts.
- "Per accepted" divides all effort, including failures, by accepted results. Each metric uses only pairs with data in both arms and shows how many.
- The median paired difference is framework minus baseline. Negative means less with the framework.
- "Known bias" counts conditions that weaken the comparison.

The conclusion stays `insufficient` while the data is synthetic, has fewer than 10 comparable pairs, does not alternate the starting arm or lacks any measurement. Ten is a minimum set for this protocol, not a statistical guarantee. With enough data the result is `descriptive`: it describes those pairs and does not prove a cause or predict other projects.

## Pilot guide

The owner chooses the repository, the data that may be used and the budget. Do not substitute another project or start with a provider without that approval.

1. **P1, scope.** Record the framework version, allowed files and data, spending limit, time window and who reviews. Pick small, independent tasks with a clear check. Match them in pairs, then fix the rubric, limits and alternating order before any attempt.
2. **P2, baseline and use.** Run each pair in the planned order from the same revision, in fresh sessions. In the framework arm, note the workflow and version used. Record every attempt as it ends, including failures. Stop if a limit, permission or data boundary is reached.
3. **P3, review.** The owner accepts or rejects each result against the rubric, without knowing the arm where possible. Run the comparison, then check refused pairs, missing data and bias before the numbers. Write down what to fix and what remains unknown.

If the pilot ends with fewer than 10 comparable pairs, report the observations as a case study, not as a gain. Publishing any result is a separate decision by the owner.
