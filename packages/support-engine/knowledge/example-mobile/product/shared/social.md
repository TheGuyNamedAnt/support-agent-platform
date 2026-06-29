# Friends Competitions And Chat Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: shared
source_paths:
- app/lib/screens/competition_screen.dart
- app/lib/screens/competition_detail_screen.dart
- app/lib/screens/competition_group_detail_screen.dart
- app/lib/screens/challenge_history_screen.dart
- app/lib/screens/chats_screen.dart
- app/lib/screens/chat_screen.dart
- app/lib/screens/all_groups_screen.dart
- app/lib/services/friends_service.dart
- app/lib/services/friend_requests_service.dart
- app/lib/services/friend_competition_service.dart
- app/lib/services/competition_challenge_service.dart
- app/lib/services/competition_group_service.dart
- app/lib/services/competition_integrity_service.dart
- app/lib/services/chat_service.dart
- app/lib/services/chat_room_service.dart
- app/lib/services/chat_media_service.dart

## What Social Features Do

Friends features manage share codes, friend requests, approval settings, friend graph, removal, and friend-related notifications. Competitions and groups use usage/streak data for progress, winners, stakes, history, and group/member state. Chat supports messages, media, reactions, notifications, pending/outbox behavior, and read/unread state.

## Dependencies

Social behavior depends on account identity, Supabase realtime/database state, notification delivery, private media storage, usage/streak correctness for competitions, and server-side settlement/integrity functions.

## Diagnostics To Ask For

Ask whether the issue is friend request/code, competition/group, chat/message/media, notification, or reward/stake result. Capture participants, date range, group/competition name if visible, pending/failed states, offline state, platform, app version, and whether usage/streak data looked wrong too.

## Support Response Boundary

The agent must not promise to correct winners, rewards, friend lists, group ownership, or chat history. It can collect details and explain which part needs review.

## Escalation Rules

Escalate wrong winner, stake/free-day loss, suspected cheating, wrong member/group ownership, cross-user data, private media exposure, or repeated message delivery failures.
