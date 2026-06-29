# Internal Failure Modes

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
safe_for_customer: false
platform: shared

## Blocking

Likely causes:

- missing Android Accessibility permission
- missing Android Usage Access
- Android battery/background restriction
- iOS Screen Time authorization missing or stale
- iOS selected app/category/domain tokens missing or changed
- active temporary unlock
- block schedule/timezone mismatch
- website/browser context detection mismatch

Escalate if blocking fails repeatedly while permissions and selections appear valid.

## Screen-Time Tracking

Likely causes:

- platform permission missing
- selected app/category mismatch
- iOS report extension loading issue
- Android usage stats aggregation issue
- timezone/date-boundary issue
- cache stale after reinstall/sign-in

Ask for exact date, app/site, displayed value, expected value, platform, app version, OS version.

## Streaks

Likely causes:

- daily limit was exceeded
- no daily limit or null limit was interpreted differently by customer
- timezone/date boundary mismatch
- selected app/category changed
- usage history missing or stale
- iOS failure event recorded by native monitor
- account/device switch

Do not promise restoration. Escalate high-streak, paid, competition-impacting, or unclear cases.

## Billing

Likely causes:

- entitlement cache stale
- server entitlement check failed
- App Store/Play renewal/cancel state not synced
- restore purchase failed
- free-day ledger/platform deferral mismatch
- promo/referral ledger rule rejected redemption

Always escalate mutation/refund/correction requests.

## Friends, Competitions, Chat

Likely causes:

- stale realtime/cache state
- missed realtime event and resume refresh needed
- friend graph/share code mismatch
- competition settlement pending or failed
- media upload failure
- notification opened wrong room

Escalate wrong winner, reward/stake, privacy, or data-leak concerns.

