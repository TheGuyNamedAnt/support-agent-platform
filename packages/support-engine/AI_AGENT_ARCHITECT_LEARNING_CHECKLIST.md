# AI Agent Architect Learning Checklist

Use this as the learning track for skills that the ExampleApp support-agent build will not automatically teach unless we deliberately simulate them.

## How To Use This File

- [ ] Mark an item only after you can explain it in your own words.
- [ ] For each completed section, write one artifact: a spec, eval, dashboard, policy, incident drill, or implementation note.
- [ ] Connect every concept back to the ExampleApp production support agent.
- [ ] Keep evidence in the repo when possible: screenshots, metric exports, eval results, docs, or PRs.

## 1. Enterprise Customer Complexity

- [ ] Explain the difference between user, account, workspace, organization, admin, billing owner, and support contact.
- [ ] Design a fake multi-tenant account model for testing agent permissions.
- [ ] Define what customer metadata the agent needs before answering account-specific questions.
- [ ] Create examples where the customer is not allowed to receive certain account details.
- [ ] Define how the agent should behave for enterprise, paid, free, and anonymous users.
- [ ] Write five support scenarios where permissions change the correct answer.
- [ ] Add escalation rules for admin-only, billing-owner-only, and privacy-sensitive cases.

## 2. Support Operations

- [ ] Define SLA, CSAT, FCR, AHT, escalation rate, reopen rate, deflection, backlog, and macros.
- [ ] Create a ExampleApp support taxonomy with official issue categories.
- [ ] Define which issue categories are safe for AI self-service and which need human review.
- [ ] Write a ticket lifecycle from new message to resolved, escalated, reopened, or closed.
- [ ] Create priority rules for angry paid users, broken blocking, billing confusion, crashes, and privacy issues.
- [ ] Design internal notes versus customer-facing replies.
- [ ] Define what "resolved" means for a support-agent interaction.

## 3. Internal Tool Governance

- [ ] List every tool the future agent might use: support DB, diagnostics, billing, account lookup, logs, GitHub, Linear, repo search, tests.
- [ ] Assign an owner and risk level to each tool.
- [ ] Define allowed, approval-required, and forbidden actions for each tool.
- [ ] Add idempotency requirements for actions that write state.
- [ ] Define audit log fields for every tool call.
- [ ] Write failure behavior for each tool: timeout, auth failure, bad data, partial success, duplicate action.
- [ ] Create a human approval policy for billing, auth, account deletion, production data, and PR creation.

## 4. Compliance And Privacy

- [ ] Define what counts as PII in ExampleApp support data.
- [ ] Define what data the agent can show to a customer versus only to Operator/internal support.
- [ ] Add least-privilege rules for retrieval and tool calls.
- [ ] Write retention rules for support transcripts, diagnostics, eval data, and logs.
- [ ] Create a privacy-safe anonymization rule for resume/demo artifacts.
- [ ] Define how GDPR-style deletion/access requests should be escalated.
- [ ] Add checks for internal-note leakage and customer-data boundary violations.

## 5. Retrieval At Large Scale

- [ ] Explain keyword search, vector search, hybrid search, and reranking.
- [ ] Define retrieval sources for ExampleApp: docs, support history, code, release notes, known bugs, diagnostics, policies.
- [ ] Assign authority levels to sources so the agent knows which source wins when documents disagree.
- [ ] Define metadata filters: app version, platform, support category, feature area, document freshness, customer type.
- [ ] Create stale-document detection rules.
- [ ] Build a small retrieval eval set with expected source documents.
- [ ] Track retrieval precision, recall, unsupported-claim rate, and source freshness.

## 6. Evaluation Program

- [ ] Create a labeled golden dataset of realistic support complaints.
- [ ] Include expected issue type, severity, affected area, escalation decision, and ideal follow-up questions.
- [ ] Define human labeling guidelines so two reviewers would label cases consistently.
- [ ] Add adversarial cases: prompt injection, angry users, vague reports, contradictory diagnostics, billing pressure.
- [ ] Run the same eval set against multiple prompt versions.
- [ ] Run the same eval set against multiple models.
- [ ] Track regression failures before changing prompts, schemas, retrieval, or model config.
- [ ] Measure both offline quality and business outcomes.

## 7. Incident Response

- [ ] Define severity levels for agent incidents.
- [ ] Create a kill-switch plan for customer-facing replies.
- [ ] Create a degraded-mode plan where all cases go to human review.
- [ ] Define who gets notified when high-risk failure rates spike.
- [ ] Write an incident drill: agent gives wrong billing guidance to multiple paid users.
- [ ] Define how to find affected customers from logs.
- [ ] Create a postmortem template for agent failures.
- [ ] Define rollback steps for prompt, model, retrieval index, and tool-policy changes.

