# Ticket Production Line

## Objective

Build the support system around one production ticket spine that connects customer intake, AI triage, review, engineering investigation, resolution, metrics, and operations.

This is the product-line model. Individual pages, agents, evals, and artifacts should attach to this line instead of creating separate disconnected workflows.

## Stage 1: Ticket Spine

Goal: every support artifact can be viewed as one ticket.

Steps:

1. Define stable `ticket_id`.
2. Derive lifecycle state from report, review, SLA, and engineering artifacts.
3. Track owner, next action, SLA clock, priority, queue, and timeline.
4. Show the ticket state in triage, stats, and engineering views.
5. Keep old report artifacts valid while the read model is introduced.

Current first slice:

- Admin queue now derives a `ticket` object for each triage report.
- Ticket state is computed from existing triage/review/engineering artifacts.
- Triage, stats, and engineering views can read the same ticket lifecycle.

## Stage 2: Live Ingestion

Goal: real app support requests become tickets automatically.

Steps:

1. Read new `user_feedback`, `support_conversations`, and `support_messages`.
2. Create or attach `ticket_id`.
3. Run the agent in shadow/internal mode.
4. Store triage output and replay inputs.
5. Keep customer-facing replies disabled until Agent Ops allows them.

Current first slice:

- Admin console exposes a read-only live intake API for Supabase support conversations.
- Live conversations are normalized into `untriaged` ticket-spine records.
- The Support Command Center shows untriaged live tickets before AI triage runs.
- The Support Command Center can start a guarded AI triage run for an untriaged live ticket.
- The triage API reuses an existing report for the same `conversation_id` instead of creating duplicate model runs on retry.
- No customer reply, database write, or production mutation happens in this slice.

Current hardening slice:

- The legacy Supabase listener/direct-reply processor now has a second explicit gate: `LEGACY_SUPPORT_PROCESSOR_ENABLED`.
- `LIVE_SUPPORT_ENGINE_ENABLED=true` alone is not enough to start the old live processor.
- The profile-driven ticket production line remains the default path for local development, review, triage, evals, and engineering handoff.
- Customer-facing sending remains disabled until the delivery integration is intentionally built and approved through Agent Ops.

## Stage 3: AI Triage And Resolution

Goal: AI can classify, ask follow-up questions, draft safe replies, or mark the ticket as not AI-resolvable.

Steps:

1. Use project profile taxonomy and policies.
2. Retrieve only relevant knowledge.
3. Produce structured report plus customer-safe draft.
4. Enforce reply gate in code.
5. Save observability and replay data.

Current first slice:

- Ticket-spine flags now expose known-issue, duplicate, reply-ready, reply-blocked, and draft-needs-review signals.
- The Support Command Center surfaces reply-gate state and known/duplicate signals from existing triage artifacts.
- Live conversation rows now separate the customer conversation from the internal AI review: clicking the row opens the conversation, while `Open AI review` opens the triage report.
- Customer-facing replies are still not sent automatically; this slice only makes the resolution path visible and reviewable.

Current second slice:

- Reply approvals are now explicit local artifacts with approver, decision, delivery mode, gate decision, evidence snapshot, blockers, draft, and final send/hold outcome.
- `/api/reply-approvals` appends approval records but does not send customer messages.
- `/api/triage-runs` attaches the latest reply approval back to each report and ticket-spine record.
- AI Review shows a reply-approval control inside the Customer Reply panel, and the queue marks reports that already have a reply decision.
- Agent Ops still gates customer sending: send approval is rejected while customer replies are disabled or the reply gate is blocked.

Current third slice:

- Delivery preview artifacts are now explicit local records created only from an approved reply.
- `/api/reply-delivery-previews` requires Agent Ops `customer_facing` mode, `customer_replies_enabled`, and kill switch off before a preview can be created.
- Preview creation is idempotent for the same approved reply, so a retry returns the existing preview instead of appending a duplicate artifact.
- Delivery previews still set `send_enabled: false` because the live support send integration is not enabled yet.
- `/api/triage-runs` attaches the latest delivery preview back to each report and ticket-spine record.
- AI Review shows delivery-preview blockers and preview metadata inside the Customer Reply panel.
- The Support Command Center can surface delivery-preview state from the same ticket spine.

## Stage 4: Review, SLA, And Routing

Goal: every ticket has a clear owner and deadline.

Steps:

1. Resolve route by profile policy.
2. Start SLA clocks.
3. Surface SLA breaches.
4. Let Operator approve/correct classifications.
5. Turn corrections into labels/evals.

Current first slice:

- The ticket spine now exposes a `review_control` summary for each ticket with owner, queue, route status, SLA policy, active deadline kind, deadline status, minutes until deadline, and route-correction requirement.
- AI Review now surfaces SLA breached, due-soon, and route-gap counts, and adds queue filters for breached/due-soon tickets.
- AI Review rows and ticket details show the active review deadline beside the ticket state.
- The Support Command Center shows a Review SLA signal for breached deadlines, due-soon work, pending reviews, and route gaps.
- Stats now tracks SLA due-soon, route gaps, review-deadline distribution, and a Review SLA health signal.

