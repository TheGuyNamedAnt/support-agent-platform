# Internal Triage Routing

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
safe_for_customer: false
platform: shared

## Routing Flow

Use this order:

1. Detect safety/policy risk.
2. Read diagnostic report/runtime context if present.
3. Detect platform: iOS, Android, shared, or unknown.
4. Detect affected area.
5. Decide if the customer reply needs customer-safe docs only.
6. Decide if the internal report needs engineering source hints.
7. Decide escalation target.

## Diagnostic-First Routing

Support requests and bug reports may already include diagnostic context captured by the app. Treat `diagnostic_report` and `diagnostic_context` as first-party runtime evidence for platform, app version, device, OS version, timezone, permission state, active blocks, sync health, streak/reward state, billing access flags, and OEM/background-restriction signals.

Do not ask customers to repeat facts that diagnostics already provide. Ask only for missing facts or facts diagnostics cannot prove, such as the exact customer-visible screen, affected app/category/website, expected behavior, actual behavior, and whether the issue repeats.

Permission state is evidence, not proof of end-to-end behavior. If permissions appear enabled but blocking, usage tracking, notifications, reminders, or streak behavior still fail, raise severity/confidence accordingly and consider engineering escalation.

## Affected Area Mapping

| Customer language | Likely affected area | Notes |
| --- | --- | --- |
| "apps still open", "block didn't work", "shield didn't show" | `blocking` | Use diagnostics for platform/permission state first. Ask selected app, active block/daily limit, exact local time, and repetition if missing. |
| "usage wrong", "time is wrong", "spinner on usage" | `screen_time_tracking` | Use diagnostics for platform/permission state first. Ask date, app/site, expected total, and whether the issue repeats if missing. |
| "streak reset", "day failed", "lost streak" | `streaks` | Ask affected date, timezone, daily limit, usage shown. Do not promise restore. |
| "charged", "restore", "trial", "refund", "free days" | `billing` | Escalate billing/human. |
| "can't login", "wrong account", "delete account", "reset progress" | `auth` or `settings` | Escalate account/privacy-sensitive requests. |
| "friend", "competition", "leaderboard", "winner" | `friends` | Escalate wrong winner/reward/stake issues. |
| "message", "chat", "reaction", "media" | `friends` or `support` | Separate friend chat from support chat. |
| "notification", "opened wrong page", "no reminder" | `notifications` | Ask notification type and tap result. |
| "AI task", "assistant made task", "wrong reminder" | `tasks` | Capture exact prompt and proposed/applied action. |

## Retrieval Routing

Customer response:

- Use `customer/` docs only.
- Add policy-safe wording from support boundaries.
- Do not include source file names or table names.

Internal triage report:

- Use `customer/`, `internal/`, `known-bugs/`, and `support-policy/`.
- Add `engineering/` only when `status = ready_for_investigation` or escalation target is engineering.

Engineering handoff:

- Include likely source area, source paths, platform owners, and missing diagnostics.
- Include retrieved source versions and freshness.
