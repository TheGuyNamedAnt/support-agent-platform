import { v4 as uuidv4 } from 'uuid';
import { getSupabase } from './supabase.js';
import { structuredLog } from './rate-limiter.js';
import type { SupportMessage } from './types.js';
import { isSupportAutomationEnabled } from './automation-gate.js';

const FOLLOW_UP_AFTER_HOURS = 24;
const AUTO_CLOSE_AFTER_DAYS = 7;
const FOLLOW_UP_MESSAGE = "Hi! Just checking in \u2014 did the previous suggestion help resolve your issue? If not, let me know and I'll dig deeper. You can also say 'talk to human' if you'd prefer to speak with our team.";
const AUTO_CLOSE_MESSAGE = "This conversation has been automatically closed after 7 days of inactivity. If you still need help, just send a new message and we'll pick up right where we left off!";

// Track which conversations we've already sent a follow-up to (max 1 per conversation)
// Uses TTL map to prevent unbounded memory growth
const followUpsSent = new Map<string, number>();
const FOLLOW_UP_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days

/**
 * Check for conversations that need a resolution follow-up.
 * Runs periodically (every hour) to find conversations where:
 * - Status is 'waiting_user' (bot replied)
 * - Last bot message was 24+ hours ago
 * - User hasn't replied since
 * - No follow-up already sent
 */
export async function checkResolutionFollowUps(): Promise<void> {
  if (!(await isSupportAutomationEnabled())) {
    structuredLog('info', 'resolution_follow_up_skipped', { reason: 'live automation disabled' });
    return;
  }

  const supabase = getSupabase();
  const supportAgentSenderId = process.env.SUPPORT_AGENT_SENDER_ID || 'support-agent';

  try {
    // Find conversations waiting for user reply
    const { data: conversations, error } = await supabase
      .from('support_conversations')
      .select('id, last_message_at')
      .eq('status', 'waiting_user')
      .eq('chat_enabled', true);

    if (error || !conversations) {
      console.error('[resolution] Error fetching conversations:', error?.message);
      return;
    }

    const now = Date.now();
    const thresholdMs = FOLLOW_UP_AFTER_HOURS * 60 * 60 * 1000;

    for (const conv of conversations) {
      // Skip if we already sent a follow-up (with TTL expiry)
      const sentAt = followUpsSent.get(conv.id);
      if (sentAt) {
        if (now - sentAt > FOLLOW_UP_TTL_MS) {
          followUpsSent.delete(conv.id); // Expired — allow re-follow-up
        } else {
          continue; // Still within TTL — skip
        }
      }

      // Skip if last message is too recent
      if (!conv.last_message_at) continue;
      const lastMessageTime = new Date(conv.last_message_at).getTime();
      if (now - lastMessageTime < thresholdMs) continue;

      // Verify the last message is actually from the support agent (not a user message we missed)
      const { data: lastMessages, error: msgError } = await supabase
        .from('support_messages')
        .select('sender_type, sender_id, text_content')
        .eq('conversation_id', conv.id)
        .order('created_at', { ascending: false })
        .limit(1);

      if (msgError || !lastMessages || lastMessages.length === 0) continue;

      const lastMsg = lastMessages[0] as SupportMessage;

      // Only follow up if last message was from support agent
      if (lastMsg.sender_type !== 'admin') continue;

      // Don't follow up on follow-ups (check if it's already a follow-up message)
      if (lastMsg.text_content?.includes('checking in')) continue;

      // Send follow-up
      console.log(`[resolution] Sending follow-up for conversation ${conv.id}`);
      await sendFollowUp(conv.id, supportAgentSenderId);
      followUpsSent.set(conv.id, now);
    }
  } catch (err) {
    console.error('[resolution] Error in follow-up check:', err);
  }
}

async function sendFollowUp(conversationId: string, supportAgentSenderId: string): Promise<void> {
  const supabase = getSupabase();
  const now = new Date().toISOString();

  // Insert follow-up message
  const { error: msgError } = await supabase
    .from('support_messages')
    .insert({
      id: uuidv4(),
      conversation_id: conversationId,
      sender_type: 'admin',
      sender_id: supportAgentSenderId,
      message_type: 'text',
      text_content: FOLLOW_UP_MESSAGE,
      is_read: false,
      should_notify_admin: false,
      created_at: now,
    });

  if (msgError) {
    console.error(`[resolution] Failed to send follow-up: ${msgError.message}`);
    return;
  }

  // Update conversation
  const preview = FOLLOW_UP_MESSAGE.substring(0, 100);
  const { error: convError } = await supabase
    .from('support_conversations')
    .update({
      last_message_at: now,
      last_message_preview: preview,
      updated_at: now,
    })
    .eq('id', conversationId);

  if (convError) {
    console.error(`[resolution] Failed to update conversation: ${convError.message}`);
  }
}

/**
 * Auto-close conversations that have been inactive for 7+ days.
 * Closes conversations in 'waiting_user' or 'waiting_admin' status.
 */
async function autoCloseStaleConversations(): Promise<void> {
  if (!(await isSupportAutomationEnabled())) {
    structuredLog('info', 'resolution_auto_close_skipped', { reason: 'live automation disabled' });
    return;
  }

  const supabase = getSupabase();
  const supportAgentSenderId = process.env.SUPPORT_AGENT_SENDER_ID || 'support-agent';
  const cutoffDate = new Date(Date.now() - AUTO_CLOSE_AFTER_DAYS * 24 * 60 * 60 * 1000).toISOString();

  try {
    const { data: conversations, error } = await supabase
      .from('support_conversations')
      .select('id, status')
      .in('status', ['waiting_user', 'waiting_admin'])
      .eq('chat_enabled', true)
      .lte('updated_at', cutoffDate);

    if (error || !conversations) return;

    for (const conv of conversations) {
      const now = new Date().toISOString();

      // Send closure message
      await supabase
        .from('support_messages')
        .insert({
          id: uuidv4(),
          conversation_id: conv.id,
          sender_type: 'admin',
          sender_id: supportAgentSenderId,
          message_type: 'text',
          text_content: AUTO_CLOSE_MESSAGE,
          is_read: false,
          should_notify_admin: false,
          created_at: now,
        });

      // Close conversation
      await supabase
        .from('support_conversations')
        .update({
          status: 'closed',
          last_message_at: now,
          last_message_preview: AUTO_CLOSE_MESSAGE.substring(0, 100),
          updated_at: now,
        })
        .eq('id', conv.id);

      structuredLog('info', 'auto_closed', { conversationId: conv.id, previousStatus: conv.status });
    }

    if (conversations.length > 0) {
      console.log(`[resolution] Auto-closed ${conversations.length} stale conversation(s)`);
    }
  } catch (err) {
    console.error('[resolution] Error in auto-close check:', err);
  }
}

/**
 * Start the hourly resolution check loop.
 */
export function startResolutionChecker(): void {
  // Run every hour
  const intervalMs = 60 * 60 * 1000;
  setInterval(() => {
    checkResolutionFollowUps().catch((err) => {
      console.error('[resolution] Unhandled error in follow-ups:', err);
    });
    autoCloseStaleConversations().catch((err) => {
      console.error('[resolution] Unhandled error in auto-close:', err);
    });
  }, intervalMs);

  console.log('[resolution] Follow-up checker + auto-close started (every hour)');
}