Current second slice:

- `/api/triage-runs` now attaches the latest route-correction event to each report, so UI metrics can distinguish an actual human-applied route correction from a fallback route still needing review.
- Human review metrics now include label records, route corrections, owner corrections, severity corrections, SLA-breached reviewed tickets, resolution acceptance, and false-deflection rate.
- The ground-truth export now includes original labels, human labels, route labels, SLA labels, resolution labels, and eval targets for corrected route, owner, priority, action class, severity, and resolution outcome.
- AI Review shows the label-loop counters beside the ground-truth export action.
- Stats shows whether human review is producing accepted outcomes, route corrections, owner corrections, SLA breach labels, and false-deflection labels.

Current third slice:

- `npm run eval:ground-truth` now replays exported human-review labels from `local-ground-truth/reviewed-triage-labels.jsonl`.
- The reviewed-label eval runner reloads the original source report replay input, runs the current model/prompt/profile, and scores the output against Operator-reviewed labels.
- Reviewed-label eval summaries now include route queue, route department, owner, priority, action class, SLA policy, resolution alignment, false-deflection guard, and evidence pass rates.
- The Evals and Stats pages can display reviewed-label eval metrics when the latest eval result comes from the human-review ground-truth dataset.
- A focused live smoke run proved the loop can catch real disagreements: route/owner/SLA labels passed while escalation-target accuracy failed for the corrected billing/App Store route case.

Current fourth slice:

- Eval result files now include `failure_actions` that convert failed labels into repair work.
- Each failure action identifies the likely layer: prompt, profile routing, retrieval docs, or deterministic policy.
- Human-review ground-truth failures can link back to the source ticket by `run_id`, `trace_id`, review ID, and report file.
- Eval summaries now count total actions, actionable failed cases, layer-specific actions, and high-priority actions.
- Evals shows the latest failure-action cards with expected vs actual values and an `Open ticket` link.
- Stats shows failure-action counts so system health includes repair backlog, not only accuracy percentages.
- Failure actions can now be filtered by layer, severity, and status, then accepted or dismissed into an append-only local review artifact.
- The first accepted repair target was closed in profile/policy behavior: App Store billing keeps billing as the top-level escalation target while still routing to the store-support queue.
- Evals now shows a deduped failure-action history across eval runs, so reviewed actions remain visible after the latest eval is clean.
- Stats now includes action-history, open-action, and accepted-repair counts in the eval health view.
- Evals now includes a dedicated failure-action history table and CSV export for portfolio evidence, audits, and regression-review handoff.
- Evals now treats accepted failure actions as a release checklist: fixed by a newer clean eval, still blocking in the latest eval, or needing a regression run.
- Stats now surfaces fixed, blocking, and needs-regression accepted repairs in the eval health view.
- Agent Ops now includes the release checklist in its profile-scoped release gate.
- Agent Ops blocks customer-facing mode/replies when eval failure actions still need review, accepted repairs still fail, or accepted repairs still need a newer regression eval.
- Agent Ops can now create append-only release-candidate artifacts for prompt/profile/model changes.
- Each release candidate snapshots changelog, eval gate, release checklist, approver, rollout mode, rollback note, blocked reasons, and the approval boundary.
- Release candidates do not deploy, enable replies, mutate production data, or apply config by themselves.

## Stage 5: Engineering Lane

Goal: app bugs move into same-ticket engineering investigation without losing context.

Steps:

1. Decide if ticket is engineering-eligible.
2. Create investigation artifact.
3. Prepare guarded worktree when approved.
4. Run code investigation and optional fix agent.
5. Attach findings, patches, and review status to the original ticket.

## Stage 6: Customer Resolution Loop

Goal: close the loop with the customer safely.

Steps:

1. Draft reply from approved evidence.
2. Send only when Agent Ops and reply gate allow it.
3. Track waiting-customer state.
4. Confirm resolution or reopen.
5. Record final outcome.

## Stage 7: Known Issues And Duplicates

Goal: repeated tickets become product signal.

Steps:

1. Match tickets against active known bugs.
2. Detect duplicate clusters.
3. Track affected platform/app version.
4. Promote clusters to incident mode when needed.
5. Link fixed releases back to customers.

## Stage 8: Ops, Evals, And Release Gates

Goal: improve the system with evidence instead of guesses.

Steps:

1. Run regression evals before prompt/profile/model changes.
2. Track classification, severity, escalation, deflection, and safety metrics.
3. Monitor cost, latency, failure rate, and SLA breaches.
4. Support kill switch, shadow mode, rollback, and prompt version blocking.
5. Keep portfolio evidence: datasets, eval summaries, screenshots, and changelog.

Current first slice:

- Agent Ops release candidates are saved in a profile-scoped local JSONL artifact.
- The artifact captures the current model/prompt/retrieval config, latest eval evidence, release-checklist snapshot, changelog, approver, rollout mode, rollback note, and blocked reasons.
- The Agent Ops UI can create a candidate and show recent candidates without applying or deploying the candidate.

Current second slice:

- Release-candidate approvals are saved in a separate append-only local JSONL artifact.
- The approval/apply API rechecks the current eval gate, release checklist, stale evidence, kill switch, blocked prompt versions, and duplicate-apply state before applying a candidate.
- Applying a candidate updates local Agent Ops prompt/profile/model controls and records previous and next snapshots plus rollback notes.
- Applying still does not deploy code, enable live customer sending, mutate production data, or bypass review.
- The Agent Ops UI can approve/apply or reject a candidate and shows the latest decision on each recent candidate.

Current third slice:

- Release-candidate rollbacks are saved in a separate append-only local JSONL artifact.
- The rollback API only accepts an already-applied approval and records the current state, restored state, actor, reason, blocked reasons, and rollback note.
- Rollback restores the previous local Agent Ops prompt/model/retrieval controls where possible.
- Rollback forces customer replies off, tool actions off, and human review on; if the previous snapshot was customer-facing, rollback holds the system at internal review.
- Rollback still does not deploy code, send customer replies, mutate production data, or bypass review.
- The Agent Ops UI can rollback an applied candidate and shows the rollback decision on the candidate card.

Current fourth slice:

- Agent Ops now includes a Release History view that joins release candidates, approvals, rollbacks, and matching audit events into one timeline.
- The history view shows the current lifecycle state for each candidate: ready, applied, rejected, blocked, or rolled back.
- The view computes config diffs from stored Agent Ops snapshots so prompt/model/mode changes are visible without opening raw JSONL files.
- The history view can export normalized release evidence as JSON for audits, portfolio evidence, and regression handoff.
- The export is read-only: it does not deploy, send customer replies, mutate production data, or change Agent Ops state.

Current fifth slice:

- Release History can now be filtered by lifecycle status, prompt version, model pair, and candidate-created date range.
- The filtered view is reflected in the release-history JSON export with the active filter state and filtered/unfiltered counts.
- Agent Ops can compare two release candidates side by side using stored proposal snapshots.
- The comparison view shows prompt, model, rollout, mode, eval gate, and config differences before an operator approves, rejects, or rolls back.
- Comparison is read-only: it does not apply candidates, deploy code, send customer replies, mutate production data, or change Agent Ops state.

Current sixth slice:

- Agent Ops now includes Release Performance, a read-only view tying release candidates to eval quality, latency, deflection, escalation, human acceptance, false deflection, and evidence coverage.
- The current performance window is derived from the local triage queue, review labels, retrieval quality, and latest eval summary.
- Each release candidate shows a post-candidate or post-apply window so Operator can see ticket behavior after that release point.
- Each candidate also shows the eval baseline captured when the candidate was created plus score, latency, and violation deltas against the latest eval.
- Release-history export now includes the release-performance summary so audit evidence includes both lifecycle records and performance context.

Current seventh slice:

- ExampleApp knowledge freshness is now validated as part of `npm test`.
- `knowledge/example-mobile/knowledge-manifest.json` inventories every Markdown knowledge file instead of only the first curated subset.
- Every ExampleApp knowledge Markdown file must include `version`, `last_updated`, and `audience` metadata.
- The validator checks duplicate manifest IDs/paths, missing files, unsafe paths, audience consistency, customer-safe path boundaries, and full Markdown coverage.

Current eighth slice:

- `npm run check:product-readiness` now checks whether the support-agent product line is reproducible from git.
- The checker verifies required support-engine files, required admin-console pages/APIs/libs, ExampleApp knowledge-manifest basics, ignored local runtime artifacts, and fail-closed live automation gates.
- Required product files that are untracked or have uncommitted local changes are treated as failures, because they would not be reproducible from a clean checkout or PR review.
- Local runtime artifacts, eval outputs, review ledgers, reply previews, RAG exports, and secrets remain expectedly ignored; they are checked separately from product code and documentation.
- This check is intentionally separate from `npm test` for now so it can expose packaging/readiness gaps without blocking local development tests.

## Stage 9: Portability

Goal: prove the ticket production line works beyond ExampleApp.

Steps:

1. Keep core ticket lifecycle generic.
2. Move product-specific details into profiles/adapters.
3. Add a second project profile with its own taxonomy, routes, and docs.
4. Run the same eval/dashboard flow on that profile.
5. Document what changed and what stayed reusable.

## Current Next Step

Run one explicit live-pipeline smoke test with a seeded support ticket: mobile-style support payload -> Supabase intake -> admin ticket spine -> profile-driven triage -> review -> delivery preview. Do not seed or mutate live data without Operator's explicit approval.