## 8. Cross-Functional Communication

- [ ] Write a one-page product spec for the ExampleApp support agent.
- [ ] Write an engineering spec for required APIs and tool permissions.
- [ ] Write a CX policy doc explaining escalation and customer-facing language.
- [ ] Write a security review note covering PII, prompt injection, and tool boundaries.
- [ ] Write a rollout plan from local sandbox to shadow mode to limited live use.
- [ ] Practice explaining one agent failure to engineering, product, and support in different language.
- [ ] Create a monthly progress report format with metrics and next actions.

## 9. Customer Trust Design

- [ ] Define when the agent should say it can help.
- [ ] Define when the agent should say it needs human review.
- [ ] Define when the agent should refuse or avoid taking action.
- [ ] Write approved language for uncertainty.
- [ ] Write approved language for escalation.
- [ ] Write approved language for billing/account/auth boundaries.
- [ ] Review customer replies for overpromising, fake certainty, and unsupported claims.
- [ ] Track customer-response quality as a metric.

## 10. Commercial Impact

- [ ] Define what business outcome the agent improves first: triage speed, resolution rate, support quality, or engineering signal.
- [ ] Track manual triage time before and after the agent.
- [ ] Track percent of issues ready for investigation without cleanup.
- [ ] Track escalation accuracy and false negatives.
- [ ] Track reopen rate after AI-assisted replies.
- [ ] Track cost per triage and cost per useful triage.
- [ ] Connect agent metrics to support cost, customer satisfaction, and product feedback quality.
- [ ] Write a resume bullet only after the metric is measured.

## 11. Production Agent System Design

- [ ] Design the full flow: customer message, diagnostics, retrieval, triage, escalation, review, investigation, outcome.
- [ ] Add run_id and trace_id to every agent run.
- [ ] Store enough data to replay every decision.
- [ ] Version prompts, schemas, project profiles, retrieval indexes, and model config.
- [ ] Define shadow mode before live customer-facing mode.
- [ ] Define human override and correction workflow.
- [ ] Define agent release gates: eval pass, security checks, rollback plan, owner approval.
- [ ] Document what the agent must never do.

## 12. Portability To Other Projects

- [ ] Separate generic agent core from ExampleApp-specific adapter logic.
- [ ] Define a project profile file with issue types, affected areas, severity policy, escalation rules, safe actions, forbidden actions, diagnostics, retrieval sources, and customer tone.
- [ ] Keep ExampleApp as the first concrete profile.
- [ ] Create a second demo profile for another app or fake SaaS product.
- [ ] Run the same eval engine against both profiles.
- [ ] Document what changed between adapters and what stayed in the core.
- [ ] Use the second adapter as portfolio proof that the system is reusable.

## 13. Resume And Portfolio Evidence

- [ ] Keep an architecture diagram.
- [ ] Keep anonymized sample triage reports.
- [ ] Keep eval datasets and results.
- [ ] Keep model comparison tables.
- [ ] Keep before/after prompt performance tables.
- [ ] Keep observability dashboard screenshots or metric exports.
- [ ] Keep escalation policy examples.
- [ ] Keep PRs that show staged implementation.
- [ ] Keep a changelog of agent improvements.
- [ ] Write a final case study with problem, system, metrics, safety controls, and lessons learned.

## Suggested Learning Order

- [ ] Week 1: Support operations, triage taxonomy, and manual rubric.
- [ ] Week 2: Eval dataset and ground-truth labeling.
- [ ] Week 3: Observability, replayability, and review workflow.
- [ ] Week 4: Escalation policy, privacy, and safety threat model.
- [ ] Week 5: Retrieval quality and knowledge freshness.
- [ ] Week 6: Incident response, kill switch, and agent CI/CD.
- [ ] Week 7: Portability abstraction and second-project adapter.
- [ ] Week 8: Resume case study, metrics summary, and interview narrative.

## Current Open Decisions

- [ ] Decide where this checklist's artifacts should live: `support-engine/docs`, `support-engine/evals`, or a dedicated `portfolio` folder.
- [ ] Decide the first 25 support complaints for the golden eval dataset.
- [ ] Decide whether the first dashboard is a Markdown report, CSV export, local web UI, or Supabase table.
- [ ] Decide the first second-project adapter target.
- [ ] Decide which metrics must be real before writing resume bullets.
