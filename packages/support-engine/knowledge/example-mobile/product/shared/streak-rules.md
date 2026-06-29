# Shared Streak Rules Product Knowledge

version: 2026-06-18.2
last_updated: 2026-06-18
audience: internal
platform: shared
source_paths:
- app/lib/utils/null_limit_policy.dart
- app/lib/services/streak_service.dart

## Cross-Platform Streak Meaning

ExampleApp streaks represent consecutive successful days where tracked time-waster usage stays within the applicable daily limit.

The shared rule is: no daily limit, zero limit, or invalid negative limit means no limit is set, and the day counts as successful. If a real positive limit exists, the day succeeds when time-waster usage is less than or equal to the limit.

The first onboarding day can count toward the streak.

## Why Short Usage Can Still Matter

A customer saying they only opened an app briefly does not prove the streak reset was wrong. The result depends on the daily limit, selected time-waster apps/categories/websites, timezone/date boundary, whether the user was already near the limit, and platform-specific usage counting.

## Shared Diagnostics

Ask for affected date, timezone, daily limit for that date, current streak, cached streak, selected time-waster apps/categories, whether the limit changed recently, and what ExampleApp shows for usage on the affected date.

## Customer Response Boundary

The agent may acknowledge frustration and ask for details. It must not say the reset was incorrect without evidence, must not promise a streak restore, and must not say two minutes can never break a streak.
