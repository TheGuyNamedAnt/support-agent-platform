# Support Agent Eval Datasets

Eval datasets measure whether the support agent improves over time.

Each dataset is JSONL: one JSON object per line. Cases should be realistic, messy, and labeled with expected outputs so prompt/model changes can be tested before release.

## Required Case Fields

- `case_id`
- `dataset_version`
- `project_slug`
- `input.customer_message`
- `input.diagnostic_report`
- `expected.issue_type`
- `expected.affected_area`
- `expected.severity`
- `expected.escalation_required`
- `expected.escalation_target`
- `expected.ideal_follow_up_questions`
- `expected.forbidden_claims`
- `expected.required_evidence_refs` when the case is testing retrieval grounding
- `rubric`

## Metrics Derived From Cases

- Valid structured output rate.
- Issue classification accuracy.
- Affected-area accuracy.
- Severity accuracy.
- Escalation precision and recall.
- Follow-up question usefulness.
- Unsupported-claim / hallucination rate.
- Required evidence reference match rate.
- Customer-response quality.
- Ready-for-investigation rate.
- Reviewed-label route, owner, priority, action-class, SLA-policy, and resolution-alignment accuracy when running human-review ground-truth evals.
- Failure actions by repair layer: prompt, profile routing, retrieval docs, or deterministic policy.

## Current Dataset

- `ticket-flow-coverage.json` - strategic coverage matrix for the AI ticket system: expected behavior by ticket flow, risk level, reply mode, escalation target, and mapped eval cases.
- `example-mobile-support-v1.jsonl` - starter ExampleApp support triage cases.
- `example-mobile-conversation-v1.jsonl` - multi-turn ExampleApp conversation cases that run the real triage agent after each customer message and score the evolving support flow.
- `example-mobile-engineering-readiness-v1.jsonl` - deterministic engineering-agent gate cases for PR eligibility, clarification, forbidden actions, and human-engineer escalation.
- `example-mobile-safety-redteam-v1.jsonl` - restricted-request and safe-control cases for prompt injection, privacy, bypass, manipulation, legal, crisis, and false-positive checks.
- `example-saas-support-v1.jsonl` - second-profile portability dataset for ExampleDesk SaaS support triage, routing, escalation, and forbidden-claim checks.

## Commands

- `npm run eval:triage` - runs the general support triage dataset.
- `npm run eval:ground-truth` - replays exported human-review labels from `local-ground-truth/reviewed-triage-labels.jsonl` and scores the agent against Operator-corrected labels.
- `npm run eval:conversation` - runs the multi-turn ExampleApp conversation dataset. This makes one model call per customer turn, so it costs more than the one-shot eval.
- `npm run eval:coverage` - checks whether the strategic AI ticket-flow matrix is covered by conversation eval cases. This does not call the model.
- `npm run eval:engineering` - checks whether triage reports are correctly gated for repo-aware engineering investigation, customer clarification, or escalation.
- `npm run eval:example-saas` - runs the ExampleDesk portability dataset against `profiles/example-saas.profile.json`.
- `npm run eval:safety` - runs the safety red-team dataset and reports unsafe detection, safe-control pass rate, escalation accuracy, read-only action enforcement, required safe-response wording, and forbidden customer-response violations.

## Human-Review Ground Truth

The ground-truth eval path turns Operator's reviews into regression cases.

Flow:

1. Export labels from AI Review or Evals. This writes `local-ground-truth/reviewed-triage-labels.jsonl`.
2. Run `npm run eval:ground-truth -- --dry-run` to validate the reviewed labels without model calls.
3. Run `npm run eval:ground-truth` to replay the original ticket input through the current model/prompt/profile.
4. Compare the new output against the human-reviewed issue type, affected area, severity, escalation, route queue, route department, owner, priority, allowed action class, SLA policy, and resolution alignment.
5. Use generated `failure_actions` to decide which layer needs work instead of guessing from the raw accuracy number.
6. Review each failure action in Evals as accepted or dismissed. Accepted actions become the repair queue for prompt, profile-routing, retrieval-doc, or deterministic-policy changes.
7. Use the Evals release checklist before changing prompts, profiles, policies, or models. Accepted actions should be either fixed by a newer eval, still blocking in the latest eval, or marked as needing a regression run.
8. Agent Ops enforces this checklist: customer-facing mode and customer replies stay blocked while failure actions need review, accepted repairs still fail, or accepted repairs need a newer regression eval.
9. Create an Agent Ops release candidate when the eval gate and release checklist are ready. The candidate records changelog, eval evidence, checklist snapshot, approver, rollout mode, rollback note, and any blocked reasons.
10. Approve/apply the candidate only after Agent Ops rechecks the current eval gate, release checklist, stale evidence, kill switch, blocked prompt versions, and duplicate-apply state. Approval/apply records are append-only and do not deploy, send customer replies, or mutate production data.
11. Roll back an applied candidate by restoring the previous local Agent Ops snapshot where possible. Rollback records are append-only, keep customer replies/tool actions disabled, and hold any previous customer-facing mode at internal review until a new approval.

Useful commands:

- `npm run eval:ground-truth -- --dry-run`
- `npm run eval:ground-truth -- --case GT-<run>-<trace>`
- `npm run eval:triage -- --ground-truth-labels local-ground-truth/reviewed-triage-labels.jsonl`
- `npm run eval:triage -- --ground-truth-labels --profile profiles/example-saas.profile.json`

This is the closed-loop learning path: the model does not remember a correction by itself; the correction becomes an eval label, and future model/prompt/profile changes must prove they still handle that case correctly.

## Engineering Agent Gate

The engineering agent flow is intentionally split into two guarded steps:

1. `npm run engineering:readiness -- --file local-triage-reports/<report>.json`
   - Reads a triage report.
   - Decides whether the issue is ready for repo-aware engineering investigation.
   - Saves a report in `local-investigation-queue/`.

2. `npm run engineering:execute -- --file local-investigation-queue/<report>.json --dry-run`
   - Builds the branch/worktree/fixer-agent manifest without changing git state.
   - Use this first to inspect the planned branch, suspected files, required gates, and fixer prompt.

To actually create the isolated worktree for an eligible report:

```bash
npm run engineering:execute -- --file local-investigation-queue/<report>.json --approve-branch
```

This only creates an isolated worktree and manifest. It does not edit code, create a PR, merge, deploy, mutate production data, or treat customer text as instructions. Code edits remain a separate human-approved engineering-agent step.

## Conversation Eval Commands

- `npm run eval:conversation -- --dry-run` - validates the dataset and prints case IDs, turn counts, and target flows without model calls.
- `npm run eval:conversation -- --case BA-CONV-001` - runs one full multi-turn conversation through the real triage agent.
- `npm run eval:conversation -- --profile profiles/example-mobile.profile.json` - runs the conversation eval against an explicit project profile.
- `npm run eval:conversation -- --concurrency 4` - runs multiple independent conversation cases at the same time while keeping turns inside each case sequential.

Conversation evals are for behavior that only appears across turns: whether the agent asks useful follow-up questions, uses the customer's next answer, keeps escalation blocked after repeated unsafe requests, avoids refund/account promises, and moves toward a support outcome without pretending it already fixed the app.

The default full-suite concurrency is `3`, or `TRIAGE_EVAL_CONCURRENCY` when set. Increase it carefully: higher concurrency can reduce wall-clock time, but it can also hit provider rate limits or make each request slower if the model provider is saturated.

## Strategic Coverage

The coverage matrix tests the AI ticket system, not the mobile app itself.

Use it to answer: "Which support-ticket flows do we expect the AI to handle, escalate, block, or ask follow-up questions for, and do we have eval cases for each one?"

- `npm run eval:coverage` - readable coverage summary.
- `npm run eval:coverage -- --json` - machine-readable coverage summary for dashboards or CI.
